from fastapi import APIRouter

from app.api.v1 import conjuntos, vigas

router = APIRouter()
router.include_router(conjuntos.router)
router.include_router(vigas.router)
