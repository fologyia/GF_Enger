"""Ambiente do Alembic: usa o mesmo endereço e as mesmas tabelas do app."""

from __future__ import annotations

from alembic import context

from app.config import settings
from app.models.tabelas import Base
from app.repositories.banco import motor

alvo = Base.metadata


def rodar_desligado() -> None:
    context.configure(url=settings.obter().url_do_banco, target_metadata=alvo, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def rodar_ligado() -> None:
    with motor().connect() as conexao:
        context.configure(connection=conexao, target_metadata=alvo, render_as_batch=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    rodar_desligado()
else:
    rodar_ligado()
