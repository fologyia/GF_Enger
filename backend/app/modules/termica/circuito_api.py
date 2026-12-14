"""Circuito fechado: a conta da página original e os circuitos gravados no projeto."""

from fastapi import APIRouter, status
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo.termica import circuito_fechado as motor
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules import registros
from app.modules.metalica.execucao import executar as _executar
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import termica as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/thermal/closed-circuit", tags=["térmica"])


@router.get("/catalog", response_model=s.CatalogoDoCircuito)
def catalogo() -> s.CatalogoDoCircuito:
    return motor.catalogo()


@router.post("/calculate", response_model=s.ResultadoDoCircuito)
def calcular(entrada: s.EntradaDoCircuito) -> s.ResultadoDoCircuito:
    return _executar(motor.calcular, entrada)


def _gravado(doc: t.Documento, registro_ids: list[str] | None = None) -> s.CircuitoGravado:
    return s.CircuitoGravado(
        documento=ResumoDeDocumento.model_validate(doc), entrada=doc.conteudo["entrada"],
        resumo=doc.conteudo["resumo"], registro_ids=registro_ids or [],
    )


def _circuitos(banco: Session, projeto: t.Projeto) -> s.CircuitosDoProjeto:
    atuais: dict[tuple[str, int], list[str]] = {}
    for r in registros.listar(banco, projeto.id):
        atuais.setdefault((r.documento_id, r.versao_documento), []).append(r.id)
    return s.CircuitosDoProjeto(circuitos=[
        _gravado(doc, atuais.get((doc.id, doc.versao))) for doc in dp.todos_do_tipo(banco, projeto.id, s.CIRCUITO)
    ])


def _gravar(banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: s.GravacaoDoCircuito) -> s.CircuitoGravado:
    conteudo = {
        "entrada": pedido.entrada.model_dump(mode="json"),
        "resumo": _executar(motor.resumo, pedido.entrada).model_dump(mode="json"),
    }
    doc = dp.salvar(banco, projeto, s.CIRCUITO, doc, pedido.versao, conteudo,
                    motivo="Circuito fechado", nome=pedido.nome.strip())
    banco.commit()
    return _gravado(doc)


@router.get("/projects/{projeto_id}", response_model=s.CircuitosDoProjeto)
def circuitos(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.CircuitosDoProjeto:
    return _circuitos(banco, _projeto(banco, projeto_id, conta))


@router.post("/projects/{projeto_id}", response_model=s.CircuitoGravado, status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GravacaoDoCircuito, banco: Banco, conta: UsuarioAtual) -> s.CircuitoGravado:
    return _gravar(banco, _projeto(banco, projeto_id, conta), None, pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{documento_id}", response_model=s.CircuitoGravado)
def gravar(
    projeto_id: str, documento_id: str, pedido: s.GravacaoDoCircuito, banco: Banco, conta: UsuarioAtual,
) -> s.CircuitoGravado:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar(banco, projeto, dp.encontrar(projeto, documento_id, s.CIRCUITO), pedido)


@router.delete("/projects/{projeto_id}/{documento_id}", response_model=s.CircuitosDoProjeto)
def apagar(projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.CircuitosDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, documento_id, s.CIRCUITO)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
    banco.refresh(projeto)
    return _circuitos(banco, projeto)
