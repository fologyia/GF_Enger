"""Registro técnico de uma avaliação pelo contrato v2 do original."""

from collections.abc import Mapping, Sequence
from math import isfinite
from typing import Any, TypedDict, Unpack

from app.calculo.capacidades import REGISTRO
from core.project_records import utilizacao_registro
from core.technical_records import criar_registro_tecnico as criar_registro_original


class DetalhesDoRegistro(TypedDict, total=False):
    premissas: Sequence[Any]
    equacoes: Sequence[Any]
    criterios: Sequence[Any]
    incertezas: Mapping[str, Any] | None
    alertas: Sequence[Any]
    conclusao: str
    responsavel: str
    casos_carga_ids: Sequence[Any]
    componentes_ids: Sequence[Any]
    materiais_ids: Sequence[Any]


def criar_registro_tecnico(
    capacidade_id: str,
    *,
    modulo: str,
    id_tecnico: str | None = None,
    titulo_do_modulo: str | None = None,
    titulo: str,
    status: str,
    resumo: str,
    entradas: Mapping[str, Any],
    resultados: Mapping[str, Any],
    referencias: Sequence[Any] = (),
    **detalhes: Unpack[DetalhesDoRegistro],
) -> dict[str, Any]:
    """Emite o registro com o método e a versão da capacidade que fez a conta."""
    capacidade = REGISTRO[capacidade_id]
    if modulo not in capacidade.modulos:
        raise ValueError(f"A capacidade {capacidade_id} não pertence ao módulo {modulo}.")
    registro: dict[str, Any] = criar_registro_original(
        modulo=titulo_do_modulo or modulo,
        modulo_id=id_tecnico or modulo,
        titulo=titulo,
        status=status,
        resumo=resumo,
        entradas=entradas,
        resultados=resultados,
        metodo=capacidade.metodo,
        metodo_versao=capacidade.versao,
        referencias=(*capacidade.normas, *referencias),
        **detalhes,
    )
    registro["capacidade_id"] = capacidade_id
    return registro


def veredito(status: object, resultados: object) -> tuple[bool | None, float | None]:
    """Se o cálculo atende (``None`` quando ele não julga nada) e o maior aproveitamento, em fração."""
    texto = str(status or "").casefold()
    if texto.startswith(("não atende", "não ok", "reprovado")):
        atende: bool | None = False
    else:
        atende = True if texto.startswith(("atende", "aprovado")) or texto == "ok" else None
    uso = utilizacao_registro({"resultados": resultados}) if atende is not None else None
    return atende, uso if uso is None or isfinite(uso) else None
