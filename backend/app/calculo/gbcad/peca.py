"""Conferência da peça antes de gravar: o esboço passa pelas mesmas regras do editor de Desenhar seção."""

from __future__ import annotations

from app.schemas.gbcad import Extrusao, PecaGbCad
from core.esboco import ErroDeEsboco, esboco_de_dicionario

MAIS_CURVAS = 3000


def conferir(peca: PecaGbCad) -> None:
    """Recusa um esboço que o editor não abriria. A forma da peça é conferida no desenho, no navegador."""
    for operacao in peca.operacoes:
        if not isinstance(operacao, Extrusao):
            continue
        nome = operacao.nome or operacao.id
        curvas = operacao.esboco.get("curvas")
        if isinstance(curvas, list) and len(curvas) > MAIS_CURVAS:
            raise ValueError(f"{nome}: o esboço tem {len(curvas)} curvas, e o limite é {MAIS_CURVAS}.")
        try:
            esboco_de_dicionario(operacao.esboco)
        except ErroDeEsboco as erro:
            raise ValueError(f"{nome}: {erro}") from erro
        except (KeyError, TypeError, AttributeError) as erro:
            raise ValueError(f"{nome}: o esboço está incompleto.") from erro
