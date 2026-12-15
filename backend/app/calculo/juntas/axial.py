"""Tração e separação da junta pré-carregada (Shigley, §8-7 e §8-9, equações 8-24, 8-25, 8-28 e 8-29).

``P`` é a carga externa axial de abertura de **um** fixador. Modelo elástico, unilateral por etapas:

    P ≤ Psep = Fi/(1 − C):  Fb = Fi + C·P ;  Fclamp = Fi − (1 − C)·P
    P > Psep:                Fb = P ;         Fclamp = 0

Compressão externa (P < 0) usa a mesma partição linear, sinalizada como tal. Perda parcial de contato e
flexão exigem tratamento próprio (solver unilateral, P2) e não passam por aqui.
"""

from dataclasses import dataclass
from math import inf


@dataclass(frozen=True)
class EstadoAxial:
    Fb: float
    Fclamp: float
    estado: str  # "fechada", "separada" ou "compressao"


def separacao(Fi: float, C: float) -> float:
    """Psep = Fi/(1 − C)."""
    if not 0 <= C < 1:
        raise ValueError("A constante da junta C precisa estar em [0, 1).")
    return Fi / (1 - C)


def estado(Fi: float, C: float, P: float) -> EstadoAxial:
    psep = separacao(Fi, C)
    if P < 0:
        return EstadoAxial(Fi + C * P, Fi - (1 - C) * P, "compressao")
    if P <= psep:
        return EstadoAxial(Fi + C * P, Fi - (1 - C) * P, "fechada")
    return EstadoAxial(P, 0.0, "separada")


def carga_para_forca_no_parafuso(F_alvo: float, Fi: float, C: float) -> float:
    """A carga externa P que leva a força do parafuso a ``F_alvo``, resolvendo o regime (fechado ou aberto).

    Se o alvo já está abaixo da pré-carga, não há carga externa positiva que o atinja: devolve 0.
    """
    if F_alvo <= Fi:
        return 0.0
    psep = separacao(Fi, C)
    if C > 0 and F_alvo <= psep:
        return (F_alvo - Fi) / C
    return F_alvo


def fator_de_separacao(Fi: float, C: float, P: float) -> float:
    """nsep = Psep/P (multiplicador de carga externa). ``inf`` sem demanda externa."""
    if P <= 0:
        return inf
    return separacao(Fi, C) / P


def fator_de_prova_fechada(Sp: float, At: float, Fi: float, C: float, P: float) -> float:
    """np,closed = (Sp·At − Fi)/(C·P) (multiplicador de carga externa, regime fechado)."""
    if P <= 0 or C <= 0:
        return inf
    return (Sp * At - Fi) / (C * P)


def fator_de_prova_com_regime(Sp: float, At: float, Fi: float, C: float, P: float) -> float:
    """Multiplicador de P até Fb = Sp·At, mudando de regime quando preciso (≥ ``np,closed`` se Psep < Fp)."""
    if P <= 0:
        return inf
    alvo = carga_para_forca_no_parafuso(Sp * At, Fi, C)
    return alvo / P if alvo > 0 else 0.0


def fator_de_prova_total(Sp: float, At: float, Fb: float) -> float:
    """nproof,total = Sp·At/Fb (razão entre a resistência e a força total, não multiplicador de P)."""
    return inf if Fb <= 0 else Sp * At / Fb


def curvas(
    Fi: float, C: float, Fp: float, P_operacional: float | None, Fy: float | None = None, Fu: float | None = None,
    pontos: int = 120,
) -> tuple[list[float], list[float], list[float]]:
    """Fb(P) e Fclamp(P) de 0 até um pouco além da prova ou da separação, incluindo os pontos notáveis."""
    psep = separacao(Fi, C)
    limites = [psep, carga_para_forca_no_parafuso(Fp, Fi, C), P_operacional or 0.0]
    if Fy:
        limites.append(carga_para_forca_no_parafuso(Fy, Fi, C))
    fim = 1.15 * max(max(limites), Fi, 1.0)
    base = {fim * k / pontos for k in range(pontos + 1)} | {x for x in limites if x > 0}
    P = sorted(base)
    estados = [estado(Fi, C, p) for p in P]
    return P, [e.Fb for e in estados], [e.Fclamp for e in estados]
