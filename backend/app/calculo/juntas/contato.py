"""Contato unilateral com momento fora do plano: placa rígida, parafusos elásticos e apoio que só comprime.

Modelo (Winkler unilateral): a placa se desloca como corpo rígido, δ(x, y) = δ0 + a·x + b·y (positivo =
afastando). O parafuso i tem Fb_i = Fi + kb·δ_i. O apoio tem pressão p = máx(0, p0 − kc·δ), com
p0 = n·Fi/A e kc = n·km/A (a rigidez dos membros, distribuída na área de contato). Equilíbrio:

    ΣFb − ∫p dA = N,    ΣFb·y − ∫p·y dA = Mx,    ΣFb·x − ∫p·x dA = −My

(mesma convenção de sinais de :func:`grupo.tracao_excentrica`). Resolvido por Newton amortecido, com a
malha do contato em células retangulares. Não modela chapa flexível (prying): os membros são rígidos.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

MALHA = 64


@dataclass
class ResultadoDoContato:
    convergiu: bool
    iteracoes: int
    delta_Fb_N: list[float]
    fracao_em_contato: float
    p_max_MPa: float
    p0_MPa: float
    residuo_N: float
    residuo_Nmm: float
    parafusos_na_zona_aberta: int
    motivo: str = ""


def resolver(
    xy: list[tuple[float, float]], kb: float, km: float, Fi: float, largura: float, altura: float,
    centro: tuple[float, float], N: float, Mx: float, My: float, malha: int = MALHA,
) -> ResultadoDoContato:
    n = len(xy)
    bx = np.array([p[0] for p in xy])
    by = np.array([p[1] for p in xy])
    area = largura * altura
    nx = ny = malha
    xs = centro[0] - largura / 2 + (np.arange(nx) + 0.5) * largura / nx
    ys = centro[1] - altura / 2 + (np.arange(ny) + 0.5) * altura / ny
    malha_x, malha_y = np.meshgrid(xs, ys)
    gx, gy = malha_x.ravel(), malha_y.ravel()
    dA = area / (nx * ny)
    p0 = n * Fi / area
    kc = n * km / area
    alvo = np.array([N, Mx, -My])

    def bolts(u: np.ndarray) -> np.ndarray:
        d = u[0] + u[1] * bx + u[2] * by
        f = Fi + kb * d
        return np.array([f.sum(), (f * by).sum(), (f * bx).sum()])

    def contato(u: np.ndarray) -> np.ndarray:
        p = np.maximum(0.0, p0 - kc * (u[0] + u[1] * gx + u[2] * gy))
        return np.array([p.sum() * dA, (p * gy).sum() * dA, (p * gx).sum() * dA])

    def residuo(u: np.ndarray) -> np.ndarray:
        return np.asarray(bolts(u) - contato(u) - alvo)

    def jacobiana(u: np.ndarray) -> np.ndarray:
        ativo = (p0 - kc * (u[0] + u[1] * gx + u[2] * gy)) > 0
        ax, ay = gx[ativo], gy[ativo]
        c = kc * dA
        jc = c * np.array([
            [ativo.sum(), ax.sum(), ay.sum()],
            [ay.sum(), (ax * ay).sum(), (ay * ay).sum()],
            [ax.sum(), (ax * ax).sum(), (ax * ay).sum()],
        ])
        jb = kb * np.array([
            [n, bx.sum(), by.sum()],
            [by.sum(), (bx * by).sum(), (by * by).sum()],
            [bx.sum(), (bx * bx).sum(), (bx * by).sum()],
        ])
        return jb + jc

    # com δ = 0 a pré-carga só equilibra se a resultante dos parafusos coincidir com a do apoio; se
    # não coincidir, a placa gira sozinha e o Newton acha esse equilíbrio
    u = np.zeros(3)
    escala = np.array([max(1.0, abs(N), n * Fi), max(1.0, abs(Mx), abs(My), n * Fi * largura),
                       max(1.0, abs(Mx), abs(My), n * Fi * largura)])
    r = residuo(u)
    it = 0
    convergiu = False
    for it in range(1, 80):
        if np.all(np.abs(r) <= 1e-9 * escala):
            convergiu = True
            break
        try:
            passo = np.linalg.solve(jacobiana(u), -r)
        except np.linalg.LinAlgError:
            return ResultadoDoContato(False, it, [0.0] * n, 0.0, 0.0, p0, float("nan"), float("nan"), 0,
                                      "Sistema singular: os parafusos não resistem ao momento aplicado.")
        t = 1.0
        norma = float(np.linalg.norm(r / escala))
        while t > 1e-4:
            r_novo = residuo(u + t * passo)
            if float(np.linalg.norm(r_novo / escala)) < norma:
                break
            t /= 2
        u = u + t * passo
        r = residuo(u)
    else:
        convergiu = bool(np.all(np.abs(r) <= 1e-6 * escala))
    p = np.maximum(0.0, p0 - kc * (u[0] + u[1] * gx + u[2] * gy))
    em_contato = p > 0
    d = u[0] + u[1] * bx + u[2] * by
    zona_aberta = 0
    for xi, yi in zip(bx, by, strict=True):
        cel = np.argmin((gx - xi) ** 2 + (gy - yi) ** 2)
        if not em_contato[cel]:
            zona_aberta += 1
    return ResultadoDoContato(
        convergiu=convergiu, iteracoes=it, delta_Fb_N=[float(kb * v) for v in d],
        fracao_em_contato=float(em_contato.mean()), p_max_MPa=float(p.max()), p0_MPa=float(p0),
        residuo_N=float(abs(r[0])), residuo_Nmm=float(max(abs(r[1]), abs(r[2]))),
        parafusos_na_zona_aberta=zona_aberta,
        motivo="" if convergiu else "Newton não convergiu.",
    )
