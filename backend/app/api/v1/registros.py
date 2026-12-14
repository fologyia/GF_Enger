"""Registros técnicos, memorial separado e emissão geral do projeto."""

from typing import Literal

from fastapi import APIRouter, HTTPException, Response

from app.api.v1.projetos import _documento, _projeto
from app.calculo import memoriais
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import registros
from app.modules.liberacao import RESPOSTA_DE_BLOQUEIO, Acesso
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas.analises import NOMES as TIPOS_ANALISES
from app.schemas.cargas import NOMES as TIPOS_DE_CARGAS
from app.schemas.fluidos import NOMES as TIPOS_DE_FLUIDOS
from app.schemas.maquinas import NOMES as TIPOS_MAQUINAS
from app.schemas.metalica import NOMES as TIPOS_DA_METALICA
from app.schemas.modelo import TIPOS_RESULTADO
from app.schemas.registros import PedidoDeRegistro, ResumoDeRegistro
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
                         *TIPOS_RESULTADO.values(), *TIPOS_VERIFICACAO_METALICA, *TIPOS_MAQUINAS, *TIPOS_ANALISES, *TIPOS_DA_METALICA,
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
