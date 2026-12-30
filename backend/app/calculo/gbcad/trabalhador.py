"""Processo descartável de uma simulação. Espera o pedido no stdin e avisa cada fase em JSON no stdout.

Só começa depois de ler o pedido: até lá, quem o abriu já pôs o limite de memória nele, e o limite vale para o malhador e para o
CalculiX que ele abrir.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from app.calculo.gbcad import simulacao
from app.calculo.gbcad.malha import Parou
from app.schemas import gbcad as g


def main() -> None:
    saida = sys.stdout

    def enviar(**evento: object) -> None:
        print(json.dumps(evento, ensure_ascii=False, allow_nan=False), file=saida, flush=True)

    dados = json.loads(sys.stdin.read())
    estudo, pedido = g.EstudoGbCad.model_validate(dados["estudo"]), g.PedidoDeSimulacao.model_validate(dados["pedido"])
    try:
        simulacao.rodar(Path(dados["pasta"]), dados["peca"], estudo, pedido, lambda fase: enviar(fase=fase))
        enviar(pronta=True)
    except Parou as parou:
        enviar(falha=parou.motivo.model_dump())
    except MemoryError:
        enviar(falha={"codigo": "semMemoria"})


if __name__ == "__main__":
    main()
