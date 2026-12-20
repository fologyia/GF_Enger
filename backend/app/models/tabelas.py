"""Tabelas do Studio (SQLAlchemy 2). SQLite por padrão; PostgreSQL pelo ``GBENGER_DATABASE_URL``.

O conteúdo de cada documento é JSON versionado (``formato`` dentro do próprio JSON): o banco não
conhece a estrutura de uma montagem, de um desenho ou de uma seção. A montagem guarda o próprio
``mecanica-toolkit/montagem/v1`` do programa antigo (ADR 0003).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _agora() -> datetime:
    return datetime.now(UTC)


def _novo_id() -> str:
    return uuid.uuid4().hex


class Base(DeclarativeBase):
    type_annotation_map = {dict[str, Any]: JSON}


class Usuario(Base):
    __tablename__ = "usuarios"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_novo_id)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    senha_hash: Mapped[str | None] = mapped_column(String(160))
    papel: Mapped[Literal["admin", "usuario"]] = mapped_column(String(12), default="usuario")
    idioma: Mapped[Literal["pt-BR", "en"] | None] = mapped_column(String(5))


class Liberacao(Base):
    __tablename__ = "liberacoes"

    usuario_id: Mapped[str] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), primary_key=True)
    modulo: Mapped[str] = mapped_column(String(60), primary_key=True)


class Sessao(Base):
    __tablename__ = "sessoes"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    usuario_id: Mapped[str] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_agora)
    expira_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class ConfiguracaoDeAcesso(Base):
    __tablename__ = "configuracao_de_acesso"

    id: Mapped[int] = mapped_column(primary_key=True)
    politica: Mapped[Literal["todos", "por_conta"]] = mapped_column(String(12))


class Projeto(Base):
    __tablename__ = "projetos"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_novo_id)
    dono_id: Mapped[str] = mapped_column(ForeignKey("usuarios.id"), index=True)
    nome: Mapped[str] = mapped_column(String(200))
    descricao: Mapped[str] = mapped_column(Text, default="")
    responsavel: Mapped[str] = mapped_column(String(200), default="")
    revisao: Mapped[str] = mapped_column(String(20), default="0")
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_agora)
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_agora, onupdate=_agora
    )

    documentos: Mapped[list[Documento]] = relationship(
        back_populates="projeto", cascade="all, delete-orphan", order_by="Documento.criado_em"
    )


class Documento(Base):
    __tablename__ = "documentos"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_novo_id)
    projeto_id: Mapped[str] = mapped_column(ForeignKey("projetos.id", ondelete="CASCADE"))
    #: ``formula`` (Montador), ``drawing`` (Análise sobre desenho) ou ``section`` (Desenhar seção).
    tipo: Mapped[str] = mapped_column(String(20))
    nome: Mapped[str] = mapped_column(String(200))
    # Só é lido quando alguém pede: a lista de projetos não precisa trazer os arquivos de resultados.
    conteudo: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, deferred=True)
    #: Sobe a cada gravação: quem grava manda a versão que leu, e a gravação concorrente é recusada.
    versao: Mapped[int] = mapped_column(Integer, default=1)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_agora)
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_agora, onupdate=_agora
    )

    projeto: Mapped[Projeto] = relationship(back_populates="documentos")
    revisoes: Mapped[list[RevisaoDeDocumento]] = relationship(
        back_populates="documento",
        cascade="all, delete-orphan",
        order_by="RevisaoDeDocumento.numero",
    )


class RevisaoDeDocumento(Base):
    """Foto de um documento numa revisão registrada (não a cada salvamento automático)."""

    __tablename__ = "revisoes_de_documento"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_novo_id)
    documento_id: Mapped[str] = mapped_column(ForeignKey("documentos.id", ondelete="CASCADE"))
    numero: Mapped[int] = mapped_column(Integer)
    motivo: Mapped[str] = mapped_column(Text, default="")
    conteudo: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_agora)

    documento: Mapped[Documento] = relationship(back_populates="revisoes")


class Registro(Base):
    """Snapshot técnico imutável de uma capacidade e componente numa versão gravada."""

    __tablename__ = "registros"
    __table_args__ = (UniqueConstraint("documento_id", "versao_documento", "capacidade", "componente"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    projeto_id: Mapped[str] = mapped_column(ForeignKey("projetos.id", ondelete="CASCADE"), index=True)
    # O identificador fica no histórico mesmo se o documento for removido.
    documento_id: Mapped[str] = mapped_column(String(32))
    versao_documento: Mapped[int] = mapped_column(Integer)
    modulo: Mapped[str] = mapped_column(String(60))
    capacidade: Mapped[str] = mapped_column(String(100))
    componente: Mapped[str] = mapped_column(String(200), default="")
    conteudo: Mapped[dict[str, Any]] = mapped_column(JSON)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_agora)


class ConjuntoDaBiblioteca(Base):
    """Cada versão guarda uma cópia independente do grafo e das portas públicas."""

    __tablename__ = "conjuntos_da_biblioteca"

    dominio: Mapped[str] = mapped_column(String(50), primary_key=True)
    nome: Mapped[str] = mapped_column(String(200), primary_key=True)
    versao: Mapped[int] = mapped_column(Integer, primary_key=True)
    grafo: Mapped[dict[str, Any]] = mapped_column(JSON)
    portas: Mapped[dict[str, Any]] = mapped_column(JSON)
