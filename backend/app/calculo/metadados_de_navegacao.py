"""Metadados do menu original para o catálogo do Studio."""

from dataclasses import dataclass
from pathlib import PurePosixPath

from core.navegacao import MENU, VISAO_GERAL


@dataclass(frozen=True)
class PaginaOriginal:
    titulo: str
    secao: str
    outros_nomes: tuple[str, ...]


PAGINAS = {
    PurePosixPath(item.pagina).stem: PaginaOriginal(item.titulo, item.secao or grupo.nome, item.outros_nomes)
    for grupo in MENU
    for item in grupo.itens
}
PAGINAS[PurePosixPath(VISAO_GERAL.pagina).stem] = PaginaOriginal(
    VISAO_GERAL.titulo, "Workspace", VISAO_GERAL.outros_nomes
)
