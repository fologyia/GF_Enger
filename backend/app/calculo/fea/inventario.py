"""Inventário de uma rodada: cada arquivo, de onde veio cada unidade, o que cobre e o que falta.

Um Pa lido como MPa, uma deformação em % lida como adimensional ou um CSV com só algumas faces mudam o
parecer sem que nada pareça errado na tela. Aqui cada conversão fica à vista, os valores passam por uma
conferência de ordem de grandeza e a cobertura (peças, etapas e superfície) vira número.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np
from scipy.spatial import cKDTree

from app.calculo.fea import campos as medidas
from app.calculo.fea.leitura import ROTULOS, UNIDADES, ler_uma_vez
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Campo, Carregar, Conteudo

#: Abaixo disto, o CSV de tensão é tratado como parcial (só algumas faces).
COBERTURA_MINIMA_PCT = 80.0

_SEM_UNIDADE = {"fos", "outra", "regime", "erro_energia", "fadiga_vida", "fadiga_fator", "fadiga_biaxialidade"}
#: Deformação acima disto (como fração) é unidade trocada: aço rompe bem antes de 30 %.
LIMITE_DA_DEFORMACAO = 0.3


#: As grandezas que contam na cobertura; as componentes do tensor andam junto com elas.
PRINCIPAIS = ("tensao_vm", "fos", "deformacao_total", "deformacao_plastica", "ures", "pressao_contato", "erro_energia")


def simples_igual(a: str, b: str) -> bool:
    return a.replace(" ", "").lower() == b.replace(" ", "").lower()


def familias(grandezas: list[s.Grandeza], unidades: list[str]) -> str:
    """"tensões (10): N/m^2 → MPa (× 1e-06); deslocamentos (4): mm", para caber numa célula."""
    grupos: dict[tuple[str, str], int] = {}
    for g, u in zip(grandezas, unidades, strict=False):
        familia = ("tensões" if g.startswith("tensao_") or g == "pressao_contato" else "deformações" if g.startswith("deformacao_")
                   else "deslocamentos" if g in ("ux", "uy", "uz", "ures") else ROTULOS.get(g, g))
        grupos[familia, u] = grupos.get((familia, u), 0) + 1
    return "; ".join(f"{f}{f' ({n})' if n > 1 else ''}: {u}" for (f, u), n in grupos.items())


def _unidade(c: s.ColunaLida) -> str:
    # A deformação aparece em % na tela, mas as contas usam a fração.
    destino = "fração" if c.grandeza.startswith("deformacao_") else UNIDADES.get(c.grandeza, "")
    if c.grandeza == "fadiga_dano":  # sem unidade, quem decide é a conta ciclos/vida (fadiga.acertar_dano)
        return "%" if c.unidade_original else "% ou fração, conferido pela vida"
    if c.grandeza in _SEM_UNIDADE or not destino:
        return destino or "—"
    if not c.unidade_original:
        return f"{destino} (assumida)"
    if c.fator == 1.0:
        return destino if simples_igual(c.unidade_original, destino) else f"{c.unidade_original} → {destino}"
    return f"{c.unidade_original} → {destino} (× {c.fator:g})"


def linhas(rodada: s.Rodada, carregar: Carregar) -> list[s.LinhaDoInventario]:
    """Uma linha por arquivo, como ele foi lido agora (e não como foi guardado no envio)."""
    saida = []
    for item in rodada.arquivos:
        nome, dados = carregar(item.sha256)
        lido = ler_uma_vez(item.sha256, nome, dados)
        meta = lido.meta
        etapa = item.etapa if item.etapa is not None else meta.etapa
        grandezas = [c.grandeza for c in meta.colunas]
        corrigido = (item.etapa is not None and item.etapa != meta.etapa) or (
            item.grandeza is not None and len(grandezas) == 1 and item.grandeza != grandezas[0])
        if corrigido and item.grandeza is not None and len(grandezas) == 1:
            grandezas = [item.grandeza]
        saida.append(s.LinhaDoInventario(
            arquivo=nome, sha256=item.sha256, tipo=meta.tipo, grandezas=grandezas, etapa=etapa, local=meta.local, n=meta.n,
            unidades=[_unidade(c) for c in meta.colunas],
            coordenadas=("" if meta.tipo != "campo" else "mm (assumida)" if not meta.unidade_das_coordenadas else
                         "mm" if simples_igual(meta.unidade_das_coordenadas, "mm") else f"{meta.unidade_das_coordenadas} → mm"),
            pecas=list(meta.componentes), corrigido=corrigido, avisos=list(meta.avisos)))
    ordem = {"estudo": 0, "campo": 1, "forcas": 2}
    saida.sort(key=lambda x: (ordem.get(x.tipo, 3), -1 if x.etapa is None else x.etapa, x.arquivo))
    if rodada.stl:
        saida.append(s.LinhaDoInventario(
            arquivo=rodada.stl_nome or "superfície", sha256=rodada.stl, tipo="stl",
            coordenadas="mm" if rodada.stl_unidade == "mm" else
            f"{rodada.stl_unidade} → mm (× {({'cm': 10, 'm': 1000, 'in': 25.4}[rodada.stl_unidade]):g})"))
    return saida


def _pecas_sem_tensao(rodada: s.Rodada, conteudo: Conteudo, etapa: int | None) -> list[str]:
    """Peças marcadas para verificar que não aparecem no campo que decide (tensão ou FOS) na etapa avaliada."""
    if not rodada.pecas:
        return []
    decisivo = conteudo.campo("tensao_vm", etapa) or conteudo.campo("fos", etapa)
    if decisivo is None:
        return []
    presentes = {decisivo.tabela.componentes[i] for i in np.unique(decisivo.tabela.componente)} if decisivo.tabela.componentes else set()
    if presentes <= {""}:
        return []  # o arquivo não diz a peça de cada nó: não há como saber
    return [p.nome for p in rodada.pecas if p.verificar and p.nome not in presentes]


def _superficie_coberta(conteudo: Conteudo, vm: Campo | None) -> float | None:
    """Parte dos vértices da superfície que tem um nó de tensão por perto."""
    if conteudo.superficie is None or vm is None or vm.tabela.local != "no" or len(vm.tabela.xyz) < 4:
        return None
    vertices = conteudo.superficie.vertices
    passo = max(medidas.espacamento(vm.tabela.xyz), 1e-6)
    distancia, _ = cKDTree(vm.tabela.xyz).query(vertices, distance_upper_bound=4 * passo)
    # O STL fora de posição já tem aviso próprio; aqui ele daria cobertura zero sem sentido.
    if not np.isfinite(distancia).any():
        return None
    return float(100 * np.isfinite(distancia).mean())


def cobertura(rodada: s.Rodada, conteudo: Conteudo, etapa: int | None) -> s.CoberturaDaRodada:
    etapas = conteudo.etapas()
    grandezas = list(dict.fromkeys(c.grandeza for c in conteudo.campos))
    pontos = [[len(x.valores) if (x := conteudo.campo(g, e)) is not None else 0 for e in etapas] for g in grandezas]
    vm = conteudo.campo("tensao_vm", etapa)
    cob = s.CoberturaDaRodada(grandezas=grandezas, etapas=etapas, pontos=pontos,  # type: ignore[arg-type]
                            pecas_sem_tensao=_pecas_sem_tensao(rodada, conteudo, etapa),
                            superficie_coberta_pct=_superficie_coberta(conteudo, vm))
    if cob.superficie_coberta_pct is not None and cob.superficie_coberta_pct < COBERTURA_MINIMA_PCT:
        cob.avisos.append(f"O CSV de tensão da etapa {etapa if etapa is not None else 'única'} cobre {pct(cob.superficie_coberta_pct, 0)} "
                        "da superfície da peça: o pico pode estar numa face que não foi exportada.")
    if cob.pecas_sem_tensao:
        cob.avisos.append("Sem tensão nem FOS na etapa avaliada: " + ", ".join(cob.pecas_sem_tensao) + ".")
    falta = [ROTULOS.get(g, g) for g, linha in zip(grandezas, pontos, strict=True)
             if g in PRINCIPAIS and 0 < sum(x > 0 for x in linha) < len(etapas)]
    if falta and len(etapas) > 1:
        cob.avisos.append("Grandezas que não estão em todas as etapas: " + ", ".join(falta) + ".")
    return cob


# --------------------------------------------------------------------------- verificações


def unidades(conteudo: Conteudo, fy: float | None, assumidas: list[str]) -> s.VerificacaoFea:
    """Ordem de grandeza dos valores já convertidos: o que não cabe numa peça de aço é unidade trocada."""
    problemas: list[str] = []
    xyz = np.vstack([c.tabela.xyz for c in conteudo.campos]) if conteudo.campos else np.zeros((0, 3))
    diagonal = float(np.linalg.norm(np.ptp(xyz, axis=0))) if len(xyz) > 1 else 0.0
    if len(xyz) > 1 and not 0.5 <= diagonal <= 1e5:
        problemas.append(f"A peça mede {num(diagonal, 3)} mm de ponta a ponta: as coordenadas parecem estar em outra unidade.")
    for c in conteudo.campos:
        maximo = float(np.abs(c.valores).max()) if len(c.valores) else 0.0
        onde = f"{ROTULOS.get(c.grandeza, c.grandeza)} na etapa {c.etapa}" if c.etapa is not None else ROTULOS.get(c.grandeza, c.grandeza)
        if c.grandeza.startswith("deformacao_") and maximo > LIMITE_DA_DEFORMACAO:
            problemas.append(f"{onde}: {pct(100 * maximo, 1)} de deformação não cabe numa peça metálica; o arquivo parece "
                             "estar em %, e não em fração.")
        if c.grandeza in ("ux", "uy", "uz", "ures") and diagonal and maximo > diagonal:
            problemas.append(f"{onde}: {num(maximo, 1)} mm, maior que a própria peça ({num(diagonal, 0)} mm).")
        if c.grandeza == "tensao_vm" and fy and maximo > 1000 * fy:
            problemas.append(f"{onde}: {num(maximo, 0)} MPa, mil vezes o fy; a tensão parece estar em Pa.")
    texto = ("As unidades foram lidas do cabeçalho de cada coluna e convertidas para mm, MPa e deformação adimensional."
             if not assumidas else "Sem unidade no arquivo, ficou assumida a do programa: " + "; ".join(assumidas) + ".")
    return s.VerificacaoFea(
        codigo="unidades", titulo="Unidades e ordem de grandeza", status="FAIL" if problemas else "PASS", obrigatoria=False,
        texto=texto + (" " + " ".join(problemas) if problemas else ""), substituicao="; ".join(problemas[:3]))


def pecas_sem_dado(cob: s.CoberturaDaRodada, rodada: s.Rodada) -> s.VerificacaoFea | None:
    if not rodada.pecas or not any(p.verificar for p in rodada.pecas):
        return None
    falta = cob.pecas_sem_tensao
    return s.VerificacaoFea(
        codigo="pecas_sem_dado", titulo="Peças verificadas com resultado", status="NOT_EVALUATED" if falta else "PASS",
        texto=("Uma peça marcada para verificar sem tensão nem FOS na etapa avaliada não pode ser aprovada."
               if falta else "Toda peça marcada para verificar tem tensão ou FOS na etapa avaliada."),
        substituicao=("sem dado: " + ", ".join(falta)) if falta else "")


def assumidas(inventario: list[s.LinhaDoInventario]) -> list[str]:
    """As colunas e coordenadas cuja unidade não estava no arquivo."""
    saida = []
    for linha in inventario:
        for g, u in zip(linha.grandezas, linha.unidades, strict=False):
            if u.endswith("(assumida)"):
                saida.append(f"{ROTULOS.get(g, g)} em {u.removesuffix(' (assumida)')} ({linha.arquivo})")
        if linha.coordenadas.endswith("(assumida)"):
            saida.append(f"coordenadas em mm ({linha.arquivo})")
    return saida
