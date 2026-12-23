"""Contrato reutilizável da cena 3D em Modelo estrutural."""

from typing import Literal

from fastapi import APIRouter, Depends, Response

from app.calculo import cenas, modelo_importacao, nucleo
from app.modules.liberacao import RESPOSTA_DE_BLOQUEIO, exigir_modulo
from app.modules.modelo import estruturas_api, projeto_api
from app.schemas.cenas import CenaEmJson, CenaParaVisualizar, PedidoDeFigura3D

_MIME_WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

_cenas = APIRouter(
    prefix="/modelo/scenes", tags=["cena 3D"],
    dependencies=[Depends(exigir_modulo("modelo"))], responses={403: RESPOSTA_DE_BLOQUEIO},
)


@_cenas.get("/example")
def exemplo() -> CenaParaVisualizar:
    return nucleo.executar(cenas.preparar, cenas.exemplo())


@_cenas.post("")
def preparar(cena: CenaEmJson) -> CenaParaVisualizar:
    return nucleo.executar(cenas.importar, cena)


@_cenas.post("/report/docx", response_class=Response, responses={200: {"content": {_MIME_WORD: {}}}})
def memorial(pedido: PedidoDeFigura3D) -> Response:
    return Response(
        nucleo.executar(cenas.word, pedido), media_type=_MIME_WORD,
        headers={"Content-Disposition": 'attachment; filename="modelo-3d.docx"'},
    )


#: A lista dos projetos da área serve a qualquer módulo dela, e não só ao modelo.
router_publico = estruturas_api.router

router = APIRouter()
router.include_router(_cenas)
router.include_router(projeto_api.router)


@router.get("/modelo/macros/{tipo}", response_class=Response)
def macro(tipo: Literal["casos", "lista"]) -> Response:
    nome, dados = nucleo.executar(modelo_importacao.macro_solidworks, tipo)
    return Response(dados, media_type="application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="{nome}"'})
