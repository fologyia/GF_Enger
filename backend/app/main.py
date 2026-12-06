"""Aplicação FastAPI do GBEnger Studio.

Rodar em desenvolvimento (da pasta ``backend``)::

    uv run uvicorn app.main:app --reload --port 8000

A documentação interativa da API fica em ``/api/docs`` e o contrato OpenAPI em
``/api/openapi.json`` (o frontend gera os tipos a partir dele).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import analise_desenho, buscas, conjuntos, montador, projetos, secoes, sistema
from app.config import settings
from app.engines import nucleo
from app.modules.formulas.executor_busca import ExecutorDeBuscas
from app.repositories import banco


@asynccontextmanager
async def _ciclo(app: FastAPI) -> AsyncIterator[None]:
    nucleo.preparar()
    banco.criar_tabelas()
    executor = ExecutorDeBuscas()
    app.state.executor_de_buscas = executor
    try:
        yield
    finally:
        executor.fechar()


def criar_app() -> FastAPI:
    configuracao = settings.obter()
    app = FastAPI(
        title="GBEnger Studio",
        version=settings.VERSAO_DO_APP,
        description=(
            "API do GBEnger Studio. Os cálculos são do núcleo do GBEnger "
            "(fologyia/engenering), copiado sem alteração."
        ),
        openapi_url="/api/openapi.json",
        docs_url="/api/docs",
        redoc_url=None,
        lifespan=_ciclo,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=configuracao.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for modulo in (sistema, projetos, montador, buscas, analise_desenho, secoes, conjuntos):
        app.include_router(modulo.router, prefix="/api/v1")
    return app


app = criar_app()
