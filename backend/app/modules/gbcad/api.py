"""GB CAD: as peças desenhadas em 3D, os arquivos STEP que elas usam e a simulação de cada uma."""

from __future__ import annotations

import binascii
import json
from base64 import b64decode, b64encode
from pathlib import PurePath
from typing import Annotated

import numpy as np
from fastapi import APIRouter, File, Form, Request, Response, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import select

from app.api.v1.projetos import _documento, _projeto, _visivel
from app.calculo.gbcad import peca as calculo
from app.calculo.gbcad import programas
from app.calculo.gbcad.fila import FilaDeSimulacoes, FilaOcupada, SemMemoria
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.gbcad import arquivos, resultados
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import gbcad as s
from app.schemas.projetos import ResumoDeDocumento
from app.schemas.resultados_fea import CampoNaPeca

router = APIRouter(prefix="/gbcad", tags=["GB CAD"])

_FORMATOS = ((b"\x89PNG\r\n\x1a\n", 0, "image/png"), (b"\xff\xd8\xff", 0, "image/jpeg"), (b"WEBP", 8, "image/webp"))


def _tipo_da_foto(dados: bytes) -> str | None:
    return next((mime for marca, onde, mime in _FORMATOS if dados[onde:onde + len(marca)] == marca), None)


def _foto(texto: str) -> str:
    try:
        dados = b64decode(texto, validate=True)
    except (binascii.Error, ValueError) as erro:
        raise FalhaDaApi(422, "foto_invalida", "A imagem da peça não pôde ser lida.") from erro
    if _tipo_da_foto(dados) is None:
        raise FalhaDaApi(422, "foto_invalida", "A imagem da peça precisa ser PNG, JPEG ou WebP.")
    return texto


def _conferir(peca: s.PecaGbCad) -> None:
    try:
        calculo.conferir(peca)
    except ValueError as erro:
        raise FalhaDaApi(422, "peca_invalida", str(erro)) from erro


def _peca(banco: Banco, doc_id: str, conta: t.Usuario) -> t.Documento:
    doc = _documento(banco, doc_id, conta)
    if doc.tipo != s.GBCAD_PART:
        raise FalhaDaApi(404, "documento_nao_encontrado", "Documento não encontrado.")
    return doc


def _conteudo(peca: s.PecaGbCad, resumo: s.ResumoDaPeca, foto: str) -> dict[str, object]:
    return {"peca": peca.model_dump(mode="json"), "resumo": resumo.model_dump(mode="json"), "quantas": len(peca.operacoes),
            "foto": foto, "tem_foto": bool(foto)}


def _vista(doc: t.Documento) -> s.PecaAberta:
    c = doc.conteudo
    return s.PecaAberta(documento=ResumoDeDocumento.model_validate(doc), versao=doc.versao, peca=s.PecaGbCad.model_validate(c["peca"]),
                        resumo=s.ResumoDaPeca.model_validate(c.get("resumo") or {}), tem_foto=bool(c.get("foto")))


@router.get("/parts")
def pecas(banco: Banco, conta: UsuarioAtual) -> list[s.PecaNaLista]:
    """As peças de todos os projetos que a conta enxerga, da última mexida para a primeira."""
    d, c = t.Documento, t.Documento.conteudo
    # Só o que a lista mostra: o conteúdo inteiro leva a foto e os esboços de cada peça.
    linhas = banco.execute(
        select(d, t.Projeto.nome, c["resumo"], c["quantas"].as_integer(), c["tem_foto"].as_boolean())
        .join(t.Projeto).where(d.tipo == s.GBCAD_PART, _visivel(conta)).order_by(d.atualizado_em.desc(), d.id)
    ).all()
    return [
        s.PecaNaLista(documento=ResumoDeDocumento.model_validate(doc), projeto=projeto, tem_foto=bool(tem_foto),
                      resumo=s.ResumoDaPeca.model_validate(resumo or {}), operacoes=quantas or 0)
        for doc, projeto, resumo, quantas, tem_foto in linhas
    ]


@router.post("/projects/{projeto_id}/parts", status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.PecaNova, banco: Banco, conta: UsuarioAtual) -> s.PecaAberta:
    projeto = _projeto(banco, projeto_id, conta)
    _conferir(pedido.peca)
    doc = dp.salvar(banco, projeto, s.GBCAD_PART, None, 0, _conteudo(pedido.peca, s.ResumoDaPeca(), ""),
                    nome=pedido.nome.strip() or s.NOMES[s.GBCAD_PART])
    banco.commit()
    return _vista(doc)


@router.get("/parts/{doc_id}")
def abrir(doc_id: str, banco: Banco, conta: UsuarioAtual) -> s.PecaAberta:
    return _vista(_peca(banco, doc_id, conta))


@router.put("/parts/{doc_id}")
def gravar(doc_id: str, pedido: s.PecaGravada, banco: Banco, conta: UsuarioAtual) -> s.PecaAberta:
    doc = _peca(banco, doc_id, conta)
    dp.conferir_versao(doc, pedido.versao)
    _conferir(pedido.peca)
    foto = _foto(pedido.foto) if pedido.foto else str(doc.conteudo.get("foto", ""))
    salvo = dp.salvar(banco, doc.projeto, s.GBCAD_PART, doc, pedido.versao, _conteudo(pedido.peca, pedido.resumo, foto),
                      nome=pedido.nome.strip() or doc.nome)
    banco.commit()
    return _vista(salvo)


@router.delete("/parts/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def apagar(doc_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> None:
    doc = _peca(banco, doc_id, conta)
    dp.conferir_versao(doc, versao)
    projeto = doc.projeto
    if (resultado := resultados.documento(banco, doc)) is not None:
        banco.delete(resultado)
    banco.delete(doc)
    banco.flush()
    arquivos.soltar(banco, projeto)
    banco.commit()


@router.get("/parts/{doc_id}/picture", response_class=Response,
            responses={200: {"content": {"image/png": {}, "image/jpeg": {}, "image/webp": {}}}})
def foto(doc_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    dados = b64decode(str(_peca(banco, doc_id, conta).conteudo.get("foto", "")))
    if not (tipo := _tipo_da_foto(dados)):
        raise FalhaDaApi(404, "peca_sem_foto", "Esta peça ainda não tem foto.")
    return Response(dados, media_type=tipo, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.post("/projects/{projeto_id}/files", status_code=status.HTTP_201_CREATED)
def enviar(projeto_id: str, banco: Banco, conta: UsuarioAtual, arquivo: Annotated[UploadFile, File()]) -> s.ArquivoDoGbCad:
    projeto = _projeto(banco, projeto_id, conta)
    dados = arquivo.file.read(arquivos.LIMITE_DO_ENVIO + 1)
    if len(dados) > arquivos.LIMITE_DO_ENVIO:
        raise FalhaDaApi(413, "arquivo_grande", "O arquivo STEP pode ter até 20 MB.")
    nome = PurePath((arquivo.filename or "peca.step").replace("\\", "/")).name[:260]
    guardado = arquivos.guardar(banco, projeto, nome, dados)
    banco.commit()
    return guardado


@router.get("/projects/{projeto_id}/files/{sha}", response_class=Response, responses={200: {"content": {"application/octet-stream": {}}}})
def arquivo(projeto_id: str, sha: s.Sha256, banco: Banco, conta: UsuarioAtual) -> Response:
    # O conteúdo é o próprio nome: nunca muda.
    return Response(arquivos.ler(banco, _projeto(banco, projeto_id, conta), sha), media_type="application/octet-stream",
                    headers={"Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"})


# --------------------------------------------------------------------------- simulação


def _fila(request: Request) -> FilaDeSimulacoes:
    fila: FilaDeSimulacoes = request.app.state.fila_de_simulacoes
    return fila


@router.get("/simulator")
def simulador() -> s.SituacaoDoSimulador:
    """Se o malhador e o CalculiX estão instalados neste computador, e quanta memória há para eles."""
    prog = programas.achar()
    return s.SituacaoDoSimulador(
        disponivel=prog is not None, malhador=prog.versoes["netgen"] if prog else "", calculix=prog.versoes["calculix"] if prog else "",
        memoria_MB=programas.limite_de_memoria_mb())


@router.post("/parts/{doc_id}/simulations", status_code=status.HTTP_202_ACCEPTED)
def simular(request: Request, doc_id: str, banco: Banco, conta: UsuarioAtual, pedido: Annotated[str, Form(max_length=20_000_000)],
            forma: Annotated[UploadFile, File()]) -> s.SimulacaoEmAndamento:
    """Calcula o estudo gravado na peça, na forma que a tela manda em STEP."""
    doc = _peca(banco, doc_id, conta)
    try:
        lido = s.PedidoDeSimulacao.model_validate(json.loads(pedido))
    except (ValidationError, ValueError) as erro:
        raise FalhaDaApi(422, "simulacao_invalida", "O pedido de simulação não pôde ser lido.") from erro
    dp.conferir_versao(doc, lido.versao)
    step = forma.file.read(arquivos.LIMITE_DO_ENVIO + 1)
    if len(step) > arquivos.LIMITE_DO_ENVIO:
        raise FalhaDaApi(413, "arquivo_grande", "O arquivo STEP pode ter até 20 MB.")
    if (prog := programas.achar()) is None:
        raise FalhaDaApi(409, "sem_simulador", "Os programas da simulação não estão instalados neste computador.")
    peca, versao, versoes = s.PecaGbCad.model_validate(doc.conteudo["peca"]), doc.versao, prog.versoes
    try:
        return _fila(request).iniciar(
            dono_id=conta.id, peca_id=doc.id, nome=doc.nome, step=step, estudo=peca.estudo, pedido=lido,
            guardar=lambda pasta, pico: resultados.guardar(doc_id, versao, peca, versoes, pasta, pico))
    except FilaOcupada as erro:
        raise FalhaDaApi(429, "simulacao_ocupada", "Já há uma simulação rodando. Espere terminar ou cancele a que está aberta.") from erro
    except SemMemoria as erro:
        raise FalhaDaApi(409, "sem_memoria", "Não há memória livre para simular agora. Feche outros programas e tente de novo.") from erro


@router.get("/parts/{doc_id}/simulation")
def simulacao_aberta(request: Request, doc_id: str, banco: Banco, conta: UsuarioAtual) -> s.SimulacaoEmAndamento | None:
    """A conta que ainda roda nesta peça, para a tela que foi recarregada no meio."""
    return _fila(request).em_andamento(_peca(banco, doc_id, conta).id, dono_id=conta.id)


def _achada[T](valor: T | None) -> T:
    if valor is None:
        raise FalhaDaApi(404, "simulacao_nao_encontrada", "Esta simulação não existe mais.")
    return valor


@router.get("/simulations/{simulacao_id}")
def acompanhar(request: Request, simulacao_id: str, conta: UsuarioAtual) -> s.SimulacaoEmAndamento:
    return _achada(_fila(request).consultar(simulacao_id, dono_id=conta.id))


@router.delete("/simulations/{simulacao_id}")
def cancelar(request: Request, simulacao_id: str, conta: UsuarioAtual) -> s.SimulacaoEmAndamento:
    return _achada(_fila(request).cancelar(simulacao_id, dono_id=conta.id))


@router.get("/simulations/{simulacao_id}/mesh")
def malha(request: Request, simulacao_id: str, conta: UsuarioAtual) -> s.MalhaNaTela:
    pasta = _achada(_fila(request).pasta(simulacao_id, dono_id=conta.id))
    with np.load(pasta / "malha_na_tela.npz", allow_pickle=False) as z:
        return s.MalhaNaTela(**{nome: b64encode(z[nome].tobytes()).decode("ascii") for nome in ("vertices", "triangulos", "razao")})


def _resultado(banco: Banco, doc_id: str, conta: t.Usuario) -> resultados.Aberto:
    peca = _peca(banco, doc_id, conta)
    if (doc := resultados.documento(banco, peca)) is None:
        raise FalhaDaApi(404, "sem_resultado", "Esta peça ainda não foi calculada.")
    return resultados.Aberto(banco, peca, doc)


@router.get("/parts/{doc_id}/result")
def resultado(doc_id: str, banco: Banco, conta: UsuarioAtual) -> s.ResultadoDaSimulacao | None:
    peca = _peca(banco, doc_id, conta)
    doc = resultados.documento(banco, peca)
    return resultados.Aberto(banco, peca, doc).vista() if doc is not None else None


@router.post("/parts/{doc_id}/result/field")
def campo(doc_id: str, pedido: s.PedidoDoCampo, banco: Banco, conta: UsuarioAtual) -> CampoNaPeca:
    return _resultado(banco, doc_id, conta).campo(pedido.grandeza)


@router.get("/parts/{doc_id}/report", response_class=Response,
            responses={200: {"content": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document": {}}}})
def memorial(doc_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    return Response(_resultado(banco, doc_id, conta).word(), headers={"Content-Disposition": 'attachment; filename="memorial_gbcad.docx"'},
                    media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document")
