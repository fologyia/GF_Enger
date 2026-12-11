"""A política do servidor para a conta da requisição."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Literal, cast

from fastapi import Depends, HTTPException, Request

from app.config import settings
from app.schemas.modulos import ErroDeLiberacao, ManifestoDeModulo

RESPOSTA_DE_BLOQUEIO = {"model": ErroDeLiberacao, "description": "Módulo não liberado para esta conta."}


def liberacoes_da_conta() -> frozenset[str]:
    """Ponto de integração com o provedor de sessão e de liberações da frente A3."""
    return frozenset()


@dataclass(frozen=True)
class AcessoAosModulos:
    politica: Literal["todos", "por_conta"]
    liberacoes: frozenset[str]
    catalogo: tuple[ManifestoDeModulo, ...]

    def motivo(self, id_do_modulo: str) -> str | None:
        if self.politica == "todos" or id_do_modulo == "plataforma" or id_do_modulo in self.liberacoes:
            return None
        titulo = next((m.titulo.pt_br for m in self.catalogo if m.id == id_do_modulo), id_do_modulo)
        return f"Módulo {titulo} não liberado para esta conta"

    def exigir(self, id_do_modulo: str) -> None:
        if motivo := self.motivo(id_do_modulo):
            raise HTTPException(status_code=403, detail=motivo)

    def modulo_do_documento(self, tipo: str) -> str | None:
        return next(
            (m.id for m in self.catalogo if any(tipo in f.tipos_documento for f in m.ferramentas)),
            None,
        )


def acesso_aos_modulos(
    request: Request,
    configuracao: Annotated[settings.Configuracao, Depends(settings.obter)],
    liberacoes: Annotated[frozenset[str], Depends(liberacoes_da_conta)],
) -> AcessoAosModulos:
    catalogo = cast(tuple[ManifestoDeModulo, ...], request.app.state.catalogo_de_modulos)
    return AcessoAosModulos(configuracao.politica_de_modulos, liberacoes, catalogo)


Acesso = Annotated[AcessoAosModulos, Depends(acesso_aos_modulos)]


def exigir_modulo(id_do_modulo: str) -> Callable[[AcessoAosModulos], None]:
    def conferir(acesso: Acesso) -> None:
        acesso.exigir(id_do_modulo)

    return conferir
