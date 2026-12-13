"""Flambagem de colunas: a conta da página original e as colunas gravadas no projeto, uma por
documento. Com ``projeto``, a conta vê os materiais do projeto (a escolha ``projeto::id``)."""

from typing import Any

from fastapi import APIRouter, Response, status
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo.metalica import flambagem_colunas as motor
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules import registros
from app.modules.metalica.execucao import executar as _executar
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import metalica as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/steel/column-buckling", tags=["estrutura metálica"])
WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def materiais_do_projeto(projeto: t.Projeto) -> list[dict[str, Any]]:
    doc = dp.do_tipo(projeto, dp.MATERIAIS)
    return list((doc.conteudo or {}).get("materiais", [])) if doc else []


def _materiais(banco: Session, conta: Any, projeto_id: str | None) -> list[dict[str, Any]]:
    return materiais_do_projeto(_projeto(banco, projeto_id, conta)) if projeto_id else []


@router.get("/catalog", response_model=s.CatalogoDaColuna)
def catalogo() -> s.CatalogoDaColuna:
    return _executar(motor.catalogo)


@router.post("/calculate", response_model=s.ResultadoDaColuna)
def calcular(entrada: s.EntradaDaColuna, banco: Banco, conta: UsuarioAtual, projeto: str | None = None) -> s.ResultadoDaColuna:
    return _executar(motor.calcular, entrada, _materiais(banco, conta, projeto))


@router.post("/drawings", response_model=s.DesenhosDaColuna)
def desenhos(entrada: s.EntradaDaColuna, banco: Banco, conta: UsuarioAtual, projeto: str | None = None) -> s.DesenhosDaColuna:
    return _executar(motor.desenhos, entrada, _materiais(banco, conta, projeto))


@router.post("/compare", response_model=list[s.NormaComparada])
def comparar(entrada: s.EntradaDaColuna, banco: Banco, conta: UsuarioAtual, projeto: str | None = None) -> list[s.NormaComparada]:
    return _executar(motor.comparar, entrada, _materiais(banco, conta, projeto))


@router.post("/csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
def verificacoes_em_csv(entrada: s.EntradaDaColuna, banco: Banco, conta: UsuarioAtual, projeto: str | None = None) -> Response:
    return Response(
        _executar(motor.csv, entrada, _materiais(banco, conta, projeto)), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="flambagem_colunas.csv"'},
    )


@router.post("/report/docx", response_class=Response, responses={200: {"content": {WORD: {}}}})
def word(entrada: s.EntradaDaColuna, banco: Banco, conta: UsuarioAtual, projeto: str | None = None) -> Response:
    return Response(
        _executar(motor.word, entrada, _materiais(banco, conta, projeto)), media_type=WORD,
        headers={"Content-Disposition": 'attachment; filename="flambagem_coluna_dados.docx"'},
    )


def _gravada(doc: t.Documento, registro_id: str | None = None) -> s.ColunaGravada:
    return s.ColunaGravada(
        documento=ResumoDeDocumento.model_validate(doc), entrada=doc.conteudo["entrada"],
        resumo=doc.conteudo["resumo"], registro_id=registro_id,
    )


def _colunas(banco: Session, projeto: t.Projeto) -> s.ColunasDoProjeto:
    atuais = {(r.documento_id, r.versao_documento): r.id for r in registros.listar(banco, projeto.id)}
    return s.ColunasDoProjeto(
        colunas=[_gravada(doc, atuais.get((doc.id, doc.versao))) for doc in dp.todos_do_tipo(banco, projeto.id, s.COLUNA)],
        materiais=_executar(motor.materiais_do_projeto, materiais_do_projeto(projeto)),
    )


def _gravar(banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: s.GravacaoDaColuna) -> s.ColunaGravada:
    resultado = _executar(motor.calcular, pedido.entrada, materiais_do_projeto(projeto))
    conteudo = {
        "entrada": pedido.entrada.model_dump(mode="json"),
        "resumo": motor.resumo(pedido.entrada, resultado).model_dump(mode="json"),
    }
    doc = dp.salvar(banco, projeto, s.COLUNA, doc, pedido.versao, conteudo,
                    motivo="Coluna verificada", nome=pedido.nome.strip())
    banco.commit()
    return _gravada(doc)


@router.get("/projects/{projeto_id}", response_model=s.ColunasDoProjeto)
def colunas(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.ColunasDoProjeto:
    return _colunas(banco, _projeto(banco, projeto_id, conta))


@router.post("/projects/{projeto_id}", response_model=s.ColunaGravada, status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GravacaoDaColuna, banco: Banco, conta: UsuarioAtual) -> s.ColunaGravada:
    return _gravar(banco, _projeto(banco, projeto_id, conta), None, pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{documento_id}", response_model=s.ColunaGravada)
def gravar(
    projeto_id: str, documento_id: str, pedido: s.GravacaoDaColuna, banco: Banco, conta: UsuarioAtual,
) -> s.ColunaGravada:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar(banco, projeto, dp.encontrar(projeto, documento_id, s.COLUNA), pedido)


@router.delete("/projects/{projeto_id}/{documento_id}", response_model=s.ColunasDoProjeto)
def apagar(projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.ColunasDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, documento_id, s.COLUNA)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
    banco.refresh(projeto)
    return _colunas(banco, projeto)
