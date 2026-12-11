"""Identidade de cada pedido, acessível também às rotas dos módulos."""

from typing import Annotated

from fastapi import Depends, Request, Security
from fastapi.security import APIKeyCookie

from app.config import settings
from app.erros import FalhaDaApi
from app.models.tabelas import Usuario
from app.modules import contas
from app.repositories.banco import Banco

Configuracao = Annotated[settings.Configuracao, Depends(settings.obter)]
Token = Annotated[str | None, Security(APIKeyCookie(name=contas.COOKIE, auto_error=False))]


def usuario_atual(pedido: Request, banco: Banco, config: Configuracao, token: Token) -> Usuario:
    if config.modo_de_acesso == "local":
        if not pedido.state.loopback:
            raise FalhaDaApi(403, "conta_local_restrita", "A conta local só abre no próprio computador.")
        conta = banco.get(Usuario, contas.ID_LOCAL)
    else:
        conta = contas.conta_da_sessao(banco, token) if token else None
    if conta is None:
        raise FalhaDaApi(401, "autenticacao_necessaria", "Entre na sua conta para continuar.")
    return conta


UsuarioAtual = Annotated[Usuario, Depends(usuario_atual)]


def exigir_admin(conta: UsuarioAtual) -> Usuario:
    if conta.papel != "admin":
        raise FalhaDaApi(403, "administracao_restrita", "A Administração é restrita a administradores.")
    return conta


Administrador = Annotated[Usuario, Depends(exigir_admin)]
