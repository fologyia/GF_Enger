"""A política do servidor para a conta da requisição."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Literal, cast

from fastapi import Depends, Request
from sqlalchemy import select

from app.dependencias_de_conta import Configuracao, UsuarioAtual
from app.erros import FalhaDaApi
from app.models.tabelas import Liberacao
from app.modules.contas import politica_atual
from app.repositories.banco import Banco
from app.schemas.modulos import ErroDeLiberacao, ManifestoDeModulo

RESPOSTA_DE_BLOQUEIO = {"model": ErroDeLiberacao, "description": "Módulo não liberado para esta conta."}


def liberacoes_da_conta(conta: UsuarioAtual, banco: Banco) -> frozenset[str]:
    return frozenset(banco.scalars(select(Liberacao.modulo).where(Liberacao.usuario_id == conta.id)))


@dataclass(frozen=True)
class AcessoAosModulos:
    politica: Literal["todos", "por_conta"]
    liberacoes: frozenset[str]
    catalogo: tuple[ManifestoDeModulo, ...]
    administrador: bool

    def motivo(self, id_do_modulo: str) -> str | None:
        if self.politica == "todos" or id_do_modulo == "plataforma" or id_do_modulo in self.liberacoes:
            return None
        titulo = next((m.titulo.pt_br for m in self.catalogo if m.id == id_do_modulo), id_do_modulo)
        return f"Módulo {titulo} não liberado para esta conta"

    def exigir(self, id_do_modulo: str) -> None:
        if motivo := self.motivo(id_do_modulo):
            titulo = next((m.titulo for m in self.catalogo if m.id == id_do_modulo), None)
            raise FalhaDaApi(
                403, "modulo_bloqueado", motivo, modulo=id_do_modulo,
                titulo_pt_br=titulo.pt_br if titulo else id_do_modulo, titulo_en=titulo.en if titulo else id_do_modulo,
            )

    def modulo_do_documento(self, tipo: str) -> str | None:
        return next(
            (m.id for m in self.catalogo if any(tipo in f.tipos_documento for f in m.ferramentas)),
            None,
        )


def acesso_aos_modulos(
    request: Request,
    configuracao: Configuracao,
    banco: Banco,
    conta: UsuarioAtual,
    liberacoes: Annotated[frozenset[str], Depends(liberacoes_da_conta)],
) -> AcessoAosModulos:
    catalogo = cast(tuple[ManifestoDeModulo, ...], request.app.state.catalogo_de_modulos)
    return AcessoAosModulos(
        politica_atual(banco, configuracao.politica_de_modulos), liberacoes, catalogo, conta.papel == "admin",
    )


Acesso = Annotated[AcessoAosModulos, Depends(acesso_aos_modulos)]


def exigir_modulo(id_do_modulo: str) -> Callable[[AcessoAosModulos], None]:
    def conferir(acesso: Acesso) -> None:
        acesso.exigir(id_do_modulo)

    return conferir


def exigir_um_dos(*ids_de_modulo: str) -> Callable[[AcessoAosModulos], None]:
    """Libera quem tem qualquer um dos módulos; o bloqueio fala do primeiro."""

    def conferir(acesso: Acesso) -> None:
        if all(acesso.motivo(id_) for id_ in ids_de_modulo):
            acesso.exigir(ids_de_modulo[0])

    return conferir
