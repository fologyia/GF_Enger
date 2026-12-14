"""As rotas de Fluidos, uma ferramenta migrada por arquivo."""

from fastapi import APIRouter

from app.modules.fluidos import rede_api, tanques_api

router = APIRouter()
router.include_router(rede_api.router)
router.include_router(tanques_api.router)
