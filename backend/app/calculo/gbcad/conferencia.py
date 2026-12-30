"""Conferência da resposta do CalculiX por uma conta independente dele.

Do deslocamento de cada nó, este arquivo refaz as forças internas e as tensões com o mesmo elemento de 10 nós. Se K·u não devolve
a carga, a resposta está errada, por mais que o programa diga que terminou. Não é zelo: em 30/12/2026, com 4 e 7 núcleos, o
CalculiX 2.24 para Windows errou calado em 16 de cerca de 420 rodadas da mesma viga (de 1 % a 11 %, conforme o lote). Com um
núcleo, nenhuma em 129 (``experimentos/gbcad/prova3/RELATORIO.md``).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from app.calculo.gbcad.calculix import Resposta
from app.calculo.gbcad.malha import _GAUSS, Malha, Parou, Travas, Vetor, _tetraedro
from app.schemas.gbcad import MaterialDaPeca

_LOTE = 20_000
#: O arquivo do CalculiX traz seis algarismos: é este o erro relativo de cada deslocamento lido.
_ARREDONDAMENTO = 5e-6

#: Aceito na energia (trabalho da carga contra energia de deformação), nas forças de cada nó e nas tensões, em %.
ENERGIA_PCT, FORCAS_PCT, TENSOES_PCT = 0.1, 0.5, 1.0


@dataclass(slots=True)
class Conferida:
    energia_pct: float
    forcas_pct: float
    tensoes_pct: float


def _extrapolar() -> Vetor:
    """Leva a tensão dos 4 pontos de Gauss aos 10 nós: linear nos cantos e, no meio da aresta, a média dos cantos dela."""
    lineares = np.column_stack([1 - _GAUSS.sum(axis=1), _GAUSS])
    nos = np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [0.5, 0.5, 0, 0], [0, 0.5, 0.5, 0], [0.5, 0, 0.5, 0],
                    [0.5, 0, 0, 0.5], [0, 0.5, 0, 0.5], [0, 0, 0.5, 0.5]])
    return np.asarray(nos @ np.linalg.inv(lineares), dtype=np.float64)


def refazer(m: Malha, u: Vetor, material: MaterialDaPeca) -> tuple[Vetor, Vetor]:
    """Forças internas (N) e tensões médias (MPa: xx, yy, zz, xy, yz, zx) em cada nó, a partir do deslocamento."""
    mu = material.E_MPa / (2 * (1 + material.nu))
    lam = material.E_MPa * material.nu / ((1 + material.nu) * (1 - 2 * material.nu))
    f, soma, vezes = np.zeros_like(m.nos), np.zeros((len(m.nos), 6)), np.zeros(len(m.nos))
    derivadas, para_os_nos = [_tetraedro(p)[1] for p in _GAUSS], _extrapolar()
    for inicio in range(0, len(m.tets), _LOTE):
        t = m.tets[inicio:inicio + _LOTE]
        x, ue = m.nos[t], u[t]
        fe, no_gauss = np.zeros_like(x), np.empty((len(t), 4, 6))
        for k, dn in enumerate(derivadas):
            j = np.einsum("ik,eij->ekj", dn, x)
            g = np.einsum("ekj,ij->eik", np.linalg.inv(j), dn)
            h = np.einsum("eik,eij->ejk", g, ue)
            e = (h + h.transpose(0, 2, 1)) / 2
            s = 2 * mu * e + lam * np.trace(e, axis1=1, axis2=2)[:, None, None] * np.eye(3)
            fe += np.einsum("eik,ejk->eij", g, s) * (np.linalg.det(j) / 24)[:, None, None]
            no_gauss[:, k] = np.column_stack([s[:, 0, 0], s[:, 1, 1], s[:, 2, 2], s[:, 0, 1], s[:, 1, 2], s[:, 0, 2]])
        nos = np.einsum("ng,egc->enc", para_os_nos, no_gauss)
        for i in range(10):
            np.add.at(f, t[:, i], fe[:, i])
            np.add.at(soma, t[:, i], nos[:, i])
            np.add.at(vezes, t[:, i], 1)
    return f, soma / vezes[:, None]


def conferir(m: Malha, r: Resposta, material: MaterialDaPeca, presas: Travas, forcas: Vetor) -> Conferida:
    """Recusa a resposta que não fecha com a carga, com os apoios ou com as tensões dela mesma."""
    internas, tensoes = refazer(m, r.u, material)
    maior_u = float(np.abs(r.u).max())
    solto = max((float(np.abs(v @ r.u[no]).max()) for no, v in presas.items()), default=0.0)
    if maior_u == 0 or solto > 1e-4 * maior_u:
        raise Parou("respostaErrada", conta="apoios", pct=100 * solto / maior_u if maior_u else 100.0)

    trabalho, energia = float((forcas * r.u).sum()), float((internas * r.u).sum())
    energia_pct = 100 * abs(energia / trabalho - 1) if trabalho else 100.0

    externas = forcas.copy()
    externas[r.presos] += r.reacao
    escala = float(np.linalg.norm(externas))
    # Peça esbelta: seis algarismos de deslocamento já dão uma força que não é erro. O tamanho dela é medido, não suposto.
    ruido = np.random.default_rng(0).uniform(-1, 1, r.u.shape) * _ARREDONDAMENTO * np.abs(r.u)
    do_ruido = float(np.linalg.norm(refazer(m, ruido, material)[0]))
    forcas_pct = 100 * max(float(np.linalg.norm(internas - externas)) - 3 * do_ruido, 0.0) / escala
    tensoes_pct = 100 * float(np.abs(tensoes - r.s).max()) / float(np.abs(r.s).max())

    for conta, pct, limite in (("energia", energia_pct, ENERGIA_PCT), ("forcas", forcas_pct, FORCAS_PCT), ("tensoes", tensoes_pct, TENSOES_PCT)):
        if not pct <= limite:
            raise Parou("respostaErrada", conta=conta, pct=pct)
    return Conferida(energia_pct, forcas_pct, tensoes_pct)
