"""Versões de conjuntos guardadas no banco do Studio."""

from collections.abc import Mapping
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.tabelas import ConjuntoDaBiblioteca as Conjunto


def listar(banco: Session, dominio: str) -> list[Conjunto]:
    return list(
        banco.scalars(
            select(Conjunto)
            .where(Conjunto.dominio == dominio)
            .order_by(Conjunto.nome, Conjunto.versao.desc())
        )
    )


def salvar(banco: Session, dominio: str, conjunto: Mapping[str, Any]) -> Conjunto:
    nome = conjunto["nome"]
    anterior = banco.scalar(
        select(func.max(Conjunto.versao)).where(Conjunto.dominio == dominio, Conjunto.nome == nome)
    )
    registro = Conjunto(
        dominio=dominio,
        nome=nome,
        versao=(anterior or 0) + 1,
        grafo=conjunto["grafo"],
        portas=conjunto["portas"],
    )
    banco.add(registro)
    banco.commit()
    return registro
