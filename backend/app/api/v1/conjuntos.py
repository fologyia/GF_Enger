"""Conjuntos mecânicos (Adendo A, P0): conferir o conjunto antes de resolver."""

from __future__ import annotations

from collections import defaultdict
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.modules.conjuntos import unidades as un
from app.modules.conjuntos import validacao
from app.repositories import banco
from app.repositories import conjuntos as biblioteca
from app.schemas import conjuntos as c

router = APIRouter(prefix="/assemblies", tags=["conjuntos"])
Banco = Annotated[Session, Depends(banco.sessao)]


@router.post("/validate", response_model=c.ConferenciaDoConjunto)
def conferir(conjunto: c.Conjunto, sessao: Banco) -> c.ConferenciaDoConjunto:
    """Identidades, referenciais, interfaces e graus, leis, dimensões, casos e subfluxos versionados."""
    versoes: dict[tuple[str, str], list[int]] = defaultdict(list)
    dominios = {
        m.subfluxo.dominio for i in conjunto.instancias for m in i.modelos
    } | {i.definicao.dominio for i in conjunto.instancias if i.definicao}
    for dominio in dominios:
        for registro in biblioteca.listar(sessao, dominio):
            versoes[(dominio, registro.nome)].append(registro.versao)
    return validacao.conferir(conjunto, versoes)


@router.get("/units", response_model=dict[str, list[str]])
def unidades() -> dict[str, list[str]]:
    """As unidades aceitas em cada dimensão (base do Montador: N, mm, rad)."""
    return {dimensao: list(tabela) for dimensao, tabela in un.TABELAS.items()}
