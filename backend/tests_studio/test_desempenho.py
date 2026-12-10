"""Desempenho (E8): a conta do conjunto desenhado cresce de forma linear com o tamanho.

Os limites são folgados (máquina de teste lenta, outros testes em paralelo): pegam a volta da
matriz densa, que com 100 vãos passava de 300 MB e, com mecanismo, levava mais de um minuto.
A tabela completa sai de ``scripts/medir_desempenho.py``.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from medir_desempenho import viga_continua  # noqa: E402

from app.modules.conjuntos import portico  # noqa: E402


def _tempo(modelo: object) -> tuple[float, object]:
    inicio = time.perf_counter()
    resultado = portico.resolver(modelo)  # type: ignore[arg-type]
    return time.perf_counter() - inicio, resultado


def test_viga_continua_de_100_vaos_resolve_em_poucos_segundos() -> None:
    gasto, r = _tempo(viga_continua(100))
    assert r.estado == "hiperestatico" and len(r.casos) == 3  # type: ignore[attr-defined]
    assert gasto < 8.0


def test_mecanismo_grande_sai_rapido_e_com_o_modo_livre() -> None:
    modelo = viga_continua(100)
    for apoio in modelo.apoios:
        apoio.tipo = "rolete"
    gasto, r = _tempo(modelo)
    assert r.estado == "mecanismo"  # type: ignore[attr-defined]
    modo = r.modo_livre  # type: ignore[attr-defined]
    assert all(abs(abs(v[0]) - 1.0) < 1e-6 and abs(v[1]) < 1e-6 for v in modo.values())  # translação em x
    assert gasto < 5.0
