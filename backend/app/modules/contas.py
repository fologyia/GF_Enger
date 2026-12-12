"""Contas, senhas e sessões independentes do transporte HTTP."""

from collections import OrderedDict
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from hashlib import scrypt, sha256
from hmac import compare_digest
from secrets import token_bytes, token_urlsafe
from threading import BoundedSemaphore, Lock
from time import monotonic

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.schemas.contas import Papel, Politica

ID_LOCAL = "local"
EMAIL_LOCAL = "local@gbenger.invalid"
COOKIE = "__Host-gbenger-sessao"
DURACAO_DA_SESSAO = timedelta(hours=12)
_LIMITE_SCRYPT = BoundedSemaphore(2)


def _derivar(senha: str, sal: bytes) -> str:
    if not _LIMITE_SCRYPT.acquire(blocking=False):
        raise FalhaDaApi(429, "acesso_tente_de_novo", "Aguarde um instante e tente entrar novamente.")
    try:
        return scrypt(senha.encode(), salt=sal, n=2**15, r=8, p=3, maxmem=64 * 1024**2, dklen=32).hex()
    finally:
        _LIMITE_SCRYPT.release()


def _codificar(senha: str) -> str:
    sal = token_bytes(16)
    return f"scrypt-v1${sal.hex()}${_derivar(senha, sal)}"


@lru_cache(maxsize=1)
def _credencial_ficticia() -> str:
    return _codificar(token_urlsafe(32))


def _confere(senha: str, gravada: str) -> bool:
    versao, sal, resultado = gravada.split("$")
    return versao == "scrypt-v1" and compare_digest(_derivar(senha, bytes.fromhex(sal)), resultado)


def validar_tamanho_da_senha(senha: str) -> None:
    if not 10 <= len(senha) <= 256:
        raise FalhaDaApi(422, "tamanho_da_senha", "A senha precisa ter de 10 a 256 caracteres.")


def criar_conta(banco: Session, email: str, senha: str, papel: Papel) -> t.Usuario:
    email = email.casefold()
    if email == EMAIL_LOCAL or len(email) > 254:
        raise FalhaDaApi(422, "email_indisponivel", "Este e-mail não pode ser usado.")
    validar_tamanho_da_senha(senha)
    conta = t.Usuario(email=email, senha_hash=_codificar(senha), papel=papel)
    banco.add(conta)
    try:
        banco.commit()
    except IntegrityError as erro:
        banco.rollback()
        if banco.scalar(select(t.Usuario.id).where(t.Usuario.email == email)) is not None:
            raise FalhaDaApi(409, "email_cadastrado", "Já existe uma conta com este e-mail.") from erro
        raise
    return conta


def preparar_conta_local(banco: Session) -> None:
    if banco.get(t.Usuario, ID_LOCAL) is not None:
        return
    banco.add(t.Usuario(id=ID_LOCAL, email=EMAIL_LOCAL, papel="admin", senha_hash=None))
    try:
        banco.commit()
    except IntegrityError:
        banco.rollback()
        if banco.get(t.Usuario, ID_LOCAL) is None:
            raise


class LimiteDeLogin:
    """Janela curta por endereço, com quantidade limitada de entradas em memória."""

    def __init__(self) -> None:
        self._janelas: OrderedDict[str, tuple[float, int]] = OrderedDict()
        self._trava = Lock()

    def contar(self, endereco: str) -> None:
        agora = monotonic()
        with self._trava:
            inicio, tentativas = self._janelas.pop(endereco, (agora, 0))
            if agora - inicio >= 60:
                inicio, tentativas = agora, 0
            self._janelas[endereco] = (inicio, tentativas + 1)
            if len(self._janelas) > 4096:
                self._janelas.popitem(last=False)
            if tentativas >= 10:
                raise FalhaDaApi(429, "acesso_tente_de_novo", "Aguarde um instante e tente entrar novamente.")


def hash_do_token(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def _autenticar(banco: Session, email: str, senha: str) -> tuple[t.Usuario, str]:
    conta = banco.scalar(select(t.Usuario).where(t.Usuario.email == email.casefold()))
    gravada = conta.senha_hash if conta else None
    autentica = _confere(senha if len(senha) <= 256 else "", gravada or _credencial_ficticia())
    if conta is None or not gravada or not autentica:
        raise FalhaDaApi(401, "credenciais_invalidas", "E-mail ou senha inválidos.")
    return conta, gravada


def trocar_senha(banco: Session, email: str, atual: str, nova: str) -> t.Usuario:
    validar_tamanho_da_senha(nova)
    conta, anterior = _autenticar(banco, email, atual)
    alterada = banco.scalar(
        update(t.Usuario).where(t.Usuario.id == conta.id, t.Usuario.senha_hash == anterior)
        .values(senha_hash=_codificar(nova)).returning(t.Usuario.id),
    )
    if alterada is None:
        banco.rollback()
        raise FalhaDaApi(409, "senha_alterada", "A senha mudou durante a operação. Tente novamente.")
    banco.execute(delete(t.Sessao).where(t.Sessao.usuario_id == alterada))
    banco.commit()
    return conta


def entrar(banco: Session, email: str, senha: str, token_anterior: str | None) -> tuple[t.Usuario, str]:
    conta, gravada = _autenticar(banco, email, senha)
    # Confirma a senha sob a mesma trava de escrita que a troca usa, antes de gravar a sessão.
    confirmada = banco.scalar(
        update(t.Usuario).where(t.Usuario.id == conta.id, t.Usuario.senha_hash == gravada)
        .values(senha_hash=t.Usuario.senha_hash).returning(t.Usuario.id),
    )
    if confirmada is None:
        banco.rollback()
        raise FalhaDaApi(401, "credenciais_invalidas", "E-mail ou senha inválidos.")
    agora = datetime.now(UTC)
    banco.execute(delete(t.Sessao).where(t.Sessao.expira_em <= agora))
    if token_anterior:
        banco.execute(delete(t.Sessao).where(t.Sessao.token_hash == hash_do_token(token_anterior)))
    token = token_urlsafe(32)
    banco.add(t.Sessao(token_hash=hash_do_token(token), usuario_id=conta.id, expira_em=agora + DURACAO_DA_SESSAO))
    banco.commit()
    return conta, token


def conta_da_sessao(banco: Session, token: str) -> t.Usuario | None:
    return banco.scalar(
        select(t.Usuario).join(t.Sessao, t.Sessao.usuario_id == t.Usuario.id)
        .where(t.Sessao.token_hash == hash_do_token(token), t.Sessao.expira_em > datetime.now(UTC))
    )


def sair(banco: Session, token: str) -> None:
    banco.execute(delete(t.Sessao).where(t.Sessao.token_hash == hash_do_token(token)))
    banco.commit()


def politica_atual(banco: Session, inicial: Politica) -> Politica:
    conf = banco.get(t.ConfiguracaoDeAcesso, 1)
    return conf.politica if conf else inicial
