"""Contratos de projetos e documentos."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

TipoDeDocumento = Literal["formula", "drawing", "section", "assembly"]


class ProjetoNovo(BaseModel):
    nome: str = Field(min_length=1, max_length=200)
    descricao: str = ""
    responsavel: str = ""


class ProjetoAlterado(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=200)
    descricao: str | None = None
    responsavel: str | None = None
    revisao: str | None = None


class ResumoDeDocumento(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    projeto_id: str
    tipo: TipoDeDocumento
    nome: str
    versao: int
    criado_em: datetime
    atualizado_em: datetime


class Projeto(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    nome: str
    descricao: str
    responsavel: str
    revisao: str
    criado_em: datetime
    atualizado_em: datetime
    documentos: list[ResumoDeDocumento] = []


class DocumentoNovo(BaseModel):
    tipo: TipoDeDocumento
    nome: str = Field(min_length=1, max_length=200)
    conteudo: dict[str, Any] = {}


class DocumentoGravado(BaseModel):
    """Gravação com controle de concorrência: ``versao`` é a que o editor leu."""

    versao: int
    nome: str | None = Field(default=None, min_length=1, max_length=200)
    conteudo: dict[str, Any]
    #: Preenchido: além de gravar, registra uma revisão com este motivo.
    revisao: str | None = None


class Documento(ResumoDeDocumento):
    conteudo: dict[str, Any]


class Revisao(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    numero: int
    motivo: str
    criado_em: datetime
