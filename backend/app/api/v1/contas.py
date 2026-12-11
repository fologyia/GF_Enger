"""Entrada, conta corrente e Administração da plataforma."""

from fastapi import APIRouter, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.dependencias_de_conta import Administrador, Configuracao, Token, UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import contas
from app.modules.liberacao import Acesso
from app.repositories.banco import Banco
from app.schemas import contas as s

router_publico = APIRouter(prefix="/auth", tags=["contas"])
router = APIRouter(tags=["contas"])


@router_publico.post("/login")
def entrar(
    pedido: Request, resposta: Response, dados: s.Credenciais, banco: Banco, config: Configuracao, token: Token,
) -> s.SessaoPublica:
    if config.modo_de_acesso != "online":
        raise FalhaDaApi(409, "conta_local_direta", "O Studio local abre diretamente na conta local.")
    pedido.app.state.limite_de_login.contar(pedido.client.host if pedido.client else "")
    conta, novo = contas.entrar(banco, dados.email, dados.senha.get_secret_value(), token)
    resposta.set_cookie(
        contas.COOKIE, novo, max_age=int(contas.DURACAO_DA_SESSAO.total_seconds()),
        secure=True, httponly=True, samesite="strict", path="/",
    )
    return s.SessaoPublica(conta=s.ContaPublica.model_validate(conta), local=False)


@router.get("/auth/session")
def consultar(conta: UsuarioAtual, config: Configuracao) -> s.SessaoPublica:
    return s.SessaoPublica(conta=s.ContaPublica.model_validate(conta), local=config.modo_de_acesso == "local")


@router.post("/auth/logout", status_code=204)
def sair(token: Token, banco: Banco, _conta: UsuarioAtual) -> Response:
    if token:
        contas.sair(banco, token)
    resposta = Response(status_code=204)
    resposta.delete_cookie(contas.COOKIE, secure=True, httponly=True, samesite="strict", path="/")
    return resposta


@router.put("/auth/language")
def definir_idioma(dados: s.PreferenciaDeIdioma, conta: UsuarioAtual, banco: Banco) -> s.ContaPublica:
    conta.idioma = dados.idioma
    banco.commit()
    return s.ContaPublica.model_validate(conta)


@router.get("/admin/accounts")
def listar(_admin: Administrador, banco: Banco, acesso: Acesso) -> s.QuadroDeContas:
    liberacoes: dict[str, list[str]] = {}
    for item in banco.scalars(select(t.Liberacao).order_by(t.Liberacao.modulo)):
        liberacoes.setdefault(item.usuario_id, []).append(item.modulo)
    return s.QuadroDeContas(
        politica=acesso.politica,
        contas=[
            s.ContaAdministrada(
                id=conta.id, email=conta.email, papel=conta.papel, idioma=conta.idioma, modulos=liberacoes.get(conta.id, []),
            )
            for conta in banco.scalars(select(t.Usuario).order_by(t.Usuario.email))
        ],
    )


@router.post("/admin/accounts", status_code=201)
def cadastrar(dados: s.ContaNova, banco: Banco, _admin: Administrador) -> s.ContaPublica:
    nova = contas.criar_conta(banco, dados.email, dados.senha.get_secret_value(), dados.papel)
    return s.ContaPublica.model_validate(nova)


@router.put("/admin/accounts/{usuario_id}/modules")
def atualizar_modulos(
    usuario_id: str, dados: s.ModulosLiberados, banco: Banco, _admin: Administrador, acesso: Acesso,
) -> s.ModulosLiberados:
    conta = banco.scalar(select(t.Usuario).where(t.Usuario.id == usuario_id).with_for_update())
    if conta is None:
        raise FalhaDaApi(404, "conta_nao_encontrada", "Conta não encontrada.")
    modulos = set(dados.modulos)
    conhecidos = {modulo.id for modulo in acesso.catalogo if modulo.id != "plataforma"}
    if not modulos <= conhecidos:
        raise FalhaDaApi(422, "modulo_invalido", "Escolha apenas módulos de engenharia do catálogo.")
    banco.execute(delete(t.Liberacao).where(t.Liberacao.usuario_id == usuario_id))
    banco.add_all(t.Liberacao(usuario_id=usuario_id, modulo=modulo) for modulo in modulos)
    banco.commit()
    return s.ModulosLiberados(modulos=sorted(modulos))


@router.put("/admin/module-policy")
def definir_politica(dados: s.ConfiguracaoDeLiberacao, banco: Banco, _admin: Administrador) -> s.ConfiguracaoDeLiberacao:
    banco.merge(t.ConfiguracaoDeAcesso(id=1, politica=dados.politica))
    try:
        banco.commit()
    except IntegrityError:
        banco.rollback()
        banco.merge(t.ConfiguracaoDeAcesso(id=1, politica=dados.politica))
        banco.commit()
    return dados
