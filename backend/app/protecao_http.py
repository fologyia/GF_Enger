"""Restringe a conta local e preserva a proteção de origem das gravações."""

from ipaddress import ip_address
from urllib.parse import urlsplit

from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send


def _loopback(host: str) -> bool:
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False


class ProtegerNavegador:
    def __init__(self, app: ASGIApp, *, local: bool, origens_locais: list[str]) -> None:
        self.app = app
        self.local = local
        self.origens_locais = {
            origem.lower() for origem in origens_locais
            if urlsplit(origem).hostname == "localhost" or _loopback(urlsplit(origem).hostname or "")
        }

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def sem_cache(mensagem: Message) -> None:
            if mensagem["type"] == "http.response.start" and (
                not self.local or scope["path"].startswith("/api/")
            ):
                MutableHeaders(scope=mensagem)["Cache-Control"] = "private, no-store"
            await send(mensagem)

        cabecalhos = Headers(scope=scope)
        pedido = Request(scope)
        host = cabecalhos.get("host", "").lower()
        nome = pedido.url.hostname or ""
        pedido.state.loopback = (
            pedido.client is not None and _loopback(pedido.client.host) and
            (nome == "localhost" or _loopback(nome))
        )
        if scope["method"] not in {"GET", "HEAD", "OPTIONS"}:
            origens = {f"https://{host}"}
            if self.local:
                origens.update(self.origens_locais)
                origens.add(f"http://{host}")
            origem = cabecalhos.get("origin")
            if ((origem is not None and origem.lower() not in origens)
                    or cabecalhos.get("sec-fetch-site") in {"cross-site", "same-site"}):
                mensagem = "Use o endereço do Studio para gravar dados."
                await JSONResponse({
                    "codigo": "origem_externa", "mensagem": mensagem, "parametros": {}, "detail": mensagem,
                }, status_code=403)(scope, receive, sem_cache)
                return

        await self.app(scope, receive, sem_cache)
