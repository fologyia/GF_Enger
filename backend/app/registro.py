"""Registro do servidor em arquivo (E8): ``<pasta de dados>/logs/studio.log``, com rodízio.

Cada chamada à API mede o tempo: a resposta leva ``Server-Timing`` (o navegador mostra na aba Rede),
chamada lenta vira aviso no registro e erro não tratado vai para o registro com o traceback antes de
virar 500. ``GET /api/v1/system/log`` devolve o fim do arquivo, para anexar a um relato de problema.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Awaitable, Callable
from logging.handlers import RotatingFileHandler
from pathlib import Path

from fastapi import FastAPI, Request, Response

LIMITE_LENTO_S = 2.0
NOME = "gbenger"
log = logging.getLogger(NOME)


def arquivo(pasta: Path) -> Path:
    return pasta / "logs" / "studio.log"


def configurar(pasta: Path) -> Path:
    """Liga o arquivo de registro (troca o anterior, se a pasta mudou). Devolve o caminho."""
    destino = arquivo(pasta)
    destino.parent.mkdir(parents=True, exist_ok=True)
    for raiz in (logging.getLogger(NOME), logging.getLogger("app")):
        for antigo in [h for h in raiz.handlers if isinstance(h, RotatingFileHandler)]:
            raiz.removeHandler(antigo)
            antigo.close()
        manipulador = RotatingFileHandler(destino, maxBytes=1_000_000, backupCount=5, encoding="utf-8", delay=True)
        manipulador.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        raiz.addHandler(manipulador)
        raiz.setLevel(logging.INFO)
    return destino


def medir(app: FastAPI) -> None:
    @app.middleware("http")
    async def _tempo(request: Request, seguinte: Callable[[Request], Awaitable[Response]]) -> Response:
        if not request.url.path.startswith("/api/"):
            return await seguinte(request)
        inicio = time.perf_counter()
        try:
            resposta = await seguinte(request)
        except Exception:
            log.exception("Erro em %s %s", request.method, request.url.path)
            raise
        duracao = time.perf_counter() - inicio
        resposta.headers["Server-Timing"] = f"app;dur={duracao * 1000:.1f}"
        if duracao > LIMITE_LENTO_S:
            log.warning("Lento: %s %s levou %.1f s", request.method, request.url.path, duracao)
        if resposta.status_code >= 500:
            log.error("%s %s respondeu %d", request.method, request.url.path, resposta.status_code)
        return resposta


def fim(pasta: Path, linhas: int = 200) -> list[str]:
    caminho = arquivo(pasta)
    if not caminho.is_file():
        return []
    return caminho.read_text(encoding="utf-8", errors="replace").splitlines()[-linhas:]
