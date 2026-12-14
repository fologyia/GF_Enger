"""Tanques e linhas no tempo: a conta da página original (as quatro abas) e os cálculos do projeto."""

from fastapi import APIRouter, status
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo.fluidos import tanques_e_linhas as motor
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules import registros
from app.modules.metalica.execucao import executar as _executar
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import fluidos as sf
from app.schemas import tanques as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/fluids/tanks-and-lines", tags=["fluidos"])


@router.get("/catalog", response_model=s.CatalogoDeTanques)
def catalogo() -> s.CatalogoDeTanques:
    return motor.catalogo()


@router.post("/calculate", response_model=s.ResultadoDeTanques)
def calcular(entrada: s.EntradaDeTanques) -> s.ResultadoDeTanques:
    return _executar(motor.calcular, entrada)


def _gravado(doc: t.Documento, registro_ids: list[str] | None = None) -> s.TanquesGravado:
    return s.TanquesGravado(
        documento=ResumoDeDocumento.model_validate(doc), entrada=doc.conteudo["entrada"],
        resumo=doc.conteudo["resumo"], registro_ids=registro_ids or [],
    )


def _calores(banco: Session, projeto: t.Projeto) -> s.TanquesDoProjeto:
    atuais: dict[tuple[str, int], list[str]] = {}
    for r in registros.listar(banco, projeto.id):
        atuais.setdefault((r.documento_id, r.versao_documento), []).append(r.id)
    return s.TanquesDoProjeto(calculos=[
        _gravado(doc, atuais.get((doc.id, doc.versao))) for doc in dp.todos_do_tipo(banco, projeto.id, sf.TANQUES)
    ])


def _gravar(banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: s.GravacaoDeTanques) -> s.TanquesGravado:
    conteudo = {
        "entrada": pedido.entrada.model_dump(mode="json"),
        "resumo": _executar(motor.resumo, pedido.entrada).model_dump(mode="json"),
    }
    doc = dp.salvar(banco, projeto, sf.TANQUES, doc, pedido.versao, conteudo,
                    motivo="Tanques e linhas no tempo", nome=pedido.nome.strip())
    banco.commit()
    return _gravado(doc)


@router.get("/projects/{projeto_id}", response_model=s.TanquesDoProjeto)
def calores(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.TanquesDoProjeto:
    return _calores(banco, _projeto(banco, projeto_id, conta))


@router.post("/projects/{projeto_id}", response_model=s.TanquesGravado, status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GravacaoDeTanques, banco: Banco, conta: UsuarioAtual) -> s.TanquesGravado:
    return _gravar(banco, _projeto(banco, projeto_id, conta), None, pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{documento_id}", response_model=s.TanquesGravado)
def gravar(
    projeto_id: str, documento_id: str, pedido: s.GravacaoDeTanques, banco: Banco, conta: UsuarioAtual,
) -> s.TanquesGravado:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar(banco, projeto, dp.encontrar(projeto, documento_id, sf.TANQUES), pedido)


@router.delete("/projects/{projeto_id}/{documento_id}", response_model=s.TanquesDoProjeto)
def apagar(projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.TanquesDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, documento_id, sf.TANQUES)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
    banco.refresh(projeto)
    return _calores(banco, projeto)
