# Derivado de tests/test_base_tecnica.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 9 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Critério Anglo AA-BR-DPST-DR-0001 (valores com o item) e a base técnica do projeto."""

from __future__ import annotations

import json
import math
from dataclasses import replace

import pytest

from core import criterio_anglo as ca


# ------------------------------------------------------------------ critério Anglo
def test_vento_do_critério_e_o_conflito_do_s3():
    assert (ca.V0_M_S, ca.S1, ca.S3) == (35.0, 1.0, 0.95)
    assert ca.item("5.6") == "Anglo 5.6"
    assert "0,95" in ca.CONFLITOS[0] and "grupo 4" in ca.CONFLITOS[0]
    assert ca.CODIGO in ca.REFERENCIA and ca.REVISAO == "1"


def test_tabela_2_de_sobrecargas():
    assert ca.sobrecarga("Plataformas de operação em geral").valor_kN_m2 == 5.0
    assert ca.sobrecarga("Cabines de controle").valor_kN_m2 == 10.0
    assert ca.sobrecarga("Escadas e passadiços em geral").valor_kN_m2 == 3.0
    with pytest.raises(ValueError, match="Tabela 2"):
        ca.sobrecarga("Lugar que não existe")
    assert len({s.local for s in ca.SOBRECARGAS}) == len(ca.SOBRECARGAS)


@pytest.mark.parametrize(
    ("espessura", "filete"),
    [(5.0, 3.0), (6.3, 3.0), (8.0, 5.0), (12.7, 5.0), (16.0, 6.0), (25.0, 8.0)],
)
def test_tabela_6_filete_minimo(espessura, filete):
    assert ca.filete_minimo_mm(espessura) == filete


@pytest.mark.parametrize(
    ("comprimento", "reducao"), [(2.0, None), (3.0, None), (4.5, 2.0), (8.0, 3.0), (12.0, 5.0)]
)
def test_tabela_5_reducao_das_cantoneiras(comprimento, reducao):
    assert ca.reducao_de_comprimento_mm(comprimento) == reducao


def test_capacidade_minima_da_ligacao_e_o_maior_entre_75_porcento_e_3_t():
    assert ca.capacidade_minima_da_ligacao_kN(100.0) == pytest.approx(75.0)
    assert ca.capacidade_minima_da_ligacao_kN(10.0) == pytest.approx(3 * 9.80665)


def test_limites_de_deslocamento_por_tipo():
    plataforma = ca.LIMITE_DO_TOPO_POR_TIPO[ca.TIPO_PLATAFORMA]
    assert plataforma.divisor == 400 and plataforma.base == "H"
    assert ca.LIMITE_DO_TOPO_POR_TIPO[ca.TIPO_PIPE_RACK].divisor == 250
    assert ca.LIMITE_ENTRE_PISOS.divisor == 500
    terca = next(d for d in ca.DESLOCAMENTOS_VERTICAIS if d.descricao.startswith("Terças"))
    assert terca.limite_mm(9000.0) == 30.0  # L/200 = 45 mm, mas no máximo 30 mm
    assert terca.texto == "L/200, máx. 30 mm"


@pytest.mark.parametrize(
    ("ne", "nm", "faixa", "atende"),
    [
        (13.0, 10.0, "preferencial", True),
        (7.0, 10.0, "alternativa", True),
        (4.0, 10.0, "abaixo", True),
        (10.0, 10.0, "fora", False),
        (20.0, 10.0, "fora", False),
    ],
)
def test_vibracao_5_7(ne, nm, faixa, atende):
    a = ca.avaliar_frequencia(ne, nm, 600.0)
    assert faixa in a.faixa and a.atende is atende
    assert a.amplitude_vertical_max_mm == pytest.approx(240.0 / 600.0)


def test_vibracao_coeficiente_dinamico():
    a = ca.avaliar_frequencia(13.0, 10.0)
    assert a.coeficiente_dinamico == pytest.approx(1 / (1 - (10 / 13) ** 2))
    assert math.isinf(ca.avaliar_frequencia(10.0, 10.0).coeficiente_dinamico)
    with pytest.raises(ValueError):
        ca.avaliar_frequencia(0.0, 10.0)


# ------------------------------------------------------------------ base técnica
















