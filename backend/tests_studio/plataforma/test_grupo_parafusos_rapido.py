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


def _croqui(modo: str, **entrada: object) -> esquemas.CroquiMaquina:
    return maquinas.croqui(esquemas.PedidoMaquina(modo=modo, entrada=entrada))


def _medidas(croqui: esquemas.CroquiMaquina) -> dict[str, float]:
    return {c.campo: c.valor for c in croqui.cotas}


def test_desenho_do_grupo_segue_o_arranjo_e_as_medidas():
    circulo = _croqui("grupo_parafusos", n_circulo=6, dc_mm=250.0)
    assert circulo.geometria is not None and len(circulo.geometria.furos) == 6
    assert max(x for x, _ in circulo.geometria.furos) == pytest.approx(125.0)
    assert _medidas(circulo)["dc_mm"] == 250.0 and "sx_mm" not in _medidas(circulo)
    filas = _croqui("grupo_parafusos", arranjo=ep.FILAS, filas=3, colunas=2, sx_mm=90.0, sy_mm=40.0)
    assert filas.geometria is not None and (-45.0, 40.0) in filas.geometria.furos and len(filas.geometria.furos) == 6
    assert _medidas(filas)["sx_mm"] == 90.0 and "dc_mm" not in _medidas(filas)
    livre = _croqui("grupo_parafusos", arranjo=ep.LIVRE, coordenadas=[{"x_mm": 0.0, "y_mm": 0.0}, {"x_mm": 80.0, "y_mm": 30.0}])
    assert livre.geometria is not None and livre.geometria.furos == [(-40.0, -15.0), (40.0, 15.0)]


def test_desenho_da_secao_leva_a_forma_real_e_a_tensao():
    flexao = _croqui("flexao_secao", tipo_secao="Tubo retangular", b_mm=60.0, h_mm=100.0, t_mm=5.0, m_kNm=10.0, n_kN=0.0)
    assert flexao.geometria is not None and flexao.geometria.tensoes is not None
    cima, baixo = flexao.geometria.tensoes
    assert cima == pytest.approx(-baixo) and baixo > 0
    ys = [y for contorno in flexao.geometria.cheios for _, y in contorno]
    assert max(ys) - min(ys) == pytest.approx(100.0) and flexao.geometria.vazados
    coluna = _croqui("coluna_simples", tipo_secao="Tubo circular", d_mm=60.0, t_mm=5.0)
    assert coluna.geometria is not None and coluna.geometria.aneis == [(30.0, 25.0)] and coluna.geometria.tensoes is None


def test_medida_que_ainda_nao_fecha_fica_sem_geometria():
    aberto = _croqui("flexao_secao", tipo_secao="Tubo circular", d_mm=10.0, t_mm=50.0)
    assert aberto.geometria is None and _medidas(aberto)["d_mm"] == 10.0
    assert _croqui("rolamento").geometria is None
