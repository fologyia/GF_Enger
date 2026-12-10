"""Conjuntos mecânicos (Adendo A, P0): conferir o conjunto antes de resolver."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.modules import estrutura
from app.modules.conjuntos import equilibrio, validacao, verificacao
from app.modules.conjuntos import memorial as memorial_do_conjunto
from app.modules.conjuntos import unidades as un
from app.repositories import banco
from app.repositories import conjuntos as biblioteca
from app.schemas import conjuntos as c
from app.schemas import portico as pt
from app.schemas import vigas as v

router = APIRouter(prefix="/assemblies", tags=["conjuntos"])
Banco = Annotated[Session, Depends(banco.sessao)]


MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
EXEMPLOS = Path(__file__).resolve().parents[4] / "fixtures" / "exemplos"


def _biblioteca(conjunto: c.Conjunto, sessao: Session) -> dict[tuple[str, str], list[int]]:
    versoes: dict[tuple[str, str], list[int]] = defaultdict(list)
    dominios = {m.subfluxo.dominio for i in conjunto.instancias for m in i.modelos} | {
        i.definicao.dominio for i in conjunto.instancias if i.definicao
    }
    for dominio in dominios:
        for registro in biblioteca.listar(sessao, dominio):
            versoes[(dominio, registro.nome)].append(registro.versao)
    return versoes


@router.post("/validate", response_model=c.ConferenciaDoConjunto)
def conferir(conjunto: c.Conjunto, sessao: Banco) -> c.ConferenciaDoConjunto:
    """Identidades, referenciais, interfaces e graus, leis, dimensões, casos e subfluxos versionados."""
    return validacao.conferir(conjunto, _biblioteca(conjunto, sessao))


@router.post("/solve", response_model=c.ResultadoDoConjunto)
def resolver(pedido: c.PedidoDeSolucao, sessao: Banco) -> c.ResultadoDoConjunto:
    """Equilíbrio determinado no plano (P2): reações por interface e caso, resíduos e caminho de carga."""
    return equilibrio.resolver(pedido, _biblioteca(pedido.conjunto, sessao))


@router.post("/frame/solve", response_model=pt.ResultadoDoPortico)
def resolver_portico(pedido: pt.Portico) -> pt.ResultadoDoPortico:
    """A estrutura desenhada (pórtico plano): reações, corpo livre e N, V, M e flecha por peça, por caso,
    por combinação e a envoltória. Diz também se é uma barra reta (o detalhe pelo núcleo de vigas)."""
    return estrutura.resolver(pedido)


@router.post("/frame/detail", response_model=v.ResultadoDaViga)
def detalhe_da_barra(pedido: pt.PedidoDeDetalhe) -> v.ResultadoDaViga:
    """A barra reta pelo núcleo de vigas do original: diagramas alinhados, tensões, torque, fadiga,
    flambagem e segunda ordem, de um caso, de uma combinação ou de todas as cargas."""
    return estrutura.detalhe(pedido.portico, pedido.selecao)


@router.post("/frame/from-beam", response_model=pt.Portico)
def estrutura_da_viga(modelo: v.ModeloDaViga) -> pt.Portico:
    """A barra de Vigas e eixos como estrutura (peças cortadas nas rótulas, apoios nos nós)."""
    return estrutura.de_viga(modelo)


@router.post("/frame/text", response_model=pt.TextoDaEstrutura)
def texto_da_estrutura(portico: pt.Portico) -> pt.TextoDaEstrutura:
    """A estrutura em texto (linguagem do original), se ela for uma barra reta."""
    return estrutura.texto(portico)


@router.post("/frame/bar-section", response_model=v.SecaoNaViga)
def consulta_na_peca(pedido: pt.PedidoDeSecaoDaPeca) -> v.SecaoNaViga:
    """A consulta numa seção de qualquer peça: esforços, tensões, fadiga e as contas do Montador."""
    from fastapi import HTTPException

    try:
        return estrutura.secao_da_peca(pedido)
    except ValueError as erro:
        raise HTTPException(422, str(erro)) from erro


@router.post("/frame/verify", response_model=list[pt.VerificacaoNoMontador])
def verificar_no_montador(pedido: pt.PedidoDeVerificacao) -> list[pt.VerificacaoNoMontador]:
    """As contas do Montador que servem para uma peça (barra, eixo, coluna) ou ligação (pino, chapa)."""
    from fastapi import HTTPException

    try:
        return verificacao.opcoes(pedido)
    except ValueError as erro:
        raise HTTPException(422, str(erro)) from erro


@router.post("/report/docx", response_class=Response,
             responses={200: {"content": {MIME_DOCX: {}}, "description": "Memorial do conjunto em Word."}})
def memorial(pedido: pt.PedidoDeMemorial) -> Response:
    """Memorial do conjunto (premissas, esquema, resultados, revisão, procedência e limitações)."""
    from fastapi import HTTPException
    from pydantic import ValidationError

    try:
        conjunto = c.Conjunto.model_validate(pedido.conjunto) if pedido.conjunto and pedido.conjunto.get("instancias") else None
        dados = memorial_do_conjunto.gerar(pedido.nome, pedido.versao, pedido.portico, conjunto)
    except ValidationError as erro:
        raise HTTPException(422, f"O modelo das tabelas não é válido: {erro.errors()[0]['msg']}") from erro
    except ValueError as erro:
        raise HTTPException(422, str(erro)) from erro
    return Response(dados, media_type=MIME_DOCX)


@router.get("/frame/section", response_model=pt.SecaoDaPeca)
def secao_da_peca(nome: str) -> pt.SecaoDaPeca:
    """A, I e W de um perfil do catálogo ou de uma seção salva, para uma peça do conjunto."""
    from fastapi import HTTPException

    from core import section_catalog as catalogo

    try:
        perfil = catalogo.obter_perfil(nome)
    except Exception as erro:  # noqa: BLE001 - o catálogo levanta tipos variados
        raise HTTPException(404, f"Seção {nome!r} não encontrada no catálogo.") from erro
    c_y = perfil.centroide_y_mm or perfil.altura_mm / 2
    fibra = max(c_y, perfil.altura_mm - c_y)
    return pt.SecaoDaPeca(
        nome=nome,
        origem="catalogo",
        area_mm2=perfil.area_mm2,
        inercia_mm4=perfil.ix_mm4,
        modulo_resistente_mm3=perfil.ix_mm4 / fibra if fibra > 0 else None,
    )


@router.get("/examples", response_model=list[c.Conjunto])
def exemplos() -> list[c.Conjunto]:
    """Os conjuntos de referência do Adendo A (viga biapoiada com pinos e chapas)."""
    return [
        c.Conjunto.model_validate(json.loads(arquivo.read_text(encoding="utf-8")))
        for arquivo in sorted(EXEMPLOS.glob("*.conjunto.json"))
    ]


@router.get("/units", response_model=dict[str, list[str]])
def unidades() -> dict[str, list[str]]:
    """As unidades aceitas em cada dimensão (base do Montador: N, mm, rad)."""
    return {dimensao: list(tabela) for dimensao, tabela in un.TABELAS.items()}
