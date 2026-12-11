"""Vigas e eixos: a barra reta desenhada, resolvida pelo núcleo do programa original."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel

from app.calculo import vigas
from app.modules import vigas as memorial_da_viga
from app.schemas import vigas as v

router = APIRouter(prefix="/beams", tags=["vigas"])
MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@router.post("/solve", response_model=v.ResultadoDaViga)
def resolver(modelo: v.ModeloDaViga) -> v.ResultadoDaViga:
    """Reações, diagramas, extremos, tensões, flecha e envoltória; com erro, o item culpado e o motivo."""
    return vigas.resolver(modelo)


@router.post("/section", response_model=v.SecaoNaViga)
def secao(pedido: v.PedidoDeSecaoNaViga) -> v.SecaoNaViga:
    """A consulta numa seção x: esforços, tensões, fadiga e as contas do Montador que ela preenche."""
    try:
        return vigas.secao_em(pedido)
    except vigas.ErroDoModelo as erro:
        raise HTTPException(422, erro.mensagem) from None


@router.post("/from-text", response_model=v.ModeloDaViga)
def do_texto(pedido: v.PedidoDeTexto) -> v.ModeloDaViga:
    """O modelo em texto (a linguagem do programa original) vira o desenho."""
    try:
        return vigas.do_texto(pedido.texto)
    except vigas.ErroDoModelo as erro:
        raise HTTPException(422, erro.mensagem) from None


@router.get("/examples", response_model=list[v.ModeloDeViga])
def exemplos() -> list[v.ModeloDeViga]:
    return vigas.modelos_prontos()


@router.get("/options", response_model=v.OpcoesDaViga)
def opcoes() -> v.OpcoesDaViga:
    """Os materiais prontos, os do catálogo e os perfis (com as seções salvas)."""
    return vigas.opcoes()


class PedidoDeMemorialDaViga(BaseModel):
    nome: str = "Viga"
    modelo: v.ModeloDaViga


@router.post("/report/docx", response_class=Response,
             responses={200: {"content": {MIME_DOCX: {}}, "description": "Memorial da barra em Word"}})
def memorial(pedido: PedidoDeMemorialDaViga) -> Response:
    try:
        conteudo = memorial_da_viga.memorial(pedido.nome, pedido.modelo)
    except vigas.ErroDoModelo as erro:
        raise HTTPException(422, erro.mensagem) from None
    return Response(conteudo, media_type=MIME_DOCX)
