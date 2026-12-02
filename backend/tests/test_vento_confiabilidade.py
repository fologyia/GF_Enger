# Derivado de tests/test_vento_confiabilidade.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 10 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Confiabilidade do vento (NBR 6123:2023): contas que se conferem por dois caminhos, regras da norma
que o programa já errou e os desenhos que mostram exatamente o que foi calculado.

* classe A, B ou C pela superfície frontal **de cada direção** (5.3.2) — na estrutura aberta e no
  barra a barra a maior dimensão da planta valia para as duas e subestimava o q da direção estreita;
* arrasto global com a **área de sombra** de verdade (empena e telhado inteiros, 4.3.3);
* força do contraventamento = a maior das duas contas (C_a ou zonas) + atrito (6.1.5);
* V₀ fora do mapa de isopletas (30 a 50 m/s) vira alerta;
* as zonas desenhadas em 3D têm a mesma área das zonas do cálculo;
* o pórtico resolvido por dois núcleos diferentes dá as mesmas reações;
* os dois métodos da estrutura aberta (grade de pórticos e barra a barra) concordam.
"""

from __future__ import annotations

import math
from collections import defaultdict

import pytest

from core import cena_3d as c3
from core import portico_figuras as pf
from core import portico_plano as pp
from core import vento_estrutura_aberta as va
from core import vento_nbr6123 as vb
from core import vento_por_barras as vpb
from core.record_charts import imagens_do_registro





# ------------------------------------------------------------------ classe por direção (5.3.2)
def test_estrutura_aberta_tem_a_classe_da_superficie_frontal_de_cada_direcao():
    """Plataforma de 30 × 6 m e 6 m de altura: o vento em X vê 6 m de largura (classe A); o em Y vê
    30 m (classe B). Com uma classe só (a de 30 m), o q em X saía uns 5 % menor."""
    g = va.GeometriaAberta(comprimento_x_m=30.0, largura_y_m=6.0, cotas_m=(3.0, 6.0), vaos_x=5,
                           guarda_corpo=False)  # fmt: skip
    p = va.ParametrosVento(v0_m_s=35.0, categoria="II")
    r = va.calcular_vento_aberto(g, p)
    assert (r.x.classe, r.y.classe) == ("A", "B")
    for direcao, classe in (("X", "A"), ("Y", "B")):
        nivel = r.direcao(direcao).niveis[-1]
        q = vb.calcular_vento_no_local(35.0, categoria="II", classe=classe,
                                       altura_m=nivel.faixa_m[1]).q_N_m2  # fmt: skip
        assert nivel.q_N_m2 == pytest.approx(q)
    q_a = vb.calcular_vento_no_local(35.0, categoria="II", classe="A", altura_m=6.0).q_N_m2
    q_b = vb.calcular_vento_no_local(35.0, categoria="II", classe="B", altura_m=6.0).q_N_m2
    assert q_b < 0.96 * q_a  # o erro que havia
    assert r.vento_no_topo.classe == "A"  # a mais severa


def test_barra_a_barra_tem_a_classe_de_cada_direcao_e_a_largura_frontal():
    pilares = [
        vpb.BarraAoVento(f"P{i}{j}", (x, y, 0.0), (x, y, 6.0), 0.25, 0.25)
        for i, x in enumerate((0.0, 15.0, 30.0))
        for j, y in enumerate((0.0, 4.0))
    ]
    r = vpb.calcular(
        vpb.EntradaPorBarras(barras=tuple(pilares), direcoes=vpb.DIRECOES_COM_DIAGONAIS)
    )
    assert r.direcao(0).largura_frontal_m == pytest.approx(4.0)
    assert r.direcao(90).largura_frontal_m == pytest.approx(30.0)
    assert r.direcao(45).largura_frontal_m == pytest.approx((30.0 + 4.0) / math.sqrt(2))
    assert r.direcao(0).classe == r.direcao(180).classe == "A"
    assert r.direcao(90).classe == r.direcao(45).classe == "B"
    assert r.classe == "A"
    # O pilar da frente ao vento em X carrega com o q da classe A.
    forca = r.direcao(0).da_barra("P00")
    q = vb.calcular_vento_no_local(35.0, categoria="III", classe="A", altura_m=6.0).q_N_m2
    assert forca.q_N_m2 == pytest.approx(q)


# ------------------------------------------------------------------ arrasto e contraventamento




# ------------------------------------------------------------------ V₀ do mapa


# ------------------------------------------------------------------ desenho = cálculo








# ------------------------------------------------------------------ pórtico por dois núcleos




# ------------------------------------------------------------------ os dois métodos da estrutura aberta
def _plataforma_em_barras(
    lx: float, ly: float, cotas: tuple[float, ...], nx: int, ny: int
) -> list[vpb.BarraAoVento]:
    """A mesma plataforma da grade, barra a barra: pilares, vigas e as diagonais em X das linhas
    das pontas (um painel por andar), como a grade supõe."""
    xs = [lx * i / nx for i in range(nx + 1)]
    ys = [ly * j / ny for j in range(ny + 1)]
    barras = [
        vpb.BarraAoVento(f"P{x}_{y}", (x, y, 0.0), (x, y, cotas[-1]), 0.25, 0.25)
        for x in xs
        for y in ys
    ]
    for z in cotas:
        barras += [vpb.BarraAoVento(f"VX{z}_{y}_{i}", (xs[i], y, z), (xs[i + 1], y, z), 0.30, 0.15,
                                    (0.0, 0.0, 1.0)) for y in ys for i in range(nx)]  # fmt: skip
        barras += [vpb.BarraAoVento(f"VY{z}_{x}_{j}", (x, ys[j], z), (x, ys[j + 1], z), 0.30, 0.15,
                                    (0.0, 0.0, 1.0)) for x in xs for j in range(ny)]  # fmt: skip
    baixo = 0.0
    for z in cotas:
        for x in (xs[0], xs[-1]):
            barras.append(
                vpb.BarraAoVento(f"DY{z}_{x}a", (x, ys[0], baixo), (x, ys[1], z), 0.076, 0.076)
            )
            barras.append(
                vpb.BarraAoVento(f"DY{z}_{x}b", (x, ys[0], z), (x, ys[1], baixo), 0.076, 0.076)
            )
        for y in (ys[0], ys[-1]):
            barras.append(
                vpb.BarraAoVento(f"DX{z}_{y}a", (xs[0], y, baixo), (xs[1], y, z), 0.076, 0.076)
            )
            barras.append(
                vpb.BarraAoVento(f"DX{z}_{y}b", (xs[0], y, z), (xs[1], y, baixo), 0.076, 0.076)
            )
        baixo = z
    return barras


def test_grade_e_barra_a_barra_concordam_na_mesma_plataforma():
    """Mesmos φ, C_a e η nos reticulados; o barra a barra fica um pouco acima porque conta, com
    C_a = 2,0, as diagonais das faces paralelas ao vento (a grade as zera, 8.5) e usa o q do topo
    de cada barra (a grade, o do topo de cada faixa): a favor da segurança e perto da grade."""
    g = va.GeometriaAberta(comprimento_x_m=12.0, largura_y_m=6.0, cotas_m=(3.0, 6.0), vaos_x=2,
                           vaos_y=1, largura_diagonal_x_m=0.076, largura_diagonal_y_m=0.076,
                           guarda_corpo=False)  # fmt: skip
    p = va.ParametrosVento(v0_m_s=35.0, categoria="II")
    grade = va.calcular_vento_aberto(g, p)
    barras = vpb.calcular(
        vpb.EntradaPorBarras(
            barras=tuple(_plataforma_em_barras(12.0, 6.0, (3.0, 6.0), 2, 1)), parametros=p
        )  # fmt: skip
    )
    for direcao, angulo in (("X", 0), ("Y", 90)):
        d_grade, d_barras = grade.direcao(direcao), barras.direcao(angulo)
        assert len(d_grade.planos) == len(d_barras.planos)
        for pg, pb in zip(d_grade.planos, d_barras.planos, strict=True):
            assert pb.ca == pytest.approx(pg.ca, abs=0.04)
            assert pb.eta == pytest.approx(pg.eta, abs=0.04)
        razao = d_barras.total_kN / d_grade.total_kN
        assert 1.0 <= razao <= 1.18, (direcao, razao)
        # Tirando as diagonais das faces paralelas ao vento, sobra só a diferença do q (< 5 %).
        paralelas = sum(
            f.forca_kN for f in d_barras.barras if f.plano == "—" and f.barra.startswith("D")
        )
        assert 1.0 <= (d_barras.total_kN - paralelas) / d_grade.total_kN <= 1.05


# ------------------------------------------------------------------ varredura de geometrias


def test_varredura_de_estruturas_abertas_tem_classe_por_direcao_e_forcas_finitas():
    import random

    sorteio = random.Random(8)
    for _ in range(120):
        nx, ny = sorteio.randint(1, 6), sorteio.randint(1, 4)
        cotas = tuple(
            round(3.0 * k + sorteio.uniform(0, 1.5), 2) for k in range(1, sorteio.randint(1, 5) + 1)
        )
        g = va.GeometriaAberta(
            comprimento_x_m=sorteio.uniform(3.0, 70.0), largura_y_m=sorteio.uniform(2.0, 40.0),
            cotas_m=cotas, vaos_x=nx, vaos_y=ny, linhas_contraventadas_x=sorteio.randint(1, ny + 1),
            linhas_contraventadas_y=sorteio.randint(1, nx + 1),
            guarda_corpo=sorteio.random() < 0.7,
        )  # fmt: skip
        r = va.calcular_vento_aberto(g, va.ParametrosVento(v0_m_s=40.0, categoria="III"))
        for direcao in ("X", "Y"):
            d = r.direcao(direcao)
            assert d.classe == va.classe_da_direcao(g, direcao)
            assert math.isfinite(d.total_kN) and d.total_kN > 0
            assert all(0.0 < p.eta <= 1.0 and 1.6 - 1e-9 <= p.ca <= 2.0 for p in d.planos)
        # q no topo pela classe mais severa: nunca menor que o de cada direção no topo.
        for direcao in ("X", "Y"):
            q = vb.calcular_vento_no_local(
                40.0, categoria="III", classe=r.direcao(direcao).classe, altura_m=g.altura_total_m
            ).q_N_m2
            assert r.vento_no_topo.q_N_m2 >= q - 1e-9
