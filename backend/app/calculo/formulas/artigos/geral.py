"""A parte Geral: fórmulas sem unidade física, como as de custo, juros e índices.

Toda letra é número puro. A unidade que a pessoa escreve (R$, %, unid.) é só um rótulo: o programa
não converte nem confere. O sistema e a parte ficam aqui, fora do núcleo copiado, e entram no motor em
memória, como os blocos do Studio.
"""

import math
from typing import Any, cast

from core import montador_grandezas as g
from core.montador_modelos import Modelo, Parte

GERAL = "geral"

#: Os rótulos que a lista propõe primeiro; outro qualquer se escreve.
ROTULOS = ("", "R$", "US$", "€", "%", "unid.", "h", "dias", "meses", "anos")

SISTEMA_GERAL = g.Sistema(
    GERAL, (), {g.PURO: ("", 1.0)}, {},
    "Números sem unidade física: o rótulo de cada letra (R$, %) é só um nome e não converte.",
    (g.PURO,),
)

PARTE_GERAL = Parte(
    "mge", GERAL, "Fórmulas gerais",
    "Contas sem unidade física, como custos, juros e índices.",
    "formulas_de_artigos", SISTEMA_GERAL, (Modelo("Folha em branco", "Sem fórmulas ainda.", "", {}, ()),), "", "",
)


def registrar() -> None:
    """Põe o sistema Geral na lista do motor, para ``g.sistema('geral')`` achá-lo."""
    cast(dict[str, Any], g._SISTEMAS).setdefault(GERAL, SISTEMA_GERAL)


registrar()


def numero(valor: float) -> str:
    """Como o número aparece na Geral: centavos inteiros (1.126,83), e não 4 algarismos (1127)."""
    if valor == 0.0 or not math.isfinite(valor):
        return "0"
    if abs(valor) >= 1.0:
        texto = f"{valor:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
        return texto.removesuffix(",00")
    return f"{valor:.6g}".replace(".", ",")
