"""Os arquivos das peças (STEP importado, campo e casca do resultado), guardados no projeto uma vez só, pelo sha256 do conteúdo."""

from __future__ import annotations

import gzip
import hashlib
from base64 import b64decode, b64encode
from io import BytesIO

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.schemas import gbcad as s

LIMITE_DO_ENVIO = 20 * 1024 * 1024
#: O STEP é texto e comprime bem; o teto vale para o arquivo aberto.
LIMITE_ABERTO = 200 * 1024 * 1024


def _abrir(compactado: bytes) -> bytes:
    with gzip.GzipFile(fileobj=BytesIO(compactado)) as aberto:
        return aberto.read(LIMITE_ABERTO + 1)


def _documento(banco: Session, projeto: t.Projeto, sha: str) -> t.Documento | None:
    return banco.scalars(select(t.Documento).where(
        t.Documento.projeto_id == projeto.id, t.Documento.tipo == s.GBCAD_FILE, t.Documento.nome == sha)).first()


def guardar(banco: Session, projeto: t.Projeto, nome: str, dados: bytes) -> s.ArquivoDoGbCad:
    if not dados.lstrip()[:12].upper().startswith(b"ISO-10303-21"):
        raise FalhaDaApi(422, "step_invalido", "O arquivo não é um STEP. No SolidWorks, salve a peça como STEP AP214 ou AP203.")
    return s.ArquivoDoGbCad(sha256=por(banco, projeto, nome, dados), nome=nome, tamanho=len(dados))


def por(banco: Session, projeto: t.Projeto, nome: str, dados: bytes) -> str:
    sha = hashlib.sha256(dados).hexdigest()
    if _documento(banco, projeto, sha) is None:
        dp.salvar(banco, projeto, s.GBCAD_FILE, None, 0, {
            "arquivo": nome, "tamanho": len(dados), "dados": b64encode(gzip.compress(dados, 6, mtime=0)).decode("ascii")}, nome=sha)
    return sha


def ler(banco: Session, projeto: t.Projeto, sha: str) -> bytes:
    doc = _documento(banco, projeto, sha)
    if doc is None:
        raise FalhaDaApi(404, "arquivo_ausente", "Um arquivo desta peça não está mais guardado no projeto. Importe ou calcule de novo.")
    # O documento pode ter vindo de um projeto importado: o conteúdo é conferido antes de sair.
    dados = _abrir(b64decode(doc.conteudo["dados"]))
    if len(dados) > LIMITE_ABERTO or hashlib.sha256(dados).hexdigest() != sha:
        raise FalhaDaApi(422, "arquivo_danificado", "Um arquivo guardado desta peça está danificado. Importe ou calcule de novo.")
    return dados


def usados(peca: s.PecaGbCad) -> set[str]:
    return {o.arquivo for o in peca.operacoes if isinstance(o, s.Importada)}


def soltar(banco: Session, projeto: t.Projeto) -> None:
    """Apaga os arquivos que nenhuma peça e nenhum resultado do projeto usam mais."""
    em_uso: set[str] = set()
    for doc in dp.todos_do_tipo(banco, projeto.id, s.GBCAD_PART):
        em_uso |= usados(s.PecaGbCad.model_validate(doc.conteudo["peca"]))
    for doc in dp.todos_do_tipo(banco, projeto.id, s.GBCAD_RESULT):
        em_uso |= {doc.conteudo["campo"], doc.conteudo["casca"]}
    for arquivo in dp.todos_do_tipo(banco, projeto.id, s.GBCAD_FILE):
        if arquivo.nome not in em_uso:
            banco.delete(arquivo)
