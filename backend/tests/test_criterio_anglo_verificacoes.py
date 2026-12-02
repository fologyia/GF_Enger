# Derivado de tests/test_criterio_anglo_verificacoes.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 9 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Exigências do critério Anglo nas verificações: diagonal, deslocamentos, chapa de nó e soldas."""

from __future__ import annotations

from dataclasses import replace

import pytest

from core import contraventamento_barras as cb
from core import criterio_anglo as ca


def _anglo(verificacoes) -> dict[str, object]:
    return {
        v.nome: v for v in verificacoes if "Anglo" in v.referencia or v.nome.startswith("Anglo")
    }


# ------------------------------------------------------------------ diagonal
def verificar(d: cb.Diagonal, *, anglo: bool = True, comprimento: float = 7200.0):
    return cb.verificar_diagonal(
        d,
        "X",
        comprimento_mm=comprimento,
        comprimento_destravado_mm=comprimento / 2,
        tracao_kN=20.0,
        compressao_kN=0.0,
        criterio_anglo=anglo,
    )


def test_sem_o_criterio_nao_ha_linhas_anglo():
    assert not [
        v for v in verificar(cb.Diagonal(), anglo=False).verificacoes if "Anglo" in v.referencia
    ]


def test_cantoneira_ganha_espessura_minima_reducao_e_capacidade_da_ligacao():
    linhas = {v.nome: v for v in verificar(cb.Diagonal()).verificacoes if "Anglo" in v.referencia}
    espessura = linhas["X: espessura mínima da cantoneira"]
    assert espessura.status == "OK" and espessura.solicitante == 4.75
    reducao = linhas["X: redução do comprimento da cantoneira (protensão)"]
    assert reducao.status == "INFO" and reducao.resistente == 3.0  # 7,2 m: Tabela 5 → 3 mm
    assert linhas["X: diâmetro mínimo do parafuso"].status == "OK"
    assert "X: capacidade mínima da ligação" in linhas


def test_parafuso_a307_numa_diagonal_reprova_pelo_criterio():
    linhas = {v.nome: v for v in verificar(cb.Diagonal(grau="A307")).verificacoes}
    assert linhas["X: grau do parafuso"].status == "NÃO OK"


def test_parafuso_acima_de_uma_polegada_pede_atencao():
    linhas = {v.nome: v for v in verificar(cb.Diagonal(parafuso='1 1/8"')).verificacoes}
    assert linhas['X: parafuso acima de 1"'].status == "ALERTA"


# ------------------------------------------------------------------ deslocamentos






# ------------------------------------------------------------------ chapa de nó










