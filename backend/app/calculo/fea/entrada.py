"""Encaixa os arquivos enviados no estudo: agrupa por modelo e estudo e liga o STL à rodada certa."""

from __future__ import annotations

import re

import numpy as np

from app.calculo.fea import leitura, malha
from app.calculo.fea.analise import Carregar
from app.calculo.fea.leitura import simples
from app.calculo.fea.verificacoes import num
from app.schemas import resultados_fea as s


def _chave(existentes: set[str], modelo: str, estudo: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", simples(f"{modelo} {estudo}")).strip("-")[:32] or "rodada"
    chave, i = base, 2
    while chave in existentes:
        chave, i = f"{base}-{i}", i + 1
    return chave


def _rodada_do_stl(rodadas: list[s.Rodada], nome: str, sha: str, carregar: Carregar) -> s.Rodada | None:
    """O STL é da rodada com o mesmo nome de modelo ou daquela em que os nós caem sobre ele."""
    tronco = simples(re.sub(r"\.stl$", "", nome, flags=re.IGNORECASE))
    livres = [r for r in rodadas if r.stl is None] or rodadas
    for r in livres:
        modelo = simples(r.modelo)
        if modelo and (tronco == modelo or tronco.startswith(modelo + " ") or modelo in re.split(r"[-_ ]+", tronco)):
            return r
    if len(rodadas) == 1:
        return rodadas[0]
    superficie = malha.ler_stl(carregar(sha)[1])
    for r in livres:
        for a in r.arquivos:
            lido = leitura.ler_uma_vez(a.sha256, *carregar(a.sha256))
            if lido.tabela is not None and lido.tabela.local == "no" and malha.encaixa(superficie, lido.tabela.xyz) >= 0.9:
                return r
    return None


#: Tipo de carga → unidade da tela e quanto dela cabe na unidade SI do arquivo.
_UNIDADE = {"torque": ("kN·m", 1e-3), "forca": ("kN", 1e-3), "forca normal": ("kN", 1e-3), "pressao": ("MPa", 1e-6)}
_NOME_DA_CARGA = {"torque": "torque", "forca": "força", "forca normal": "força normal", "pressao": "pressão", "gravidade": "gravidade"}


def _curto(valor: float, casas: int = 3) -> str:
    """Número sem zeros à direita: 23, 1,5."""
    texto = num(valor, casas)
    return texto.rstrip("0").rstrip(",") if "," in texto else texto


def carga_principal(cargas: list[s.CargaDoEstudo]) -> s.CargaDoEstudo | None:
    """A carga que dá a escala das etapas: torque, depois força, depois pressão."""
    ordem = {"torque": 0, "forca": 1, "forca normal": 1, "pressao": 2}
    uteis = [c for c in cargas if c.tipo in ordem and c.valor]
    return min(uteis, key=lambda c: (ordem[c.tipo], -abs(c.valor)), default=None)


def multiplicador(curva: list[tuple[float, float]], tempo: float) -> tuple[float, bool]:
    """Valor da curva no instante e se ela vem descendo até ele (alívio)."""
    if not curva:
        return 1.0, False
    x, y = [p[0] for p in curva], [p[1] for p in curva]
    valor = float(np.interp(tempo, x, y))
    antes = float(np.interp(tempo - 1e-3 * max(x[-1] - x[0], 1e-9), x, y))
    return valor, abs(valor) < abs(antes) - 1e-12


def _descrever_carga(c: s.CargaDoEstudo) -> str:
    unidade, fator = _UNIDADE.get(c.tipo, ("", 1.0))
    texto = f"{c.nome}: {_NOME_DA_CARGA[c.tipo]}" + (f" de {_curto(abs(c.valor) * fator)} {unidade}" if c.valor else "") + (f" em {c.pecas}" if c.pecas else "")
    if len(c.curva) == 2 and c.curva[0][1] == 0:
        texto += f", de 0 a {_curto(100 * c.curva[1][1], 1)} % em {_curto(c.curva[1][0] - c.curva[0][0])} s"
    elif len(c.curva) > 2:
        texto += ("; curva de tempo " + " → ".join(_curto(100 * y, 1) for _, y in c.curva) + " %, nos instantes "
                  + "; ".join(_curto(x) for x, _ in c.curva) + " s")
    return texto + "."


def _descrever_vinculo(v: s.VinculoDoEstudo) -> str:
    texto = f"{v.nome}: {v.tipo}" + (f" em {v.pecas}" if v.pecas else "")
    presas = [f"{d} = {_curto(x)} mm" for d, x in zip(v.direcoes, v.imposto_mm, strict=False) if x is not None]
    return texto + (" (" + "; ".join(presas) + ")" if presas else "") + "."


def _descrever_interacao(i: s.InteracaoDoEstudo) -> str:
    return f"{i.nome}: {i.tipo}" + (f", atrito {_curto(i.atrito)}" if i.atrito else "") + "."


def _malha(d: leitura.DadosDoEstudo) -> str:
    texto = f"{num(d.nos, 0)} nós" + (f" e {num(d.elementos, 0)} elementos" if d.elementos else "")
    if (q := d.qualidade) is not None:
        texto += f"; razão de aspecto até 3 em {num(q.ate_3_pct, 1)} % dos elementos e acima de 10 em {num(q.acima_de_10_pct, 2)} %, com pior valor de {num(q.pior_razao, 0)}"
    if (o := d.opcoes) is not None and o.grandes_deslocamentos is not None:
        texto += "; grandes deslocamentos " + ("ligados" if o.grandes_deslocamentos else "desligados")
        texto += "" if o.grandes_deformacoes is None else ", grandes deformações " + ("ligadas" if o.grandes_deformacoes else "desligadas")
    return texto + "."


def preencher(estudo: s.EstudoFea, rodada: s.Rodada, d: leitura.DadosDoEstudo) -> s.EstudoFea:
    """O que o arquivo de dados traz entra só onde está vazio: o que o usuário escreveu fica como está."""
    rodada.malha = rodada.malha.strip() and rodada.malha or (_malha(d)[:1200] if d.nos else "")
    rodada.tamanho_do_elemento_mm = rodada.tamanho_do_elemento_mm or d.tamanho_mm
    rodada.vinculos = rodada.vinculos.strip() and rodada.vinculos or " ".join(map(_descrever_vinculo, d.vinculos))[:1200]
    rodada.contato = rodada.contato.strip() and rodada.contato or " ".join(map(_descrever_interacao, d.interacoes))[:1200]
    if d.pecas and not rodada.pecas:
        rodada.pecas = [p.model_copy(deep=True) for p in d.pecas]
        if rodada.analise == "nao_linear" and not all(p.elastica for p in rodada.pecas):
            # Peça elástica no meio de elastoplásticas é a que só transmite a carga: aparece, mas não decide.
            for p in rodada.pecas:
                p.verificar = not p.elastica
    if (c := carga_principal(d.cargas)) is not None:
        unidade, fator = _UNIDADE[c.tipo]
        if rodada.carga_nominal is None and rodada.carga_de_verificacao is None and all(e.carga is None for e in rodada.etapas):
            rodada.unidade_da_carga = unidade
            rodada.carga_nominal = round(abs(c.valor) * fator, 9)
            rodada.carga_de_verificacao = round(abs(c.valor) * fator * max((abs(y) for _, y in c.curva), default=1.0), 9) or None
        if rodada.unidade_da_carga == unidade:
            for e in rodada.etapas:
                if e.carga is None and (e.tempo_s is not None or e.etapa is None):
                    k, descendo = multiplicador(c.curva, e.tempo_s if e.tempo_s is not None else (c.curva[-1][0] if c.curva else 1.0))
                    e.carga, e.fase = round(abs(c.valor) * fator * k, 9) + 0.0, "alivio" if descendo else "carga"
    rodada.descricao_da_carga = rodada.descricao_da_carga.strip() and rodada.descricao_da_carga or " ".join(map(_descrever_carga, d.cargas))[:600]
    if estudo.material == s.Material():
        # Sem peças nomeadas, o material do estudo é o da maior parte delas.
        if len(d.materiais) == 1:
            estudo = estudo.model_copy(update={"material": d.materiais[0]})
        elif rodada.pecas:
            verificadas = [p.material for p in rodada.pecas if p.verificar] or [p.material for p in rodada.pecas]
            estudo = estudo.model_copy(update={"material": max(verificadas, key=verificadas.count).model_copy()})
    if not estudo.identificacao.componente.strip() and rodada.modelo:
        estudo = estudo.model_copy(update={"identificacao": estudo.identificacao.model_copy(update={"componente": rodada.modelo[:200]})})
    return estudo


def _rodada_da_fadiga(rodadas: list[s.Rodada], m: s.ArquivoFea, principal: str) -> s.Rodada | None:
    """A rodada do estudo que a fadiga usa. O arquivo da macro diz qual é; no CSV da plotagem, vale a do mesmo modelo."""
    do_modelo = [r for r in rodadas if simples(r.modelo) == simples(m.modelo)]
    usados = [simples(x) for x in m.estudos_da_fadiga]
    if usados:
        return next((r for x in usados for r in do_modelo if simples(r.estudo) == x), None)
    return next((r for r in do_modelo if r.chave == principal), do_modelo[0] if do_modelo else None)


def juntar(estudo: s.EstudoFea, novos: list[s.ArquivoFea], carregar: Carregar) -> tuple[s.EstudoFea, list[str]]:
    """Estudo com os arquivos novos no lugar. O que o usuário já preencheu fica como está."""
    rodadas = [r.model_copy(deep=True) for r in estudo.rodadas]
    avisos: list[str] = []
    # A fadiga entra na rodada do estudo que ela usa: primeiro os outros arquivos do mesmo envio.
    for m in sorted(novos, key=lambda x: x.fadiga):
        if m.tipo == "stl":
            continue
        if m.fadiga:
            alvo = _rodada_da_fadiga(rodadas, m, estudo.principal)
            if alvo is None and not m.estudos_da_fadiga:
                avisos.append(f"{m.nome}: é de um estudo de fadiga. Envie antes os resultados do estudo estático ou não linear que ele usa.")
                continue
        else:
            alvo = next((r for r in rodadas if simples(r.modelo) == simples(m.modelo) and simples(r.estudo) == simples(m.estudo)), None)
        if alvo is None and m.fadiga:
            # A rodada fica à espera dos resultados do estudo, que podem vir no próximo lote.
            usado = m.estudos_da_fadiga[0]
            alvo = s.Rodada(chave=_chave({r.chave for r in rodadas}, m.modelo, usado), modelo=m.modelo, estudo=usado,
                            nome=" · ".join(x for x in (m.modelo, usado) if x))
            rodadas.append(alvo)
        elif alvo is None:
            alvo = s.Rodada(chave=_chave({r.chave for r in rodadas}, m.modelo, m.estudo), modelo=m.modelo, estudo=m.estudo,
                            nome=" · ".join(x for x in (m.modelo, m.estudo) if x), analise=m.analise or "nao_linear")
            rodadas.append(alvo)
        if any(a.sha256 == m.sha256 for a in alvo.arquivos):
            avisos.append(f"{m.nome} já estava no estudo.")
            continue
        if not m.fadiga and m.analise and not alvo.etapas and all(leitura.ler_uma_vez(a.sha256, *carregar(a.sha256)).meta.fadiga for a in alvo.arquivos):
            alvo.analise = m.analise  # é o primeiro arquivo do estudo: o tipo de análise vem dele
        alvo.arquivos.append(s.ArquivoDoEstudo(sha256=m.sha256, nome=m.nome))
        if m.tipo != "estudo" and not m.fadiga and not any(e.etapa == m.etapa for e in alvo.etapas):
            alvo.etapas.append(s.Etapa(etapa=m.etapa, tempo_s=m.tempo_s))
            alvo.etapas.sort(key=lambda e: -1 if e.etapa is None else e.etapa)
    # Os arquivos grandes chegam em lotes: a cada um, o que ainda está vazio é preenchido de novo.
    for r in rodadas:
        for arquivo in r.arquivos:
            lido = leitura.ler_uma_vez(arquivo.sha256, *carregar(arquivo.sha256))
            if lido.estudo is None or lido.meta.fadiga:
                continue
            estudo = preencher(estudo, r, lido.estudo)
            if len(lido.estudo.materiais) > 1 and not r.pecas and any(m.sha256 == arquivo.sha256 for m in novos):
                nomes = "; ".join(f"{m.nome} (fy = {num(m.fy_MPa, 0)} MPa)" if m.fy_MPa else m.nome for m in lido.estudo.materiais)
                avisos.append(f"{arquivo.nome}: o estudo tem mais de um material: {nomes}. Preencha o da peça que você vai verificar.")
    for m in novos:
        if m.tipo != "stl":
            continue
        dona = _rodada_do_stl(rodadas, m.nome, m.sha256, carregar) if rodadas else None
        if dona is None:
            avisos.append(f"{m.nome}: não achei de qual modelo é este STL. Envie antes os CSVs dele ou use o nome do modelo no arquivo.")
            continue
        dona.stl, dona.stl_nome = m.sha256, m.nome
    principal = estudo.principal if any(r.chave == estudo.principal for r in rodadas) else (rodadas[0].chave if rodadas else "")
    return estudo.model_copy(update={"rodadas": rodadas, "principal": principal}), avisos


def referencias(estudo: s.EstudoFea) -> dict[str, str]:
    """sha256 → nome de todo arquivo que o estudo usa."""
    usados = {a.sha256: a.nome for r in estudo.rodadas for a in r.arquivos}
    usados |= {r.stl: r.stl_nome or "modelo.stl" for r in estudo.rodadas if r.stl}
    return usados
