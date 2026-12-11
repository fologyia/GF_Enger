"""Inicia, acompanha e cancela as buscas do Montador."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status

from app.calculo.formulas import montador
from app.calculo.formulas.executor_busca import ExecutorDeBuscas, FilaOcupada
from app.dependencias_de_conta import UsuarioAtual
from app.schemas import buscas as s

router = APIRouter(prefix="/formulas/search", tags=["montador"])


def _executor(request: Request) -> ExecutorDeBuscas:
    executor: ExecutorDeBuscas = request.app.state.executor_de_buscas
    return executor


@router.post("/options")
def opcoes(pedido: s.PedidoDeOpcoes) -> s.OpcoesDeBusca:
    try:
        return montador.opcoes_de_busca(pedido)
    except montador.ErroDoMontador as erro:
        raise HTTPException(422, str(erro)) from erro


@router.post("", status_code=status.HTTP_202_ACCEPTED)
def iniciar(request: Request, pedido: s.PedidoDeBusca, conta: UsuarioAtual) -> s.BuscaEmAndamento:
    try:
        montador.parte(pedido.parte)
        return _executor(request).iniciar(pedido, dono_id=conta.id)
    except montador.ErroDoMontador as erro:
        raise HTTPException(422, str(erro)) from erro
    except FilaOcupada as erro:
        raise HTTPException(429, str(erro)) from erro


@router.get("/{busca_id}")
def consultar(request: Request, busca_id: str, conta: UsuarioAtual) -> s.BuscaEmAndamento:
    busca = _executor(request).consultar(busca_id, dono_id=conta.id)
    if busca is None:
        raise HTTPException(404, "Busca não encontrada.")
    return busca


@router.delete("/{busca_id}")
def cancelar(request: Request, busca_id: str, conta: UsuarioAtual) -> s.BuscaEmAndamento:
    busca = _executor(request).cancelar(busca_id, dono_id=conta.id)
    if busca is None:
        raise HTTPException(404, "Busca não encontrada.")
    return busca
