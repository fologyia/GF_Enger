"""GB CAD: as peças desenhadas em 3D, a foto de cada uma e os arquivos STEP que elas usam."""

from __future__ import annotations

import binascii
from base64 import b64decode
from pathlib import PurePath
from typing import Annotated

from fastapi import APIRouter, File, Response, UploadFile, status
from sqlalchemy import select

from app.api.v1.projetos import _documento, _projeto, _visivel
from app.calculo.gbcad import peca as calculo
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.gbcad import arquivos
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import gbcad as s
from app.schemas.projetos import ResumoDeDocumento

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
