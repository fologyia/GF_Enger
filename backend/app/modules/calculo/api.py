from fastapi import APIRouter

from app.api.v1 import analise_desenho, buscas, montador
from app.modules.calculo import formulas_de_artigos_api

router = APIRouter()
router.include_router(montador.router)
router.include_router(buscas.router)
router.include_router(formulas_de_artigos_api.router)
router.include_router(analise_desenho.router)
