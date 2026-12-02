# Derivado de tests/test_forcas_localizadas.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 17 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Forças localizadas na alma (NBR 8800:2025, 5.7): contas de mão, enrijecedores e a página."""

from __future__ import annotations

import math

import pytest

from core import perfil_i as pi
from tests import apoio_paginas as ap

W410 = pi.perfil("W 410 x 46,1")
FY = 345.0




def test_perfil_do_catalogo_tem_raio_e_k():
    assert (W410.d, W410.bf, W410.tf, W410.tw) == (403.0, 140.0, 11.2, 7.0)
    assert W410.raio == pytest.approx(12.0) and W410.k == pytest.approx(23.2)
    assert W410.h == pytest.approx(403 - 2 * 11.2 - 24)
























def test_i_laminado_sem_raio_usa_k_tf_e_avisa():
    p = pi.perfil(pi.nomes(pi.FAMILIA_I)[3])
    assert p.k == p.tf and p.h == p.d - 2 * p.tf
    assert pi.avisos_do_perfil(p)


def test_perfil_soldado_propriedades():
    p = pi.soldado(500, 200, 12.5, 6.3, 5.0)
    assert p.A == pytest.approx(2 * 200 * 12.5 + 475 * 6.3)
    assert p.Ix == pytest.approx((200 * 500**3 - (200 - 6.3) * 475**3) / 12)
    assert p.k == pytest.approx(17.5) and p.h == pytest.approx(475)












