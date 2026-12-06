"""Unidades dos conjuntos, na mesma base do Montador (N, mm, rad).

As dimensões que o Montador já tem usam as tabelas dele (``core.montador_grandezas``). As de
interface física que ele não tem (rigidez de mola linear e rotacional) entram aqui com as mesmas
potências de força e comprimento, para a conferência dimensional valer igual.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

from core import montador_grandezas as g

RIGIDEZ = "rigidez"  # força por comprimento: mola linear
RIGIDEZ_ROTACIONAL = "rigidez_rotacional"  # momento por radiano: mola de torção

EXPOENTES: dict[str, tuple[int, int, int, int]] = {
    **g.EXPOENTES,
    RIGIDEZ: (1, -1, 0, 0),
    RIGIDEZ_ROTACIONAL: (1, 1, 0, 0),
}

#: Unidade → fator para a base (multiplica o número digitado).
TABELAS: dict[str, Mapping[str, float]] = {
    g.MEDIDA: g.MEDIDAS,
    g.COMPRIMENTO: g.MEDIDAS,
    g.FORCA: g.FORCAS,
    g.MOMENTO: g.MOMENTOS,
    g.TENSAO: {"MPa": 1.0, "kPa": 1e-3, "Pa": 1e-6, "GPa": 1e3},
    g.MODULO: {"MPa": 1.0, "GPa": 1e3},
    g.DISTRIBUIDA: {"N/mm": 1.0, "kN/m": 1.0, "N/m": 1e-3},
    g.ANGULO: {"rad": 1.0, "°": math.pi / 180.0},
    g.PURO: {"": 1.0},
    RIGIDEZ: {"N/mm": 1.0, "kN/mm": 1e3, "kN/m": 1.0, "N/m": 1e-3},
    RIGIDEZ_ROTACIONAL: {"N·mm/rad": 1.0, "N·m/rad": 1e3, "kN·m/rad": 1e6},
}


class ErroDeUnidade(ValueError):
    """Dimensão ou unidade que o conjunto não conhece."""


def unidades_de(dimensao: str) -> tuple[str, ...]:
    if dimensao not in TABELAS:
        raise ErroDeUnidade(f"A dimensão {dimensao!r} não é usada em conjuntos.")
    return tuple(TABELAS[dimensao])


def para_base(valor: float, unidade: str, dimensao: str) -> float:
    tabela = TABELAS.get(dimensao)
    if tabela is None:
        raise ErroDeUnidade(f"A dimensão {dimensao!r} não é usada em conjuntos.")
    if unidade not in tabela:
        raise ErroDeUnidade(
            f"{unidade!r} não é unidade de {dimensao}. Use: {', '.join(repr(u) for u in tabela)}."
        )
    return float(valor) * tabela[unidade]


def da_base(valor: float, unidade: str, dimensao: str) -> float:
    return valor / para_base(1.0, unidade, dimensao)


def mesma_dimensao(a: str, b: str) -> bool:
    """Como no Montador, mesmas potências não bastam (momento e rigidez rotacional têm as mesmas):
    vale a mesma dimensão ou uma equivalente declarada (medida e comprimento, tensão e pressão)."""
    return a == b or b in g.EQUIVALENTES.get(a, ())
