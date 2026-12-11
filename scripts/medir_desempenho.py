"""Mede o tempo das contas com modelos de tamanho crescente (E8).

Rodar da pasta ``backend``::

    uv run python ../scripts/medir_desempenho.py

Mede o conjunto desenhado (viga contínua de n vãos, hiperestática, três casos), o memorial em
Word dele e o modelo das tabelas (exemplo da viga com pinos, P3 com λ). Imprime a mediana de
algumas repetições e a memória de pico do processo Python durante cada medida.
"""

from __future__ import annotations

import json
import statistics
import sys
import time
import tracemalloc
from collections.abc import Callable
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "backend"))

from app.calculo.conjuntos import equilibrio, portico  # noqa: E402
from app.modules.conjuntos import memorial  # noqa: E402
from app.schemas import conjuntos as c  # noqa: E402
from app.schemas import portico as pt  # noqa: E402


def viga_continua(vaos: int, casos: int = 3) -> pt.Portico:
    """n vãos de 1 m, pino no primeiro apoio e roletes nos demais, uma força por vão em cada caso."""
    nomes = [f"C{k + 1}" for k in range(casos)]
    return pt.Portico.model_validate({
        "nos": [{"id": f"N{i}", "x": 1000 * i, "y": 0} for i in range(vaos + 1)],
        "pecas": [{"id": f"P{i}", "no_i": f"N{i}", "no_j": f"N{i + 1}",
                   "secao": {"nome": "x", "area_mm2": 2000, "inercia_mm4": 2e7, "modulo_resistente_mm3": 2e5}}
                  for i in range(vaos)],
        "apoios": [{"id": f"A{i}", "no": f"N{i}", "tipo": "pino" if i == 0 else "rolete"} for i in range(vaos + 1)],
        "cargas": [{"id": f"F{i}-{k}", "tipo": "forca", "peca": f"P{i}", "s": 300 + 200 * k, "fy": -1000 * (k + 1),
                    "caso": nome} for i in range(vaos) for k, nome in enumerate(nomes)],
        "casos": nomes,
    })


def medir(funcao: Callable[[], object], repeticoes: int = 5) -> tuple[float, float]:
    """Mediana do tempo (sem rastrear a memória, que deixa tudo mais lento) e o pico numa rodada à parte."""
    tempos = []
    for _ in range(repeticoes):
        inicio = time.perf_counter()
        funcao()
        tempos.append(time.perf_counter() - inicio)
    tracemalloc.start()
    funcao()
    pico = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return statistics.median(tempos) * 1000, pico / 1e6


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    print(f"{'medida':<46} {'mediana (ms)':>13} {'pico (MB)':>10}")
    for vaos in (5, 20, 50, 100, 200):
        modelo = viga_continua(vaos)
        ms, mb = medir(lambda m=modelo: portico.resolver(m), 3 if vaos >= 100 else 5)
        print(f"{f'conjunto desenhado, {vaos} vãos, 3 casos':<46} {ms:>13.1f} {mb:>10.1f}")
    for vaos in (5, 50):
        modelo = viga_continua(vaos)
        ms, mb = medir(lambda m=modelo: memorial.gerar("x", 1, m, None), 3)
        print(f"{f'memorial em Word, {vaos} vãos':<46} {ms:>13.1f} {mb:>10.1f}")
    exemplo = json.loads((RAIZ / "fixtures/exemplos/viga_pinos_chapas.conjunto.json").read_text(encoding="utf-8"))
    pedido = c.PedidoDeSolucao.model_validate({"conjunto": exemplo, "revisao_de_entrada": exemplo.get("revisao", 1),
                                              "trajetoria": {"parametro": "lambda", "objetivo": "maximo"}})
    ms, mb = medir(lambda: equilibrio.resolver(pedido))
    print(f"{'modelo das tabelas, viga com pinos, P3 (λ)':<46} {ms:>13.1f} {mb:>10.1f}")


if __name__ == "__main__":
    main()
