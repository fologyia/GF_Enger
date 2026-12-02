"""Conexão com o banco e sessões por requisição."""

from __future__ import annotations

from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.models.tabelas import Base


@lru_cache
def motor(url: str | None = None) -> Engine:
    url = url or settings.obter().url_do_banco
    argumentos = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, connect_args=argumentos)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _chaves_estrangeiras(conexao, _registro):  # type: ignore[no-untyped-def]
            cursor = conexao.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def criar_tabelas() -> None:
    """Cria as tabelas que faltam. Mudanças de estrutura vão por migração do Alembic."""
    Base.metadata.create_all(motor())


def sessao() -> Iterator[Session]:
    fabrica = sessionmaker(bind=motor(), expire_on_commit=False)
    with fabrica() as s:
        yield s
