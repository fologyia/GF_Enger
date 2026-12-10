"""Pórtico plano do conjunto desenhado: contas de referência à mão."""

from __future__ import annotations

import math

import pytest

from app.modules.conjuntos.portico import resolver
from app.schemas import portico as p

ACO = p.SecaoDaPeca(nome="teste", area_mm2=5_000.0, inercia_mm4=8.0e7, modulo_resistente_mm3=5.0e5)


def _reacao(caso: p.ResultadoDoCaso, apoio: str) -> p.ReacaoDoApoio:
    return next(r for r in caso.reacoes if r.apoio == apoio)


def _no(*nos: tuple[str, float, float, str]) -> list[p.No]:
    return [p.No(id=i, x=x, y=y, ligacao=lg) for i, x, y, lg in nos]  # type: ignore[arg-type]


def test_viga_biapoiada_da_referencia() -> None:
    """§10.6 do CONTINUACAO: viga de 2 m, F = 40 kN a 0,5 m e Q = 20 kN a 1,5 m → R_A = 35 kN, R_B = 25 kN."""
    portico = p.Portico(
        nos=_no(("A", 0, 0, "rigida"), ("B", 2000, 0, "rigida")),
        pecas=[p.Peca(id="viga", no_i="A", no_j="B", secao=ACO)],
        apoios=[p.Apoio(id="RA", no="A", tipo="pino"), p.Apoio(id="RB", no="B", tipo="rolete")],
        cargas=[
            p.Forca(id="F", peca="viga", s=500, fy=-40_000),
            p.Forca(id="Q", peca="viga", s=1500, fy=-20_000),
        ],
    )
    r = resolver(portico)
    assert r.estado == "isostatico"
    caso = r.casos[0]
    assert _reacao(caso, "RA").ry == pytest.approx(35_000, rel=1e-6)
    assert _reacao(caso, "RB").ry == pytest.approx(25_000, rel=1e-6)
    viga = caso.pecas[0]
    # M máximo sob F: 35 kN · 0,5 m = 17,5 kN·m
    assert viga.M_max == pytest.approx(17.5e6, rel=1e-6)
    assert viga.residuo_forca < 1e-6 and viga.residuo_momento < 1e-6


def test_distribuida_flecha_classica() -> None:
    """Biapoiada com q uniforme: M = qL²/8 e flecha = 5qL⁴/384EI."""
    q, comp = -10.0, 3000.0
    portico = p.Portico(
        nos=_no(("A", 0, 0, "rigida"), ("B", comp, 0, "rigida")),
        pecas=[p.Peca(id="v", no_i="A", no_j="B", secao=ACO)],
        apoios=[p.Apoio(id="A", no="A", tipo="pino"), p.Apoio(id="B", no="B", tipo="rolete")],
        cargas=[p.Distribuida(id="q", peca="v", wi=q)],
    )
    viga = resolver(portico).casos[0].pecas[0]
    assert viga.M_max == pytest.approx(-q * comp**2 / 8, rel=1e-6)
    ei = 200_000.0 * ACO.inercia_mm4
    assert viga.flecha_max == pytest.approx(5 * q * comp**4 / (384 * ei), rel=1e-3)


def test_portico_em_l_engastado() -> None:
    """Coluna engastada de 2 m + braço horizontal de 1 m com P na ponta: M na base = P·1 m, N = -P."""
    carga = 5_000.0
    portico = p.Portico(
        nos=_no(("A", 0, 0, "rigida"), ("B", 0, 2000, "rigida"), ("C", 1000, 2000, "rigida")),
        pecas=[
            p.Peca(id="col", no_i="A", no_j="B", secao=ACO),
            p.Peca(id="bra", no_i="B", no_j="C", secao=ACO),
        ],
        apoios=[p.Apoio(id="E", no="A", tipo="engaste")],
        cargas=[p.Forca(id="P", no="C", fy=-carga)],
    )
    r = resolver(portico)
    assert r.estado == "isostatico"
    caso = r.casos[0]
    e = _reacao(caso, "E")
    assert e.ry == pytest.approx(carga)
    assert e.rx == pytest.approx(0, abs=1e-6)
    assert e.mz == pytest.approx(carga * 1000)
    col = next(x for x in caso.pecas if x.peca == "col")
    assert col.N_max == pytest.approx(-carga)
    # corpo livre do braço: em B a coluna empurra para cima P e dá momento
    bra = next(x for x in caso.pecas if x.peca == "bra")
    em_b = next(f for f in bra.forcas_nas_ligacoes if f.no == "B")
    assert em_b.fy == pytest.approx(carga)


def test_hiperestatico_engaste_e_rolete() -> None:
    """Engastada-apoiada com P no meio: R_rolete = 5P/16."""
    carga, comp = 16_000.0, 2000.0
    portico = p.Portico(
        nos=_no(("A", 0, 0, "rigida"), ("B", comp, 0, "rigida")),
        pecas=[p.Peca(id="v", no_i="A", no_j="B", secao=ACO)],
        apoios=[p.Apoio(id="A", no="A", tipo="engaste"), p.Apoio(id="B", no="B", tipo="rolete")],
        cargas=[p.Forca(id="P", peca="v", s=comp / 2, fy=-carga)],
    )
    r = resolver(portico)
    assert r.estado == "hiperestatico" and r.grau == 1
    assert _reacao(r.casos[0], "B").ry == pytest.approx(5 * carga / 16, rel=1e-6)


def test_duas_pecas_com_pino_e_mecanismo() -> None:
    """Duas barras ligadas por pino no meio, apoiadas só nas pontas por pinos: viga Gerber com 3 pinos
    alinhados vira mecanismo; com engaste numa ponta fica isostática."""
    nos = _no(("A", 0, 0, "rigida"), ("B", 1000, 0, "pino"), ("C", 2000, 0, "rigida"))
    pecas = [p.Peca(id="p1", no_i="A", no_j="B"), p.Peca(id="p2", no_i="B", no_j="C")]
    carga = [p.Forca(id="F", no="B", fy=-1000)]
    mec = resolver(
        p.Portico(
            nos=nos,
            pecas=pecas,
            cargas=carga,
            apoios=[p.Apoio(id="A", no="A"), p.Apoio(id="C", no="C", tipo="rolete")],
        )
    )
    assert mec.estado == "mecanismo"
    assert mec.modo_livre is not None and abs(mec.modo_livre["B"][1]) > 0.5
    ok = resolver(
        p.Portico(
            nos=nos,
            pecas=pecas,
            cargas=carga,
            apoios=[
                p.Apoio(id="A", no="A", tipo="engaste"),
                p.Apoio(id="C", no="C", tipo="rolete"),
            ],
        )
    )
    assert ok.estado == "isostatico"
    caso = ok.casos[0]
    # p2 é biapoiada no pino B e no rolete C sem carga própria → rolete não trabalha
    assert _reacao(caso, "C").ry == pytest.approx(0, abs=1e-6)
    assert _reacao(caso, "A").mz == pytest.approx(1000 * 1000)


def test_no_no_meio_da_peca_liga_em_t() -> None:
    """Barra vertical que nasce no meio de uma viga leva a carga até ela."""
    portico = p.Portico(
        nos=_no(
            ("A", 0, 0, "rigida"),
            ("B", 2000, 0, "rigida"),
            ("M", 1000, 0, "pino"),
            ("T", 1000, 500, "rigida"),
        ),
        pecas=[
            p.Peca(id="viga", no_i="A", no_j="B", secao=ACO),
            p.Peca(id="haste", no_i="M", no_j="T", secao=ACO),
        ],
        apoios=[
            p.Apoio(id="A", no="A"),
            p.Apoio(id="B", no="B", tipo="rolete"),
            p.Apoio(id="T", no="T", tipo="rolete", angulo_graus=90),
        ],
        cargas=[p.Forca(id="F", no="T", fy=-10_000)],
    )
    r = resolver(portico)
    assert r.estado in ("isostatico", "hiperestatico")
    caso = r.casos[0]
    assert _reacao(caso, "A").ry == pytest.approx(5_000, rel=1e-6)
    assert _reacao(caso, "B").ry == pytest.approx(5_000, rel=1e-6)


def _mao_francesa(**capacidades: p.Resistencia) -> p.Portico:
    """Braço de 1,5 m pinado na parede em A, escora de B (1 m abaixo de A) até C, a 1 m no braço;
    10 kN na ponta. A escora é biela (articulada nas duas pontas); o braço passa inteiro por C."""
    return p.Portico(
        nos=[
            p.No(id="A", x=0, y=0),
            p.No(id="D", x=1500, y=0),
            p.No(id="B", x=0, y=-1000),
            p.No(id="C", x=1000, y=0, capacidade=capacidades.get("C")),
        ],
        pecas=[
            p.Peca(id="braco", no_i="A", no_j="D", secao=ACO),
            p.Peca(id="escora", no_i="B", no_j="C", secao=ACO, articulada_i=True, articulada_j=True),
        ],
        apoios=[
            p.Apoio(id="RA", no="A", tipo="pino", capacidade=capacidades.get("RA")),
            p.Apoio(id="RB", no="B", tipo="pino", capacidade=capacidades.get("RB")),
        ],
        cargas=[p.Forca(id="P", no="D", fy=-10_000)],
    )


def test_mao_francesa_com_escora_articulada() -> None:
    """Momento em A: Fy_escora·1 m = 10 kN·1,5 m → 15 kN; a escora a 45° leva 15√2 kN só de normal."""
    r = resolver(_mao_francesa())
    assert r.estado == "isostatico", r.pendencias
    caso = r.casos[0]
    rb, ra = _reacao(caso, "RB"), _reacao(caso, "RA")
    assert rb.rx == pytest.approx(15_000, rel=1e-6) and rb.ry == pytest.approx(15_000, rel=1e-6)
    assert ra.rx == pytest.approx(-15_000, rel=1e-6) and ra.ry == pytest.approx(-5_000, rel=1e-6)
    escora = next(x for x in caso.pecas if x.peca == "escora")
    assert escora.N_max == pytest.approx(-15_000 * 2**0.5, rel=1e-6)
    assert abs(escora.M_max) < 1e-3  # biela: sem flexão
    braco = next(x for x in caso.pecas if x.peca == "braco")
    assert braco.M_max == pytest.approx(-10_000 * 500, rel=1e-6)  # contínuo em C: P·0,5 m


def test_no_com_pino_no_meio_da_peca_da_o_mesmo() -> None:
    """Uma peça que passa pelo nó continua inteira com o pino no nó: no meio do braço, pino no nó
    e escora articulada dão o mesmo resultado."""
    portico = _mao_francesa()
    portico.pecas[1].articulada_j = False
    portico.nos[3].ligacao = "pino"
    caso = resolver(portico).casos[0]
    assert _reacao(caso, "RB").ry == pytest.approx(15_000, rel=1e-6)


def test_ponta_articulada_so_solta_a_propria_peca() -> None:
    """Dois trechos de braço terminam em B e a escora chega ali. Pino no nó solta os três (o trecho da
    ponta gira livre: mecanismo); a escora articulada solta só ela, e o braço segue contínuo."""
    nos = [p.No(id="A", x=0, y=0), p.No(id="B", x=1000, y=0), p.No(id="C", x=2000, y=0), p.No(id="E", x=1000, y=-1000)]
    pecas = [
        p.Peca(id="p1", no_i="A", no_j="B", secao=ACO),
        p.Peca(id="p2", no_i="B", no_j="C", secao=ACO),
        p.Peca(id="escora", no_i="E", no_j="B", secao=ACO, articulada_i=True, articulada_j=True),
    ]
    apoios = [p.Apoio(id="A", no="A", tipo="engaste"), p.Apoio(id="E", no="E", tipo="pino")]
    cargas = [p.Forca(id="P", no="C", fy=-10_000)]
    ok = resolver(p.Portico(nos=nos, pecas=pecas, apoios=apoios, cargas=cargas))
    assert ok.estado == "hiperestatico" and ok.grau == 1
    escora = next(x for x in ok.casos[0].pecas if x.peca == "escora")
    assert abs(escora.M_max) < 1e-3
    com_pino = [n.model_copy(update={"ligacao": "pino"}) if n.id == "B" else n for n in nos]
    assert resolver(p.Portico(nos=com_pino, pecas=pecas, apoios=apoios, cargas=cargas)).estado == "mecanismo"


def test_capacidade_do_apoio_e_da_ligacao() -> None:
    cap = {
        "RB": p.Resistencia(forca_N=20_000),  # 15√2 = 21,2 kN → 106 %
        "RA": p.Resistencia(forca_N=40_000, momento_Nmm=1e6),
        "C": p.Resistencia(forca_N=30_000),
    }
    usos = {u.alvo: u for u in resolver(_mao_francesa(**cap)).casos[0].usos}
    assert usos["RB"].forca_N == pytest.approx(15_000 * 2**0.5, rel=1e-6)
    assert usos["RB"].uso == pytest.approx(15_000 * 2**0.5 / 20_000, rel=1e-6)
    assert usos["RA"].uso == pytest.approx(math.hypot(15_000, 5_000) / 40_000, rel=1e-6)
    assert usos["C"].tipo == "ligacao" and usos["C"].forca_N == pytest.approx(15_000 * 2**0.5, rel=1e-6)
    assert usos["C"].momento_Nmm == pytest.approx(0, abs=1e-3)
    # sem capacidade não entra
    assert "D" not in usos and resolver(_mao_francesa()).casos[0].usos == []


def test_pendencias_guiam_o_usuario() -> None:
    r = resolver(p.Portico())
    assert r.estado == "vazio" and r.pendencias
    so_peca = resolver(
        p.Portico(
            nos=_no(("A", 0, 0, "rigida"), ("B", 1, 0, "rigida")),
            pecas=[p.Peca(id="x", no_i="A", no_j="B")],
        )
    )
    assert any("apoio" in x.mensagem for x in so_peca.pendencias)


def test_leva_os_esforcos_ao_montador() -> None:
    from app.modules.conjuntos.verificacao import opcoes

    portico = p.Portico(
        nos=_no(("A", 0, 0, "rigida"), ("B", 2000, 0, "rigida")),
        pecas=[p.Peca(id="viga", no_i="A", no_j="B", secao=ACO)],
        apoios=[p.Apoio(id="RA", no="A", tipo="pino"), p.Apoio(id="RB", no="B", tipo="rolete")],
        cargas=[
            p.Forca(id="F", peca="viga", s=500, fy=-40_000),
            p.Forca(id="Q", peca="viga", s=1500, fy=-20_000),
        ],
    )
    barra = opcoes(p.PedidoDeVerificacao(portico=portico, peca="viga"))
    retangular = next(o for o in barra if o.modelo == "Base conhecida: achar a altura")
    assert retangular.valores["M_x"] == pytest.approx(17.5e6)
    assert retangular.valores["V_y"] == pytest.approx(35_000)
    assert "S_y" in retangular.valores  # o resto vem do padrão do modelo
    pino = opcoes(p.PedidoDeVerificacao(portico=portico, no="A"))
    assert pino[0].valores["F_lig"] == pytest.approx(35_000)
