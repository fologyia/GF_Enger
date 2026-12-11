"""Conexão com o banco e sessões por requisição."""

from __future__ import annotations

import hashlib
import logging
import shutil
from collections.abc import Iterator
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import Depends
from sqlalchemy import Engine, create_engine, event, inspect
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.models.tabelas import Base

#: Os motores criados, para fechar as conexões antes de mover o arquivo do banco: no Windows,
#: arquivo com conexão aberta não pode ser movido.
_ABERTOS: list[Engine] = []


@lru_cache
def motor(url: str | None = None) -> Engine:
    url = url or settings.obter().url_do_banco
    argumentos = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, connect_args=argumentos)
    _ABERTOS.append(engine)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _chaves_estrangeiras(conexao, _registro):  # type: ignore[no-untyped-def]
            cursor = conexao.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def assinatura_do_esquema() -> str:
    """Resumo da estrutura das tabelas: muda quando uma tabela ou coluna muda."""
    partes = [
        f"{tabela.name}:" + ",".join(f"{c.name} {c.type!s} {c.nullable}" for c in tabela.columns)
        for tabela in sorted(Base.metadata.tables.values(), key=lambda t: t.name)
    ]
    return hashlib.sha256("\n".join(partes).encode()).hexdigest()[:16]


def criar_tabelas() -> None:
    """Cria as tabelas que faltam.

    Antes da versão estável 1.0 não há migração (decisão de 06/12/2026, CONTINUACAO.md, regra
    8): no SQLite local, se a estrutura das tabelas mudou desde a última abertura, o banco antigo
    vai para ``descartados/`` e começa um novo. Banco configurado por ``DATABASE_URL`` não é tocado.
    """
    configuracao = settings.obter()
    if not configuracao.database_url:
        _recomecar_se_mudou(configuracao.data_dir / "studio.sqlite3")
    engine = motor()
    exigir_esquema_atual(engine)
    Base.metadata.create_all(engine)


def exigir_esquema_atual(engine: Engine) -> None:
    esquema = inspect(engine)
    if esquema.has_table("projetos") and not any(c["name"] == "dono_id" for c in esquema.get_columns("projetos")):
        raise RuntimeError("O banco tem a estrutura anterior às contas. Use um banco novo e restaure os projetos.")


def _recomecar_se_mudou(arquivo: Path) -> None:
    carimbo = arquivo.with_name("esquema.txt")
    atual = assinatura_do_esquema()
    anterior = carimbo.read_text(encoding="utf-8").strip() if carimbo.is_file() else None
    if arquivo.is_file() and anterior != atual:
        destino = arquivo.parent / "descartados"
        destino.mkdir(parents=True, exist_ok=True)
        guardado = destino / f"studio-{datetime.now():%Y%m%d-%H%M%S}.sqlite3"
        for aberto in _ABERTOS:
            aberto.dispose()
        _ABERTOS.clear()
        motor.cache_clear()
        shutil.move(arquivo, guardado)
        logging.getLogger(__name__).warning(
            "A estrutura do banco mudou (versão de desenvolvimento): começa um banco novo; o antigo "
            "ficou em %s.", guardado,
        )
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    carimbo.write_text(atual, encoding="utf-8")


def sessao() -> Iterator[Session]:
    fabrica = sessionmaker(bind=motor(), expire_on_commit=False)
    with fabrica() as s:
        yield s


Banco = Annotated[Session, Depends(sessao)]
