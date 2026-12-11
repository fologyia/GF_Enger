"""Contrato de erro da API com código estável e texto em pt-BR."""

from typing import Any

from pydantic import BaseModel


class ErroDaApi(BaseModel):
    codigo: str
    mensagem: str
    parametros: dict[str, str | int]
    detail: str | list[dict[str, Any]] | dict[str, Any]
