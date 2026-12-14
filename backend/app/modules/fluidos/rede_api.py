"""Rede de tubos: a conta da página original e as redes gravadas no projeto, uma por documento."""

from fastapi import APIRouter, Response, status
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo.fluidos import rede_de_tubos as motor
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules import registros
from app.modules.metalica.execucao import executar as _executar
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import fluidos as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/fluids/pipe-network", tags=["fluidos"])


@router.get("/catalog", response_model=s.CatalogoDaRede)
def catalogo() -> s.CatalogoDaRede:
    return motor.catalogo()


@router.post("/calculate", response_model=s.ResultadoDaRede)
def calcular(entrada: s.EntradaDaRede) -> s.ResultadoDaRede:
    return _executar(motor.calcular, entrada)


@router.post("/day", response_model=s.ResultadoDoDia)
def dia(entrada: s.EntradaDaRede) -> s.ResultadoDoDia:
    return _executar(motor.dia, entrada)


@router.post("/csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
def em_csv(entrada: s.EntradaDaRede) -> Response:
    return Response(
        _executar(motor.csv, entrada), media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="rede_de_tubos.csv"'},
    )


def _gravada(doc: t.Documento, registro_ids: list[str] | None = None) -> s.RedeGravada:
    return s.RedeGravada(
        documento=ResumoDeDocumento.model_validate(doc), entrada=doc.conteudo["entrada"],
        resumo=doc.conteudo["resumo"], registro_ids=registro_ids or [],
    )


def _redes(banco: Session, projeto: t.Projeto) -> s.RedesDoProjeto:
    atuais: dict[tuple[str, int], list[str]] = {}
    for r in registros.listar(banco, projeto.id):
        atuais.setdefault((r.documento_id, r.versao_documento), []).append(r.id)
    return s.RedesDoProjeto(
        redes=[_gravada(doc, atuais.get((doc.id, doc.versao))) for doc in dp.todos_do_tipo(banco, projeto.id, s.REDE)],
    )


def _gravar(banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: s.GravacaoDaRede) -> s.RedeGravada:
    conteudo = {
        "entrada": pedido.entrada.model_dump(mode="json"),
        "resumo": _executar(motor.resumo, pedido.entrada).model_dump(mode="json"),
    }
    doc = dp.salvar(banco, projeto, s.REDE, doc, pedido.versao, conteudo,
                    motivo="Rede de tubos", nome=pedido.nome.strip())
    banco.commit()
    return _gravada(doc)


@router.get("/projects/{projeto_id}", response_model=s.RedesDoProjeto)
def redes(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.RedesDoProjeto:
    return _redes(banco, _projeto(banco, projeto_id, conta))


@router.post("/projects/{projeto_id}", response_model=s.RedeGravada, status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GravacaoDaRede, banco: Banco, conta: UsuarioAtual) -> s.RedeGravada:
    return _gravar(banco, _projeto(banco, projeto_id, conta), None, pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{documento_id}", response_model=s.RedeGravada)
def gravar(
    projeto_id: str, documento_id: str, pedido: s.GravacaoDaRede, banco: Banco, conta: UsuarioAtual,
) -> s.RedeGravada:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar(banco, projeto, dp.encontrar(projeto, documento_id, s.REDE), pedido)


@router.delete("/projects/{projeto_id}/{documento_id}", response_model=s.RedesDoProjeto)
def apagar(projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.RedesDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, documento_id, s.REDE)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
    banco.refresh(projeto)
    return _redes(banco, projeto)
