"""Vigas de piso: a conta da página original e as vigas gravadas no projeto, uma por documento."""

from collections.abc import Callable

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo import nucleo
from app.calculo.metalica import viga_de_piso as motor
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules import registros
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import metalica as s
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/steel/floor-beams", tags=["estrutura metálica"])


def _executar[**P, T](fn: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """Os erros de entrada do motor vão inteiros para a tela, em português, como na página original."""
    try:
        return nucleo.executar(fn, *args, **kwargs)
    except ValueError as erro:
        raise HTTPException(422, str(erro)) from erro


@router.get("/catalog", response_model=s.CatalogoDaVigaDePiso)
def catalogo() -> s.CatalogoDaVigaDePiso:
    return _executar(motor.catalogo)


@router.post("/calculate", response_model=s.ResultadoDaVigaDePiso)
def calcular(entrada: s.EntradaDaVigaDePiso) -> s.ResultadoDaVigaDePiso:
    return _executar(motor.calcular, entrada)


@router.post("/csv", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
def verificacoes_em_csv(entrada: s.EntradaDaVigaDePiso) -> Response:
    return Response(
        _executar(motor.csv, entrada), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="viga_de_piso_verificacoes.csv"'},
    )


def _gravada(doc: t.Documento, registro_id: str | None = None) -> s.VigaDePisoGravada:
    return s.VigaDePisoGravada(
        documento=ResumoDeDocumento.model_validate(doc), entrada=doc.conteudo["entrada"],
        resumo=doc.conteudo["resumo"], registro_id=registro_id,
    )


def _vigas(banco: Session, projeto: t.Projeto) -> s.VigasDePisoDoProjeto:
    atuais = {(r.documento_id, r.versao_documento): r.id for r in registros.listar(banco, projeto.id)}
    base = dp.do_tipo(projeto, dp.BASE)
    dados_da_base = base.conteudo["base"] if base else None
    return s.VigasDePisoDoProjeto(
        vigas=[_gravada(doc, atuais.get((doc.id, doc.versao))) for doc in dp.todos_do_tipo(banco, projeto.id, s.VIGA_DE_PISO)],
        padrao=_executar(motor.padrao, dados_da_base),
        base=_executar(motor.base_do_projeto, dados_da_base, base.versao if base else 0),
    )


def _gravar(banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: s.GravacaoDaVigaDePiso) -> s.VigaDePisoGravada:
    resultado = _executar(motor.calcular, pedido.entrada)
    conteudo = {
        "entrada": pedido.entrada.model_dump(mode="json"),
        "resumo": motor.resumo(pedido.entrada, resultado).model_dump(mode="json"),
    }
    doc = dp.salvar(banco, projeto, s.VIGA_DE_PISO, doc, pedido.versao, conteudo,
                    motivo="Viga de piso calculada", nome=pedido.nome.strip())
    banco.commit()
    return _gravada(doc)


@router.get("/projects/{projeto_id}", response_model=s.VigasDePisoDoProjeto)
def vigas(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.VigasDePisoDoProjeto:
    return _vigas(banco, _projeto(banco, projeto_id, conta))


@router.post("/projects/{projeto_id}", response_model=s.VigaDePisoGravada, status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GravacaoDaVigaDePiso, banco: Banco, conta: UsuarioAtual) -> s.VigaDePisoGravada:
    return _gravar(banco, _projeto(banco, projeto_id, conta), None, pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{documento_id}", response_model=s.VigaDePisoGravada)
def gravar(
    projeto_id: str, documento_id: str, pedido: s.GravacaoDaVigaDePiso, banco: Banco, conta: UsuarioAtual,
) -> s.VigaDePisoGravada:
    projeto = _projeto(banco, projeto_id, conta)
    return _gravar(banco, projeto, dp.encontrar(projeto, documento_id, s.VIGA_DE_PISO), pedido)


@router.delete("/projects/{projeto_id}/{documento_id}", response_model=s.VigasDePisoDoProjeto)
def apagar(projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.VigasDePisoDoProjeto:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, documento_id, s.VIGA_DE_PISO)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
    banco.refresh(projeto)
    return _vigas(banco, projeto)
