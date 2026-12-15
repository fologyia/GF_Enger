"""Pré-carga, aperto e torque (Shigley, §8-8 e §8-9, equações 8-26 a 8-31).

``K`` é o fator de torque, não um coeficiente de atrito. As frações 0,75 e 0,90 do livro são
recomendações para aplicações específicas, não valores universais: entram como padrão editável.
"""

from dataclasses import dataclass
from math import atan, cos, pi, radians, sqrt, tan


@dataclass(frozen=True)
class Envelope:
    nominal: float
    minimo: float
    maximo: float


def forca_de_prova(Sp: float, At: float) -> float:
    """Fp = Sp·At."""
    return Sp * At


def torque_simplificado(K: float, Fi: float, d: float) -> float:
    """T = K·Fi·d."""
    return K * Fi * d


def pre_carga_do_torque_simplificado(T: float, K: float, d: float) -> float:
    """Fi = T/(K·d)."""
    if K <= 0 or d <= 0:
        raise ValueError("K e d precisam ser positivos.")
    return T / (K * d)


def _fator_rosca(dm: float, avanco: float, semiangulo_deg: float, mu_t: float) -> float:
    """dm/2 · (tanλ + μt·secα) / (1 − μt·secα·tanλ): o braço de rosca por unidade de pré-carga."""
    lam = atan(avanco / (pi * dm))
    sec = 1.0 / cos(radians(semiangulo_deg))
    denominador = 1 - mu_t * sec * tan(lam)
    if denominador <= 0:
        raise ValueError("Atrito de rosca fora do domínio: 1 − μt·sec α·tan λ ≤ 0 (a rosca travaria).")
    return dm / 2 * (tan(lam) + mu_t * sec) / denominador


def torque_detalhado(
    Fi: float, dm: float, avanco: float, semiangulo_deg: float, mu_t: float, mu_b: float, Db: float,
) -> tuple[float, float, float]:
    """(T, T_rosca, T_apoio): T = Fi·[dm/2·(tanλ + μt secα)/(1 − μt secα tanλ)] + Fi·μb·Db/2."""
    t_rosca = Fi * _fator_rosca(dm, avanco, semiangulo_deg, mu_t)
    t_apoio = Fi * mu_b * Db / 2
    return t_rosca + t_apoio, t_rosca, t_apoio


def pre_carga_do_torque_detalhado(
    T: float, dm: float, avanco: float, semiangulo_deg: float, mu_t: float, mu_b: float, Db: float,
) -> float:
    braco = _fator_rosca(dm, avanco, semiangulo_deg, mu_t) + mu_b * Db / 2
    return T / braco


def tensao_de_montagem(Fi: float, At: float, T_rosca: float, d_critico: float) -> tuple[float, float, float]:
    """(σ, τ_tors, σ_eq): σ = Fi/At; τ = 16·T/(π·d³) de seção maciça idealizada; σ_eq = √(σ² + 3τ²)."""
    sigma = Fi / At
    tau = 16 * T_rosca / (pi * d_critico**3)
    return sigma, tau, sqrt(sigma**2 + 3 * tau**2)


def envelope_de_pre_carga(
    metodo: str, Fi_nominal: float, dispersao_pct: float, T: float | None = None, d: float | None = None,
    K_equivalente: float | None = None,
) -> Envelope:
    """Fi mínima, nominal e máxima. Torque: K varia ±dispersão (Fi = T/(K d)); demais: Fi·(1 ± dispersão)."""
    e = dispersao_pct / 100.0
    if e <= 0:
        return Envelope(Fi_nominal, Fi_nominal, Fi_nominal)
    if metodo == "torque" and T is not None and d is not None and K_equivalente:
        return Envelope(Fi_nominal, T / (K_equivalente * (1 + e) * d), T / (K_equivalente * (1 - e) * d))
    return Envelope(Fi_nominal, Fi_nominal * (1 - e), Fi_nominal * (1 + e))
