"""Desenhar seção: modelos prontos e propriedades do esboço."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from fastapi.concurrency import run_in_threadpool

from app.config import settings
from app.engines import nucleo
from app.modules import secoes
from app.schemas import secoes as s
from core import esboco_dxf as ed
from core import secao_desenhada as sd
from core import section_catalog as catalogo

router = APIRouter(prefix="/sections", tags=["desenhar seção"])


def _com_trava(funcao: Any, *args: Any) -> Any:
    with nucleo.TRAVA:
        nucleo.preparar()
        return funcao(*args)


@router.get("/sources", response_model=s.FontesDeSecao)
def fontes() -> dict[str, Any]:
    """Modelos prontos, perfis do catálogo, seções salvas e os lados para encostar um perfil."""

    def ler() -> dict[str, Any]:
        return {
            "modelos": secoes.modelos(),
            "perfis": secoes.perfis(),
            "salvas": secoes.salvas(),
            "lados": secoes.lados(),
        }

    return dict(_com_trava(ler))


@router.post("/profile", response_model=s.EsbocoComAviso)
async def perfil(pedido: s.PedidoDePerfil) -> dict[str, Any]:
    """Põe um perfil do catálogo no desenho, encostado no lado escolhido (``_por_perfil``)."""
    try:
        esboco, aviso = await run_in_threadpool(
            _com_trava, secoes.por_perfil, pedido.esboco, pedido.nome, pedido.lado
        )
    except (sd.ErroDeSecao, catalogo.ErroDeCatalogo, KeyError) as erro:
        raise HTTPException(422, str(erro)) from erro
    return {"esboco": esboco, "aviso": aviso}


@router.post("/saved/open", response_model=s.EsbocoComAviso)
async def abrir_salva(pedido: s.PedidoDePerfil) -> dict[str, Any]:
    """Abre uma seção salva no catálogo (``_abrir_salva``)."""
    try:
        esboco, configuracoes, aviso = await run_in_threadpool(
            _com_trava, secoes.abrir_salva, pedido.nome
        )
    except (sd.ErroDeSecao, catalogo.ErroDeCatalogo, KeyError) as erro:
        raise HTTPException(422, str(erro)) from erro
    return {"esboco": esboco, "aviso": aviso, "configuracoes": configuracoes}


@router.post("/catalog", response_model=dict[str, str])
async def salvar(pedido: s.PedidoDeSalvar) -> dict[str, str]:
    """Grava a seção no catálogo de perfis (``_salvar``): passa a aparecer nas listas de perfis."""
    erro = await run_in_threadpool(
        _com_trava, secoes.salvar_no_catalogo, pedido.nome, pedido.esboco, pedido.configuracoes
    )
    if erro:
        raise HTTPException(422, erro)
    return {"nome": pedido.nome}


async def _ler_dxf(arquivo: UploadFile) -> bytes:
    conteudo = await arquivo.read(settings.obter().max_upload + 1)
    if len(conteudo) > settings.obter().max_upload:
        raise HTTPException(413, "Arquivo grande demais.")
    if (arquivo.filename or "").lower().endswith(".dwg"):
        raise HTTPException(422, "DWG é formato fechado: salve como DXF no seu CAD.")
    return conteudo


@router.post("/dxf/layers", response_model=list[str])
async def camadas(arquivo: Annotated[UploadFile, File()]) -> list[str]:
    """As camadas com geometria do DXF (``_ao_escolher_dxf``)."""
    conteudo = await _ler_dxf(arquivo)
    try:
        return list(await run_in_threadpool(_com_trava, secoes.camadas_do_dxf, conteudo))
    except ed.ErroDeDxf as erro:
        raise HTTPException(422, str(erro)) from erro


@router.post("/dxf/open", response_model=s.EsbocoComAviso)
async def abrir_dxf(
    arquivo: Annotated[UploadFile, File()],
    camadas: Annotated[list[str], Form()],
    origem: Annotated[bool, Form()] = True,
) -> dict[str, Any]:
    """Abre o DXF no esboço com as camadas escolhidas (``_abrir_dxf``)."""
    conteudo = await _ler_dxf(arquivo)
    try:
        esboco, aviso = await run_in_threadpool(
            _com_trava,
            secoes.abrir_dxf,
            arquivo.filename or "desenho.dxf",
            conteudo,
            camadas,
            origem,
        )
    except ed.ErroDeDxf as erro:
        raise HTTPException(422, str(erro)) from erro
    return {"esboco": esboco, "aviso": aviso}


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


@router.post("/stresses", response_model=s.TensoesDaSecao)
async def tensoes(pedido: s.PedidoDeTensoes) -> dict[str, Any]:
    """Tensões na seção para os esforços dados (``_tensoes``): mapas, verificações, junções e pontos."""
    try:
        resultado: dict[str, Any] = await run_in_threadpool(
            _com_trava, secoes.tensoes, pedido.esboco, pedido.esforcos.model_dump()
        )
    except sd.ErroDeSecao as erro:
        raise HTTPException(422, str(erro)) from erro
    return {**resultado, "motor": nucleo.procedencia()}


def _validar(funcao: Any, *args: Any) -> Any:
    try:
        return _com_trava(funcao, *args)
    except (ValueError, sd.ErroDeSecao) as erro:
        raise HTTPException(422, str(erro)) from erro


@router.post("/test")
async def testar(pedido: s.PedidoDeTeste) -> dict[str, Any]:
    """Testar o desenho: situação, até onde vai cada letra, regras e configurações."""
    resultado: dict[str, Any] = await run_in_threadpool(
        _validar, secoes.teste_do_desenho, pedido.esboco, pedido.configuracoes
    )
    return resultado


@router.post("/sweep")
async def varrer(pedido: s.PedidoDeVarredura) -> dict[str, Any]:
    """As medidas da seção ao longo da faixa de uma letra (``_varredura``)."""
    resultado: dict[str, Any] = await run_in_threadpool(
        _validar, secoes.varredura, pedido.esboco, pedido.letra
    )
    return resultado


@router.post("/range", response_model=s.EsbocoDoModelo)
async def faixa(pedido: s.PedidoDeFaixa) -> dict[str, Any]:
    """Muda a faixa de teste de uma letra (``_mudar_faixa``); vai junto com a seção salva."""
    esboco = await run_in_threadpool(
        _validar,
        secoes.mudar_faixa,
        pedido.esboco,
        pedido.letra,
        pedido.de,
        pedido.ate,
        pedido.passo,
    )
    return {"esboco": esboco}


@router.post("/rules", response_model=s.EsbocoDoModelo)
async def regras(pedido: s.PedidoDeRegras) -> dict[str, Any]:
    """Aplica as regras de projeto (``_aplicar_regras``): uma inequação por linha."""
    esboco = await run_in_threadpool(_validar, secoes.aplicar_regras, pedido.esboco, pedido.texto)
    return {"esboco": esboco}


@router.post("/report/docx", response_class=Response)
async def memorial_word(pedido: s.PedidoDeSecao) -> Response:
    """O Word da seção (``Gerar o Word`` da tela)."""
    word, _png = await run_in_threadpool(_validar, secoes.memorial, pedido.esboco)
    return Response(
        word,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="secao_desenhada.docx"'},
    )


@router.post("/report/png", response_class=Response)
async def memorial_png(pedido: s.PedidoDeSecao) -> Response:
    """A imagem da seção em escala (``Baixar o desenho`` da tela)."""
    _word, png = await run_in_threadpool(_validar, secoes.memorial, pedido.esboco)
    return Response(
        png,
        media_type="image/png",
        headers={"Content-Disposition": 'attachment; filename="secao_desenhada.png"'},
    )
