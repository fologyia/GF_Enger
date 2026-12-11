"""Aplicação FastAPI do GBEnger Studio.

Rodar em desenvolvimento (da pasta ``backend``)::

    uv run uvicorn app.main:app --reload --port 8000

A documentação interativa da API fica em ``/api/docs`` e o contrato OpenAPI em
``/api/openapi.json`` (o frontend gera os tipos a partir dele).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app import registro
from app.api.v1 import (
    analise_desenho,
    buscas,
    conjuntos,
    montador,
    projetos,
    secoes,
    sistema,
    vigas,
)
from app.calculo import nucleo
from app.calculo.formulas.executor_busca import ExecutorDeBuscas
from app.config import settings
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
    registro.configurar(configuracao.data_dir)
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
    registro.medir(app)
    for modulo in (sistema, projetos, montador, buscas, analise_desenho, secoes, conjuntos, vigas):
        app.include_router(modulo.router, prefix="/api/v1")
    _servir_tela(app)
    return app


#: A tela compilada (``pnpm build``). Quando existe, o mesmo servidor entrega a tela e a API:
#: é assim que o lançador ``GBEnger Studio.bat`` abre o programa num endereço só.
TELA = Path(__file__).resolve().parents[2] / "frontend" / "dist"


def _servir_tela(app: FastAPI) -> None:
    if not (TELA / "index.html").is_file():
        return

    @app.get("/{caminho:path}", include_in_schema=False)
    def tela(caminho: str) -> FileResponse:
        if caminho.startswith("api/"):
            raise HTTPException(status_code=404)
        arquivo = (TELA / caminho).resolve()
        if caminho and arquivo.is_file() and arquivo.is_relative_to(TELA):
            return FileResponse(arquivo)
        return FileResponse(TELA / "index.html")


app = criar_app()
