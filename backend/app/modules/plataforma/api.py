from typing import cast

from fastapi import APIRouter, Request

from app.api.v1 import projetos, secoes, sistema
from app.schemas.modulos import ManifestoDeModulo

router = APIRouter()
router.include_router(sistema.router)
router.include_router(projetos.router)
router.include_router(secoes.router)


@router.get("/platform/modules", tags=["plataforma"], response_model=list[ManifestoDeModulo])
def listar_modulos(request: Request) -> tuple[ManifestoDeModulo, ...]:
    """Catálogo de módulos e ferramentas do Studio, na ordem de navegação."""
    return cast(tuple[ManifestoDeModulo, ...], request.app.state.catalogo_de_modulos)
