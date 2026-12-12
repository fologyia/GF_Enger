"""Persistência dos dados de projeto nos documentos versionados do Studio."""

from datetime import UTC, datetime
from typing import Any
from uuid import NAMESPACE_URL, uuid4, uuid5

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.erros import FalhaDaApi
from app.models import tabelas as t

CADASTRO = "project_data"
BASE = "design_basis"
EXTERNO = "external_calc"
GRAFO = "document_links"
VERIFICACAO = "linked_check"
MATERIAIS = "project_materials"
UNICOS = {CADASTRO, BASE, GRAFO, MATERIAIS}
GERENCIADOS = UNICOS | {EXTERNO, VERIFICACAO}

NOMES = {
    CADASTRO: "Dados do projeto", BASE: "Base técnica", GRAFO: "Vínculos e execução",
    MATERIAIS: "Materiais do projeto", EXTERNO: "Cálculo externo", VERIFICACAO: "Limite de deslocamento",
}


def do_tipo(projeto: t.Projeto, tipo: str) -> t.Documento | None:
    return next((doc for doc in projeto.documentos if doc.tipo == tipo), None)


def encontrar(projeto: t.Projeto, id_: str, tipo: str) -> t.Documento:
    doc = next((doc for doc in projeto.documentos if doc.id == id_ and doc.tipo == tipo), None)
    if doc is None:
        raise FalhaDaApi(404, "documento_nao_encontrado", "Documento não encontrado.")
    return doc


def conferir_versao(doc: t.Documento | None, esperada: int) -> None:
    if esperada != (doc.versao if doc else 0):
        raise FalhaDaApi(409, "dados_projeto_alterados", "Os dados do projeto mudaram. Reabra a versão atual.")


def salvar(
    banco: Session, projeto: t.Projeto, tipo: str, doc: t.Documento | None,
    versao: int, conteudo: dict[str, Any], *, motivo: str = "", nome: str | None = None,
) -> t.Documento:
    conferir_versao(doc, versao)
    agora = datetime.now(UTC)
    if doc is None:
        id_ = uuid5(NAMESPACE_URL, f"gbenger:{projeto.id}/{tipo}").hex if tipo in UNICOS else uuid4().hex
        doc = t.Documento(id=id_, projeto=projeto, tipo=tipo, nome=nome or NOMES[tipo], conteudo=conteudo, versao=1)
        banco.add(doc)
        try:
            banco.flush()
        except IntegrityError as erro:
            banco.rollback()
            raise FalhaDaApi(409, "dados_projeto_alterados", "Os dados do projeto mudaram. Reabra a versão atual.") from erro
    else:
        atualizado = banco.execute(
            update(t.Documento).where(t.Documento.id == doc.id, t.Documento.versao == versao)
            .values(conteudo=conteudo, versao=versao + 1, nome=nome or doc.nome, atualizado_em=agora)
            .returning(t.Documento.id)
        ).scalar_one_or_none()
        if atualizado is None:
            raise FalhaDaApi(409, "dados_projeto_alterados", "Os dados do projeto mudaram. Reabra a versão atual.")
        banco.refresh(doc)
    if motivo:
        numero = (doc.revisoes[-1].numero + 1) if doc.revisoes else 1
        doc.revisoes.append(t.RevisaoDeDocumento(numero=numero, motivo=motivo, conteudo=conteudo))
    projeto.atualizado_em = agora
    return doc


def mapa(projeto: t.Projeto) -> dict[str, Any]:
    cadastro = do_tipo(projeto, CADASTRO)
    base = do_tipo(projeto, BASE)
    dados = {
        **(cadastro.conteudo if cadastro else {}),
        "id": projeto.id, "nome": projeto.nome, "descricao": projeto.descricao, "responsavel": projeto.responsavel,
        "revisao": int(projeto.revisao) if projeto.revisao.isascii() and projeto.revisao.isdecimal() else 0,
        "atualizado_em": projeto.atualizado_em.isoformat(),
    }
    dados.pop("snapshot", None)
    if "configuracao_memorial" in dados:
        dados["configuracao_relatorio"] = dados["configuracao_memorial"]
    if "documentos_entrada" in dados:
        dados["anexos"] = dados["documentos_entrada"]
    if base:
        dados["base_tecnica"] = base.conteudo["base"]
    materiais = do_tipo(projeto, MATERIAIS)
    if materiais:
        dados["materiais_projeto"] = materiais.conteudo.get("materiais", [])
    return dados


def todos_do_tipo(banco: Session, projeto: str, tipo: str) -> list[t.Documento]:
    return list(banco.scalars(select(t.Documento).where(
        t.Documento.projeto_id == projeto, t.Documento.tipo == tipo,
    ).order_by(t.Documento.criado_em)))
