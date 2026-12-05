"""Comparação com as referências do original, à prova do ruído de ponto flutuante da máquina.

Os valores de malha (J, Cw, centro de cisalhamento) saem de álgebra linear cujas últimas casas
mudam conforme o processador. Um valor que é zero na teoria pode sair 1e-17 ou -1e-17, e o texto
formatado vira "0" ou "-0". O CI do GitHub roda em processadores diferentes de uma vez para outra.
Por isso: números em 1e-9 (relativo) ou 1e-7 (absoluto), e "-0" igual a "0" nos textos.
"""

import math
import re
from typing import Any

_MENOS_ZERO = re.compile(r"(?<![\w,.])-(?=0(?:[,.]0+)?(?![\d,.]))")


def _texto(valor: str) -> str:
    return _MENOS_ZERO.sub("", valor)


def parecido(a: Any, b: Any) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(parecido(a[k], b[k]) for k in a)
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(parecido(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, int | float) and isinstance(b, int | float) and not isinstance(a, bool):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-7)
    if isinstance(a, str) and isinstance(b, str):
        return _texto(a) == _texto(b)
    return bool(a == b)
