"""O apoio distribuído rígido: a peça não sai do lugar nem gira no trecho. Conferido por contas à mão."""

from __future__ import annotations

import math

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


@pytest.mark.parametrize("angulo", [0.0, 37.0, 90.0, 200.0])
def test_o_balanco_sai_engastado_na_borda_do_trecho(angulo: float) -> None:
    # Trecho rígido de 400 em 1000 mm: sobram 600 em balanço com 5 kN perpendiculares na ponta.
    F, livre = 5000.0, 600.0
    carga = p.Forca(id="F1", peca="P1", s=1000.0, fy=-F, direcao="local")
    res = fr.resolver(_barra(1000.0, angulo, apoios_distribuidos=[_rigido(b=400.0)], cargas=[carga]))
    assert (res.estado, res.grau) == ("isostatico", 0)
    [caso] = res.casos
    [peca] = caso.pecas
    assert peca.pontos[-1].flecha == pytest.approx(-F * livre**3 / (3 * EI), rel=1e-6)
    assert peca.M_max == pytest.approx(-F * livre, rel=1e-8)
    for pt in peca.pontos:
        if pt.s < 399:  # dentro do trecho a peça não trabalha
            assert abs(pt.flecha) < 1e-9 and abs(pt.M) < 1e-3 and abs(pt.V) < 1e-6
    [d] = caso.distribuidas
    assert d.rigido and (d.q_max, d.q_min) == (0.0, 0.0)
    [borda] = d.concentradas
    assert (borda.s, borda.f, borda.mz) == (pytest.approx(400.0), pytest.approx(F), pytest.approx(F * livre))
    assert d.s_resultante == pytest.approx(1000.0)  # a força e o momento juntos passam pela carga
    assert math.hypot(d.rx, d.ry) == pytest.approx(F)
    _fecha(caso)


def test_entre_dois_trechos_rigidos_a_viga_e_biengastada() -> None:
    w, vao = 12.0, 2000.0
    res = fr.resolver(_barra(
        3000.0, apoios_distribuidos=[_rigido(b=400.0), _rigido(a=2400.0, id="D2")],
        cargas=[p.Distribuida(id="Q1", peca="P1", wi=-w)],
    ))
    assert res.estado == "hiperestatico"
    [caso] = res.casos
    [peca] = caso.pecas
    assert peca.M_max == pytest.approx(-w * vao**2 / 12, rel=1e-6)
    # Os pontos mais perto do meio do vão (1400) ficam a 25 mm dele.
    assert max(pt.M for pt in peca.pontos) == pytest.approx(w * vao**2 / 24 - w * 25**2 / 2, rel=1e-6)
    d1, d2 = caso.distribuidas
    # Cada trecho devolve a carga que está sobre ele, por metro, e segura meio vão na borda.
    assert d1.q_max == pytest.approx(w) and d1.ry == pytest.approx(w * (400 + vao / 2)) and d2.ry == pytest.approx(w * (600 + vao / 2))
    [borda] = d1.concentradas
    assert (borda.s, borda.f, borda.mz) == (pytest.approx(400.0), pytest.approx(w * vao / 2), pytest.approx(w * vao**2 / 12))
    _fecha(caso)


def test_a_carga_sobre_o_trecho_volta_ali_mesmo() -> None:
    res = fr.resolver(_barra(1000.0, apoios_distribuidos=[_rigido()], cargas=[
        p.Forca(id="F1", peca="P1", s=333.0, fx=700.0, fy=-2000.0), p.Distribuida(id="Q1", peca="P1", a=600.0, b=900.0, wi=-3.0, wf=-9.0),
    ]))
    [caso] = res.casos
    [d] = caso.distribuidas
    [sob] = d.concentradas
    assert (sob.s, sob.f, sob.ft, sob.mz) == (pytest.approx(333.0), pytest.approx(2000.0), pytest.approx(-700.0), pytest.approx(0.0, abs=1e-3))
    assert (d.rx, d.ry) == (pytest.approx(-700.0), pytest.approx(2000.0 + 1800.0))
    assert d.q_max == pytest.approx(9.0) and d.q_min == pytest.approx(0.0, abs=1e-9)
    assert max(abs(pt.M) for pt in caso.pecas[0].pontos) < 1e-3
    _fecha(caso)


def test_e_o_limite_da_base_elastica_cada_vez_mais_rigida() -> None:
    carga = [p.Forca(id="F1", no="N2", fy=-5000.0)]
    ponta = lambda ad: fr.resolver(_barra(1000.0, apoios_distribuidos=[ad], cargas=carga)).casos[0].deslocamentos["N2"][1]  # noqa: E731
    exata = ponta(_rigido(b=400.0))
    erros = [ponta(p.ApoioDistribuido(id="D1", peca="P1", b=400.0, k_N_mm2=k, kt_N_mm2=k)) / exata - 1 for k in (1e3, 1e5, 1e7, 1e9)]
    assert erros == sorted(erros, reverse=True) and 0 < erros[-1] < 0.05


def test_deslizando_a_peca_corre_e_a_normal_passa() -> None:
    cargas = [p.Forca(id="F1", no="N2", fx=8000.0), p.Distribuida(id="Q1", peca="P1", wi=2.0, direcao="axial")]
    solta = _barra(1000.0, apoios_distribuidos=[_rigido(a=300.0, b=700.0, desliza=True)], cargas=cargas)
    assert fr.resolver(solta).estado == "mecanismo"
    presa = solta.model_copy(update={"apoios": [p.Apoio(id="A1", no="N1", tipo="pino")]})
    [caso] = fr.resolver(presa).casos
    assert caso.reacoes[0].rx == pytest.approx(-10_000.0)
    [d] = caso.distribuidas
    assert d.rx == pytest.approx(0.0, abs=1e-6)
    meio = min(caso.pecas[0].pontos, key=lambda x: abs(x.s - 500.0))
    assert meio.N == pytest.approx(9000.0)
    _fecha(caso)


def test_no_presa_ao_longo_a_normal_para_na_borda() -> None:
    res = fr.resolver(_barra(1000.0, apoios_distribuidos=[_rigido(a=300.0, b=700.0)], cargas=[p.Forca(id="F1", no="N2", fx=8000.0)]))
    [caso] = res.casos
    [borda] = caso.distribuidas[0].concentradas
    assert (borda.s, borda.ft) == (pytest.approx(700.0), pytest.approx(-8000.0))
    assert next(pt for pt in caso.pecas[0].pontos if 450 < pt.s < 550).N == pytest.approx(0.0, abs=1e-6)


@pytest.mark.parametrize("tipo", ["pino", "engaste", "rolete", "mola", "deslizante"])
def test_apoio_em_no_dentro_do_trecho_nao_vira_mecanismo(tipo: str) -> None:
    # Restrição repetida deixaria o sistema singular: o nó já preso não é preso de novo.
    apoio = p.Apoio(id="A1", no="N1", tipo=tipo, ky_N_mm=1000.0)  # type: ignore[arg-type]
    res = fr.resolver(_barra(1000.0, apoios=[apoio], apoios_distribuidos=[_rigido(b=400.0), _rigido(a=200.0, b=400.0, id="D2")],
                             cargas=[p.Forca(id="F1", no="N2", fy=-5000.0), p.Distribuida(id="Q1", peca="P1", wi=-1.0)]))
    assert res.estado == "hiperestatico"
    [caso] = res.casos
    assert caso.deslocamentos["N2"][1] == pytest.approx(-5000 * 600**3 / (3 * EI) - 600**4 / (8 * EI), rel=1e-6)
    total = sum(r.ry for r in caso.reacoes) + sum(d.ry for d in caso.distribuidas)
    assert total == pytest.approx(6000.0)
    _fecha(caso)


def test_peca_que_nasce_no_trecho_passa_a_forca_pela_ligacao() -> None:
    # Um montante de 500 mm soldado no meio do trecho, com 1 kN de lado no topo.
    po = _barra(1000.0, apoios_distribuidos=[_rigido()], cargas=[p.Forca(id="F1", no="N4", fx=1000.0)])
    po.nos += [p.No(id="N3", x=600.0, y=50.0), p.No(id="N4", x=600.0, y=550.0)]
    po.pecas.append(p.Peca(id="P2", no_i="N3", no_j="N4", secao=SECAO, modulo_elasticidade_MPa=E))
    [caso] = fr.resolver(po).casos
    base, montante = caso.pecas
    na_base = next(x for x in base.forcas_nas_ligacoes if x.no == "N3")
    no_montante = next(x for x in montante.forcas_nas_ligacoes if x.no == "N3")
    # A força da ligação é a que o montante passa; a do apoio rígido fica na reação dele.
    assert (na_base.fx, na_base.mz) == (pytest.approx(1000.0), pytest.approx(-500_000.0))
    assert (no_montante.fx, no_montante.mz) == (pytest.approx(-1000.0), pytest.approx(500_000.0))
    [sob] = caso.distribuidas[0].concentradas
    assert (sob.s, sob.ft, sob.mz) == (pytest.approx(500.0), pytest.approx(-1000.0), pytest.approx(500_000.0))
    _fecha(caso)


def test_flambagem_e_segunda_ordem_do_balanco() -> None:
    livre, carga = 1500.0, 20_000.0
    po = _barra(2000.0, 90.0, apoios_distribuidos=[_rigido(b=500.0)], cargas=[
        p.Forca(id="F1", no="N2", fx=300.0, fy=-carga), p.Distribuida(id="Q1", peca="P1", b=500.0, wi=-4.0, direcao="local")])
    [caso] = fr.resolver(po).casos
    critica = math.pi**2 * EI / (4 * livre**2)
    assert vf.Flambagem(po).fatores(caso)["P1"] == pytest.approx(critica / carga, rel=2e-3)
    momentos = vf.SegundaOrdem(po).momentos(caso, {"C1": 1.0})
    assert momentos is not None
    k = math.sqrt(carga / EI)
    assert momentos["P1"] == (pytest.approx(300.0 * math.tan(k * livre) / k, rel=1e-4), pytest.approx(500.0))


def test_combinacao_soma_as_forcas_em_pontos() -> None:
    po = _barra(1000.0, apoios_distribuidos=[_rigido(b=400.0)], casos=["G", "Q"], cargas=[
        p.Forca(id="F1", no="N2", fy=-1000.0, caso="G"), p.Forca(id="F2", peca="P1", s=200.0, fy=-500.0, caso="Q"),
        p.Distribuida(id="Q1", peca="P1", wi=-1.0, caso="Q")])
    res = estrutura.resolver(po)
    g, q = res.casos
    comb = estrutura.combinar(po, res, b.CombinacaoDaViga(nome="ELU", fatores={"G": 1.4, "Q": 1.5}))
    [d], [dg], [dq] = comb.distribuidas, g.distribuidas, q.distribuidas
    assert [x.s for x in d.concentradas] == [pytest.approx(200.0), pytest.approx(400.0)]
    assert d.concentradas[0].f == pytest.approx(750.0)
    assert d.concentradas[1].f == pytest.approx(1.4 * 1000 + 1.5 * 600)
    assert d.ry == pytest.approx(1.4 * dg.ry + 1.5 * dq.ry) and d.q_max == pytest.approx(1.5)
    assert d.s_resultante == pytest.approx((1.4 * 1000 * 1000 + 1.5 * (500 * 200 + 1000 * 500)) / (1400 + 1.5 * 1500))


@pytest.mark.parametrize("trecho", [(0.0, 400.0), (300.0, 700.0), (600.0, None)])
def test_a_secao_em_qualquer_ponto_sai_igual_ao_portico(trecho: tuple[float, float | None]) -> None:
    po = _barra(1000.0, 30.0, apoios_distribuidos=[_rigido(*trecho)], cargas=[
        p.Forca(id="F1", no="N2", fx=500.0, fy=-3000.0), p.Forca(id="F2", no="N1", fy=-1000.0), p.Distribuida(id="Q1", peca="P1", wi=-2.0),
        p.Forca(id="F3", peca="P1", s=450.0, fy=-800.0)])
    po.pecas[0].forma, po.pecas[0].secao = b.SecaoDaViga(tipo="retangular", medidas=[60, 60]), None
    res = estrutura.resolver(po)
    r = res.casos[0].pecas[0]
    for s in (100.0, 250.0, 380.0, 520.0, 680.0, 850.0, 970.0):
        sec = estrutura.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=po, peca="P1", s_mm=s, selecao="C1"))
        momento = estrutura._interpolar([x.s for x in r.pontos], [x.M for x in r.pontos], sec.x_m * 1000)
        assert sec.M_kNm == pytest.approx(momento / 1e6, abs=2e-3), s


def test_documento_antigo_continua_elastico_e_o_rigido_dispensa_rigidez() -> None:
    antigo = p.ApoioDistribuido.model_validate({"id": "D1", "peca": "P1"})
    assert not antigo.rigido and antigo.k_N_mm2 == 1000.0
    res = fr.resolver(_barra(500.0, apoios_distribuidos=[_rigido(k_N_mm2=0.0, kt_N_mm2=0.0)], cargas=[p.Forca(id="F1", no="N2", fy=-1.0)]))
    assert res.estado == "isostatico" and not [x for x in res.pendencias if x.grave]
    assert not any("rígido demais" in x for x in res.avisos)
