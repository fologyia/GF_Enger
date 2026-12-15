"""Juntas aparafusadas: análise, exploração, memorial e documentos versionados do projeto."""

from typing import Literal

from fastapi import APIRouter, Response, status

from app.api.v1.projetos import _projeto
from app.calculo.juntas import VERSAO_DO_MOTOR, analisar
from app.calculo.juntas import explorar as ex
from app.calculo.juntas import memorial as mem
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import juntas as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/bolted-joints", tags=["juntas aparafusadas"])
_MIME = {"csv": "text/csv", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


@router.get("/catalog")
def catalogo_de_fixadores() -> s.CatalogoDeFixadores:
    return _executar(ex.catalogo_para_api)


@router.post("/preview")
def analisar_junta(pedido: s.PedidoJunta) -> s.ResultadoDaJunta:
    return _executar(analisar, pedido.junta)


@router.post("/loads/transform")
def transformar(pedido: s.PedidoEsforcos) -> s.EsforcosLocais:
    return _executar(ex.transformar_esforcos, pedido)


@router.post("/capacity")
def capacidade(pedido: s.PedidoCapacidade) -> s.ResultadoDeCapacidade:
    return _executar(ex.capacidade_maxima, pedido.junta, pedido.caso)


@router.post("/sensitivity")
def sensibilidade(pedido: s.PedidoSensibilidade) -> s.ResultadoDeSensibilidade:
    return _executar(ex.sensibilidade, pedido.junta, pedido.variacao_pct)


@router.post("/sizing")
def dimensionar(pedido: s.PedidoDimensionamento) -> s.ResultadoDoDimensionamento:
    return _executar(ex.dimensionar, pedido)


@router.post("/report/{formato}", response_class=Response,
             responses={200: {"content": {mime: {} for mime in _MIME.values()}}})
def emitir(formato: Literal["csv", "docx"], pedido: s.PedidoJunta) -> Response:
    def montar() -> bytes:
        resultado = analisar(pedido.junta)
        return mem.word(pedido.junta, resultado) if formato == "docx" else mem.csv_do_resultado(resultado)

    return Response(_executar(montar), media_type=_MIME[formato],
                    headers={"Content-Disposition": f'attachment; filename="junta_aparafusada.{formato}"'})


def _vista(doc: t.Documento) -> s.JuntaGravada:
    c = doc.conteudo
    return s.JuntaGravada(
        documento=ResumoDeDocumento.model_validate(doc), junta=s.Junta.model_validate(c["junta"]),
        conclusao=str(c.get("conclusao", "")), resumo=str(c.get("resumo", "")),
        desatualizada=c.get("motor_versao") != VERSAO_DO_MOTOR,
    )


@router.get("/projects/{projeto_id}")
def documentos(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[s.JuntaGravada]:
    projeto = _projeto(banco, projeto_id, conta)
    return [_vista(doc) for doc in dp.todos_do_tipo(banco, projeto.id, s.BOLTED_JOINT)]


def _salvar(banco: Banco, projeto: t.Projeto, pedido: s.GuardarJunta, doc: t.Documento | None = None) -> s.JuntaGravada:
    dp.conferir_versao(doc, pedido.versao)
    junta = pedido.junta.model_copy(update={"nome": pedido.nome.strip()})
    resultado = _executar(analisar, junta)
    conteudo = {
        "junta": junta.model_dump(mode="json"), "conclusao": resultado.conclusao, "resumo": resultado.resumo,
        "motor_versao": VERSAO_DO_MOTOR, "hash_entrada": resultado.hash_entrada,
        "registro": _executar(mem.registro, junta, resultado),
    }
    salvo = dp.salvar(banco, projeto, s.BOLTED_JOINT, doc, pedido.versao, conteudo,
                      motivo=s.NOMES[s.BOLTED_JOINT], nome=pedido.nome.strip())
    banco.commit()
    return _vista(salvo)


@router.post("/projects/{projeto_id}", status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GuardarJunta, banco: Banco, conta: UsuarioAtual) -> s.JuntaGravada:
    return _salvar(banco, _projeto(banco, projeto_id, conta), pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{doc_id}")
def atualizar(projeto_id: str, doc_id: str, pedido: s.GuardarJunta, banco: Banco, conta: UsuarioAtual) -> s.JuntaGravada:
    projeto = _projeto(banco, projeto_id, conta)
    return _salvar(banco, projeto, pedido, dp.encontrar(projeto, doc_id, s.BOLTED_JOINT))


@router.delete("/projects/{projeto_id}/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def apagar(projeto_id: str, doc_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> None:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.BOLTED_JOINT)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
