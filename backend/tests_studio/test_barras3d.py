"""O pórtico espacial contra contas conhecidas, contra o pórtico plano do Studio e contra o Robot."""

from __future__ import annotations

import math

import numpy as np
import pytest

from app.calculo import barras3d as b3

E = b3.E_ACO
S = b3.Secao(area=3000.0, i_forte=20e6, i_fraco=2e6, j=60e3)


def _linha(n: int, comp: float, direcao=(1.0, 0.0, 0.0), alma=(0.0, 0.0, 1.0), massa: float = 0.0, **pontas) -> list[b3.Barra]:
    return [b3.Barra("V", i, i + 1, S, alma, massa_por_mm=massa,
                     solta_a=pontas.get("solta_a", False) and i == 0, solta_b=pontas.get("solta_b", False) and i == n - 1)
            for i in range(n)]


def _nos(n: int, comp: float, direcao=(1.0, 0.0, 0.0)):
    return tuple(tuple(comp * i / n * d for d in direcao) for i in range(n + 1))


def _forca(sistema: b3.Sistema, no: int, *f: float) -> np.ndarray:
    v = np.zeros(sistema.n)
    v[6 * no:6 * no + len(f)] = f
    return v


@pytest.mark.parametrize("direcao, alma, forca, inercia", [
    ((1.0, 0.0, 0.0), (0.0, 0.0, 1.0), (0.0, 0.0, -1000.0), S.i_forte),
    ((1.0, 0.0, 0.0), (0.0, 0.0, 1.0), (0.0, 1000.0, 0.0), S.i_fraco),
    ((0.0, 0.0, 1.0), (1.0, 0.0, 0.0), (1000.0, 0.0, 0.0), S.i_forte),
    ((0.0, 0.0, 1.0), (1.0, 0.0, 0.0), (0.0, 1000.0, 0.0), S.i_fraco),
    ((0.6, 0.8, 0.0), (0.0, 0.0, 1.0), (0.0, 0.0, 1000.0), S.i_forte),
])
def test_balanco_em_qualquer_direcao(direcao, alma, forca, inercia) -> None:
    s = b3.Sistema(b3.Modelo(_nos(3, 3000.0, direcao), tuple(_linha(3, 3000.0, alma=alma)), {0: b3.ENGASTE}))
    u = s.resolver(_forca(s, 3, *forca))[:, 0].reshape(-1, 6)
    assert np.linalg.norm(u[3, :3]) == pytest.approx(1000 * 3000**3 / (3 * E * inercia), rel=1e-9)
    assert np.dot(u[3, :3], forca) > 0


def test_torcao_e_axial_do_balanco() -> None:
    s = b3.Sistema(b3.Modelo(_nos(2, 2000.0), tuple(_linha(2, 2000.0)), {0: b3.ENGASTE}))
    u = s.resolver(_forca(s, 2, 5000.0, 0, 0, 1e6))[:, 0].reshape(-1, 6)
    assert u[2, 0] == pytest.approx(5000 * 2000 / (E * S.area))
    assert u[2, 3] == pytest.approx(1e6 * 2000 / (b3.G_ACO * S.j))


def test_viga_biarticulada_pelas_pontas_soltas() -> None:
    s = b3.Sistema(b3.Modelo(_nos(4, 4000.0), tuple(_linha(4, 4000.0, solta_a=True, solta_b=True)),
                             {0: b3.ENGASTE, 4: b3.ENGASTE}))
    f = _forca(s, 2, 0, 0, -10_000.0)
    u = s.resolver(f)[:, 0]
    assert u[6 * 2 + 2] == pytest.approx(-10_000 * 4000**3 / (48 * E * S.i_forte))
    esforcos = s.esforcos(u)
    assert abs(esforcos[0][4:6]).max() == pytest.approx(0, abs=1e-6)  # a ponta articulada não tem momento
    assert abs(esforcos[1][11]) == pytest.approx(10_000 * 4000 / 4)
    assert s.reacoes(u, f)[0][2] == pytest.approx(5000)


def test_ponta_fora_do_no_leva_o_momento_do_braco() -> None:
    # Pilar em balanço com um console: a força a 200 mm do eixo do pilar vira momento no topo.
    nos = ((0.0, 0.0, 0.0), (0.0, 0.0, 3000.0), (1200.0, 0.0, 3000.0))
    barras = (b3.Barra("P", 0, 1, S, (1.0, 0.0, 0.0)), b3.Barra("C", 1, 2, S, ponta_a=(200.0, 0.0, 3000.0)))
    s = b3.Sistema(b3.Modelo(nos, barras, {0: b3.ENGASTE}))
    f = _forca(s, 2, 0, 0, -1000.0)
    u = s.resolver(f)[:, 0]
    assert s.reacoes(u, f)[0][4] == pytest.approx(-1000 * 1200)  # M = F × (braço do nó), em torno de Y
    assert u.reshape(-1, 6)[1, 0] == pytest.approx(1000 * 1200 * 3000**2 / (2 * E * S.i_forte))


def test_no_de_trelica_nao_gira_a_toa() -> None:
    """Todas as barras articuladas no nó: o giro dele não tem rigidez e não pode travar a conta."""
    nos = ((0.0, 0.0, 0.0), (3000.0, 0.0, 0.0), (0.0, 0.0, 4000.0), (0.0, 3000.0, 0.0))
    barras = tuple(b3.Barra(f"D{i}", i, 2, S, (0.0, 1.0, 0.0), True, True) for i in (0, 1, 3))
    s = b3.Sistema(b3.Modelo(nos, barras, {0: b3.ENGASTE, 1: b3.ENGASTE, 3: b3.ENGASTE}))
    u = s.resolver(_forca(s, 2, 1000.0))[:, 0]
    n = [e[6] for e in s.esforcos(u)]
    assert n[1] == pytest.approx(-1000 / 0.6)  # a diagonal de 3-4-5 leva a força horizontal
    assert n[0] == pytest.approx(1000 / 0.6 * 0.8)


def test_trelica_plana_com_todos_os_nos_articulados() -> None:
    """Num plano, nem a torção das barras segura o giro do nó em torno da normal."""
    nos = ((0.0, 0.0, 0.0), (6000.0, 0.0, 0.0), (3000.0, 0.0, 4000.0))
    fora = (False, True, False, False, False, False)
    barras = tuple(b3.Barra(f"B{i}{j}", i, j, S, (0.0, 1.0, 0.0), True, True) for i, j in ((0, 1), (1, 2), (0, 2)))
    s = b3.Sistema(b3.Modelo(nos, barras, {0: b3.ENGASTE, 1: (False, True, True, True, True, True), 2: fora}))
    n = [e[6] for e in s.esforcos(s.resolver(_forca(s, 2, 0, 0, -8000.0))[:, 0])]
    assert n == pytest.approx([3000, -5000, -5000])


def test_vigas_que_se_cruzam_dividem_a_carga() -> None:
    """Uma viga em X apoiada em cima de outra em Y, no meio dos dois vãos: a carga se divide pela rigidez."""
    nos = ((0.0, 0.0, 0.0), (2000.0, 0.0, 0.0), (4000.0, 0.0, 0.0),
           (2000.0, -1000.0, -150.0), (2000.0, 0.0, -150.0), (2000.0, 1000.0, -150.0))
    barras = (b3.Barra("X", 0, 1, S, solta_a=True), b3.Barra("X", 1, 2, S, solta_b=True),
              b3.Barra("Y", 3, 4, S, solta_a=True), b3.Barra("Y", 4, 5, S, solta_b=True))
    s = b3.Sistema(b3.Modelo(nos, barras, dict.fromkeys((0, 2, 3, 5), b3.ENGASTE),
                             contatos=(b3.Contato(1, 4, (2000.0, 0.0, -75.0)),)))
    f = _forca(s, 1, 0, 0, -9000.0)
    r = s.reacoes(s.resolver(f)[:, 0], f)
    # As flechas são iguais (F L³/48EI): a de 2 m leva 8 vezes a carga da de 4 m.
    assert r[0][2] + r[2][2] == pytest.approx(1000, rel=2e-3)
    assert r[3][2] + r[5][2] == pytest.approx(8000, rel=2e-3)


def test_mecanismo_diz_onde() -> None:
    nos = ((0.0, 0.0, 0.0), (0.0, 0.0, 3000.0), (4000.0, 0.0, 3000.0), (4000.0, 0.0, 0.0))
    barras = (b3.Barra("P1", 0, 1, S, solta_a=True), b3.Barra("V1", 1, 2, S, solta_a=True, solta_b=True),
              b3.Barra("P2", 3, 2, S, solta_a=True))
    with pytest.raises(b3.EstruturaInstavel, match="P1|P2|V1"):
        b3.Sistema(b3.Modelo(nos, barras, {0: b3.ENGASTE, 3: b3.ENGASTE}))


def test_portico_do_robot() -> None:
    """O pórtico do Robot dos testes (IPE 200, 4 × 3 m, bases engastadas): PP com 10 kN no nó 2 e 2 kN na horizontal."""
    ipe = b3.Secao(2848.0, 19.43e6, 1.424e6, 69.8e3)
    nos = ((0.0, 0.0, 0.0), (0.0, 0.0, 3000.0), (4000.0, 0.0, 3000.0), (4000.0, 0.0, 0.0))
    barras = (b3.Barra("1", 0, 1, ipe, (1.0, 0.0, 0.0)), b3.Barra("2", 1, 2, ipe), b3.Barra("3", 3, 2, ipe, (1.0, 0.0, 0.0)))
    s = b3.Sistema(b3.Modelo(nos, barras, {0: b3.ENGASTE, 3: b3.ENGASTE}))
    f = _forca(s, 1, 2000.0, 0, -10_000.0)
    r = s.reacoes(s.resolver(f)[:, 0], f)
    assert r[0][0] / 1e3 == pytest.approx(-1.00, abs=0.006)
    assert r[0][2] / 1e3 == pytest.approx(9.38, abs=0.02)
    assert r[3][2] / 1e3 == pytest.approx(0.62, abs=0.02)
    assert r[0][4] / 1e6 == pytest.approx(-1.77, abs=0.01)
    assert r[3][4] / 1e6 == pytest.approx(-1.75, abs=0.01)


MASSA = 0.03  # kg/mm


@pytest.mark.parametrize("apoios, soltas, beta_l", [
    ({0: b3.ENGASTE}, {}, 1.8751041),
    ({0: b3.ENGASTE, 8: b3.ENGASTE}, {"solta_a": True, "solta_b": True}, math.pi),
    ({0: b3.ENGASTE, 8: b3.ENGASTE}, {}, 4.7300407),
])
def test_frequencia_de_viga_continua(apoios, soltas, beta_l) -> None:
    s = b3.Sistema(b3.Modelo(_nos(8, 5000.0), tuple(_linha(8, 5000.0, massa=MASSA, **soltas)), apoios))
    esperadas = [beta_l**2 / (2 * math.pi) * math.sqrt(E * i * 1000 / (MASSA * 5000**4)) for i in (S.i_fraco, S.i_forte)]
    achadas = [m.frequencia_hz for m in s.modos(6)]
    assert achadas[0] == pytest.approx(esperadas[0], rel=2e-3)
    assert min(abs(f / esperadas[1] - 1) for f in achadas) < 2e-3


def test_massa_na_ponta_do_balanco_e_participacao() -> None:
    s = b3.Sistema(b3.Modelo(_nos(4, 3000.0), tuple(_linha(4, 3000.0)), {0: b3.ENGASTE}, {4: 500.0}))
    modos = s.modos(3)
    k = 3 * E * S.i_fraco / 3000**3
    assert modos[0].frequencia_hz == pytest.approx(math.sqrt(1000 * k / 500) / (2 * math.pi), rel=1e-6)
    assert modos[0].participacao[1] == pytest.approx(1.0, rel=1e-6)
    assert modos[1].participacao[2] == pytest.approx(1.0, rel=1e-6)
    assert np.abs(modos[0].forma[:, :3]).max() == pytest.approx(1.0)


def test_conta_esparsa_e_densa_dao_os_mesmos_modos(monkeypatch) -> None:
    s = b3.Sistema(b3.Modelo(_nos(120, 9000.0), tuple(_linha(120, 9000.0, massa=MASSA)), {0: b3.ENGASTE, 120: b3.ENGASTE}))
    assert len(s.livres) > 600
    esparsos = [m.frequencia_hz for m in s.modos(5)]
    n = len(s.livres)
    k = s.k[s.livres][:, s.livres].toarray()
    m = s.massa()[s.livres][:, s.livres].toarray()
    densos = [math.sqrt(1000 * v) / (2 * math.pi) for v in b3._densos(k, m, 5)[0]]
    assert n and esparsos == pytest.approx(densos, rel=1e-6)


# --------------------------------------------------------------------------------------------- carga na barra


@pytest.mark.parametrize(("solta_a", "solta_b", "divisor", "partes"), [
    (True, True, 384 / 5, 2), (False, False, 384.0, 2), (True, True, 384 / 5, 4), (False, False, 384.0, 6)])
def test_carga_distribuida_da_a_flecha_exata_no_meio(solta_a: bool, solta_b: bool, divisor: float, partes: int) -> None:
    """5·w·L⁴/384·E·I na biapoiada e w·L⁴/384·E·I na engastada, com qualquer número de trechos."""
    comp, w = 6000.0, 10.0
    nos = tuple((comp * i / partes, 0.0, 0.0) for i in range(partes + 1))
    barras = tuple(b3.Barra("V", i, i + 1, S, solta_a=solta_a and i == 0, solta_b=solta_b and i == partes - 1)
                   for i in range(partes))
    sis = b3.Sistema(b3.Modelo(nos, barras, {0: b3.ENGASTE, partes: b3.ENGASTE}))
    f, nas_pontas = np.zeros(sis.n), np.zeros((partes, 12))
    for i in range(partes):
        local = sis.na_barra(i, (0.0, 0.0, -w * comp / partes), 0.0, comp / partes)
        sis.somar(f, i, local)
        nas_pontas[i] += local
    u = sis.resolver(f)[:, 0]
    assert u[6 * (partes // 2) + 2] == pytest.approx(-w * comp**4 / (divisor * b3.E_ACO * S.i_forte), rel=1e-9)
    esforcos = sis.esforcos(u, nas_pontas)
    assert esforcos[0][1] == pytest.approx(w * comp / 2, rel=1e-9)  # o apoio empurra a barra para cima
    no_apoio = 0.0 if solta_a else w * comp**2 / 12
    assert abs(esforcos[0][5]) == pytest.approx(no_apoio, rel=1e-9, abs=1e-3)
    reacoes = sis.reacoes(u, f)
    assert reacoes[0][2] + reacoes[partes][2] == pytest.approx(w * comp, rel=1e-6)


def test_carga_concentrada_e_parcial_fora_do_no() -> None:
    """Em balanço, P em x = a: a ponta desce P·a²·(3L − a)/6·E·I; a parcial é a soma das concentradas."""
    comp, p = 4000.0, 3000.0
    sis = b3.Sistema(b3.Modelo(((0.0, 0.0, 0.0), (comp, 0.0, 0.0)), (b3.Barra("V", 0, 1, S),), {0: b3.ENGASTE}))

    def ponta(a: float) -> float:
        return p * a**2 * (3 * comp - a) / (6 * b3.E_ACO * S.i_forte)

    def desce(de: float, ate: float) -> float:
        f = np.zeros(sis.n)
        sis.somar(f, 0, sis.na_barra(0, (0.0, 0.0, -p), de, ate))
        return -float(sis.resolver(f)[8, 0])

    assert desce(1500.0, 1500.0) == pytest.approx(ponta(1500.0), rel=1e-9)
    xs = np.linspace(1000.0, 3000.0, 20001)
    assert desce(1000.0, 3000.0) == pytest.approx(float(np.mean([ponta(x) for x in xs])), rel=1e-5)


def test_dentro_da_barra_a_curva_e_a_da_viga() -> None:
    """Balanço com P na ponta: P·x²·(3L − x)/6·E·I em qualquer ponto de um trecho só; na ponta solta, também."""
    comp, p = 4000.0, 3000.0
    sis = b3.Sistema(b3.Modelo(((0.0, 0.0, 0.0), (comp, 0.0, 0.0)), (b3.Barra("V", 0, 1, S),), {0: b3.ENGASTE}))
    u = sis.resolver(_forca(sis, 1, 0.0, 0.0, -p))
    for x in (0.0, 700.0, 2000.0, 3300.0, comp):
        assert -sis.dentro(0, x, u)[2, 0] == pytest.approx(p * x**2 * (3 * comp - x) / (6 * b3.E_ACO * S.i_forte), abs=1e-9)
    # Uma ponta engastada que gira 0,01 rad na outra articulada: o giro da articulada é o da barra, não o do nó.
    solta = b3.Sistema(b3.Modelo(((0.0, 0.0, 0.0), (comp, 0.0, 0.0)), (b3.Barra("V", 0, 1, S, solta_b=True),),
                                 {0: (True, True, True, True, False, True), 1: b3.ENGASTE}))
    giro = solta.resolver(_forca(solta, 0, 0.0, 0.0, 0.0, 0.0, 3 * b3.E_ACO * S.i_forte / comp * 0.01))
    x = comp / 2
    t = x / comp
    assert abs(solta.dentro(0, x, giro)[2, 0]) == pytest.approx(0.01 * comp * (t - 1.5 * t**2 + 0.5 * t**3), rel=1e-9)
