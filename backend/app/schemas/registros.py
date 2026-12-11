"""Contratos do registro de cálculos no projeto."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class PedidoDeRegistro(BaseModel):
    versao_documento: int = Field(ge=1)


class ResumoDeRegistro(BaseModel):
    id: str
    documento_id: str
    versao_documento: int
    modulo: str
    capacidade: str
    componente: str
    titulo: str
    status: str
    situacao: Literal["atual", "superado"]
    motivo: str | None
    motivo_codigo: Literal["documento_removido", "versao_atual", "vinculos_pendentes"] | None
    versao_atual: int | None
    criado_em: datetime


class RegistroNoPacote(BaseModel):
    id: str = Field(min_length=1, max_length=36)
    documento_id: str = Field(min_length=1, max_length=32)
    versao_documento: int = Field(ge=1)
    modulo: str = Field(min_length=1, max_length=60)
    capacidade: str = Field(min_length=1, max_length=100)
    componente: str = Field(min_length=1, max_length=200)
    conteudo: dict[str, Any]
    criado_em: datetime
