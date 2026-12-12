"""Fundos e marcas de Análise sobre desenho."""

import binascii
from collections.abc import Callable
from typing import Annotated, Any

from fastapi import APIRouter, File, HTTPException, Query, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, FiniteFloat

from app.calculo import analise_desenho as analise
from app.config import settings
from app.schemas import analise_desenho as s

router = APIRouter(prefix="/drawing-analysis", tags=["análise sobre desenho"])


class PrintColado(BaseModel):
    imagem: str


class FundoDeEsboco(BaseModel):
    nome: str
    letras: dict[str, FiniteFloat] = {}


def _executar[T](funcao: Callable[..., T], *args: Any) -> T:
    try:
        return funcao(*args)
    except analise.ErroDeDesenho as erro:
        raise HTTPException(422, str(erro)) from erro


@router.get("/sources", response_model=s.FontesDeAnalise)
def fontes() -> s.FontesDeAnalise:
    return analise.fontes()


async def _ler(arquivo: UploadFile) -> bytes:
    maximo = settings.obter().max_upload
    conteudo = await arquivo.read(maximo + 1)
    if len(conteudo) > maximo:
        raise HTTPException(413, "Arquivo grande demais.")
    return conteudo


@router.post("/background/import", response_model=s.FundoImportado)
async def abrir_fundo(
    arquivo: Annotated[UploadFile, File()],
    pagina: Annotated[int, Query(ge=1)] = 1,
    camadas: Annotated[list[str] | None, Query()] = None,
) -> s.FundoImportado:
    conteudo = await _ler(arquivo)
    return await run_in_threadpool(
        _executar, analise.importar, arquivo.filename or "desenho", conteudo, pagina, camadas
    )


@router.post("/background/layers", response_model=s.CamadasDoDxf)
async def camadas_do_dxf(arquivo: Annotated[UploadFile, File()]) -> s.CamadasDoDxf:
    """As camadas de um DXF, para abrir só as da peça quando ele passa de 600 curvas."""
    conteudo = await _ler(arquivo)
    camadas = await run_in_threadpool(_executar, analise.camadas_do_dxf, conteudo)
    return s.CamadasDoDxf(camadas=list(camadas), maximo_de_curvas=analise.MAX_CURVAS)


@router.post("/background/paste", response_model=s.FundoImportado)
def colar_fundo(pedido: PrintColado) -> s.FundoImportado:
    if len(pedido.imagem) > 4 * ((settings.obter().max_upload + 2) // 3) + 64:
        raise HTTPException(413, "Imagem grande demais.")
    try:
        return _executar(analise.colar, pedido.imagem)
    except binascii.Error as erro:
        raise HTTPException(422, "O conteúdo colado não é uma imagem válida.") from erro


@router.post("/background/sketch", response_model=s.FundoImportado)
def fundo_de_esboco(pedido: FundoDeEsboco) -> s.FundoImportado:
    return _executar(analise.esboco, pedido.nome, pedido.letras)


@router.post("/evaluate", response_model=list[s.MarcaAnalisada])
def calcular(pedido: s.PedidoDeAnalise) -> list[s.MarcaAnalisada]:
    return _executar(analise.analisar, pedido)


@router.post("/sketch/limit", response_model=s.LimiteDoEsboco)
def limite_do_esboco(pedido: s.PedidoDeLimiteDoEsboco) -> s.LimiteDoEsboco:
    return _executar(analise.limite, pedido)


@router.post("/report", response_class=Response)
def relatorio(pedido: s.PedidoDeRelatorio) -> Response:
    if not pedido.marcas:
        raise HTTPException(422, "Acrescente uma marca antes de baixar o relatório.")
    return Response(
        _executar(analise.relatorio, pedido, pedido.figuras),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="analise-sobre-desenho.docx"'},
    )


@router.post("/frame-forces", response_model=s.EsforcosDaEstrutura)
def esforcos_da_estrutura(pedido: s.PedidoDeEsforcos) -> s.EsforcosDaEstrutura:
    """Os esforços de uma estrutura de Estruturas, para puxar a força de um pino ou de uma peça."""
    return _executar(analise.esforcos_da_estrutura, pedido)


@router.post("/to-assembly", response_model=s.MarcaNoMontador)
def para_o_montador(pedido: s.PedidoParaOMontador) -> s.MarcaNoMontador:
    """"Abrir no Montador": a marca vira uma montagem com os mesmos números."""
    return _executar(analise.para_o_montador, pedido, pedido.marca)
