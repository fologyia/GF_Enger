"""As forças nocionais como casos do plano de cargas (NBR 8800:2008, 4.9.7.1.1; na edição de 2025, 4.10.7).

A estrutura sai da montagem fora de prumo. A norma troca o desaprumo por uma força horizontal em cada nível, 0,3 % da
carga vertical de cálculo que chega a ele, nas duas direções e nos dois sentidos: quatro casos, FN0, FN90, FN180 e FN270.

* A força entra no modelo como a do vento simplificado: ao longo das vigas do nível alinhadas com ela, cada carga na
  linha de vigas mais perto. O estudo do SolidWorks usa as mesmas colunas. Num nível sem viga alinhada, entra de lado
  nas vigas que ele tem.
* No plano o valor é o característico: a ação é variável truncada (γ = 1,20 e ψ = 1) e ``1,20·F`` é 0,3 % da carga de
  cálculo, em toda combinação.
* É o carregamento lateral mínimo: fica no grupo do vento, e nunca se soma a ele.
"""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from app.calculo.estabilidade import andares as an
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import plano_de_cargas as pc
from core import vento_por_barras as vpb
from core import vento_por_nivel as vpn

ORIGEM = "Forças nocionais (NBR 8800, 4.9.7.1.1)"
CATEGORIA = "Ação variável truncada (limitada fisicamente)"
GAMA = comb.categoria_nbr(CATEGORIA).gamma
CASOS = (("FN0", "Força nocional a 0° (+X)", "X", 1.0), ("FN90", "Força nocional a 90° (+Y)", "Y", 1.0),
         ("FN180", "Força nocional a 180° (−X)", "X", -1.0), ("FN270", "Força nocional a 270° (−Y)", "Y", -1.0))
CODIGOS = tuple(c[0] for c in CASOS)


def _n(valor: float, casas: int = 2) -> str:
    return f"{valor:.{casas}f}".replace(".", ",")


def e_nocional(acao: pc.Acao) -> bool:
    return bool(acao.origem == ORIGEM)


def sem_nocionais(plano: pc.PlanoDeCargas) -> pc.PlanoDeCargas:
    for acao in plano.acoes:
        if e_nocional(acao):
            plano = pc.sem_acao(plano, acao.codigo)
    return plano


def _nas_linhas(posicao: float, linhas: Sequence[vpn.LinhaDeVigas]) -> list[tuple[int, float]]:
    """A força em ``posicao`` entre as duas linhas de vigas vizinhas; fora delas, toda na da ponta."""
    onde = [ln.coordenada_m for ln in linhas]
    if len(onde) == 1 or posicao <= onde[0]:
        return [(0, 1.0)]
    if posicao >= onde[-1]:
        return [(len(onde) - 1, 1.0)]
    return list(vpn._alavanca(posicao, onde))


def com_nocionais(plano: pc.PlanoDeCargas, g: ld.GeometriaDoModelo, eixo: str) -> tuple[pc.PlanoDeCargas, list[str]]:
    """O plano com FN0 a FN270 calculadas de novo pelas cargas verticais que ele tem agora."""
    plano = sem_nocionais(plano)
    estrutura, niveis = an.estrutura_do_modelo(g, eixo)
    base = an.pe_da_estrutura(estrutura)
    cargas, avisos = an.cargas_do_plano(plano, g, None, estrutura, niveis[-1])
    no_nivel = an.por_nivel(cargas, niveis, base)
    if not any(np.abs(v).max() > 1e-9 for v in no_nivel.values()):
        raise ValueError("Forças nocionais: o plano ainda não tem carga vertical (peso próprio, sobrecarga).")
    combinacoes = pc.combinacoes(plano, [comb.ELU_NORMAL])
    # A combinação que mais carrega cada nível.
    totais = np.array([sum((c.fatores.get(a, 0.0) * v for a, v in no_nivel.items()), np.zeros(len(niveis)))
                       for c in combinacoes])
    barras = [vpb.BarraAoVento(p.nome, *((p.a[0] / 1e3, p.a[1] / 1e3, p.a[2] / 1e3),
                                         (p.b[0] / 1e3, p.b[1] / 1e3, p.b[2] / 1e3)), 0.1, 0.1)
              for p in estrutura.pecas]
    dos_niveis = [vpn.Nivel(i + 1, (n.z - base) / 1e3, n.z / 1e3, n.vigas_mm / 1e3) for i, n in enumerate(niveis)]
    linhas = vpn.linhas_de_vigas(barras, dos_niveis)
    por_direcao: dict[str, list[tuple[vpn.LinhaDeVigas, vpn.Nivel, float, float]]] = {"X": [], "Y": []}
    sem_vigas: list[str] = []
    for k, nivel in enumerate(dos_niveis):
        fatores = combinacoes[int(np.argmax(totais[:, k]))].fatores
        n_sd = float(totais[:, k].max())
        for direcao, atravessada in (("X", 1), ("Y", 0)):
            alinhadas = [ln for ln in linhas if ln.nivel == k and ln.eixo == direcao]
            if not alinhadas:
                alinhadas = [ln for ln in linhas if ln.nivel == k]
                atravessada = 1 - atravessada
            if not alinhadas:
                sem_vigas.append(f"nível {nivel.numero} em {direcao}")
                continue
            partes = np.zeros(len(alinhadas))
            for c in cargas:
                fracao = float(an.por_nivel([c], niveis, base).get(c.acao, np.zeros(len(niveis)))[k])
                if fracao:
                    for i, f in _nas_linhas(c.ponto[atravessada] / 1e3, alinhadas):
                        partes[i] += fatores.get(c.acao, 0.0) * fracao * f
            if partes.sum() <= 0:
                continue
            f_k = an.FATOR_NOCIONAL * n_sd / GAMA
            por_direcao[direcao] += [(ln, nivel, n_sd, f_k * float(p / partes.sum()))
                                     for ln, p in zip(alinhadas, partes, strict=True) if p > 0]
    if sem_vigas:
        avisos.append(f"Força nocional sem viga para recebê-la: {ld._lista(sem_vigas)}. Ficou de fora do plano: aplique "
                      "0,3 % da carga do nível nos pilares.")
    for codigo, nome, direcao, sinal in CASOS:
        linhas_do_plano = []
        for ln, nivel, n_sd, forca in por_direcao[direcao]:
            q = sinal * forca / ln.comprimento_m
            observacao = (f"Força nocional: nível {nivel.numero} (cota {_n(nivel.cota_m)} m), 0,3 % de {_n(n_sd, 1)} kN "
                          f"de carga vertical de cálculo ÷ {_n(GAMA)}; {_n(forca, 3)} kN nesta linha de vigas")
            linhas_do_plano += [pc.CargaDoModelo(b.nome, round(q, 5), "kN/m", ("+" if sinal > 0 else "−") + direcao,
                                                 observacao, comprimento_m=round(b.comprimento_m, 4)) for b in ln.barras]
        if not linhas_do_plano:
            continue
        total = sum(f for *_, f in por_direcao[direcao])
        plano = pc.com_acao(plano, pc.nova_acao(
            codigo, nome=nome, categoria=CATEGORIA, grupo=pc.GRUPO_VENTO, origem=ORIGEM,
            descricao="Imperfeição geométrica (desaprumo): 0,3 % da carga vertical de cálculo de cada nível.",
            resumo=f"{_n(total)} kN no total, nas vigas de cada nível na direção da força. Nunca se soma ao vento.",
            cargas=linhas_do_plano))
    return plano, avisos
