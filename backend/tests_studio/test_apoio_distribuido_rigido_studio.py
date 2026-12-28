"""O apoio distribuído rígido: a reação varia em linha reta no trecho, que não sai do lugar nem gira. Contas à mão."""

from __future__ import annotations

import math

import numpy as np
import pytest

from app.calculo import estrutura
from app.calculo.conjuntos import portico as fr
from app.calculo.conjuntos import verificacoes as vf
from app.schemas import barras as b
from app.schemas import portico as p

E = 200_000.0
SECAO = p.SecaoDaPeca(nome="teste", area_mm2=2000.0, inercia_mm4=5.0e6, modulo_resistente_mm3=1.0e5)
EI = E * SECAO.inercia_mm4


def _barra(L: float, angulo: float = 0.0, **extra) -> p.Portico:
    c, s = math.cos(math.radians(angulo)), math.sin(math.radians(angulo))
    dados = {
        "nos": [p.No(id="N1", x=100.0, y=50.0), p.No(id="N2", x=100.0 + L * c, y=50.0 + L * s)],
        "pecas": [p.Peca(id="P1", no_i="N1", no_j="N2", secao=SECAO, modulo_elasticidade_MPa=E)],
        **extra,
    }
    return p.Portico(**dados)


def _rigido(a: float = 0.0, b: float | None = None, **mais) -> p.ApoioDistribuido:
    return p.ApoioDistribuido(**{"id": "D1", "peca": "P1", "a": a, "b": b, "rigido": True, **mais})


def _fecha(caso: p.ResultadoDoCaso) -> None:
    for r in caso.pecas:
        assert r.residuo_forca < 1e-8 and r.residuo_momento < 1e-8


def _reta(R: float, onde: float, a: float, b: float) -> tuple[float, float]:
    """A reação por mm nas bordas de [a, b] que equilibra R passando em ``onde``: R/L ± 6·M/L²."""
    L, M = b - a, R * (onde - (a + b) / 2)
    return R / L - 6 * M / L**2, R / L + 6 * M / L**2


def _bordas(d: p.ReacaoDistribuida) -> tuple[float, float]:
    """As duas bordas da curva, conferindo que o meio dela está na reta."""
    qa, qb = d.pontos[0].q, d.pontos[-1].q
    for pt in d.pontos:
        assert pt.q == pytest.approx(qa + (qb - qa) * (pt.s - d.a) / (d.b - d.a), abs=1e-6 * max(abs(qa), abs(qb)))
    return qa, qb


def test_o_caso_da_tela_do_usuario() -> None:
    # Peça de 365 mm, apoio de 5 a 145 e 50 kN a 15° em 340: 9,418 kN·m na borda, a 195 mm da força.
    F, ang = 50_000.0, math.radians(15)
    po = _barra(365.0, apoios_distribuidos=[_rigido(5.0, 145.0)],
                cargas=[p.Forca(id="F1", peca="P1", s=340.0, fx=F * math.sin(ang), fy=F * math.cos(ang))])
    res = fr.resolver(po)
    assert (res.estado, res.grau) == ("isostatico", 0)
    [caso] = res.casos
    [d] = caso.distribuidas
    assert (d.rx, d.ry) == (pytest.approx(-F * math.sin(ang)), pytest.approx(-F * math.cos(ang)))
    assert _bordas(d) == (pytest.approx(3572.95, abs=0.1), pytest.approx(-4262.89, abs=0.1))  # kN/m
    assert d.s_resultante == pytest.approx(340.0)  # sozinha contra a força: as duas na mesma linha
    pontos = caso.pecas[0].pontos
    assert next(pt.M for pt in pontos if pt.s == pytest.approx(145.0)) == pytest.approx(F * math.cos(ang) * 195)
    # O momento some aos poucos dentro do trecho, em vez de cair a zero na borda.
    assert pontos[0].M == pytest.approx(0.0, abs=1.0) and min(pontos, key=lambda pt: abs(pt.s - 75)).M > 4e6
    assert fr.aviso_de_sentido([d]) == {"D1"}
    _fecha(caso)


@pytest.mark.parametrize("angulo", [0.0, 37.0, 90.0, 200.0])
def test_balanco_pela_reta_e_pelo_trabalho_virtual(angulo: float) -> None:
    F, L, b_ = 5000.0, 1000.0, 400.0
    carga = p.Forca(id="F1", peca="P1", s=L, fy=-F, direcao="local")
    [caso] = fr.resolver(_barra(L, angulo, apoios_distribuidos=[_rigido(b=b_)], cargas=[carga])).casos
    [d], [peca] = caso.distribuidas, caso.pecas
    qa, qb = _reta(F, L, 0.0, b_)
    assert _bordas(d) == (pytest.approx(qa), pytest.approx(qb))
    # δ = ∫M·m/EI, com m = M/F: no trecho pela reta da reação, no balanço pela força.
    s = np.linspace(0, b_, 20_001)
    m = (qa * s**2 / 2 + (qb - qa) * s**3 / (6 * b_)) / F
    flecha = F / EI * (np.trapezoid(m**2, s) + (L - b_) ** 3 / 3)
    assert peca.pontos[-1].flecha == pytest.approx(-flecha, rel=2e-5)
    assert next(pt.M for pt in peca.pontos if pt.s == pytest.approx(b_)) == pytest.approx(-F * (L - b_))
    _fecha(caso)


def test_o_trecho_na_media_nao_sai_do_lugar_nem_gira() -> None:
    res = fr.resolver(_barra(3000.0, 20.0, apoios_distribuidos=[_rigido(b=400.0), _rigido(a=2400.0, id="D2")],
                             cargas=[p.Distribuida(id="Q1", peca="P1", wi=-12.0, direcao="local")]))
    assert (res.estado, res.grau) == ("hiperestatico", 3)
    [caso] = res.casos
    pontos = caso.pecas[0].pontos
    s, v = np.array([x.s for x in pontos]), np.array([x.flecha for x in pontos])
    for d in caso.distribuidas:
        x = np.linspace(d.a, d.b, 4001)
        y = np.interp(x, s, v)
        maior = np.abs(y).max()
        assert maior > 1e-6
        # A folga é da curva lida ponto a ponto, em linha reta entre um e outro.
        assert abs(np.trapezoid(y, x)) < 0.03 * maior * (d.b - d.a)
        assert abs(np.trapezoid(y * (x - (d.a + d.b) / 2), x)) < 0.01 * maior * (d.b - d.a) ** 2
    assert sum(math.hypot(d.rx, d.ry) for d in caso.distribuidas) == pytest.approx(36_000.0, rel=1e-3)
    _fecha(caso)


def test_e_o_que_o_elastico_da_na_peca_firme() -> None:
    firme = p.SecaoDaPeca(nome="firme", area_mm2=2e5, inercia_mm4=5e10, modulo_resistente_mm3=1e8)
    cargas = [p.Forca(id="F1", peca="P1", s=900.0, fx=700.0, fy=-5000.0), p.Distribuida(id="Q1", peca="P1", wi=-3.0)]
    curvas = []
    for ad in (_rigido(100.0, 500.0), p.ApoioDistribuido(id="D1", peca="P1", a=100.0, b=500.0)):
        po = _barra(1000.0, apoios_distribuidos=[ad], cargas=cargas)
        po.pecas[0].secao = firme
        [d] = fr.resolver(po).casos[0].distribuidas
        curvas.append((d.pontos[0].q, d.pontos[-1].q, d.pontos[0].qt, d.rx, d.ry, d.mz))
    assert curvas[0] == pytest.approx(curvas[1], rel=5e-3)


def test_carga_sobre_o_trecho_no_meio_da_reacao_igual() -> None:
    [caso] = fr.resolver(_barra(1000.0, apoios_distribuidos=[_rigido()], cargas=[
        p.Forca(id="F1", peca="P1", s=500.0, fx=700.0, fy=-2000.0), p.Distribuida(id="Q1", peca="P1", wi=-3.0)])).casos
    [d] = caso.distribuidas
    assert _bordas(d) == (pytest.approx(5.0), pytest.approx(5.0))
    assert {round(pt.qt, 6) for pt in d.pontos} == {-0.7}
    assert caso.pecas[0].M_max == pytest.approx(2000 * 1000 / 8)  # a viga sobre a reação igual: P·L/8 sob a força
    _fecha(caso)


def test_deslizando_a_peca_corre_e_a_normal_passa() -> None:
    cargas = [p.Forca(id="F1", no="N2", fx=8000.0), p.Distribuida(id="Q1", peca="P1", wi=2.0, direcao="axial")]
    solta = _barra(1000.0, apoios_distribuidos=[_rigido(a=300.0, b=700.0, desliza=True)], cargas=cargas)
    assert fr.resolver(solta).estado == "mecanismo"
    presa = solta.model_copy(update={"apoios": [p.Apoio(id="A1", no="N1", tipo="pino")]})
    [caso] = fr.resolver(presa).casos
    assert caso.reacoes[0].rx == pytest.approx(-10_000.0)
    assert caso.distribuidas[0].rx == pytest.approx(0.0, abs=1e-6)
    assert min(caso.pecas[0].pontos, key=lambda x: abs(x.s - 500.0)).N == pytest.approx(9000.0)
    _fecha(caso)


def test_presa_ao_longo_a_normal_morre_no_trecho() -> None:
    res = fr.resolver(_barra(1000.0, apoios_distribuidos=[_rigido(a=300.0, b=700.0)], cargas=[p.Forca(id="F1", no="N2", fx=8000.0)]))
    pontos = res.casos[0].pecas[0].pontos
    normal = lambda s: min(pontos, key=lambda x: abs(x.s - s)).N  # noqa: E731
    assert (normal(850), normal(500), normal(150)) == (pytest.approx(8000), pytest.approx(4000), pytest.approx(0, abs=1e-6))


@pytest.mark.parametrize("tipo", ["pino", "engaste", "rolete", "mola", "deslizante"])
def test_apoio_em_no_dentro_do_trecho_nao_vira_mecanismo(tipo: str) -> None:
    apoio = p.Apoio(id="A1", no="N1", tipo=tipo, ky_N_mm=1000.0)  # type: ignore[arg-type]
    res = fr.resolver(_barra(1000.0, apoios=[apoio], apoios_distribuidos=[_rigido(b=400.0), _rigido(a=200.0, b=400.0, id="D2")],
                             cargas=[p.Forca(id="F1", no="N2", fy=-5000.0), p.Distribuida(id="Q1", peca="P1", wi=-1.0)]))
    assert res.estado == "hiperestatico"
    [caso] = res.casos
    assert sum(r.ry for r in caso.reacoes) + sum(d.ry for d in caso.distribuidas) == pytest.approx(6000.0)
    _fecha(caso)


def test_dois_rigidos_no_mesmo_trecho_pedem_para_apagar_um() -> None:
    res = fr.resolver(_barra(1000.0, apoios_distribuidos=[_rigido(b=400.0), _rigido(b=400.0, id="D2")], cargas=[p.Forca(id="F1", no="N2", fy=-1.0)]))
    assert res.estado == "invalido" and [x.alvo for x in res.pendencias if x.grave] == ["D2"]


def test_peca_que_nasce_no_trecho_passa_a_forca_pela_ligacao() -> None:
    # Um montante de 500 mm soldado no meio do trecho, com 1 kN de lado no topo.
    po = _barra(1000.0, apoios_distribuidos=[_rigido()], cargas=[p.Forca(id="F1", no="N4", fx=1000.0)])
    po.nos += [p.No(id="N3", x=600.0, y=50.0), p.No(id="N4", x=600.0, y=550.0)]
    po.pecas.append(p.Peca(id="P2", no_i="N3", no_j="N4", secao=SECAO, modulo_elasticidade_MPa=E))
    [caso] = fr.resolver(po).casos
    na_base = next(x for x in caso.pecas[0].forcas_nas_ligacoes if x.no == "N3")
    assert (na_base.fx, na_base.mz) == (pytest.approx(1000.0), pytest.approx(-500_000.0))
    assert _bordas(caso.distribuidas[0]) == (pytest.approx(-3.0), pytest.approx(3.0))  # ± 6·M/L²
    _fecha(caso)


def test_flambagem_e_segunda_ordem_concordam() -> None:
    def coluna(carga: float) -> p.Portico:
        return _barra(2000.0, 90.0, apoios_distribuidos=[_rigido(b=500.0)], cargas=[p.Forca(id="F1", no="N2", fx=30.0, fy=-carga)])

    po = coluna(20_000.0)
    [caso] = fr.resolver(po).casos
    critica = vf.Flambagem(po).fatores(caso)["P1"] * 20_000.0
    euler = lambda livre: math.pi**2 * EI / (4 * livre**2)  # noqa: E731
    assert euler(2000.0) < critica < euler(1500.0)  # o trecho cede um pouco: entre engastar na borda e no começo
    # A segunda ordem cresce como 1/(1 − P/Pcr) e estoura perto da crítica que a flambagem deu.
    for parte in (0.5, 0.95):
        po = coluna(parte * critica)
        [caso] = fr.resolver(po).casos
        momentos = vf.SegundaOrdem(po).momentos(caso, {"C1": 1.0})
        assert momentos is not None
        assert momentos["P1"][0] / abs(caso.pecas[0].M_max) == pytest.approx(1 / (1 - parte), rel=0.2)
    pequena = coluna(1.0)
    [caso] = fr.resolver(pequena).casos
    momentos = vf.SegundaOrdem(pequena).momentos(caso, {"C1": 1.0})
    assert momentos is not None and momentos["P1"][0] == pytest.approx(abs(caso.pecas[0].M_max), rel=1e-3)


def test_combinacao_soma_as_curvas() -> None:
    po = _barra(1000.0, apoios_distribuidos=[_rigido(b=400.0)], casos=["G", "Q"], cargas=[
        p.Forca(id="F1", no="N2", fy=-1000.0, caso="G"), p.Forca(id="F2", peca="P1", s=200.0, fy=-500.0, caso="Q")])
    res = estrutura.resolver(po)
    comb = estrutura.combinar(po, res, b.CombinacaoDaViga(nome="ELU", fatores={"G": 1.4, "Q": 1.5}))
    [d] = comb.distribuidas
    g, q = _reta(1400.0, 1000.0, 0.0, 400.0), _reta(750.0, 200.0, 0.0, 400.0)
    assert _bordas(d) == (pytest.approx(g[0] + q[0]), pytest.approx(g[1] + q[1]))
    assert any("muda de sentido" in x for x in res.avisos)


@pytest.mark.parametrize("trecho", [(0.0, 400.0), (300.0, 700.0), (600.0, None)])
def test_a_secao_em_qualquer_ponto_sai_igual_ao_portico(trecho: tuple[float, float | None]) -> None:
    po = _barra(1000.0, 30.0, apoios_distribuidos=[_rigido(*trecho)], cargas=[
        p.Forca(id="F1", no="N2", fx=500.0, fy=-3000.0), p.Forca(id="F2", no="N1", fy=-1000.0), p.Distribuida(id="Q1", peca="P1", wi=-2.0),
        p.Forca(id="F3", peca="P1", s=450.0, fy=-800.0)])
    po.pecas[0].forma, po.pecas[0].secao = b.SecaoDaViga(tipo="retangular", medidas=[60, 60]), None
    r = estrutura.resolver(po).casos[0].pecas[0]
    for s in (pt.s for pt in r.pontos[2:-2:7]):  # nos pontos do pórtico: entre eles o momento é curvo
        sec = estrutura.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=po, peca="P1", s_mm=s, selecao="C1"))
        momento = estrutura._interpolar([x.s for x in r.pontos], [x.M for x in r.pontos], sec.x_m * 1000)
        assert sec.M_kNm == pytest.approx(momento / 1e6, abs=2e-3), s


def test_documento_antigo_continua_elastico_e_o_rigido_dispensa_rigidez() -> None:
    antigo = p.ApoioDistribuido.model_validate({"id": "D1", "peca": "P1"})
    assert not antigo.rigido and antigo.k_N_mm2 == 1000.0
    res = fr.resolver(_barra(500.0, apoios_distribuidos=[_rigido(k_N_mm2=0.0, kt_N_mm2=0.0)], cargas=[p.Forca(id="F1", no="N2", fy=-1.0)]))
    assert res.estado == "isostatico" and not [x for x in res.pendencias if x.grave]
    assert not any("rígido demais" in x for x in res.avisos)
