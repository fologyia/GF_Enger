"""Quadros do memorial: números em pt-BR, só as colunas com dado e larguras pelo conteúdo."""

from collections.abc import Sequence
from math import isfinite
from typing import Any

#: A soma das larguras que os geradores do memorial esperam (a largura útil da página, em twips).
LARGURA_UTIL = 9360
VAZIO = "—"


def numero(valor: Any, casas: int = 2) -> str:
    """1234.5 → "1.234,50"; vazio, não numérico ou não finito → "—"; o zero negativo perde o sinal."""
    if valor is None or isinstance(valor, bool | str) or not isfinite(valor):
        return VAZIO
    texto = f"{valor:,.{casas}f}"
    if not texto.strip("-0,."):
        texto = texto.lstrip("-")
    return texto.replace(",", "\0").replace(".", ",").replace("\0", ".")


def quadro(
    legenda: str, colunas: Sequence[tuple[str, float]], linhas: Sequence[Sequence[Any]], *, fonte: float | None = None,
) -> list[dict[str, Any]]:
    """A tabela para ``resultados["tabelas_memorial"]`` (nenhuma, sem linhas). ``colunas``: título e peso da
    largura; a coluna vazia em todas as linhas não sai."""
    if not linhas:
        return []
    textos = [[VAZIO if celula in (None, "") else str(celula) for celula in linha] for linha in linhas]
    usadas = [i for i in range(len(colunas)) if any(linha[i] != VAZIO for linha in textos)]
    total = sum(colunas[i][1] for i in usadas)
    return [{
        "legenda": legenda, "cabecalhos": [colunas[i][0] for i in usadas],
        "linhas": [[linha[i] for i in usadas] for linha in textos],
        "larguras": [int(LARGURA_UTIL * colunas[i][1] / total) for i in usadas],
        **({"fonte": fonte} if fonte else {}),
    }]
