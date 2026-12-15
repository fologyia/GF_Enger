"""Fadiga axial de juntas pré-carregadas (Shigley, §8-11, equações 8-34 a 8-48).

σmin = Fb(Pmin)/At e σmax = Fb(Pmax)/At, com mudança de regime (junta aberta) quando ``P > Psep``.
Sem curva S-N e histórico adequados não se estima vida em ciclos nem dano acumulado: só o fator de
segurança contra o critério escolhido. As resistências Se das tabelas 8-16 e 8-17 já são totalmente
corrigidas; quem usa não deve corrigir Se de novo.
"""

from dataclasses import dataclass
from math import inf, sqrt

from app.calculo.juntas import axial


@dataclass(frozen=True)
class DadosDeFadiga:
    Fi: float
    C: float
    At: float
    Sut: float
    Sy: float
    Sp: float
    Se: float
    P_min: float
    P_max: float
    criterio: str = "goodman"
    asme_resistencia: str = "Sy"


@dataclass(frozen=True)
class ResultadoDeFadiga:
    sigma_i: float
    sigma_min: float
    sigma_max: float
    sigma_a: float
    sigma_m: float
    fs_carga: float | None  # só a carga externa escala; Fi fixa
    fs_proporcional: float | None  # σa e σm crescem juntos
    fs_prova: float | None
    fs_separacao: float | None
    indice: float
    curva_criterio: list[tuple[float, float]]
    reta_de_prova: list[tuple[float, float]]
    reta_de_carga: list[tuple[float, float]]
    interseccao: tuple[float, float] | None


def _indice(d: DadosDeFadiga, sa: float, sm: float) -> float:
    """Valor do critério (≥ 1 significa falha)."""
    if d.criterio == "goodman":
        return sa / d.Se + sm / d.Sut
    if d.criterio == "gerber":
        return sa / d.Se + (sm / d.Sut) ** 2
    base = d.Sy if d.asme_resistencia == "Sy" else d.Sp
    return (sa / d.Se) ** 2 + (sm / base) ** 2


def _tensoes(d: DadosDeFadiga, escala: float) -> tuple[float, float, float, float]:
    """(σmin, σmax, σa, σm) com a carga externa multiplicada por ``escala`` e Fi fixa."""
    fmin = axial.estado(d.Fi, d.C, d.P_min * escala).Fb
    fmax = axial.estado(d.Fi, d.C, d.P_max * escala).Fb
    smin, smax = fmin / d.At, fmax / d.At
    return smin, smax, (smax - smin) / 2, (smax + smin) / 2


def _fs_proporcional(d: DadosDeFadiga, sa: float, sm: float) -> float | None:
    if sa <= 0 and sm <= 0:
        return None
    if d.criterio == "goodman":
        i = _indice(d, sa, sm)
        return inf if i <= 0 else 1 / i
    if d.criterio == "gerber":
        a, b = sa / d.Se, (sm / d.Sut) ** 2
        if b <= 0:
            return inf if a <= 0 else 1 / a
        return (-a + sqrt(a * a + 4 * b)) / (2 * b)
    i = _indice(d, sa, sm)
    return inf if i <= 0 else 1 / sqrt(i)


def _fs_da_carga(d: DadosDeFadiga) -> float | None:
    """O primeiro multiplicador da carga externa em que a trajetória (Fi fixa) toca o critério."""
    def f(escala: float) -> float:
        _, _, sa, sm = _tensoes(d, escala)
        return _indice(d, sa, sm) - 1

    if d.P_max <= 0 or d.P_max == d.P_min:
        return None
    anterior, escala = 0.0, 0.01
    passos = 0
    while escala < 1e4:
        if f(escala) >= 0:
            baixo, alto = anterior, escala
            for _ in range(80):
                meio = (baixo + alto) / 2
                if f(meio) >= 0:
                    alto = meio
                else:
                    baixo = meio
            return alto
        anterior = escala
        escala *= 1.02
        passos += 1
    return None


def analisar(d: DadosDeFadiga) -> ResultadoDeFadiga:
    if min(d.At, d.Se, d.Sut, d.Sy, d.Sp) <= 0:
        raise ValueError("Fadiga: áreas e resistências precisam ser positivas.")
    smin, smax, sa, sm = _tensoes(d, 1.0)
    sigma_i = d.Fi / d.At
    fs_carga = _fs_da_carga(d)
    prova_p = axial.carga_para_forca_no_parafuso(d.Sp * d.At, d.Fi, d.C)
    fs_prova = prova_p / d.P_max if d.P_max > 0 else None
    fs_sep = axial.fator_de_separacao(d.Fi, d.C, d.P_max) if d.P_max > 0 else None

    limite_m = d.Sp if d.criterio == "asme" and d.asme_resistencia == "Sp" else (
        d.Sy if d.criterio == "asme" else d.Sut)
    curva = []
    for k in range(0, 101):
        m = limite_m * k / 100
        if d.criterio == "goodman":
            a = d.Se * (1 - m / d.Sut)
        elif d.criterio == "gerber":
            a = d.Se * (1 - (m / d.Sut) ** 2)
        else:
            a = d.Se * sqrt(max(0.0, 1 - (m / limite_m) ** 2))
        curva.append((m, max(a, 0.0)))
    reta_prova = [(d.Sp, 0.0), (0.0, d.Sp)]

    trajetoria = [(sigma_i, 0.0)]
    escala = 0.0
    fim = (fs_carga or 3.0) * 1.15
    for k in range(1, 121):
        escala = fim * k / 120
        _, _, a, m = _tensoes(d, escala)
        trajetoria.append((m, a))
    ponto = None
    if fs_carga:
        _, _, a, m = _tensoes(d, fs_carga)
        ponto = (m, a)
    return ResultadoDeFadiga(
        sigma_i=sigma_i, sigma_min=smin, sigma_max=smax, sigma_a=sa, sigma_m=sm,
        fs_carga=fs_carga, fs_proporcional=_fs_proporcional(d, sa, sm), fs_prova=fs_prova,
        fs_separacao=fs_sep, indice=_indice(d, sa, sm), curva_criterio=curva, reta_de_prova=reta_prova,
        reta_de_carga=trajetoria, interseccao=ponto,
    )
