# Derivado de tests/test_colunas_do_modelo.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 15 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Colunas do modelo: os pilares do SolidWorks com os travamentos lidos do esqueleto."""

from __future__ import annotations

import json
import math
import re
from dataclasses import replace
from pathlib import Path

import pytest

from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import plano_de_cargas as pc
from core import travamentos_da_coluna as tc
from core import verificacao_barras as vb
from core.project_store import obter_projeto_ativo, salvar_projeto
from core.record_charts import imagens_do_registro
from tests import portico_3d_teste01 as t
from tests.test_nucleo_esforcos_ponta_a_ponta import montar

RAIZ = Path(__file__).resolve().parent.parent
ALMA_EM_X = (1.0, 0.0, 0.0)


def corpo(nome, inicio, fim, direcao=None, secao=(200.0, 200.0)):
    return ld.CorpoDoModelo(
        nome,
        "",
        "",
        tuple(float(v) for v in inicio),
        tuple(float(v) for v in fim),
        math.dist(inicio, fim),
        None,
        "BARRA",
        secao,
        direcao,
    )


def esqueleto(*corpos) -> ld.GeometriaDoModelo:
    return ld.GeometriaDoModelo(corpos=tuple(corpos))




# ------------------------------------------------------------------ o pilar no esqueleto










def test_rotulada_e_solta_sem_travamento_nao_fica_de_pe():
    with pytest.raises(ValueError, match="não fica de pé"):
        tc.trechos_pelas_pontas("x", 4000.0, (), tc.PINO, tc.LIVRE)
    with pytest.raises(ValueError, match="base livre"):
        tc.trechos_pelas_pontas("x", 4000.0, (2000.0,), tc.LIVRE, tc.PINO)
    with pytest.raises(ValueError, match="desconhecida"):
        tc.trechos_pelas_pontas("x", 4000.0, (), "solda", tc.PINO)


@pytest.mark.parametrize(
    ("base", "topo", "apoio"),
    [
        (tc.PINO, tc.PINO, "Biapoiada (pino-pino)"),
        (tc.ENGASTE, tc.PINO, "Engastada-pino"),
        (tc.ENGASTE, tc.LIVRE, "Engastada-livre (em balanço)"),
    ],
)
def test_pelas_pontas_e_o_mesmo_que_pela_condicao_da_tabela(base, topo, apoio):
    for alturas in ((), (1500.0,), (1000.0, 2500.0)):
        a = tc.trechos_pelas_pontas("y", 4000.0, alturas, base, topo)
        b = tc.trechos_do_eixo("y", 4000.0, alturas, apoio, 1.0, True)
        assert a == b


# ------------------------------------------------------------------ o pórtico teste01
@pytest.fixture(scope="module")
def portico():
    dados, _, geometria = montar()
    return dados, geometria, t.plano()
















# ------------------------------------------------------------------ a página






