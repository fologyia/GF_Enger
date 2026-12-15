"""Grupo de parafusos: geometria, transporte dos esforços ao centroide e distribuição elástica.

Plano XY da ligação, Z normal. Parafusos idênticos e membros suficientemente rígidos
(Shigley, §8-12, equações 8-53 e 8-54, e a tração excêntrica idealizada de §8-11).
As demandas têm o mesmo sentido das ações aplicadas; as reações têm o sinal oposto.
"""

from dataclasses import dataclass
from math import cos, hypot, radians, sin

from app.schemas.juntas import Padrao


@dataclass(frozen=True)
class Parafuso:
    id: str
    x: float
    y: float


@dataclass(frozen=True)
class PropriedadesDoGrupo:
    n: int
    xc: float
    yc: float
    J: float
    Ix: float  # Σ y² (eixo x que passa pelo centroide)
    Iy: float  # Σ x²
    Ixy: float  # Σ x·y
    centrados: tuple[Parafuso, ...]  # coordenadas em relação ao centroide


def gerar(padrao: Padrao) -> list[Parafuso]:
    """Posições de cada parafuso, com IDs estáveis (P1, P2, ...), pelo padrão escolhido."""
    cx, cy = padrao.centro_x_mm, padrao.centro_y_mm
    posicoes: list[tuple[float, float]]
    if padrao.tipo == "retangular":
        posicoes = [
            (cx + (i - (padrao.nx - 1) / 2) * padrao.sx_mm, cy + (j - (padrao.ny - 1) / 2) * padrao.sy_mm)
            for j in range(padrao.ny) for i in range(padrao.nx)
        ]
    elif padrao.tipo == "circular":
        posicoes = [
            (cx + padrao.raio_mm * cos(radians(padrao.angulo_inicial_deg + 360 * k / padrao.n)),
             cy + padrao.raio_mm * sin(radians(padrao.angulo_inicial_deg + 360 * k / padrao.n)))
            for k in range(padrao.n)
        ]
    elif padrao.tipo == "linha":
        a = radians(padrao.angulo_da_linha_deg)
        posicoes = [
            (cx + (k - (padrao.n - 1) / 2) * padrao.passo_mm * cos(a),
             cy + (k - (padrao.n - 1) / 2) * padrao.passo_mm * sin(a))
            for k in range(padrao.n)
        ]
    else:
        if not padrao.parafusos:
            raise ValueError("Grupo livre sem parafusos: informe as coordenadas.")
        ids = [p.id for p in padrao.parafusos]
        if len(set(ids)) != len(ids):
            raise ValueError("Os IDs dos parafusos precisam ser únicos.")
        return [Parafuso(p.id, p.x_mm, p.y_mm) for p in padrao.parafusos]
    return [Parafuso(f"P{k + 1}", x, y) for k, (x, y) in enumerate(posicoes)]


def propriedades(parafusos: list[Parafuso]) -> PropriedadesDoGrupo:
    n = len(parafusos)
    if n == 0:
        raise ValueError("A junta precisa de ao menos um parafuso.")
    xc = sum(p.x for p in parafusos) / n
    yc = sum(p.y for p in parafusos) / n
    centrados = tuple(Parafuso(p.id, p.x - xc, p.y - yc) for p in parafusos)
    return PropriedadesDoGrupo(
        n=n, xc=xc, yc=yc, J=sum(p.x**2 + p.y**2 for p in centrados),
        Ix=sum(p.y**2 for p in centrados), Iy=sum(p.x**2 for p in centrados),
        Ixy=sum(p.x * p.y for p in centrados), centrados=centrados,
    )


def transportar_ao_centroide(
    F: tuple[float, float, float], M: tuple[float, float, float], ponto: tuple[float, float, float],
    centroide: tuple[float, float, float],
) -> tuple[float, float, float]:
    """Mc = Mref + (rref − rc) × F: o momento em torno do centroide do grupo."""
    rx, ry, rz = (ponto[0] - centroide[0], ponto[1] - centroide[1], ponto[2] - centroide[2])
    fx, fy, fz = F
    return (
        M[0] + ry * fz - rz * fy,
        M[1] + rz * fx - rx * fz,
        M[2] + rx * fy - ry * fx,
    )


def cisalhamento_no_plano(
    g: PropriedadesDoGrupo, Fx: float, Fy: float, Mz: float,
) -> list[tuple[float, float, float, float]]:
    """(Vx_dir, Vy_dir, Vx_sec, Vy_sec) de cada parafuso: Vxi = Fx/n − Mz·yi/J; Vyi = Fy/n + Mz·xi/J."""
    if abs(Mz) > 0 and g.J <= 1e-12:
        raise ValueError("Grupo singular: com um só parafuso (ou todos no mesmo ponto) não há resistência ao momento Mz.")
    saida = []
    for p in g.centrados:
        sx = -Mz * p.y / g.J if g.J > 1e-12 else 0.0
        sy = Mz * p.x / g.J if g.J > 1e-12 else 0.0
        saida.append((Fx / g.n, Fy / g.n, sx, sy))
    return saida


def tracao_excentrica(g: PropriedadesDoGrupo, Fz: float, Mx: float, My: float) -> list[float]:
    """Pi = Fz/n + Mx·yi/Σy² − My·xi/Σx² para eixos principais; com Σxy ≠ 0 resolve o plano geral.

    Distribuição axial idealizada (fixadores idênticos, compatibilidade linear, membros rígidos): não é
    a força total no parafuso pré-carregado. Valores negativos ficam (compressão), sem truncar.
    """
    if (abs(Mx) > 0 or abs(My) > 0):
        det = g.Ix * g.Iy - g.Ixy**2
        escala = max(g.Ix, g.Iy, 1e-12) ** 2
        if det <= 1e-9 * escala:
            raise ValueError(
                "Grupo singular para momentos fora do plano: os parafusos não resistem a Mx/My "
                "(alinhados, concentrados ou em número insuficiente)."
            )
        c = (Mx * g.Iy + My * g.Ixy) / det
        b = (-My * g.Ix - Mx * g.Ixy) / det
        return [Fz / g.n + b * p.x + c * p.y for p in g.centrados]
    return [Fz / g.n for _ in g.centrados]


def equilibrio_no_plano(
    g: PropriedadesDoGrupo, forcas: list[tuple[float, float, float, float]], Fx: float, Fy: float, Mz: float,
) -> tuple[float, float, float]:
    """Resíduos de ΣVx = Fx, ΣVy = Fy e Σ(x·Vy − y·Vx) = Mz."""
    vx = [a + c for a, _, c, _ in forcas]
    vy = [b + d for _, b, _, d in forcas]
    mz = sum(p.x * y - p.y * x for p, x, y in zip(g.centrados, vx, vy, strict=True))
    return sum(vx) - Fx, sum(vy) - Fy, mz - Mz


def equilibrio_axial(
    g: PropriedadesDoGrupo, P: list[float], Fz: float, Mx: float, My: float,
) -> tuple[float, float, float]:
    """Resíduos de ΣP = Fz, Σ y·P = Mx e −Σ x·P = My."""
    return (
        sum(P) - Fz,
        sum(p.y * v for p, v in zip(g.centrados, P, strict=True)) - Mx,
        -sum(p.x * v for p, v in zip(g.centrados, P, strict=True)) - My,
    )


def distancia(a: Parafuso, b: Parafuso) -> float:
    return hypot(a.x - b.x, a.y - b.y)
