"""O que sai do esqueleto do modelo: segunda ordem, forças nocionais, deslocamentos em serviço e vibração."""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pytest

from app.calculo import barras3d as b3
from app.calculo.estabilidade import andares as an
from app.calculo.estabilidade import esqueleto as eq
from app.calculo.estabilidade import nocionais, servico, vibracao
from core import cantoneiras as ct
from core import cena_do_modelo as cm
from core import criterio_anglo as ca
from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import plano_de_cargas as pc
from core import section_catalog as sc

RAIZ = Path(__file__).resolve().parents[2]
ESQUELETOS = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "esqueletos"
E = b3.E_ACO
PILAR, VIGA = sc.obter_perfil("W 200 x 35,9 (H)"), sc.obter_perfil("W 410 x 60,0")
FINO = 'L 3" × 1/4"'
AREAS = {PILAR.nome: PILAR.area_mm2, VIGA.nome: VIGA.area_mm2, FINO: ct.obter_cantoneira(FINO).area_mm2}
VAO, ALTURA = 6.0, 4.0
EM_PE, DEITADA = (1.0, 0.0, 0.0), (0.0, 0.0, 1.0)


def corpo(nome: str, a: tuple[float, float, float], b: tuple[float, float, float], perfil: str,
          alma: tuple[float, float, float], secao: tuple[float, float] = (200.0, 165.0)) -> ld.CorpoDoModelo:
    comp = math.dist(a, b)
    # A área é a do perfil: com outra, o programa reconhece (e usa) o perfil que tem aquela área.
    area = AREAS[perfil]
    return ld.CorpoDoModelo(nome, perfil, perfil, a, b, comp, area * 1e-6 * comp, ld.FORMA_BARRA, secao, alma)


def modelo(*corpos: ld.CorpoDoModelo) -> ld.GeometriaDoModelo:
    return ld.GeometriaDoModelo(corpos=corpos, eixo_vertical="Z")


def portico(altura: float = ALTURA, *extras: ld.CorpoDoModelo, pilar: str = PILAR.nome) -> ld.GeometriaDoModelo:
    return modelo(corpo("P1", (0, 0, 0), (0, 0, altura), pilar, EM_PE),
                  corpo("P2", (VAO, 0, 0), (VAO, 0, altura), pilar, EM_PE),
                  corpo("V1", (0, 0, altura), (VAO, 0, altura), VIGA.nome, DEITADA, (407.0, 178.0)), *extras)


def plano(q: float = 30.0, vigas: tuple[str, ...] = ("V1",), comprimento: float = VAO, pp: bool = False,
          vento: float = 0.0) -> pc.PlanoDeCargas:
    p = pc.PlanoDeCargas()
    if pp:
        p = pc.com_acao(p, pc.nova_acao("PP"))
    p = pc.com_acao(p, pc.nova_acao("SC", cargas=[
        pc.CargaDoModelo(v, q, "kN/m", "Z (vertical)", comprimento_m=comprimento) for v in vigas]))
    if vento:
        p = pc.com_acao(p, pc.nova_acao("W0", cargas=[pc.CargaDoModelo("V1", vento, "kN", "+X")]))
    return p


def do_andar(r: an.SegundaOrdem, direcao: str, andar: int = 1) -> an.AndarNaDirecao:
    return next(a for a in r.andares if a.direcao == direcao and a.andar == andar)


# --------------------------------------------------------------------------------------------- segunda ordem


def test_b2_com_vigas_articuladas_e_a_conta_dos_dois_pilares_em_balanco() -> None:
    """ΣH·h/Δh = 2 · 3·E·I/h²; B₂ = 1/(1 − N/(0,85 · 6·E·I/h²))."""
    r = an.segunda_ordem(portico(), plano(), "Z", vigas_articuladas=True)
    h = 1000 * ALTURA
    for direcao, inercia in (("X", PILAR.ix_mm4), ("Y", PILAR.iy_mm4)):
        a = do_andar(r, direcao)
        critico = 0.85 * 6 * E * inercia / h**2 / 1000
        n_sd = 1.5 * 30.0 * VAO
        assert a.rs == 0.85 and a.altura_mm == pytest.approx(h)
        assert a.n_sd_kN == pytest.approx(n_sd)
        assert a.n_critico_kN == pytest.approx(critico, rel=2e-3)
        assert a.b2 == pytest.approx(1 / (1 - n_sd / critico), rel=2e-3)


def test_b2_com_vigas_rigidas_e_o_portico_de_livro() -> None:
    """Δ = H·h³·(2 + 3k)/[12·E·I·(1 + 6k)], k = (I_v/L)/(I_p/h)."""
    a = do_andar(an.segunda_ordem(portico(), plano(), "Z"), "X")
    h, comp = 1000 * ALTURA, 1000 * VAO
    k = (VIGA.ix_mm4 / comp) / (PILAR.ix_mm4 / h)
    delta = 1000 * a.h_kN * h**3 * (2 + 3 * k) / (12 * E * PILAR.ix_mm4 * (1 + 6 * k))
    assert a.delta_mm == pytest.approx(delta, rel=0.01)  # a diferença é o encurtamento dos pilares
    assert a.h_kN == pytest.approx(0.003 * a.n_sd_kN, rel=1e-6)


def test_as_faixas_de_deslocabilidade() -> None:
    """Média: o B₂ refeito com 80 % da rigidez (4.9.7.1.2). Grande: a análise tem de ser rigorosa."""
    classes = {}
    for q in (4.0, 10.0, 30.0, 90.0):
        a = do_andar(an.segunda_ordem(portico(), plano(q), "Z", vigas_articuladas=True), "Y")
        classes[a.classe] = a
        n, critico = a.n_sd_kN, a.n_critico_kN
        assert a.b2 == pytest.approx(1 / (1 - n / critico) if n < critico else math.inf)
        if a.classe == an.PEQUENA:
            assert a.b2 <= 1.10 and a.b2_de_calculo == a.b2
        else:
            assert a.b2_de_calculo == pytest.approx(1 / (1 - n / (0.8 * critico)) if n < 0.8 * critico else math.inf)
    assert set(classes) == {an.PEQUENA, an.MEDIA, an.GRANDE}


def test_a_diagonal_do_andar_trava_e_a_mao_francesa_nao() -> None:
    diagonal = corpo("D1", (0, 0, 0), (VAO, 0, ALTURA), FINO, EM_PE, (76.0, 76.0))
    mao = corpo("M1", (0, 0, 3.0), (1.0, 0, ALTURA), FINO, EM_PE, (76.0, 76.0))
    sem = do_andar(an.segunda_ordem(portico(), plano(), "Z"), "X")
    com = an.segunda_ordem(portico(ALTURA, diagonal), plano(), "Z")
    assert do_andar(com, "X").rs == 1.0 and do_andar(com, "Y").rs == 0.85
    assert do_andar(com, "X").n_critico_kN > 5 * sem.n_critico_kN
    assert do_andar(an.segunda_ordem(portico(ALTURA, mao), plano(), "Z"), "X").rs == 0.85


def test_pilar_que_nasce_mais_alto_usa_a_altura_dele() -> None:
    """O mais curto é o mais rígido: quem manda é o que mais se inclina em relação à própria altura."""
    g = modelo(corpo("P1", (0, 0, 0), (0, 0, ALTURA), PILAR.nome, EM_PE),
               corpo("P2", (VAO, 0, 1.0), (VAO, 0, ALTURA), PILAR.nome, EM_PE),
               corpo("V1", (0, 0, ALTURA), (VAO, 0, ALTURA), VIGA.nome, DEITADA, (407.0, 178.0)))
    a = do_andar(an.segunda_ordem(g, plano(), "Z", vigas_articuladas=True), "X")
    assert a.altura_mm == pytest.approx(3000.0)
    rigidez = 3 * E * PILAR.ix_mm4 * (1 / 4000**3 + 1 / 3000**3)
    assert a.n_critico_kN == pytest.approx(0.85 * rigidez * 3000 / 1000, rel=2e-3)


def test_carga_sem_lugar_vai_para_o_topo_e_avisa() -> None:
    p = pc.com_acao(pc.PlanoDeCargas(), pc.nova_acao("SC", cargas=[pc.CargaDoModelo("Piso", 40.0, "kN", "Z (vertical)")]))
    r = an.segunda_ordem(portico(), p, "Z")
    assert do_andar(r, "X").n_sd_kN == pytest.approx(60.0)
    assert any("SC 40,0 kN" in a for a in r.avisos)
    por_area = pc.com_acao(plano(), pc.nova_acao("EO", cargas=[pc.CargaDoModelo("Piso", 4.0, "kN/m²", "Z (vertical)")]))
    assert any("EO (Piso)" in a for a in an.segunda_ordem(portico(), por_area, "Z").avisos)


def test_sem_carga_ou_sem_esqueleto_diz_o_que_falta() -> None:
    with pytest.raises(eq.SemEsqueleto, match="plano de cargas"):
        an.segunda_ordem(portico(), pc.PlanoDeCargas(), "Z")
    with pytest.raises(eq.SemEsqueleto, match="esqueleto"):
        an.segunda_ordem(ld.GeometriaDoModelo(), plano(), "Z")
    so_vento = pc.com_acao(pc.PlanoDeCargas(), pc.nova_acao("W0", cargas=[pc.CargaDoModelo("V1", 5.0, "kN", "+X")]))
    with pytest.raises(eq.SemEsqueleto, match="carga vertical"):
        an.segunda_ordem(portico(), so_vento, "Z")


# --------------------------------------------------------------------------------------------- modelos reais


def do_arquivo(nome: str) -> tuple[ld.GeometriaDoModelo, str, pc.PlanoDeCargas]:
    g = ld.ler_esqueleto((ESQUELETOS / nome).read_bytes(), nome)
    eixo = g.eixo_vertical or "Y"
    vigas = [c for c in g.corpos if c.e_barra and ld.tipo_pela_geometria(c, eixo)[0] == ld.TIPO_VIGA]
    p = pc.com_acao(pc.PlanoDeCargas(), pc.nova_acao("PP"))
    return g, eixo, pc.com_acao(p, pc.nova_acao("SC", cargas=[
        pc.CargaDoModelo(c.nome, 5.0, "kN/m", "Z (vertical)", comprimento_m=c.comprimento_m) for c in vigas]))


@pytest.mark.parametrize(("nome", "andares", "b2"), [
    ("es_v2_esqueleto.csv", 3, 1.06), ("esquematico_esqueleto.csv", 1, 1.12),
    ("estrutura_bruta_esqueleto.csv", 4, 1.015), ("simulador_esqueleto.csv", 1, 1.025)])
def test_os_quatro_esqueletos(nome: str, andares: int, b2: float) -> None:
    g, eixo, p = do_arquivo(nome)
    r = an.segunda_ordem(g, p, eixo)
    assert not r.estrutura.fora and len(r.andares) == 2 * andares
    assert max(a.b2 for a in r.andares) == pytest.approx(b2, abs=0.015)
    # Toda a carga do plano achou lugar; pelos andares desce ela, menos o que fica entre o pé e o primeiro nível.
    cargas, avisos = an.cargas_do_plano(p, g, None, r.estrutura, r.niveis[-1])
    posta = -sum(c.forca[2] for c in cargas) / 1000
    kg = sum(x.massa for x in r.estrutura.pecas) + sum(x for _, x, _ in r.estrutura.pesos)
    sobrecarga = sum(c.resultante or 0.0 for c in p.acoes[1].cargas)
    assert not avisos and posta == pytest.approx(kg * an.GRAVIDADE / 1000 * p.fator_peso_proprio + sobrecarga, rel=1e-5)
    assert 0 < sum(sum(v) for v in r.por_nivel.values()) <= posta + 1e-6


@pytest.mark.parametrize(("nome", "cai_em_y"), [
    ("es_v2_esqueleto.csv", True), ("esquematico_esqueleto.csv", False), ("estrutura_bruta_esqueleto.csv", False),
    ("simulador_esqueleto.csv", True)])
def test_base_articulada_e_mais_mole(nome: str, cai_em_y: bool) -> None:
    """As duas que só se seguram em Y pelo engaste do pé não aguentam a própria carga: B₂ infinito."""
    g, eixo, p = do_arquivo(nome)
    engaste, pino = (an.segunda_ordem(g, p, eixo, base_engastada=b) for b in (True, False))
    # Vale para o primeiro andar e para o maior; num andar de cima o giro se redistribui e ele pode andar menos.
    assert all(do_andar(pino, d).delta_mm > do_andar(engaste, d).delta_mm for d in an.DIRECOES)
    assert pino.b2 > engaste.b2 and engaste.classe != an.GRANDE
    em_y = do_andar(pino, "Y")
    assert (em_y.classe == an.GRANDE and em_y.b2 == math.inf) is cai_em_y


# --------------------------------------------------------------------------------------------- forças nocionais


SENTIDOS = {"FN0": (1.0, 0.0), "FN90": (0.0, 1.0), "FN180": (-1.0, 0.0), "FN270": (0.0, -1.0)}


def total(acao: pc.Acao | None) -> float:
    """A força do caso no sentido que o nome dele diz (negativa, se o modelo a recebesse ao contrário)."""
    assert acao is not None
    soma = 0.0
    for c in acao.cargas:
        vetor = cm._vetor_da_carga(c)
        assert vetor is not None and vetor[2] == 0.0
        soma += (vetor[0] * SENTIDOS[acao.codigo][0] + vetor[1] * SENTIDOS[acao.codigo][1]) * c.comprimento_m
    return soma


def test_forcas_nocionais_sao_tres_milesimos_da_carga_de_calculo() -> None:
    p, avisos = nocionais.com_nocionais(plano(30.0), portico(), "Z")
    n_sd = 1.5 * 30.0 * VAO
    for codigo in nocionais.CODIGOS:
        acao = p.acao(codigo)
        assert acao is not None and nocionais.e_nocional(acao) and acao.grupo == pc.GRUPO_VENTO
        assert total(acao) == pytest.approx(0.003 * n_sd / 1.2, rel=1e-3)
    fn0, fn180 = p.acao("FN0"), p.acao("FN180")
    assert fn0 and fn180 and fn0.cargas[0].direcao == "+X" and fn180.cargas[0].direcao == "−X"
    assert not avisos


def test_forca_nocional_entra_com_a_mesma_forca_em_toda_combinacao_e_nunca_com_o_vento() -> None:
    p, _ = nocionais.com_nocionais(plano(vento=5.0, pp=True), portico(), "Z")
    ultimas = pc.combinacoes(p, [comb.ELU_NORMAL])
    com_fn = [c for c in ultimas if any(k in c.fatores for k in nocionais.CODIGOS)]
    assert com_fn and all(c.fatores[k] == pytest.approx(1.2) for c in com_fn for k in nocionais.CODIGOS if k in c.fatores)
    assert not any("W0" in c.fatores for c in com_fn)
    assert not any(sum(k in c.fatores for k in nocionais.CODIGOS) > 1 for c in ultimas)


def test_forca_nocional_calculada_de_novo_nao_acumula() -> None:
    uma, _ = nocionais.com_nocionais(plano(), portico(), "Z")
    duas, _ = nocionais.com_nocionais(uma, portico(), "Z")
    assert pc.para_dicionario(uma)["acoes"] == pc.para_dicionario(duas)["acoes"]
    assert [a.codigo for a in nocionais.sem_nocionais(duas).acoes] == ["SC"]
    dobro, _ = nocionais.com_nocionais(plano(60.0), portico(), "Z")
    assert total(dobro.acao("FN0")) == pytest.approx(2 * total(uma.acao("FN0")), rel=1e-3)
    with pytest.raises(ValueError, match="carga vertical"):
        nocionais.com_nocionais(pc.PlanoDeCargas(), portico(), "Z")


def test_nivel_sem_viga_alinhada_recebe_a_forca_de_lado() -> None:
    """Só há viga em X: a força em Y entra perpendicular a ela, inteira."""
    p, _ = nocionais.com_nocionais(plano(), portico(), "Z")
    fn90 = p.acao("FN90")
    assert fn90 and {c.elemento for c in fn90.cargas} == {"V1"} and fn90.cargas[0].direcao == "+Y"
    assert total(fn90) == pytest.approx(total(p.acao("FN0")))


@pytest.mark.parametrize("nome", ["es_v2_esqueleto.csv", "esquematico_esqueleto.csv", "estrutura_bruta_esqueleto.csv",
                                  "simulador_esqueleto.csv"])
def test_forcas_nocionais_nos_esqueletos(nome: str) -> None:
    g, eixo, p = do_arquivo(nome)
    com, _ = nocionais.com_nocionais(p, g, eixo)
    r = an.segunda_ordem(g, p, eixo)
    esperado = 0.003 * do_andar(r, "X").n_sd_kN / 1.2
    totais = [total(com.acao(c)) for c in nocionais.CODIGOS]
    assert totais == pytest.approx([esperado] * 4, rel=0.03)


# --------------------------------------------------------------------------------------------- deslocamentos


def test_flecha_da_viga_biapoiada_e_o_deslocamento_do_topo() -> None:
    g = portico()
    r = servico.deslocamentos(g, plano(20.0, vento=12.0), "Z", vigas_articuladas=True)
    comp, h = 1000 * VAO, 1000 * ALTURA
    flecha = r.flechas[0]
    assert flecha.barras == ("V1",) and not flecha.balanco and flecha.vao_mm == pytest.approx(comp)
    assert flecha.flecha_mm == pytest.approx(5 * 20.0 * comp**4 / (384 * E * VIGA.ix_mm4), rel=1e-3)
    assert flecha.limite_mm == pytest.approx(comp / 350) and flecha.onde_mm == pytest.approx(comp / 2)
    lateral = r.laterais[0]
    # Vento inteiro como variável principal; a sobrecarga não anda para o lado.
    assert lateral.total_mm == pytest.approx(12_000 * h**3 / (6 * E * PILAR.ix_mm4), rel=2e-3)
    assert lateral.relativo_mm == pytest.approx(lateral.total_mm)
    assert (lateral.limite_mm, lateral.limite_relativo_mm) == (pytest.approx(h / 400), pytest.approx(h / 500))
    assert "W0" in lateral.combinacao and lateral.combinacao in r.formas


def test_balanco_mede_a_ponta_e_usa_o_dobro_do_comprimento() -> None:
    """Pilares finos quase não seguram o giro: a ponta desce w·a·(4·a²·L − L³ + 3·a³)/(24·E·I)."""
    vao, a = 4.0, 2.0
    g = modelo(corpo("P1", (0, 0, 0), (0, 0, ALTURA), FINO, EM_PE, (76.0, 76.0)),
               corpo("P2", (vao, 0, 0), (vao, 0, ALTURA), FINO, EM_PE, (76.0, 76.0)),
               corpo("V1", (0, 0, ALTURA), (vao + a, 0, ALTURA), VIGA.nome, DEITADA, (407.0, 178.0)))
    r = servico.deslocamentos(g, plano(25.0, comprimento=vao + a), "Z")
    assert [f.balanco for f in sorted(r.flechas, key=lambda f: f.de_mm)] == [False, True]
    ponta = next(f for f in r.flechas if f.balanco)
    comp, b = 1000 * vao, 1000 * a
    esperada = 25.0 * b * (4 * b**2 * comp - comp**3 + 3 * b**3) / (24 * E * VIGA.ix_mm4)
    # Os pilares encurtam desigual e a viga gira com eles: isso também é descida da ponta em relação ao apoio.
    r1, r2 = 25.0 * (comp**2 - b**2) / (2 * comp), 25.0 * (comp + b) ** 2 / (2 * comp)
    esperada += (r2 - r1) * 1000 * ALTURA / (E * AREAS[FINO]) * b / comp
    assert ponta.flecha_mm == pytest.approx(esperada, rel=0.02) and ponta.onde_mm == pytest.approx(comp + b)
    assert ponta.vao_mm == pytest.approx(2 * b) and ponta.limite_mm == pytest.approx(2 * b / 350)


def grelha() -> ld.GeometriaDoModelo:
    """Quatro pilares, duas vigas principais em X e uma secundária que descarrega no meio delas."""
    cantos = {"P1": (0.0, 0.0), "P2": (VAO, 0.0), "P3": (0.0, 3.0), "P4": (VAO, 3.0)}
    pilares = [corpo(n, (x, y, 0), (x, y, ALTURA), PILAR.nome, EM_PE) for n, (x, y) in cantos.items()]
    principais = [corpo(n, (0, y, ALTURA), (VAO, y, ALTURA), VIGA.nome, DEITADA, (407.0, 178.0))
                  for n, y in (("VP1", 0.0), ("VP2", 3.0))]
    return modelo(*pilares, *principais,
                  corpo("VS", (VAO / 2, 0, ALTURA), (VAO / 2, 3.0, ALTURA), PILAR.nome, DEITADA))


def test_a_secundaria_se_apoia_nas_principais_e_nao_o_contrario() -> None:
    r = servico.deslocamentos(grelha(), plano(40.0, ("VS",), 3.0), "Z", vigas_articuladas=True)
    por_viga = {f.barras[0]: f for f in r.flechas}
    assert len(r.flechas) == 3 and not any(f.balanco for f in r.flechas)
    principal, secundaria = por_viga["VP1"], por_viga["VS"]
    assert principal.vao_mm == pytest.approx(1000 * VAO)
    forca = 40.0 * 3.0 * 1000 / 2
    assert principal.flecha_mm == pytest.approx(forca * (1000 * VAO) ** 3 / (48 * E * VIGA.ix_mm4), rel=2e-3)
    # A da secundária é só a dela: a descida das principais sai com a corda.
    assert secundaria.flecha_mm == pytest.approx(5 * 40.0 * 3000**4 / (384 * E * PILAR.ix_mm4), rel=2e-3)


def test_viga_sem_carga_nem_apoio_aparece_no_aviso() -> None:
    so_vento = pc.com_acao(pc.PlanoDeCargas(), pc.nova_acao("W0", cargas=[pc.CargaDoModelo("VP1", 5.0, "kN", "+X")]))
    r = servico.deslocamentos(grelha(), so_vento, "Z", vigas_articuladas=True)
    assert {f.barras[0] for f in r.flechas} == {"VP1", "VP2"}  # estas têm pilar embaixo
    assert any("sem apoio" in a and "VS" in a for a in r.avisos)


def test_a_flecha_maxima_fora_do_meio_nao_passa_despercebida() -> None:
    """Viga contínua de dois vãos: w·L⁴/(184,6·E·I) em cada um, a 0,42·L da ponta."""
    baixo = 1.0  # pilares curtos quase não encurtam
    g = modelo(*(corpo(f"P{k}", (k * VAO, 0, 0), (k * VAO, 0, baixo), PILAR.nome, EM_PE) for k in range(3)),
               corpo("V1", (0, 0, baixo), (2 * VAO, 0, baixo), VIGA.nome, DEITADA, (407.0, 178.0)))
    r = servico.deslocamentos(g, plano(20.0, comprimento=2 * VAO), "Z", vigas_articuladas=True)
    comp = 1000 * VAO
    assert sorted((f.de_mm, f.ate_mm) for f in r.flechas) == [pytest.approx((0, comp)), pytest.approx((comp, 2 * comp))]
    for f in r.flechas:
        assert f.flecha_mm == pytest.approx(20.0 * comp**4 / (184.6 * E * VIGA.ix_mm4), rel=0.01)
        assert min(f.onde_mm, 2 * comp - f.onde_mm) == pytest.approx(0.4215 * comp, abs=0.05 * comp)


@pytest.mark.parametrize("nome", ["es_v2_esqueleto.csv", "esquematico_esqueleto.csv", "simulador_esqueleto.csv"])
def test_dividir_mais_as_barras_nao_muda_a_flecha(nome: str, monkeypatch: pytest.MonkeyPatch) -> None:
    g, eixo, p = do_arquivo(nome)
    grossa = servico.deslocamentos(g, p, eixo).flechas
    monkeypatch.setattr(servico, "DIVISOES", 10)
    fina = {(f.barras, round(f.de_mm)): f.flecha_mm for f in servico.deslocamentos(g, p, eixo).flechas}
    for f in grossa:
        assert f.flecha_mm == pytest.approx(fina[f.barras, round(f.de_mm)], rel=0.02, abs=0.02)


def test_corpos_seguidos_sao_uma_viga_so() -> None:
    meio = VAO / 2
    g = modelo(corpo("P1", (0, 0, 0), (0, 0, ALTURA), FINO, EM_PE, (76.0, 76.0)),
               corpo("P2", (VAO, 0, 0), (VAO, 0, ALTURA), FINO, EM_PE, (76.0, 76.0)),
               corpo("Va", (0, 0, ALTURA), (meio, 0, ALTURA), VIGA.nome, DEITADA, (407.0, 178.0)),
               corpo("Vb", (VAO, 0, ALTURA), (meio, 0, ALTURA), VIGA.nome, DEITADA, (407.0, 178.0)))
    r = servico.deslocamentos(g, plano(20.0, ("Va", "Vb"), meio), "Z")
    assert len(r.flechas) == 1 and set(r.flechas[0].barras) == {"Va", "Vb"}
    comp = 1000 * VAO
    assert r.flechas[0].flecha_mm == pytest.approx(5 * 20.0 * comp**4 / (384 * E * VIGA.ix_mm4), rel=0.03)


def test_a_forca_nocional_nao_entra_em_servico() -> None:
    g = portico()
    com, _ = nocionais.com_nocionais(plano(), g, "Z")
    sem = servico.deslocamentos(g, plano(), "Z")
    r = servico.deslocamentos(g, com, "Z")
    assert r.laterais[0].total_mm == pytest.approx(sem.laterais[0].total_mm)
    assert not any(k in c.fatores for c in r.combinacoes for k in nocionais.CODIGOS)


def test_outras_combinacoes_e_limites() -> None:
    g = portico()
    rara = servico.deslocamentos(g, plano(), "Z")
    quase = servico.deslocamentos(g, plano(), "Z", estado=comb.ELS_QUASE_PERMANENTE,
                                  limite_da_viga=ca.DESLOCAMENTOS_VERTICAIS[0])
    psi2 = comb.categoria_nbr(pc.nova_acao("SC").categoria).psi2
    assert quase.flechas[0].flecha_mm == pytest.approx(psi2 * rara.flechas[0].flecha_mm)
    assert quase.flechas[0].limite_mm == pytest.approx(ca.DESLOCAMENTOS_VERTICAIS[0].limite_mm(1000 * VAO))
    with pytest.raises(ValueError, match="serviço"):
        servico.deslocamentos(g, plano(), "Z", estado=comb.ELU_NORMAL)


def test_os_momentos_batem_com_os_de_outro_solver() -> None:
    """O teste01 resolvido pelo solver dos testes do original e gravado no formato do SolidWorks."""
    ref = json.loads((RAIZ / "fixtures" / "referencias" / "modelo_estrutural.json").read_text(encoding="utf-8"))["solidworks"]
    g = ld.ler_esqueleto(ref["arquivos"]["portico_esqueleto.csv"].encode(), "portico_esqueleto.csv")
    dados = em.EsforcosDoModelo()
    for caso in ("PP", "SC"):
        arquivo = em.ler_arquivo(ref["arquivos"][f"{caso}-forcas.csv"].encode(), f"{caso}.csv")
        dados = em.com_caso(dados, em.caso_do_arquivo(arquivo, caso))
    r = servico.deslocamentos(g, pc.de_dicionario(ref["plano"]), g.eixo_vertical or "Y", dados)
    assert set(r.conferencia) == {"PP", "SC"}
    assert all(abs(d) < 0.05 for d in r.conferencia.values())


@pytest.mark.parametrize("nome", ["es_v2_esqueleto.csv", "esquematico_esqueleto.csv", "estrutura_bruta_esqueleto.csv",
                                  "simulador_esqueleto.csv"])
def test_deslocamentos_nos_esqueletos(nome: str) -> None:
    g, eixo, p = do_arquivo(nome)
    r = servico.deslocamentos(g, p, eixo)
    assert r.laterais and r.flechas and all(math.isfinite(f.razao) and f.vao_mm > 0 for f in r.flechas)
    com_flecha = {b for f in r.flechas for b in f.barras}
    vigas = {x.nome for x in r.estrutura.pecas if x.tipo == ld.TIPO_VIGA}
    assert com_flecha == vigas  # nenhuma viga fica sem apoio achado


# --------------------------------------------------------------------------------------------- vibração


def test_frequencia_lateral_e_a_da_massa_sobre_dois_pilares() -> None:
    """f = (1/2π)·√(K/m), K = 6·E·I/h³ e a massa da viga carregada."""
    r = vibracao.frequencias(portico(), plano(20.0), "Z", vigas_articuladas=True, fracoes={"SC": 1.0})
    massa = 20.0 * VAO * 1000 / an.GRAVIDADE
    assert r.massa_kg == pytest.approx(massa, rel=1e-6)
    k = 6 * E * PILAR.ix_mm4 / (1000 * ALTURA) ** 3 * 1000  # N/m
    em_x = next(m for m in r.modos if m.tipo == vibracao.LATERAL_X)
    assert em_x.frequencia_hz == pytest.approx(math.sqrt(k / massa) / (2 * math.pi), rel=5e-3)
    assert em_x.participacao[0] == pytest.approx(1.0, abs=0.01)
    # Num pórtico plano, os dois pilares ainda podem ir um para cada lado em Y: a estrutura torce.
    assert {m.tipo for m in r.modos[:3]} == {vibracao.LATERAL_X, vibracao.LATERAL_Y, vibracao.TORCAO}
    assert vibracao.VERTICAL in {m.tipo for m in r.modos}
    assert [m.frequencia_hz for m in r.modos] == sorted(m.frequencia_hz for m in r.modos)
    maior = max(float(np.linalg.norm(u)) for _, andam in em_x.forma.values() for u in andam)
    assert maior == pytest.approx(1.0, abs=0.01)


def test_o_que_vira_massa_por_padrao() -> None:
    p = pc.com_acao(plano(vento=5.0, pp=True), pc.nova_acao("EO", cargas=[pc.CargaDoModelo("V1", 10.0, "kN", "Z (vertical)")]))
    usuais = vibracao.fracoes_usuais(p)
    assert usuais["PP"] == 1.0 and usuais["EO"] == 1.0 and "W0" not in usuais
    assert usuais["SC"] == comb.categoria_nbr(pc.nova_acao("SC").categoria).psi2
    r = vibracao.frequencias(portico(), p, "Z")
    assert set(r.massas) == {"PP", "SC", "EO"} and r.massas["EO"] == pytest.approx(10_000 / an.GRAVIDADE, rel=1e-6)
    leve = vibracao.frequencias(portico(), p, "Z", fracoes={"SC": 0.0, "EO": 0.0})
    assert leve.modos[0].frequencia_hz > r.modos[0].frequencia_hz


def test_equipamento_contra_os_modos() -> None:
    g, p = portico(), plano(20.0)
    livre = vibracao.frequencias(g, p, "Z", quantos=1)
    f1 = livre.modos[0].frequencia_hz
    r = vibracao.frequencias(g, p, "Z", quantos=1, equipamentos=[("Peneira", 60 * f1), ("Britador", 60 * f1 * 3)])
    ressonante, afastado = r.avaliacoes
    assert ressonante.razao == pytest.approx(1.0) and not ressonante.atende
    assert afastado.razao == pytest.approx(1 / 3) and afastado.atende
    with pytest.raises(eq.SemEsqueleto, match="massa"):
        vibracao.frequencias(g, plano(0.0), "Z", fracoes={"SC": 0.0})
