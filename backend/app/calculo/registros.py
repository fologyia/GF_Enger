"""Registro técnico de uma avaliação pelo contrato v2 do original."""

from collections.abc import Mapping, Sequence
from typing import Any, TypedDict, Unpack

from app.calculo.capacidades import REGISTRO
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
