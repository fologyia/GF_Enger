"""Memorial da estrutura: o que vem do banco (as seções desenhadas que as peças citam) e do documento gravado.

A composição do Word é a de ``app.calculo.conjuntos.memorial_word``.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from app.calculo.conjuntos.memorial_word import gerar, tem_conjunto, tem_portico
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao
from app.models import tabelas as t
from app.schemas import conjuntos as c
from app.schemas import portico as pt

__all__ = ["de_conteudo", "documentos_de_secao", "fontes", "gerar", "tem_conjunto", "tem_portico"]

FORMATO_DE_SECAO = "section"


def documentos_de_secao(portico: pt.Portico | None) -> set[str]:
    """Os documentos de seção que as peças citam."""
    return {pc.secao.documento for pc in (portico.pecas if portico else []) if pc.secao and pc.secao.documento}


def fontes(documentos: Iterable[t.Documento]) -> dict[str, FonteDeSecao]:
    """Os desenhos de seção entre os documentos dados (que já têm de ser de quem pede)."""
    return {
        doc.id: FonteDeSecao(doc.id, doc.nome, doc.versao, doc.conteudo["esboco"])
        for doc in documentos if doc.tipo == FORMATO_DE_SECAO and (doc.conteudo or {}).get("esboco")
    }


def de_conteudo(dados: dict[str, Any]) -> tuple[pt.Portico | None, c.Conjunto | None]:
    """Os dois modelos guardados num documento ``assembly`` (o que não estiver no formato fica de fora)."""
    p = dados.get("portico")
    cj = dados.get("conjunto")
    return (pt.Portico.model_validate(p) if isinstance(p, dict) and p.get("formato") == pt.FORMATO_V2 else None,
            c.Conjunto.model_validate(cj) if isinstance(cj, dict) and cj.get("instancias") else None)
