"""As rotas de Térmica, uma ferramenta migrada por arquivo."""

from fastapi import APIRouter

from app.modules.termica import calor_api, circuito_api

router = APIRouter()
router.include_router(circuito_api.router)
router.include_router(calor_api.router)
