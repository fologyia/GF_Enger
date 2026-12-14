from fastapi import APIRouter, Response

from app.api.v1 import projetos, registros, secoes, sistema
from app.modules.liberacao import Acesso
from app.schemas.modulos import ModuloDoCatalogo

router = APIRouter()
router.include_router(sistema.router)
router.include_router(projetos.router)
router.include_router(secoes.router)
router.include_router(registros.router)


@router.get("/platform/modules", tags=["plataforma"], response_model=list[ModuloDoCatalogo])
def listar_modulos(response: Response, acesso: Acesso) -> list[ModuloDoCatalogo]:
    """Catálogo de módulos e ferramentas do Studio, na ordem de navegação."""
    response.headers["Cache-Control"] = "private, no-store"
    saida = []
    for modulo in acesso.catalogo:
        motivo = acesso.motivo(modulo.id)
        saida.append(ModuloDoCatalogo(**modulo.model_dump(), liberado=motivo is None, motivo_bloqueio=motivo))
    return saida
