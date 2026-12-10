"""Executa uma cópia do Studio atrás de um proxy HTTPS (Caddy, na VPS), com senha.

Na VPS é o serviço ``gbenger``; a atualização é ``scripts/atualizar_vps.ps1``. O acesso pede o
usuário ``studio`` e a senha (Basic, só sobre HTTPS); gravação vinda de outro site é recusada.
``--somente-preparar`` cria as tabelas e sai: antes da 1.0 não há migração (regra 8), e no SQLite
um banco de estrutura antiga vai para ``<dados>/descartados/`` e começa um novo.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import hmac
import os
import sys
from pathlib import Path

import uvicorn
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import PlainTextResponse
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class AcessoDoStudio:
    def __init__(self, app: ASGIApp, senha: str) -> None:
        self.app = app
        self.credencial = f"studio:{senha}".encode()

    def autorizado(self, cabecalhos: Headers) -> bool:
        esquema, _, valor = cabecalhos.get("authorization", "").partition(" ")
        if esquema.lower() != "basic":
            return False
        try:
            credencial = base64.b64decode(valor, validate=True)
        except (ValueError, binascii.Error):
            return False
        return hmac.compare_digest(credencial, self.credencial)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def sem_cache(mensagem: Message) -> None:
            if mensagem["type"] == "http.response.start":
                MutableHeaders(scope=mensagem)["Cache-Control"] = "private, no-store"
            await send(mensagem)

        cabecalhos = Headers(scope=scope)
        if not self.autorizado(cabecalhos):
            resposta = PlainTextResponse(
                "Entre com a senha do GBEnger Studio.",
                401,
                headers={"WWW-Authenticate": 'Basic realm="GBEnger Studio", charset="UTF-8"'},
            )
            await resposta(scope, receive, sem_cache)
            return

        if scope["method"] not in ("GET", "HEAD", "OPTIONS"):
            origem = cabecalhos.get("origin")
            host = cabecalhos.get("host", "").lower()
            externa = origem is not None and origem.lower() not in (f"https://{host}", f"http://{host}")
            if externa or cabecalhos.get("sec-fetch-site") in ("cross-site", "same-site"):
                await PlainTextResponse("Use o endereço do Studio para gravar dados.", 403)(
                    scope, receive, sem_cache
                )
                return

        await self.app(scope, receive, sem_cache)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frontend", type=Path, required=True)
    parser.add_argument("--dados", type=Path, required=True)
    parser.add_argument("--senha-arquivo", type=Path, required=True)
    parser.add_argument("--porta", type=int, default=18777)
    parser.add_argument("--postgresql", action="store_true", help="Usar PostgreSQL pela variável GBENGER_DATABASE_URL.")
    parser.add_argument("--somente-preparar", action="store_true", help="Criar as tabelas e sair.")
    args = parser.parse_args()
    if not (args.frontend / "index.html").is_file():
        parser.error("Informe a pasta da versão compilada do frontend.")
    senha = args.senha_arquivo.read_text(encoding="utf-8-sig").strip()
    if len(senha) < 24:
        parser.error("A senha precisa ter pelo menos 24 caracteres.")

    pasta = args.dados.resolve()
    os.environ["GBENGER_DATA_DIR"] = str(pasta)
    if args.postgresql:
        if not os.environ.get("GBENGER_DATABASE_URL", "").startswith("postgresql+psycopg://"):
            parser.error("Configure GBENGER_DATABASE_URL com postgresql+psycopg:// antes de iniciar.")
    else:
        # SQLite em <dados>/studio.sqlite3 (padrão da configuração): sem URL fixa, vale o descarte da regra 8.
        os.environ.pop("GBENGER_DATABASE_URL", None)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
    from app.repositories import banco

    banco.criar_tabelas()
    if args.somente_preparar:
        print("Banco preparado.")
        return

    from app.main import app

    app.mount("/", StaticFiles(directory=args.frontend, html=True), name="studio")
    uvicorn.run(AcessoDoStudio(app, senha), host="127.0.0.1", port=args.porta, access_log=False)


if __name__ == "__main__":
    main()
