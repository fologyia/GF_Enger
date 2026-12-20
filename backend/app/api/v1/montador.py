"""Montador de fórmulas: catálogo, conta e arquivos ``montagem/v1``."""

from __future__ import annotations

import time
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.calculo.formulas import conjuntos
from app.calculo.formulas import montador as fachada
from app.config import settings
from app.dependencias_de_conta import Configuracao
from app.modules.formulas import biblioteca as formulas_salvas
from app.repositories import banco
from app.repositories import conjuntos as biblioteca
from app.schemas import montador as s

router = APIRouter(tags=["montador"])
Banco = Annotated[Session, Depends(banco.sessao)]
TIPO_DO_RELATORIO = {
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def _erro(erro: fachada.ErroDoMontador) -> HTTPException:
    return HTTPException(422, str(erro))


@router.get("/components")
def catalogo(sessao: Banco, config: Configuracao, parte: str = "solidos") -> dict[str, Any]:
    """Blocos (com as portas tipadas), grupos, modelos prontos e seletores de unidade."""
    try:
        salvos = biblioteca.listar(sessao, fachada.parte(parte).dominio)
        return fachada.catalogo(parte, [
            *formulas_salvas.para_o_montador(config.data_dir, parte),
            *(conjuntos.catalogar(r.nome, r.versao, r.grafo, r.portas) for r in salvos),
        ])
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro


@router.post("/formulas/groups", response_model=s.VersaoDeConjunto, status_code=201)
def salvar_conjunto(pedido: s.PedidoDeConjunto, sessao: Banco) -> s.VersaoDeConjunto:
    """Guarda uma versão reutilizável do conjunto selecionado, inclusive num subfluxo."""
    try:
        dominio = fachada.parte(pedido.parte).dominio
        conjunto = conjuntos.para_biblioteca(pedido.grafo, pedido.no, dominio)
        registro = biblioteca.salvar(sessao, dominio, conjunto)
    except (conjuntos.ErroDeConjunto, fachada.ErroDoMontador) as erro:
        raise HTTPException(422, str(erro)) from erro
    except IntegrityError as erro:
        sessao.rollback()
        raise HTTPException(409, "Outra versão acabou de ser salva. Tente novamente.") from erro
    return s.VersaoDeConjunto(nome=registro.nome, versao=registro.versao)


@router.post("/formulas/solve", response_model=s.Avaliacao)
async def avaliar(pedido: s.PedidoDeAvaliacao) -> dict[str, Any]:
    """Aplica as ações e faz a conta da montagem com o motor do GBEnger.

    É a mesma sequência de uma rodada da tela original: as letras novas ganham o padrão, os números
    seguem os blocos, a letra pedida é escolhida quando falta, e a resposta sai com a condição que
    manda, o quadro de condições, o passo a passo e os cartões de cada bloco.
    """
    inicio = time.perf_counter()
    acoes = [a.model_dump(exclude_none=True) for a in pedido.acoes]
    try:
        saida = await run_in_threadpool(
            fachada.avaliar, pedido.parte, pedido.estado, acoes, pedido.assinatura_salva, pedido.restauracao,
        )
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro
    saida["milissegundos"] = round((time.perf_counter() - inicio) * 1000.0, 1)
    saida["assinatura_salva"] = pedido.assinatura_salva
    return saida


@router.post("/formulas/import", response_model=s.Avaliacao)
async def importar(
    arquivo: Annotated[UploadFile, File()], parte: str = "solidos"
) -> dict[str, Any]:
    """Abre um arquivo ``mecanica-toolkit/montagem/v1`` (do programa antigo ou do Studio)."""
    conteudo = await arquivo.read(settings.obter().max_upload + 1)
    if len(conteudo) > settings.obter().max_upload:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Arquivo grande demais.")
    inicio = time.perf_counter()
    try:
        saida = await run_in_threadpool(fachada.ler_arquivo, parte, conteudo)
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro
    saida["milissegundos"] = round((time.perf_counter() - inicio) * 1000.0, 1)
    return saida


@router.post("/formulas/export")
async def exportar(pedido: s.PedidoDeExportacao) -> Response:
    """O arquivo que o botão "Salvar" do programa antigo gerava."""
    try:
        conteudo = await run_in_threadpool(fachada.exportar_arquivo, pedido.parte, pedido.estado)
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro
    return Response(
        conteudo,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="montagem.json"'},
    )


@router.post("/formulas/report/{formato}", response_class=Response, responses={
    200: {"content": {tipo: {"schema": {"type": "string", "format": "binary"}}
                      for tipo in TIPO_DO_RELATORIO.values()}},
})
def baixar_relatorio(formato: Literal["docx", "xlsx"], pedido: s.PedidoDeExportacao) -> Response:
    """Baixa a conta completa como relatório Word ou planilha Excel com fórmulas."""
    try:
        conteudo = fachada.exportar_relatorio(
            pedido.parte, pedido.estado, formato, pedido.identificacao, pedido.faixa,
        )
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro
    return Response(
        conteudo,
        media_type=TIPO_DO_RELATORIO[formato],
        headers={"Content-Disposition": f'attachment; filename="montagem.{formato}"'},
    )


@router.post("/formulas/connections/check")
def pode_ligar(pedido: s.PedidoDeLigacao) -> dict[str, bool]:
    """A regra de ligação do núcleo; o editor usa a mesma regra e um teste confere as duas."""
    return {"liga": fachada.pode_ligar(pedido.saida, pedido.entrada)}


@router.post("/formulas/explore")
def explorar(pedido: s.PedidoDeExploracao) -> s.Exploracao:
    """Sensibilidade e curvas da resposta, ou varredura de uma letra escolhida."""
    try:
        return fachada.explorar_resposta(pedido.parte, pedido.estado, pedido.letra)
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro


@router.post("/formulas/compare")
def comparar(pedido: s.PedidoDeComparacao) -> s.Comparacao:
    """Compara a referência A com a montagem atual na unidade escolhida agora."""
    try:
        return fachada.comparar_montagens(pedido)
    except fachada.ErroDoMontador as erro:
        raise _erro(erro) from erro
