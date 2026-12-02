# Derivado de tests/test_longarina_escada.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 9 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Longarina da escada pelo núcleo de pórtico plano: conferida contra as contas de mão."""

from __future__ import annotations

import math

import pytest

from core import degrau_escada as de
from core import escada_lances as el
from core import portico_plano as pp
from core import section_catalog as sc
from core import verificacao_barras as vb


@pytest.fixture(scope="module")
def escada() -> de.ResultadoEscada:
    return de.calcular_escada(de.EntradaDegrau())






















def test_verificacao_com_esforcos_de_fora_sem_torcao():
    esforcos = [vb.EsforcoNoPonto("ELU", "meio", -5.0, 8.0, 3.0)]
    r = vb.verificar_barra_com_esforcos(
        "V1", 'U 8" x 17,10', "ASTM A36", esforcos, lx_m=3.0, ly_m=0.5, lb_m=0.5
    )
    assert r.status == "OK" and r.aproveitamento and 0 < r.aproveitamento < 1
    assert not any(v.nome.startswith("Torção") for v in r.linhas)
    with pytest.raises(ValueError):
        vb.verificar_barra_com_esforcos(
            "V1", 'U 8" x 17,10', "ASTM A36", [], lx_m=1, ly_m=1, lb_m=1
        )
