"""Persistência dos dados de projeto nos documentos versionados do Studio."""

from datetime import UTC, datetime
from typing import Any
from uuid import NAMESPACE_URL, uuid4, uuid5

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.schemas import (
    analises,
    cargas,
    fluidos,
    gbcad,
    juntas,
    maquinas,
    metalica,
    modelo,
    resultados_fea,
    termica,
    verificacoes_metalicas,
)

CADASTRO = "project_data"
BASE = "design_basis"
EXTERNO = "external_calc"
GRAFO = "document_links"
VERIFICACAO = "linked_check"
MATERIAIS = "project_materials"
UNICOS = {CADASTRO, BASE, GRAFO, MATERIAIS, *cargas.TIPOS.values(), *modelo.NOMES}
GERENCIADOS = UNICOS | {EXTERNO, VERIFICACAO, *verificacoes_metalicas.NOMES, *maquinas.NOMES, *juntas.NOMES, *analises.NOMES, *metalica.NOMES,
               *resultados_fea.NOMES, *resultados_fea.NOMES_DE_ARQUIVO, *resultados_fea.NOMES_DE_MODELO,
               *fluidos.NOMES, *termica.NOMES, *gbcad.NOMES, *gbcad.NOMES_DE_ARQUIVO}
FONTES_DO_MODELO = {modelo.TIPO_MODELO, BASE, "load_plan", "load_cases"}

NOMES = {
    CADASTRO: "Dados do projeto", BASE: "Base técnica", GRAFO: "Vínculos e execução",
    MATERIAIS: "Materiais do projeto", EXTERNO: "Cálculo externo", VERIFICACAO: "Limite de deslocamento",
    **cargas.NOMES, **modelo.NOMES, **verificacoes_metalicas.NOMES, **maquinas.NOMES, **juntas.NOMES, **analises.NOMES, **resultados_fea.NOMES, **resultados_fea.NOMES_DE_ARQUIVO, **resultados_fea.NOMES_DE_MODELO, **metalica.NOMES, **fluidos.NOMES, **termica.NOMES,
    **gbcad.NOMES, **gbcad.NOMES_DE_ARQUIVO,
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


def mesma_acao(antes: dict[str, Any], depois: dict[str, Any]) -> bool:
    return {k: v for k, v in antes.items() if k != "atualizado_em"} == {
        k: v for k, v in depois.items() if k != "atualizado_em"
    }


def fonte_de_carga_desatualizada(doc: t.Documento) -> bool:
    conteudo = doc.conteudo
    base_versao = conteudo.get("base_versao")
    if base_versao is not None:
        base = do_tipo(doc.projeto, BASE)
        if base is None or base.versao != base_versao:
            return True
    documentos = {item.id: item for item in doc.projeto.documentos}
    if doc.tipo != "load_plan":
        return False
    for referencia in conteudo.get("fontes", {}).values():
        fonte = documentos.get(referencia["documento"])
        if (fonte is None or fonte.tipo not in {"frame_loads", "open_wind"}
                or fonte.versao != referencia["versao"] or fonte_de_carga_desatualizada(fonte)):
            return True
    return False


def fontes_do_modelo(projeto: t.Projeto, *, incluir_esqueleto: bool = False) -> list[t.Documento]:
    tipos = FONTES_DO_MODELO | {"frame_loads"} if incluir_esqueleto else FONTES_DO_MODELO
    return [doc for doc in projeto.documentos if doc.tipo in tipos]


def fonte_de_modelo_desatualizada(doc: t.Documento) -> bool:
    salvas = {r["documento"]: r["versao"] for r in doc.conteudo.get("fontes_modelo", [])}
    incluir_esqueleto = doc.tipo == "steel_frame_bracing" and doc.conteudo.get("repasse") in {
        "esqueleto", "base-esqueleto",
    }
    atuais = {d.id: d.versao for d in fontes_do_modelo(doc.projeto, incluir_esqueleto=incluir_esqueleto)}
    return salvas != atuais or any(
        fonte_de_carga_desatualizada(d) for d in fontes_do_modelo(doc.projeto) if d.tipo == "load_plan"
    )


def fonte_de_verificacao_metalica_desatualizada(doc: t.Documento) -> bool:
    return bool(doc.conteudo.get("repasse")) and fonte_de_modelo_desatualizada(doc)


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


def mapa(projeto: t.Projeto, *, incluir_modelo: bool = False) -> dict[str, Any]:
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
    if plano := do_tipo(projeto, "load_plan"):
        dados["plano_de_cargas"] = plano.conteudo.get("entrada", {}).get("plano")
    if casos := do_tipo(projeto, "load_cases"):
        entrada = casos.conteudo.get("entrada", {})
        dados.update({chave: entrada.get(chave, []) for chave in ("casos_carga", "combinacoes_carga")})
    if incluir_modelo and (modelo_gravado := do_tipo(projeto, modelo.TIPO_MODELO)):
        for chave, valor in modelo_gravado.conteudo.get("modelo", {}).items():
            dados.setdefault(chave, valor)
    return dados


def todos_do_tipo(banco: Session, projeto: str, tipo: str) -> list[t.Documento]:
    return list(banco.scalars(select(t.Documento).where(
        t.Documento.projeto_id == projeto, t.Documento.tipo == tipo,
    ).order_by(t.Documento.criado_em)))
