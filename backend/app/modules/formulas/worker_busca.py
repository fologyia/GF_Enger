"""Processo descartável que executa uma busca e emite eventos JSON em stdout."""

from __future__ import annotations

import json
import sys
from contextlib import redirect_stdout

from pydantic import TypeAdapter

from app.engines.mathematics import montador
from app.schemas.buscas import PedidoDeBusca


def main() -> None:
    saida = sys.stdout

    def enviar(**evento: object) -> None:
        print(json.dumps(evento, ensure_ascii=False, allow_nan=False), file=saida, flush=True)

    try:
        pedido = TypeAdapter(PedidoDeBusca).validate_json(sys.stdin.read())
        with redirect_stdout(sys.stderr):
            resultado = montador.executar_busca(pedido, lambda fase: enviar(fase=fase))
        enviar(resultado=resultado.model_dump(mode="json"))
    except ValueError as erro:
        enviar(erro=str(erro))


if __name__ == "__main__":
    main()
