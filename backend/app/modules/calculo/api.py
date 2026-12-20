from fastapi import APIRouter, Depends

from app.api.v1 import analise_desenho, buscas, montador
from app.modules.liberacao import exigir_um_dos

router = APIRouter()
router.include_router(buscas.router)
router.include_router(analise_desenho.router)

# A folha das Fórmulas usa a prancheta do Montador: serve a quem tem um dos dois módulos.
router_publico = APIRouter(dependencies=[Depends(exigir_um_dos("calculo", "formulas"))])
router_publico.include_router(montador.router)
