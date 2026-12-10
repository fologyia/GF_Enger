"""Comparação com as referências do original, à prova do ruído de ponto flutuante da máquina.

Os valores de malha (J, Cw, centro de cisalhamento) saem de álgebra linear cujas últimas casas
mudam conforme o processador. Um valor que é zero na teoria pode sair 1e-17 ou -1e-17, e o texto
formatado vira "0" ou "-0". O CI do GitHub roda em processadores diferentes de uma vez para outra.
O arredondamento para exibir também pode virar na última casa (12,345 vira "12,34" numa máquina
e "12,35" noutra). Por isso: números em 1e-9 (relativo) ou 1e-7 (absoluto); nos textos, o que não
é número tem que ser idêntico, e cada número pode diferir em uma unidade da última casa exibida
("-0" conta como "0"), ou ficar a 1e-8 (relativo) do outro: o Cw da malha é exibido com mais
casas do que a álgebra linear garante (diferenças de 2e-9 entre processadores).
"""

import math
import re
from typing import Any

_NUMERO = re.compile(r"-?\d[\d.]*(?:,\d+)?")


def _numero(texto: str) -> tuple[float, float]:
    """O número em pt-BR e a unidade da última casa exibida."""
    inteiro, _, decimais = texto.replace(".", "").partition(",")
    return float(f"{inteiro}.{decimais or 0}"), 10.0 ** -len(decimais)


def _textos_parecidos(a: str, b: str) -> bool:
    if a == b:
        return True
    if _NUMERO.split(a) != _NUMERO.split(b):
        return False
    for x, y in zip(_NUMERO.findall(a), _NUMERO.findall(b), strict=True):
        (vx, passo_x), (vy, passo_y) = _numero(x), _numero(y)
        if math.isclose(vx, vy, rel_tol=1e-8):
            continue
        if passo_x != passo_y or abs(vx - vy) > passo_x * 1.000001:
            return False
    return True


def parecido(a: Any, b: Any) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(parecido(a[k], b[k]) for k in a)
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(parecido(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, int | float) and isinstance(b, int | float) and not isinstance(a, bool):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-7)
    if isinstance(a, str) and isinstance(b, str):
        return _textos_parecidos(a, b)
    return bool(a == b)


#: As referências de figura (sha256 e miniaturas) foram gravadas no Linux, onde o núcleo escreve os
#: rótulos com a DejaVuSans. No Windows ele acha antes a Segoe UI (``core.beam_charts._FONTES_SISTEMA``)
#: e o mesmo texto sai com outros pixels: lá a comparação pixel a pixel não diz nada sobre a conta.
FONTE_DAS_REFERENCIAS = "DejaVuSans.ttf"


def fonte_das_referencias() -> bool:
    """Se as figuras saem com a mesma fonte das referências (só então os pixels são comparáveis)."""
    from pathlib import Path

    from core.beam_charts import _fonte

    caminho = getattr(_fonte(12), "path", "")
    return Path(str(caminho)).name == FONTE_DAS_REFERENCIAS
