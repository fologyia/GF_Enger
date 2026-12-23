"""Registros técnicos, memorial separado e emissão geral do projeto."""

from typing import Literal, cast

from fastapi import APIRouter, HTTPException, Response

from app.api.v1.projetos import _documento, _projeto
from app.calculo import memoriais
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import entrega, registros
from app.modules.liberacao import RESPOSTA_DE_BLOQUEIO, Acesso
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas.analises import NOMES as TIPOS_ANALISES
from app.schemas.cargas import NOMES as TIPOS_DE_CARGAS
from app.schemas.entrega import ConteudoDaEntrega
from app.schemas.fluidos import NOMES as TIPOS_DE_FLUIDOS
from app.schemas.juntas import NOMES as TIPOS_JUNTAS
from app.schemas.maquinas import NOMES as TIPOS_MAQUINAS
from app.schemas.metalica import NOMES as TIPOS_DA_METALICA
from app.schemas.modelo import TIPOS_RESULTADO
from app.schemas.registros import (
    ContextoEstrutural,
    IdentificacaoDoMemorial,
    OpcoesDoMemorial,
    PedidoDeRegistro,
    PedidoDoMemorial,
    PerfilDoMemorial,
    ResumoDeRegistro,
)
from app.schemas.resultados_fea import NOMES as TIPOS_FEA
from app.schemas.termica import NOMES as TIPOS_DA_TERMICA
from app.schemas.verificacoes_metalicas import NOMES as TIPOS_VERIFICACAO_METALICA

router = APIRouter(tags=["registros técnicos"])
MIME = {"docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf": "application/pdf"}


def _arquivo(dados: bytes, nome: str, formato: Literal["docx", "pdf"]) -> Response:
    return Response(
        dados, media_type=MIME[formato],
        headers={"Content-Disposition": f'attachment; filename="{nome}.{formato}"'},
    )


@router.post("/documents/{documento_id}/records", response_model=list[ResumoDeRegistro],
             responses={403: RESPOSTA_DE_BLOQUEIO})
def registrar(
    documento_id: str, pedido: PedidoDeRegistro, banco: Banco, conta: UsuarioAtual, acesso: Acesso,
) -> list[ResumoDeRegistro]:
    doc = _documento(banco, documento_id, conta)
    modulo = acesso.modulo_do_documento(doc.tipo)
    if (doc.tipo not in {"formula", "section", "assembly", "beam", dp.EXTERNO, dp.VERIFICACAO, *TIPOS_DE_CARGAS,
                         *TIPOS_RESULTADO.values(), *TIPOS_VERIFICACAO_METALICA, *TIPOS_MAQUINAS, *TIPOS_JUNTAS, *TIPOS_ANALISES, *TIPOS_FEA, *TIPOS_DA_METALICA,
                         *TIPOS_DE_FLUIDOS, *TIPOS_DA_TERMICA}
            or modulo is None):
        raise FalhaDaApi(422, "tipo_sem_registro", "Este tipo de documento ainda não gera registro técnico.")
    acesso.exigir(modulo)
    try:
        salvos = registros.salvar(banco, doc, pedido.versao_documento, modulo)
    except registros.RegistroInaplicavel as erro:
        raise HTTPException(409, str(erro)) from erro
    except ValueError as erro:
        raise HTTPException(422, str(erro)) from erro
    return registros.resumir(salvos, doc.projeto.documentos)


@router.get("/projects/{projeto_id}/records", response_model=list[ResumoDeRegistro])
def listar(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[ResumoDeRegistro]:
    projeto = _projeto(banco, projeto_id, conta)
    return registros.resumir(registros.listar(banco, projeto_id), projeto.documentos)


@router.get("/projects/{projeto_id}/records/{registro_id}/report/docx", response_class=Response,
            responses={200: {"content": {MIME["docx"]: {}}}})
def memorial_separado(projeto_id: str, registro_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    projeto = _projeto(banco, projeto_id, conta)
    registro = banco.get(t.Registro, registro_id)
    if registro is None or registro.projeto_id != projeto_id:
        raise FalhaDaApi(404, "registro_nao_encontrado", "Registro técnico não encontrado.")
    resumo = registros.resumir([registro], projeto.documentos)[0]
    conteudo = registro.conteudo if resumo.motivo else registros.conteudo_do_trecho(banco, registro)
    return _arquivo(memoriais.trecho(conteudo, motivo=resumo.motivo), "memorial-do-componente", "docx")


@router.get("/projects/{projeto_id}/report/{formato}", response_class=Response,
            responses={200: {"content": {MIME["docx"]: {}, MIME["pdf"]: {}}}})
def memorial_geral(
    projeto_id: str, formato: Literal["docx", "pdf"], banco: Banco, conta: UsuarioAtual, somente_capitulos: bool = False,
) -> Response:
    projeto = _projeto(banco, projeto_id, conta)
    try:
        documento = registros.compor(projeto, registros.listar(banco, projeto_id))
    except registros.RegistroInaplicavel as erro:
        raise FalhaDaApi(409, "memorial_sem_registros", str(erro)) from erro
    dados = memoriais.geral(documento, formato, somente_capitulos)
    return _arquivo(dados, "memorial-geral", formato)


def _documento_do_memorial(projeto: t.Projeto, banco: Banco) -> dict[str, object]:
    try:
        return registros.compor(projeto, registros.listar(banco, projeto.id))
    except registros.RegistroInaplicavel as erro:
        raise FalhaDaApi(409, "memorial_sem_registros", str(erro)) from erro


def _contexto(salvo: object) -> ContextoEstrutural:
    dados = dict(salvo) if isinstance(salvo, dict) else {}
    # A Carteira gravava a geometria no lugar do sistema estrutural.
    if not dados.get("sistema") and dados.get("geometria"):
        dados["sistema"] = dados["geometria"]
    return ContextoEstrutural.model_validate({k: str(dados.get(k) or "") for k in memoriais.CONTEXTO})


def _atuais(gravados: list[t.Registro], projeto: t.Projeto) -> list[str]:
    return [r.id for r in registros.resumir(gravados, projeto.documentos) if r.situacao == "atual"]


@router.get("/projects/{projeto_id}/report-options", response_model=OpcoesDoMemorial)
def opcoes_do_memorial(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> OpcoesDoMemorial:
    """Perfis, seções, identificação, concepção (a gravada e a sugerida) e a seleção dos cálculos."""
    projeto = _projeto(banco, projeto_id, conta)
    gravados = registros.listar(banco, projeto_id)
    try:
        documento = registros.compor(projeto, gravados)
    except registros.RegistroInaplicavel:
        documento = {**dp.mapa(projeto, incluir_modelo=True), "registros_tecnicos": []}
    salvo = registros.configuracao_do_memorial(projeto)
    do_projeto = IdentificacaoDoMemorial(
        codigo=str(documento.get("codigo") or ""), revisao=projeto.revisao or "",
        responsavel=projeto.responsavel or "", verificador=str(documento.get("verificador") or ""),
        aprovador=str(documento.get("aprovador") or ""),
    )
    identificacao = salvo.get("identificacao") if isinstance(salvo.get("identificacao"), dict) else {}
    perfil = cast(PerfilDoMemorial, salvo["perfil"] if salvo.get("perfil") in memoriais.PERFIS
                  else memoriais.PERFIL_PADRAO)
    return OpcoesDoMemorial(
        perfis={p: memoriais.secoes_do_perfil(p) for p in memoriais.PERFIS}, secoes=memoriais.catalogo(),
        perfil=perfil, identificacao=IdentificacaoDoMemorial.model_validate(identificacao),
        identificacao_do_projeto=do_projeto, contexto=_contexto(salvo.get("contexto_estrutural")),
        sugestoes=ContextoEstrutural.model_validate(
            memoriais.sugestoes_de_contexto(documento, documento.get("registros_tecnicos") or [])),
        registros=registros.escolha_do_memorial(gravados, _atuais(gravados, projeto), salvo),
        a_preencher=registros.campos_a_preencher(projeto),
        tem_modelo=memoriais.tem_modelo(documento),
    )


@router.post("/projects/{projeto_id}/report/{formato}", response_class=Response,
             responses={200: {"content": {MIME["docx"]: {}, MIME["pdf"]: {}}}})
def emitir_memorial(
    projeto_id: str, formato: Literal["docx", "pdf"], pedido: PedidoDoMemorial, banco: Banco, conta: UsuarioAtual,
) -> Response:
    """O memorial geral no perfil escolhido, com a identificação, a concepção e os cálculos escolhidos."""
    projeto = _projeto(banco, projeto_id, conta)
    dados = _emitir(_documento_do_memorial(projeto, banco), formato, pedido)
    _gravar_escolhas(banco, projeto, pedido)
    return _arquivo(dados, "memorial-geral", formato)


def _emitir(documento: dict[str, object], formato: Literal["docx", "pdf"], pedido: PedidoDoMemorial) -> bytes:
    return memoriais.geral(
        documento, formato, perfil=pedido.perfil, identificacao=pedido.identificacao.model_dump(),
        contexto=pedido.contexto.model_dump(), registros=pedido.registros,
    )


def _gravar_escolhas(banco: Banco, projeto: t.Projeto, pedido: PedidoDoMemorial) -> None:
    if not pedido.gravar:
        return
    gravados = registros.listar(banco, projeto.id)
    registros.gravar_configuracao_do_memorial(banco, projeto, {
        "registros_fora": registros.fora_do_memorial(gravados, _atuais(gravados, projeto), pedido.registros),
        "perfil": pedido.perfil, "identificacao": pedido.identificacao.model_dump(),
        "contexto_estrutural": pedido.contexto.model_dump(), "registros": pedido.registros,
    })


@router.get("/projects/{projeto_id}/delivery-package", response_model=ConteudoDaEntrega)
def conteudo_da_entrega(projeto_id: str, banco: Banco, conta: UsuarioAtual, acesso: Acesso) -> ConteudoDaEntrega:
    """O que o pacote de entrega leva além do memorial, o que falta e as ressalvas, antes de gerar."""
    projeto = _projeto(banco, projeto_id, conta)
    return entrega.conteudo(entrega.planilhas(projeto, liberado=acesso.motivo("modelo") is None))


@router.post("/projects/{projeto_id}/delivery-package", response_class=Response,
             responses={200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}}})
def pacote_de_entrega(
    projeto_id: str, pedido: PedidoDoMemorial, banco: Banco, conta: UsuarioAtual, acesso: Acesso,
) -> Response:
    """Um ZIP para enviar: o memorial em PDF e em Word e as planilhas que o projeto já tem."""
    projeto = _projeto(banco, projeto_id, conta)
    documento = _documento_do_memorial(projeto, banco)
    planilhas = entrega.planilhas(projeto, liberado=acesso.motivo("modelo") is None)
    prefixo = entrega.prefixo(
        pedido.identificacao.codigo.strip() or str(documento.get("codigo") or ""),
        pedido.identificacao.revisao.strip() or projeto.revisao or "",
    )
    dados = entrega.montar(projeto.nome, prefixo, {
        "memorial_pdf": _emitir(documento, "pdf", pedido), "memorial_word": _emitir(documento, "docx", pedido),
    }, planilhas)
    _gravar_escolhas(banco, projeto, pedido)
    return Response(dados, media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="pacote-de-entrega.zip"'})
