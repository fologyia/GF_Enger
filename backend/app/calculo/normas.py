"""A biblioteca de normas usa o catálogo e a busca por página do núcleo."""

from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from app.schemas.bibliotecas import ReferenciaNormativa
from core import standards_library


@lru_cache(maxsize=1)
def referencias() -> tuple[ReferenciaNormativa, ...]:
    return tuple(ReferenciaNormativa.model_validate({
        "nota_edicao": "Confirme a edição e as emendas aplicáveis.", **x,
    }) for x in standards_library.carregar_catalogo())


def indexar(caminho: Path, limite: int) -> dict[str, Any]:
    try:
        return cast(dict[str, Any], standards_library.extrair_pdf(
            caminho, _catalogo(), maximo_bytes=limite,
        ))
    except standards_library.BibliotecaNormasErro as erro:
        raise ValueError(str(erro)) from erro


@lru_cache(maxsize=1)
def _catalogo() -> list[dict[str, Any]]:
    # Os aliases e termos do catálogo original fazem parte da classificação de PDFs.
    return cast(list[dict[str, Any]], standards_library.carregar_catalogo())


def busca(indices: list[dict[str, Any]], consulta: str, segmentos: list[str]) -> list[dict[str, Any]]:
    return cast(list[dict[str, Any]], standards_library.buscar_nos_indices(
        indices, consulta, segmentos=segmentos, limite=100,
    ))
