"""As rotas de uma página do molde padrão: catálogo, conta, Word e os cálculos do projeto.

Sem ``from __future__ import annotations``: as anotações das rotas usam a entrada de cada
ferramenta (a dataclass do motor), que o FastAPI precisa ver como tipo de verdade.
"""

from typing import Any

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, Field, create_model
from sqlalchemy.orm import Session

from app.api.v1.projetos import _projeto
from app.calculo.metalica import padrao
from app.dependencias_de_conta import UsuarioAtual
from app.models import tabelas as t
from app.modules import registros
from app.modules.metalica.execucao import executar as _executar
from app.modules.plataforma import documentos_projeto as dp
from app.repositories.banco import Banco
from app.schemas import padrao_metalica as s
from app.schemas.projetos import ResumoDeDocumento

WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def rotas(f: padrao.Ferramenta, prefixo: str, nome_do_modelo: str) -> APIRouter:
    router = APIRouter(prefix=prefixo, tags=["estrutura metálica"])
    Entrada: Any = f.entrada
    Gravacao: Any = create_model(
        f"GravacaoDe{nome_do_modelo}", __base__=BaseModel,
        nome=(str, Field(min_length=1, max_length=120)), entrada=(Entrada, ...), versao=(int, 0),
    )

    @router.get("/catalog", response_model=s.CatalogoPadrao, name=f"catalogo_{f.ferramenta}")
    def catalogo() -> s.CatalogoPadrao:
        return _executar(padrao.catalogo, f)

    @router.post("/calculate", response_model=s.ResultadoPadrao, name=f"calcular_{f.ferramenta}")
    def calcular(entrada: Entrada) -> s.ResultadoPadrao:
        return _executar(padrao.calcular, f, entrada)

    @router.post("/report/docx", response_class=Response, responses={200: {"content": {WORD: {}}}},
                 name=f"word_{f.ferramenta}")
    def word(entrada: Entrada) -> Response:
        return Response(_executar(padrao.word, f, entrada), media_type=WORD,
                        headers={"Content-Disposition": f'attachment; filename="{f.arquivo}.docx"'})

    @router.post("/report/pdf", response_class=Response, responses={200: {"content": {"application/pdf": {}}}},
                 name=f"pdf_{f.ferramenta}")
    def pdf(entrada: Entrada) -> Response:
        return Response(_executar(padrao.pdf, f, entrada), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{f.arquivo}.pdf"'})

    def _gravado(doc: t.Documento, registro_ids: list[str] | None = None) -> s.CalculoPadraoGravado:
        return s.CalculoPadraoGravado(
            documento=ResumoDeDocumento.model_validate(doc), entrada=doc.conteudo["entrada"],
            resumo=doc.conteudo.get("resumo"), registro_ids=registro_ids or [],
        )

    def _calculos(banco: Session, projeto: t.Projeto) -> s.CalculosPadraoDoProjeto:
        atuais: dict[tuple[str, int], list[str]] = {}
        for r in registros.listar(banco, projeto.id):
            atuais.setdefault((r.documento_id, r.versao_documento), []).append(r.id)
        return s.CalculosPadraoDoProjeto(calculos=[
            _gravado(doc, atuais.get((doc.id, doc.versao))) for doc in dp.todos_do_tipo(banco, projeto.id, f.tipo)
        ])

    def _gravar(banco: Session, projeto: t.Projeto, doc: t.Documento | None, pedido: Any) -> s.CalculoPadraoGravado:
        dados = padrao._dict(pedido.entrada)
        resumo = _executar(padrao.resumo, f, dados)
        conteudo = {"entrada": dados, "resumo": None if resumo is None else resumo.model_dump(mode="json")}
        doc = dp.salvar(banco, projeto, f.tipo, doc, pedido.versao, conteudo, motivo=f.nome, nome=pedido.nome.strip())
        banco.commit()
        return _gravado(doc)

    @router.get("/projects/{projeto_id}", response_model=s.CalculosPadraoDoProjeto, name=f"calculos_{f.ferramenta}")
    def calculos(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> s.CalculosPadraoDoProjeto:
        return _calculos(banco, _projeto(banco, projeto_id, conta))

    @router.post("/projects/{projeto_id}", response_model=s.CalculoPadraoGravado, status_code=status.HTTP_201_CREATED,
                 name=f"criar_{f.ferramenta}")
    def criar(projeto_id: str, pedido: Gravacao, banco: Banco, conta: UsuarioAtual) -> s.CalculoPadraoGravado:
        return _gravar(banco, _projeto(banco, projeto_id, conta), None, pedido.model_copy(update={"versao": 0}))

    @router.put("/projects/{projeto_id}/{documento_id}", response_model=s.CalculoPadraoGravado,
                name=f"gravar_{f.ferramenta}")
    def gravar(projeto_id: str, documento_id: str, pedido: Gravacao, banco: Banco,
               conta: UsuarioAtual) -> s.CalculoPadraoGravado:
        projeto = _projeto(banco, projeto_id, conta)
        return _gravar(banco, projeto, dp.encontrar(projeto, documento_id, f.tipo), pedido)

    @router.delete("/projects/{projeto_id}/{documento_id}", response_model=s.CalculosPadraoDoProjeto,
                   name=f"apagar_{f.ferramenta}")
    def apagar(projeto_id: str, documento_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> s.CalculosPadraoDoProjeto:
        projeto = _projeto(banco, projeto_id, conta)
        doc = dp.encontrar(projeto, documento_id, f.tipo)
        dp.conferir_versao(doc, versao)
        banco.delete(doc)
        banco.commit()
        banco.refresh(projeto)
        return _calculos(banco, projeto)

    return router
