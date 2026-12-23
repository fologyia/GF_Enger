from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.v1 import contas, projetos, registros, secoes, sistema
from app.dependencias_de_conta import UsuarioAtual
from app.modules.liberacao import Acesso
from app.modules.plataforma import backup_api, bibliotecas_api, projeto_api, recentes, tecnico_api
from app.repositories.banco import Banco
from app.schemas.modulos import AreaDeTrabalho, ModuloDoCatalogo
from app.schemas.projetos import DocumentoRecente

router_publico = APIRouter()
router_publico.include_router(sistema.router_publico)
router_publico.include_router(contas.router_publico)
router = APIRouter()
router.include_router(contas.router)
router.include_router(sistema.router)
router.include_router(projeto_api.router)
router.include_router(tecnico_api.router)
router.include_router(projetos.router)
router.include_router(secoes.router)
router.include_router(registros.router)
router.include_router(bibliotecas_api.router)
router.include_router(backup_api.router)


@router.get("/platform/modules", tags=["plataforma"], response_model=list[ModuloDoCatalogo])
def listar_modulos(response: Response, acesso: Acesso) -> list[ModuloDoCatalogo]:
    """Catálogo de módulos e ferramentas do Studio, na ordem de navegação."""
    response.headers["Cache-Control"] = "private, no-store"
    saida = []
    for modulo in acesso.catalogo:
        motivo = acesso.motivo(modulo.id)
        dados = modulo.model_dump()
        if modulo.id == "plataforma" and not acesso.administrador:
            dados["ferramentas"] = [f for f in modulo.ferramentas if f.id != "administracao"]
        saida.append(ModuloDoCatalogo(**dados, liberado=motivo is None, motivo_bloqueio=motivo))
    return saida


@router.get("/platform/recent", tags=["plataforma"], response_model=list[DocumentoRecente])
def listar_recentes(
    banco: Banco, conta: UsuarioAtual, acesso: Acesso, area: AreaDeTrabalho | None = None,
    project: str | None = None, limit: Annotated[int, Query(ge=1, le=20)] = 4,
) -> list[DocumentoRecente]:
    """Os últimos documentos em que a conta mexeu, de todas as áreas ou de uma."""
    return recentes.listar(banco, conta, acesso, area=area, projeto_id=project, limite=limit)
