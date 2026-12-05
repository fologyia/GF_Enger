"""Desenhar seção: modelos prontos e propriedades do esboço."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool

from app.engines import nucleo
from app.modules import secoes
from app.schemas import secoes as s
from core import secao_desenhada as sd

router = APIRouter(prefix="/sections", tags=["desenhar seção"])


def _com_trava(funcao: Any, *args: Any) -> Any:
    with nucleo.TRAVA:
        nucleo.preparar()
        return funcao(*args)


@router.get("/sources", response_model=s.FontesDeSecao)
def fontes() -> dict[str, Any]:
    return {"modelos": secoes.modelos()}


@router.post("/model", response_model=s.EsbocoDoModelo)
async def modelo(pedido: s.PedidoDeModelo) -> dict[str, Any]:
    """O esboço de um modelo pronto (``_aplicar_modelo``) com as medidas dadas, em mm."""
    try:
        esboco = await run_in_threadpool(
            _com_trava, secoes.esboco_do_modelo, pedido.id, pedido.medidas
        )
    except sd.ErroDeSecao as erro:
        raise HTTPException(422, str(erro)) from erro
    return {"esboco": esboco}


@router.post("/evaluate", response_model=s.SecaoAvaliada)
async def avaliar(pedido: s.PedidoDeSecao) -> dict[str, Any]:
    """Partes, problemas e propriedades do esboço, com o motor que gerou cada valor."""
    resultado: dict[str, Any] = await run_in_threadpool(_com_trava, secoes.avaliar, pedido.esboco)
    return {**resultado, "motor": nucleo.procedencia()}
