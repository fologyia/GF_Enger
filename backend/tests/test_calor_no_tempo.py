# Derivado de tests/test_calor_no_tempo.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 18 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Calor no tempo: parede, cilindro, esfera (1D) e a seção desenhada (2D), cenas e página."""

from __future__ import annotations

import base64
import math
import re
from pathlib import Path

import numpy as np
import pytest

from core import figuras_no_tempo as fnt
from core import secao_desenhada as sd
from core.technical_records import avaliar_contrato_registro

RAIZ = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------------------------------------
# Uma dimensão
# ---------------------------------------------------------------------------------------------


















# ---------------------------------------------------------------------------------------------
# Duas dimensões
# ---------------------------------------------------------------------------------------------








# ---------------------------------------------------------------------------------------------
# Cena, figuras e registro
# ---------------------------------------------------------------------------------------------






def test_figura_estragada_e_pulada():
    assert (
        fnt.figuras_do_registro(
            {fnt.CHAVE: [{"tipo": "linhas", "series": [{"x": [1], "y": "a"}]}, 3, None]}
        )
        == []
    )
    assert fnt.figuras_do_registro({fnt.CHAVE: "nada"}) == []


# ---------------------------------------------------------------------------------------------
# Página
# ---------------------------------------------------------------------------------------------




