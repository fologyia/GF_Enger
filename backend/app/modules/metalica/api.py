"""As rotas da Estrutura metálica, uma ferramenta migrada por arquivo."""

from fastapi import APIRouter

from app.modules.metalica import colunas_api, vigas_de_piso_api

router = APIRouter()
router.include_router(vigas_de_piso_api.router)
router.include_router(colunas_api.router)
