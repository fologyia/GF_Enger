"""Guarda dos arquivos de resultados: cópia de trabalho por conta e cópia definitiva no projeto.

O arquivo é conhecido pelo sha256 do conteúdo. Enviar de novo não duplica, e o estudo cita o arquivo em vez
de carregá-lo: as revisões do estudo continuam leves.
"""

from __future__ import annotations

import gzip
import hashlib
import time
from base64 import b64decode, b64encode
from io import BytesIO
from pathlib import Path

from sqlalchemy import ColumnElement, select, true
from sqlalchemy.orm import Session

from app.calculo.fea import entrada
from app.calculo.fea.analise import Carregar
from app.calculo.fea.leitura import LIMITE_ABERTO
from app.config import settings
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.schemas import resultados_fea as s

_VALIDADE_S = 14 * 24 * 3600


def _pasta(conta: t.Usuario) -> Path:
    pasta = settings.obter().data_dir / "fea" / conta.id
    pasta.mkdir(parents=True, exist_ok=True)
    return pasta


def guardar(conta: t.Usuario, sha: str, dados: bytes) -> None:
    """Cópia de trabalho: a prévia usa o arquivo antes de o estudo ser gravado no projeto."""
    pasta = _pasta(conta)
    alvo = pasta / f"{sha}.gz"
    if not alvo.is_file():
        provisorio = alvo.with_suffix(f".{time.monotonic_ns()}.tmp")
        provisorio.write_bytes(gzip.compress(dados, 6, mtime=0))
        provisorio.replace(alvo)
    alvo.touch()


def limpar(conta: t.Usuario) -> None:
    antes = time.time() - _VALIDADE_S
    for arquivo in _pasta(conta).iterdir():
        try:
            if arquivo.stat().st_mtime < antes:
                arquivo.unlink()
        except OSError:  # outro pedido pode estar lendo o arquivo
            continue


def _visivel(conta: t.Usuario) -> ColumnElement[bool]:
    return true() if conta.papel == "admin" else t.Projeto.dono_id == conta.id


def _abrir(compactado: bytes, sha: str) -> bytes:
    """Abre com teto de tamanho e confere o conteúdo: o documento pode ter vindo de um projeto importado."""
    with gzip.GzipFile(fileobj=BytesIO(compactado)) as aberto:
        dados = aberto.read(LIMITE_ABERTO + 1)
    if len(dados) > LIMITE_ABERTO or hashlib.sha256(dados).hexdigest() != sha:
        raise FalhaDaApi(422, "arquivo_fea_danificado", "Um arquivo de resultados guardado está danificado. Envie de novo.")
    return dados


def carregador(banco: Session, conta: t.Usuario, estudo: s.EstudoFea | None = None) -> Carregar:
    """Busca pelo sha256 na cópia de trabalho e, se ela já saiu, nos projetos que a conta enxerga."""
    nomes = entrada.referencias(estudo) if estudo else {}
    memoria: dict[str, bytes] = {}

    def buscar(sha: str) -> tuple[str, bytes]:
        if sha not in memoria:
            alvo = _pasta(conta) / f"{sha}.gz"
            if alvo.is_file():
                memoria[sha] = _abrir(alvo.read_bytes(), sha)
                alvo.touch()
            else:
                doc = banco.scalars(select(t.Documento).join(t.Projeto).where(
                    t.Documento.tipo == s.FEA_FILE, t.Documento.nome == sha, _visivel(conta))).first()
                if doc is None:
                    raise FalhaDaApi(404, "arquivo_fea_ausente", f"O arquivo “{nomes.get(sha) or sha[:8]}” não está mais guardado. Envie de novo.")
                memoria[sha] = _abrir(b64decode(doc.conteudo["dados"]), sha)
                guardar(conta, sha, memoria[sha])
        return nomes.get(sha) or f"{sha[:8]}.csv", memoria[sha]

    return buscar


def guardar_no_projeto(banco: Session, projeto: t.Projeto, estudo: s.EstudoFea, carregar: Carregar) -> None:
    """Cada arquivo usado vira um documento imutável do projeto, uma vez só."""
    existentes = set(banco.scalars(select(t.Documento.nome).where(
        t.Documento.projeto_id == projeto.id, t.Documento.tipo == s.FEA_FILE)))
    for sha, nome in entrada.referencias(estudo).items():
        if sha not in existentes:
            dados = carregar(sha)[1]
            dp.salvar(banco, projeto, s.FEA_FILE, None, 0,
                      {"arquivo": nome, "tamanho": len(dados), "dados": b64encode(gzip.compress(dados, 9, mtime=0)).decode("ascii")}, nome=sha)


def soltar_do_projeto(banco: Session, projeto: t.Projeto) -> None:
    """Apaga os arquivos que nenhum estudo do projeto, em nenhuma revisão, usa mais."""
    usados: set[str] = set()
    for doc in dp.todos_do_tipo(banco, projeto.id, s.FEA_STUDY):
        for conteudo in (doc.conteudo, *(r.conteudo for r in doc.revisoes)):
            usados |= entrada.referencias(s.EstudoFea.model_validate(conteudo["estudo"])).keys()
            if aceite := conteudo.get("aceite"):
                usados.add(str(aceite["memorial_sha256"]))
    for arquivo in dp.todos_do_tipo(banco, projeto.id, s.FEA_FILE):
        if arquivo.nome not in usados:
            banco.delete(arquivo)


def guardar_memorial(banco: Session, projeto: t.Projeto, sha: str, nome: str, dados: bytes) -> None:
    """O Word emitido no aceite: um arquivo imutável do projeto, como os resultados."""
    if banco.scalars(select(t.Documento.id).where(t.Documento.projeto_id == projeto.id, t.Documento.tipo == s.FEA_FILE,
                                                  t.Documento.nome == sha)).first() is None:
        dp.salvar(banco, projeto, s.FEA_FILE, None, 0,
                  {"arquivo": nome, "tamanho": len(dados), "dados": b64encode(gzip.compress(dados, 9, mtime=0)).decode("ascii")}, nome=sha)


def memorial(banco: Session, projeto: t.Projeto, sha: str) -> bytes:
    doc = banco.scalars(select(t.Documento).where(t.Documento.projeto_id == projeto.id, t.Documento.tipo == s.FEA_FILE,
                                                  t.Documento.nome == sha)).first()
    if doc is None:
        raise FalhaDaApi(404, "memorial_ausente", "O memorial do aceite não está mais guardado no projeto.")
    return _abrir(b64decode(doc.conteudo["dados"]), sha)


def modelos_da_conta(banco: Session, conta: t.Usuario) -> list[t.Documento]:
    return list(banco.scalars(select(t.Documento).join(t.Projeto).where(t.Documento.tipo == s.FEA_TEMPLATE, _visivel(conta))))
