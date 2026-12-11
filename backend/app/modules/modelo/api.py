"""Contrato reutilizável da cena 3D em Modelo estrutural."""

from fastapi import APIRouter, Depends, Response

from app.calculo import cenas, nucleo
from app.modules.liberacao import RESPOSTA_DE_BLOQUEIO, exigir_modulo
from app.schemas.cenas import CenaEmJson, CenaParaVisualizar, PedidoDeFigura3D

_MIME_WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

router = APIRouter(
    prefix="/modelo/scenes", tags=["cena 3D"],
    dependencies=[Depends(exigir_modulo("modelo"))], responses={403: RESPOSTA_DE_BLOQUEIO},
)


@router.get("/example")
def exemplo() -> CenaParaVisualizar:
    return nucleo.executar(cenas.preparar, cenas.exemplo())


@router.post("")
def preparar(cena: CenaEmJson) -> CenaParaVisualizar:
    return nucleo.executar(cenas.importar, cena)


@router.post("/report/docx", response_class=Response, responses={200: {"content": {_MIME_WORD: {}}}})
def memorial(pedido: PedidoDeFigura3D) -> Response:
    return Response(
        nucleo.executar(cenas.word, pedido), media_type=_MIME_WORD,
        headers={"Content-Disposition": 'attachment; filename="modelo-3d.docx"'},
    )
