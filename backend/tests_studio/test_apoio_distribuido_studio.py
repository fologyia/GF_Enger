"""Apoio distribuído (base elástica): a teoria de Hetényi, o equilíbrio e o que depende dele."""

from __future__ import annotations

import math

import pytest

from app.calculo import estrutura
from app.calculo.conjuntos import lateral as lt
from app.calculo.conjuntos import portico as fr
from app.calculo.conjuntos import verificacoes as vf
from app.schemas import barras as b
from app.schemas import portico as p

E = 200_000.0
SECAO = p.SecaoDaPeca(nome="60 x 60", area_mm2=3600.0, inercia_mm4=60.0**4 / 12, modulo_resistente_mm3=60.0**3 / 6)


def _barra(L: float, angulo: float = 0.0, **extra) -> p.Portico:
    c, s = math.cos(math.radians(angulo)), math.sin(math.radians(angulo))
    dados = {
        "nos": [p.No(id="N1", x=100.0, y=50.0), p.No(id="N2", x=100.0 + L * c, y=50.0 + L * s)],
        "pecas": [p.Peca(id="P1", no_i="N1", no_j="N2", secao=SECAO, modulo_elasticidade_MPa=E)],
        **extra,
    }
    return p.Portico(**dados)


def _ponto(r: p.ResultadoDaPeca, s: float) -> p.PontoDoDiagrama:
    return min(r.pontos, key=lambda x: abs(x.s - s))


def test_viga_longa_em_base_elastica_bate_com_hetenyi() -> None:
    # Viga infinita com a força no meio: δ = P·λ/2k, M = P/4λ, V = P/2 (λL = 12, as pontas não contam).
    k, forca = 50.0, 20_000.0
    lam = (k / (4 * E * SECAO.inercia_mm4)) ** 0.25
    L = 12 / lam
    res = fr.resolver(_barra(
        L, apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", k_N_mm2=k)],
        cargas=[p.Forca(id="F1", peca="P1", s=L / 2, fy=-forca)],
    ))
    assert res.estado == "hiperestatico"
    r = res.casos[0].pecas[0]
    assert _ponto(r, L / 2).flecha == pytest.approx(-forca * lam / (2 * k), rel=1e-3)
    assert r.M_max == pytest.approx(forca / (4 * lam), rel=1e-3)
    assert abs(r.V_max) == pytest.approx(forca / 2, rel=1e-3)
    # A três quartos de onda: M = P/4λ·e^(−λx)(cos λx − sen λx).
    x = 1.5 / lam
    ponto = _ponto(r, L / 2 + x)
    lx = lam * (ponto.s - L / 2)
    assert ponto.M == pytest.approx(forca / (4 * lam) * math.exp(-lx) * (math.cos(lx) - math.sin(lx)), rel=5e-3)
    d = res.casos[0].distribuidas[0]
    assert d.ry == pytest.approx(forca, rel=1e-9)
    assert d.s_resultante == pytest.approx(L / 2, rel=1e-6)
    assert d.q_max == pytest.approx(forca * lam / 2, rel=1e-3)
    # A base segura a viga nos dois lados: longe da força a reação troca de sentido (4,3 % do pico).
    assert d.q_min == pytest.approx(-0.0432 * d.q_max, rel=0.02)


def test_base_uniforme_sob_carga_uniforme_nao_flete() -> None:
    res = fr.resolver(_barra(
        1000.0, apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", k_N_mm2=10.0)],
        cargas=[p.Distribuida(id="q1", peca="P1", wi=-5.0, direcao="local")],
    ))
    r, d = res.casos[0].pecas[0], res.casos[0].distribuidas[0]
    assert r.flecha_max == pytest.approx(-0.5, rel=1e-9)
    assert abs(r.M_max) < 1e-3
    assert d.q_min == pytest.approx(5.0, rel=1e-9) and d.q_max == pytest.approx(5.0, rel=1e-9)
    assert d.ry == pytest.approx(5000.0, rel=1e-9)


@pytest.mark.parametrize("angulo", [0.0, 37.0, 90.0, 200.0])
def test_trecho_parcial_com_dois_pinos_fecha_o_equilibrio(angulo: float) -> None:
    """Dois pinos, a base num trecho e a força na ponta em balanço, em qualquer direção."""
    c, s = math.cos(math.radians(angulo)), math.sin(math.radians(angulo))
    po = _barra(350.0, angulo, apoios=[p.Apoio(id="A1", no="N1", tipo="pino")],
                apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", a=180.0, b=268.0, k_N_mm2=800.0, kt_N_mm2=300.0)],
                cargas=[p.Forca(id="F1", no="N2", fx=-40_000.0, fy=-76_000.0),
                        p.Distribuida(id="q1", peca="P1", a=50.0, b=220.0, wi=-30.0, wf=10.0)])
    res = fr.resolver(po)
    caso = res.casos[0]
    r, d, a1 = caso.pecas[0], caso.distribuidas[0], caso.reacoes[0]
    total_q = (-30.0 + 10.0) / 2 * 170.0
    assert a1.rx + d.rx == pytest.approx(40_000.0, abs=0.01)
    assert a1.ry + d.ry == pytest.approx(76_000.0 - total_q, abs=0.01)
    # Momentos em volta do pino: a base entra com a resultante no meio do trecho e o momento dela.
    meio = (180.0 + 268.0) / 2
    bracos = 170.0 * (-30.0 + 2 * 10.0) / (3 * (-30.0 + 10.0)) + 50.0
    momento = (meio * c) * d.ry - (meio * s) * d.rx + d.mz + 350.0 * (c * -76_000.0 + s * 40_000.0) + bracos * c * total_q
    assert momento == pytest.approx(0.0, abs=1.0)
    assert r.residuo_forca < 1e-7 and r.residuo_momento < 1e-7
    # V e M contínuos nas bordas dos trechos; livres na ponta em balanço a não ser pela força.
    pares = [(x, y) for x, y in zip(r.pontos, r.pontos[1:], strict=False) if x.s == y.s]
    assert pares and all(x.M == pytest.approx(y.M, abs=1.0) for x, y in pares)
    assert all(x.V == pytest.approx(y.V, abs=1e-2) for x, y in pares)
    assert r.pontos[-1].M == pytest.approx(0.0, abs=1.0)
    # A integral da curva da reação é a resultante.
    soma = sum((y.s - x.s) * (x.q + y.q) / 2 for x, y in zip(d.pontos, d.pontos[1:], strict=False))
    assert soma == pytest.approx(-d.rx * s + d.ry * c, rel=2e-3)


def test_base_muito_rigida_vira_engaste_e_avisa_do_pico() -> None:
    # Metade da peça presa numa base muito rígida: a outra metade trabalha como balanço, engastado a 1/λ
    # para dentro da borda.
    def ponta(k: float) -> tuple[p.ResultadoDoPortico, p.ResultadoDaPeca]:
        res = fr.resolver(_barra(
            1000.0, apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", a=0, b=500.0, k_N_mm2=k, kt_N_mm2=k)],
            cargas=[p.Forca(id="F1", no="N2", fy=-1000.0)]))
        return res, res.casos[0].pecas[0]

    res, r = ponta(5e8)
    vao = 500.0 + (4 * E * SECAO.inercia_mm4 / 5e8) ** 0.25
    assert r.pontos[-1].flecha == pytest.approx(-1000.0 * vao**3 / (3 * E * SECAO.inercia_mm4), rel=2e-3)
    assert r.M_max == pytest.approx(-500_000.0, rel=0.02)
    assert not any("rígido demais" in a for a in res.avisos)
    assert any("rígido demais" in a for a in ponta(5e11)[0].avisos)


def test_combinacao_soma_a_reacao_distribuida() -> None:
    po = _barra(600.0, 30.0, casos=["G", "Q"],
                apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", a=100.0, b=400.0, k_N_mm2=200.0)],
                cargas=[p.Forca(id="F1", no="N2", fy=-1000.0, caso="G"), p.Forca(id="F2", no="N1", fx=700.0, fy=-3000.0, caso="Q")],
                combinacoes=[b.CombinacaoDaViga(nome="ELU", fatores={"G": 1.4, "Q": 1.5})])
    res = estrutura.resolver(po)
    direta = estrutura.resolver(_barra(
        600.0, 30.0, apoios_distribuidos=po.apoios_distribuidos,
        cargas=[p.Forca(id="F1", no="N2", fy=-1400.0), p.Forca(id="F2", no="N1", fx=1050.0, fy=-4500.0)]))
    soma, inteira = res.combinacoes[0].distribuidas[0], direta.casos[0].distribuidas[0]
    for nome in ("rx", "ry", "mz", "q_max", "q_min", "s_resultante"):
        assert getattr(soma, nome) == pytest.approx(getattr(inteira, nome), rel=1e-8), nome


def test_aviso_quando_a_base_puxa_a_peca() -> None:
    base = [p.ApoioDistribuido(id="D1", peca="P1", a=0.0, b=300.0, k_N_mm2=500.0)]
    puxa = estrutura.resolver(_barra(600.0, apoios_distribuidos=base, cargas=[p.Forca(id="F1", no="N2", fy=-1000.0)]))
    assert any("D1" in a and "muda de sentido" in a for a in puxa.avisos)
    so_empurra = estrutura.resolver(_barra(300.0, apoios_distribuidos=base, cargas=[p.Forca(id="F1", peca="P1", s=150.0, fy=-1000.0)]))
    assert not any("muda de sentido" in a for a in so_empurra.avisos)


def test_flambagem_em_base_elastica() -> None:
    # Coluna biarticulada em base elástica: N_cr = π²EI/L²·(n² + k·L⁴/(n²·π⁴·EI)), com o n que dá o menor.
    L, k = 3000.0, 5.0
    ei = E * SECAO.inercia_mm4
    po = _barra(L, apoios=[p.Apoio(id="A1", no="N1", tipo="pino"), p.Apoio(id="A2", no="N2", tipo="rolete")],
                apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", k_N_mm2=k, kt_N_mm2=0.0)],
                cargas=[p.Forca(id="F1", no="N2", fx=-1000.0)])
    exata = min(math.pi**2 * ei / L**2 * (n * n + k * L**4 / (n * n * math.pi**4 * ei)) for n in range(1, 9))
    fatores = vf.Flambagem(po).fatores(fr.resolver(po).casos[0])
    assert fatores["P1"] * 1000.0 == pytest.approx(exata, rel=5e-3)


def test_secao_da_peca_com_base_bate_com_os_diagramas() -> None:
    forma = b.SecaoDaViga(tipo="retangular", medidas=[60, 60])
    po = _barra(700.0, 20.0, apoios=[p.Apoio(id="A1", no="N1", tipo="pino")],
                apoios_distribuidos=[p.ApoioDistribuido(id="D1", peca="P1", a=200.0, b=500.0, k_N_mm2=400.0)],
                cargas=[p.Forca(id="F1", no="N2", fx=2000.0, fy=-9000.0)])
    po.pecas[0].forma, po.pecas[0].secao = forma, None
    res = estrutura.resolver(po)
    assert not res.reta and "distribuído" in res.por_que_nao_reta
    for s in (120.0, 330.0, 640.0):
        sec = estrutura.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=po, selecao="C1", peca="P1", s_mm=s))
        r = res.casos[0].pecas[0]
        momento = estrutura._interpolar([x.s for x in r.pontos], [x.M for x in r.pontos], sec.x_m * 1000)
        assert sec.M_kNm == pytest.approx(momento / 1e6, abs=2e-3), s


def test_pontas_e_pendencias() -> None:
    base = p.ApoioDistribuido(id="D1", peca="P1", a=0.0, b=100.0)
    po = _barra(300.0, apoios_distribuidos=[base], cargas=[p.Forca(id="F1", no="N2", fy=-1.0)])
    assert lt.pontas_soltas(po, po.pecas[0]) == (False, True)

    def pendencia(**mudou: object) -> str:
        outro = po.model_copy(update={"apoios_distribuidos": [base.model_copy(update=mudou)]})
        return " ".join(x.mensagem for x in fr.resolver(outro).pendencias if x.grave)

    assert "precisa de rigidez" in pendencia(k_N_mm2=0.0, kt_N_mm2=0.0)
    assert "fora de uma peça" in pendencia(peca="P9")
    assert "comprimento zero" in pendencia(a=100.0)
    assert not pendencia(b=None)
    # Sem rigidez ao longo, e sem outro apoio, a peça corre: mecanismo.
    corre = po.model_copy(update={"apoios_distribuidos": [base.model_copy(update={"kt_N_mm2": 0.0})]})
    assert fr.resolver(corre).estado == "mecanismo"
