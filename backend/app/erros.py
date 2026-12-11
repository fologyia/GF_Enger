"""Publica erros da API com um código independente da mensagem."""

from typing import cast

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.schemas.erros import ErroDaApi

RESPOSTA_DE_ERRO = {"model": ErroDaApi, "description": "Falha da API com código e mensagem em português."}
_FALHAS_HTTP = {
    400: ("requisicao_invalida", "A requisição não é válida."),
    401: ("autenticacao_necessaria", "Identifique-se para continuar."),
    403: ("acesso_negado", "Acesso negado."),
    404: ("nao_encontrado", "O recurso solicitado não foi encontrado."),
    405: ("metodo_nao_permitido", "Este método não é aceito."),
    500: ("erro_interno", "Ocorreu um erro interno."),
}


class FalhaDaApi(HTTPException):
    def __init__(self, status: int, codigo: str, mensagem: str, **parametros: str | int) -> None:
        super().__init__(status_code=status, detail=mensagem)
        self.codigo = codigo
        self.parametros = parametros


async def _erro_http(_pedido: Request, excecao: Exception) -> JSONResponse:
    erro = cast(HTTPException, excecao)
    detail = erro.detail
    if isinstance(erro, FalhaDaApi):
        codigo, mensagem, parametros = erro.codigo, str(detail), erro.parametros
    elif isinstance(detail, str) and detail != HTTPException(erro.status_code).detail:
        # Os motores e adaptadores ainda emitem diagnósticos livres em português.
        codigo, mensagem, parametros = "mensagem_da_operacao", detail, {}
    else:
        codigo, mensagem = _FALHAS_HTTP.get(erro.status_code, ("falha_http", "Não foi possível concluir o pedido."))
        parametros = {}
    corpo = ErroDaApi(codigo=codigo, mensagem=mensagem, parametros=parametros, detail=detail)
    return JSONResponse(corpo.model_dump(mode="json"), status_code=erro.status_code, headers=erro.headers)


async def _erro_de_validacao(pedido: Request, excecao: Exception) -> JSONResponse:
    erro = cast(RequestValidationError, excecao)
    detalhes = erro.errors()
    if pedido.url.path in {"/api/v1/auth/login", "/api/v1/admin/accounts"}:
        detalhes = [{k: v for k, v in item.items() if k not in {"input", "ctx"}} for item in detalhes]
    corpo = ErroDaApi(
        codigo="validacao_requisicao", mensagem="Os dados enviados são inválidos.",
        parametros={}, detail=jsonable_encoder(detalhes),
    )
    return JSONResponse(corpo.model_dump(mode="json"), status_code=422)


def registrar_erros(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, _erro_http)
    app.add_exception_handler(RequestValidationError, _erro_de_validacao)
