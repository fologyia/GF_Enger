"""Grupo de parafusos do Cálculo de peças: arranjo sem simetria e desenho que segue os dados."""

from __future__ import annotations

import pytest

from app.calculo import maquinas
from app.schemas import maquinas as esquemas
from core import elementos_parafusos as ep


def test_grupo_sem_simetria_equilibra_os_dois_momentos():
    brutos = [(0.0, 0.0), (100.0, 0.0), (0.0, 100.0), (100.0, 150.0)]
    cx = sum(x for x, _ in brutos) / 4
    cy = sum(y for _, y in brutos) / 4
    pontos = [(x - cx, y - cy) for x, y in brutos]
    forcas = ep.forcas_no_grupo(pontos, 10.0, 5.0, 3.0, 0.0, 0.0, 0.0)
    tracoes = [t for t, _ in forcas]
    assert sum(tracoes) == pytest.approx(10.0)
    assert sum(t * y for t, (_, y) in zip(tracoes, pontos, strict=True)) / 1000.0 == pytest.approx(5.0)
    assert sum(t * x for t, (x, _) in zip(tracoes, pontos, strict=True)) / 1000.0 == pytest.approx(3.0)


def test_grupo_simetrico_continua_igual_a_m_y_sobre_soma_y2():
    pontos = [(-50.0, -75.0), (50.0, -75.0), (-50.0, 75.0), (50.0, 75.0)]
    forcas = ep.forcas_no_grupo(pontos, 0.0, 6.0, 0.0, 0.0, 0.0, 0.0)
    esperado = 6.0 * 1000.0 * 75.0 / (4 * 75.0**2)
    assert max(t for t, _ in forcas) == pytest.approx(esperado)


def test_parafusos_numa_reta_inclinada_nao_resistem_ao_momento():
    pontos = [(-100.0, -100.0), (0.0, 0.0), (100.0, 100.0)]
    with pytest.raises(ValueError, match="reta inclinada"):
        ep.forcas_no_grupo(pontos, 0.0, 5.0, 0.0, 0.0, 0.0, 0.0)


def _desenho(entrada: dict) -> str:
    return maquinas.croqui(esquemas.PedidoMaquina(modo="grupo_parafusos", entrada=entrada)).svg


def test_desenho_do_grupo_segue_o_arranjo_e_as_cotas():
    circulo = _desenho({"n_circulo": 6, "dc_mm": 250.0})
    assert circulo.count("<circle") >= 6 + 3 and "d_c = 250 mm" in circulo and "n = 6" in circulo
    filas = _desenho({"arranjo": ep.FILAS, "filas": 3, "colunas": 2, "sx_mm": 90.0, "sy_mm": 40.0})
    assert "s_x = 90 mm" in filas and "s_y = 40 mm" in filas and "d_c" not in filas
    livre = _desenho(
        {
            "arranjo": ep.LIVRE,
            "coordenadas": [{"x_mm": 0.0, "y_mm": 0.0}, {"x_mm": 80.0, "y_mm": 30.0}],
        }
    )
    assert "s_x" not in livre and "d_c" not in livre
