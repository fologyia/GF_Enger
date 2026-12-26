"""Frequências naturais da estrutura inteira, pelo pórtico espacial do esqueleto.

* **Rigidez**: a das barras, com as ligações e as bases de :mod:`.esqueleto`.
* **Massa**: a das barras ao longo delas e, em cada ponto, a parcela escolhida das cargas verticais do plano (o
  equipamento e o que está sempre lá inteiros; da sobrecarga, só o que costuma estar).
* Cada barra é partida em quatro, para o piso poder vibrar entre os apoios.

A frequência do equipamento é comparada com cada modo pelas faixas do critério Anglo, 5.7. Sem o critério, vale a mesma
leitura: perto da ressonância o deslocamento cresce muitas vezes.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

import numpy as np

from app.calculo import barras3d as b3
from app.calculo.estabilidade import andares as an
from app.calculo.estabilidade import esqueleto as eq
from core import criterio_anglo as ca
from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import plano_de_cargas as pc

DIVISOES = 4
#: Massa que se move numa direção, da total: a partir daqui o modo é da estrutura, não de uma peça.
GLOBAL = 0.10
LATERAL_X, LATERAL_Y, VERTICAL, TORCAO, LOCAL = "lateral em X", "lateral em Y", "vertical", "torção", "local"


@dataclass(frozen=True)
class Modo:
    numero: int
    frequencia_hz: float
    tipo: str
    participacao: tuple[float, float, float]
    onde: str  # a barra que mais se move
    #: Barra → os pontos dela na posição de repouso (m) e quanto cada um anda (o maior do modo é 1).
    forma: Mapping[str, tuple[tuple[tuple[float, float, float], ...], tuple[tuple[float, float, float], ...]]]


@dataclass(frozen=True)
class Avaliacao:
    equipamento: str
    rotacao_rpm: float
    modo: int
    frequencia_hz: float
    razao: float  # Ne/Nm
    faixa: str
    atende: bool
    amplificacao: float


@dataclass(frozen=True)
class Vibracao:
    modos: tuple[Modo, ...]
    massa_kg: float
    massas: Mapping[str, float]  # ação → kg
    avaliacoes: tuple[Avaliacao, ...]
    avisos: tuple[str, ...]


def fracoes_usuais(plano: pc.PlanoDeCargas) -> dict[str, float]:
    """Quanto de cada ação vira massa: a permanente e o conteúdo do equipamento inteiros; da variável, o ψ₂."""
    saida = {}
    for a in plano.acoes:
        if a.categoria == pc.CATEGORIA_TEMPERATURA or a.grupo == pc.GRUPO_VENTO:
            continue
        categoria = comb.categoria_nbr(a.categoria)
        saida[a.codigo] = 1.0 if categoria.tipo == comb.TIPO_PERMANENTE or a.codigo == "EO" else categoria.psi2
    return saida


def _tipo(modo: b3.Modo, nos: np.ndarray) -> str:
    x, y, z = modo.participacao
    if max(x, y, z) >= GLOBAL:
        return (LATERAL_X, LATERAL_Y, VERTICAL)[int(np.argmax(modo.participacao))]
    # Torção: em planta, os nós giram em volta do centro.
    planta = nos[:, :2] - nos[:, :2].mean(axis=0)
    u = modo.forma[:, :2]
    giro = float(np.sum(planta[:, 0] * u[:, 1] - planta[:, 1] * u[:, 0]))
    escala = float(np.sqrt(np.sum(planta**2) * np.sum(modo.forma[:, :3] ** 2)))
    return TORCAO if escala and abs(giro) / escala > 0.5 else LOCAL


def frequencias(g: ld.GeometriaDoModelo, plano: pc.PlanoDeCargas, eixo: str,
                dados: em.EsforcosDoModelo | None = None, *, base_engastada: bool = True,
                vigas_articuladas: bool = False, fracoes: Mapping[str, float] | None = None, quantos: int = 6,
                equipamentos: Sequence[tuple[str, float]] = ()) -> Vibracao:
    estrutura, niveis = an.estrutura_do_modelo(g, eixo, dados, base_engastada=base_engastada,
                                               vigas_articuladas=vigas_articuladas, divisoes=DIVISOES)
    fracoes = {**fracoes_usuais(plano), **(fracoes or {})}
    # O peso próprio das barras vai pela massa delas; aqui fica o das chapas e o das cargas.
    cargas, avisos = an.cargas_do_plano(plano, g, dados, estrutura, niveis[-1])
    forcas = an.Forcas(estrutura, b3.Sistema(estrutura.modelo))
    no_no = np.zeros(6 * len(estrutura.modelo.nos))
    massas: dict[str, float] = {}
    for c in cargas:
        kg = -c.forca[2] / an.GRAVIDADE * fracoes.get(c.acao, 0.0)
        if kg <= 0:
            continue
        massas[c.acao] = massas.get(c.acao, 0.0) + kg
        if c.acao != "PP" or not c.peca:
            forcas.por(no_no, c, (0.0, 0.0, kg))
    das_barras = fracoes.get("PP", 1.0) * plano.fator_peso_proprio if plano.acao("PP") else 0.0
    massa = {k: float(m) for k, m in enumerate(no_no[2::6]) if m > 1e-9}
    if not massa and not das_barras:
        raise eq.SemEsqueleto("Sem massa não há vibração: inclua o peso próprio (PP) no plano de cargas.")
    modelo = b3.Modelo(estrutura.modelo.nos,
                       tuple(replace(b, massa_por_mm=b.massa_por_mm * das_barras) for b in estrutura.modelo.barras),
                       estrutura.modelo.apoios, massa, estrutura.modelo.contatos)
    sistema = b3.Sistema(modelo)
    nos = np.asarray(modelo.nos)
    modos = []
    for i, m in enumerate(sistema.modos(quantos), start=1):
        forma, onde = _forma(estrutura, m, nos)
        modos.append(Modo(i, m.frequencia_hz, _tipo(m, nos), m.participacao, onde, forma))
    avaliacoes = []
    for nome, rpm in equipamentos:
        for modo in modos:
            r = ca.avaliar_frequencia(modo.frequencia_hz, rpm / 60, rpm)
            avaliacoes.append(Avaliacao(nome, rpm, modo.numero, modo.frequencia_hz, r.razao, r.faixa, r.atende,
                                        r.coeficiente_dinamico))
    return Vibracao(tuple(modos), sum(massas.values()), massas, tuple(avaliacoes), (*estrutura.avisos, *avisos))


def _forma(estrutura: eq.Estrutura, modo: b3.Modo, nos: np.ndarray) -> tuple[dict[str, Any], str]:
    """Os pontos de cada barra e quanto andam: o do nó mais o giro dele no braço até o eixo da barra."""
    forma = {}
    maior, onde = 0.0, ""
    for p in estrutura.pecas:
        pontos, andam = [], []
        for s, no in estrutura.estacoes[p.nome]:
            ponto = np.asarray(p.ponto(s))
            u = modo.forma[no, :3] + np.cross(modo.forma[no, 3:], ponto - nos[no])
            pontos.append(tuple(round(float(v) / 1000, 4) for v in ponto))
            andam.append(tuple(round(float(v), 4) for v in u))
            if (quanto := float(np.linalg.norm(u))) > maior + 1e-6:
                maior, onde = quanto, p.nome
        forma[p.nome] = (tuple(pontos), tuple(andam))
    return forma, onde
