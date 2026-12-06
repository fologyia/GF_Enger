"""Referenciais e transporte de esforços (Adendo A, 10.2: ``M_O = M_P + r_OP × F``).

Tudo na base do Montador: mm, N e N·mm. Os referenciais são árvores (cada um tem um pai, até o
global); um vetor muda de referencial pela rotação, e um ponto pela rotação mais a origem.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping

from app.schemas import conjuntos as c

V = tuple[float, float, float]
GLOBAL = "global"


class ErroDeReferencial(ValueError):
    pass


def _soma(a: V, b: V) -> V:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _menos(a: V, b: V) -> V:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def vetorial(a: V, b: V) -> V:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _rodar(eixos: tuple[V, V, V], v: V) -> V:
    """Do referencial filho para o pai: as linhas de ``eixos`` são os eixos do filho no pai."""
    (xx, xy, xz), (yx, yy, yz), (zx, zy, zz) = eixos
    return (
        v[0] * xx + v[1] * yx + v[2] * zx,
        v[0] * xy + v[1] * yy + v[2] * zy,
        v[0] * xz + v[1] * yz + v[2] * zz,
    )


def ortonormais(eixos: tuple[V, V, V], tolerancia: float = 1e-9) -> bool:
    for i in range(3):
        for j in range(3):
            produto = sum(eixos[i][k] * eixos[j][k] for k in range(3))
            if abs(produto - (1.0 if i == j else 0.0)) > tolerancia:
                return False
    # Mão direita: z = x × y.
    return all(
        abs(a - b) <= tolerancia
        for a, b in zip(vetorial(eixos[0], eixos[1]), eixos[2], strict=True)
    )


def cadeia(referenciais: Mapping[str, c.Referencial], id_: str) -> list[c.Referencial]:
    """Do referencial até o global (sem ele). Acusa pai que não existe e ciclo."""
    saida: list[c.Referencial] = []
    vistos: set[str] = set()
    atual = id_
    while atual != GLOBAL:
        if atual in vistos:
            raise ErroDeReferencial(f"Os referenciais formam um ciclo em {atual!r}.")
        vistos.add(atual)
        ref = referenciais.get(atual)
        if ref is None:
            raise ErroDeReferencial(f"O referencial {atual!r} não existe.")
        saida.append(ref)
        atual = ref.pai or GLOBAL
    return saida


def vetor_no_global(referenciais: Mapping[str, c.Referencial], v: V, id_: str) -> V:
    for ref in cadeia(referenciais, id_):
        v = _rodar(ref.eixos, v)
    return v


def ponto_no_global(referenciais: Mapping[str, c.Referencial], p: V, id_: str) -> V:
    for ref in cadeia(referenciais, id_):
        p = _soma(_rodar(ref.eixos, p), ref.origem)
    return p


def transportar(momento_em_p: V, forca: V, p: V, o: V) -> V:
    """O momento em O de uma força aplicada em P: ``M_O = M_P + r_OP × F``, com ``r_OP = P − O``."""
    return _soma(momento_em_p, vetorial(_menos(p, o), forca))


def resultante(
    conjunto: c.Conjunto, parcelas: Iterable[tuple[c.Fonte, float]], o: V = (0.0, 0.0, 0.0)
) -> tuple[V, V]:
    """Força e momento resultantes em O (global) das fontes de força e momento, já com os fatores."""
    referenciais = {r.id: r for r in conjunto.referenciais}
    forca: V = (0.0, 0.0, 0.0)
    momento: V = (0.0, 0.0, 0.0)
    for fonte, fator in parcelas:
        bruto = fonte.vetor.na_base()
        v = vetor_no_global(
            referenciais,
            (bruto[0] * fator, bruto[1] * fator, bruto[2] * fator),
            fonte.vetor.referencial,
        )
        p = ponto_no_global(referenciais, fonte.ponto.coordenadas, fonte.ponto.referencial)
        if fonte.tipo == c.TipoDeFonte.forca:
            forca = _soma(forca, v)
            momento = transportar(momento, v, p, o)
        elif fonte.tipo == c.TipoDeFonte.momento:
            momento = _soma(momento, v)
        else:
            raise ValueError(
                f"A fonte {fonte.id} ({fonte.tipo}) ainda não entra na resultante (P2)."
            )
    return forca, momento


def rotacao_z(angulo_rad: float) -> tuple[V, V, V]:
    cos, sen = math.cos(angulo_rad), math.sin(angulo_rad)
    return ((cos, sen, 0.0), (-sen, cos, 0.0), (0.0, 0.0, 1.0))
