"""Estruturas: a seção que só tinha A, I e W, o que segura a peça fora do plano e a flambagem lateral com torção.

Conferido com o Anexo G da NBR 8800 como o núcleo o escreve (perfis W), com a solução de Timoshenko (retângulo), com
a fórmula da norma para o T e com os valores conhecidos de C_b de cada diagrama."""

from __future__ import annotations

import math
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo import estrutura as es
from app.calculo import nucleo, secoes
from app.calculo.conjuntos import complemento, memorial
from app.calculo.conjuntos import lateral as lt
from app.calculo.conjuntos import verificacoes as vf
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao
from app.schemas import barras as b
from app.schemas import portico as p
from core import nbr8800, section_catalog

E, G, SY = 200_000.0, 77_000.0, 250.0
W310 = b.SecaoDaViga(tipo="perfil", perfil="W 310 x 38,7")


def _ret(largura: float, altura: float) -> b.SecaoDaViga:
    return b.SecaoDaViga(tipo="retangular", medidas=[largura, altura])


def _barra(L: float, em: int = 1, *, deitada: bool = True, topo: str | None = "rolete", cargas: list[Any] | None = None, **peca: Any) -> p.Portico:
    """Uma barra reta em ``em`` pedaços, com pino no começo (engaste, se o fim é livre)."""
    nos = [p.No(id=f"N{k}", x=L * k / em if deitada else 0, y=0 if deitada else L * k / em) for k in range(em + 1)]
    apoios = [p.Apoio(id="A", no="N0", tipo="pino" if topo else "engaste")]
    if topo:
        apoios.append(p.Apoio(id="B", no=f"N{em}", tipo=topo, angulo_graus=0 if deitada else 90))
    pecas = [p.Peca(id=f"P{k + 1}", nome=f"P{k + 1}", no_i=f"N{k}", no_j=f"N{k + 1}", material=b.MaterialDaViga(), **peca) for k in range(em)]
    return p.Portico(nos=nos, pecas=pecas, apoios=apoios, cargas=cargas if cargas is not None else [
        p.Distribuida(id=f"Q{k}", peca=f"P{k + 1}", wi=-10.0) for k in range(em)])


def _da_peca(portico: p.Portico, peca: str = "P1") -> p.ResultadoDaPeca:
    r = es.resolver(portico)
    assert r.casos, r.pendencias
    return next(x for x in r.casos[0].pecas if x.peca == peca)


def _verificacoes(portico: p.Portico, peca: str = "P1") -> dict[str, p.VerificacaoDaPeca]:
    return {v.tipo: v for v in _da_peca(portico, peca).verificacoes}


def _chapa(**mais: Any) -> p.SecaoDaPeca:
    """A chapa de 20 × 100 com a altura no plano, como a tela guarda a seção desenhada."""
    return p.SecaoDaPeca(nome="Chapa", area_mm2=2000, inercia_mm4=20 * 100**3 / 12, modulo_resistente_mm3=20 * 100**2 / 6, **mais)


def _escora(secao: p.SecaoDaPeca, em: int = 1) -> p.Portico:
    return _barra(1500.0, em, deitada=False, cargas=[p.Forca(id="F", no=f"N{em}", fy=-60_000)], secao=secao)


# ----------------------------------------------------------------------------- a seção que só tinha A, I e W


def test_a_secao_desenhada_ja_nao_passa_flambando_de_lado(cliente: TestClient) -> None:
    """60 kN numa chapa de 20 × 100 com 1,5 m: no plano U = 0,13; de lado ela flamba (58,5 kN)."""
    assert secoes.salvar_no_catalogo("Chapa", secoes.esboco_do_modelo("chapa", {"b": 20, "h": 100})) == ""
    lida = p.SecaoDaPeca.model_validate(cliente.get("/api/v1/assemblies/frame/section", params={"nome": "Chapa"}).json())
    assert lida.complemento is not None and lida.complemento.inercia_fora_mm4 == pytest.approx(100 * 20**3 / 12, rel=1e-6)
    secao = lida.model_copy(update={"origem": "secao", "documento": "d1", "versao": 1})
    fl = _verificacoes(_escora(secao))["flambagem"]
    euler = math.pi**2 * E * (100 * 20**3 / 12) / 1500**2
    assert fl.plano == "fora_do_plano" and fl.resistente == pytest.approx(euler, rel=1e-6)
    assert fl.u == pytest.approx(60_000 / euler, rel=1e-6) and fl.u > 1
    # a peça gravada antes do complemento volta ao catálogo e dá o mesmo
    antiga = secao.model_copy(update={"complemento": None})
    assert _verificacoes(_escora(antiga))["flambagem"].u == pytest.approx(fl.u, rel=1e-9)


def test_a_peca_antiga_so_volta_ao_catalogo_se_a_secao_e_a_mesma(cliente: TestClient) -> None:
    assert secoes.salvar_no_catalogo("Chapa", secoes.esboco_do_modelo("chapa", {"b": 40, "h": 100})) == ""
    assert complemento.completar(_chapa(origem="secao")).complemento is None  # o desenho mudou depois
    r = _da_peca(_escora(_chapa(origem="secao")))
    assert [x.tipo for x in r.nao_conferidas] == ["flambagem_fora_do_plano"]


def test_o_que_a_secao_digitada_nao_diz_aparece_como_nao_conferido() -> None:
    r = _da_peca(_escora(_chapa(origem="manual")))
    assert [(x.tipo, x.faltam) for x in r.nao_conferidas] == [("flambagem_fora_do_plano", ["inercia_fora"])]
    r = _da_peca(_barra(4000.0, secao=_chapa(origem="manual")))
    assert [x.tipo for x in r.nao_conferidas] == ["cisalhamento", "flambagem_lateral"]
    assert vf.o_que_falta(r.nao_conferidas[1]) == "a inércia do outro eixo e a constante de torção J"
    # com os dados, tudo é conferido e bate com a mesma chapa pela forma
    dados = p.ComplementoDaSecao(inercia_fora_mm4=100 * 20**3 / 12, area_cisalhamento_mm2=2000 / 1.5, constante_torcao_mm4=2.331e5)
    r = _da_peca(_barra(4000.0, secao=_chapa(origem="manual", complemento=dados)))
    assert not r.nao_conferidas
    pela_forma = _verificacoes(_barra(4000.0, forma=_ret(20, 100)))
    assert {v.tipo: v.u for v in r.verificacoes}["cisalhamento"] == pytest.approx(pela_forma["cisalhamento"].u, rel=1e-6)


def test_sem_sy_a_peca_diz_que_a_resistencia_ficou_de_fora() -> None:
    portico = _barra(4000.0, forma=_ret(50, 100))
    portico.pecas[0].material = b.MaterialDaViga(tipo="proprio", E_GPa=200, G_GPa=80)
    r = _da_peca(portico)
    assert not r.verificacoes and [x.tipo for x in r.nao_conferidas] == ["resistencia"]


def test_a_secao_salva_de_novo_com_o_mesmo_nome_vale_na_hora(cliente: TestClient) -> None:
    forma = b.SecaoDaViga(tipo="perfil", perfil="Minha")
    for largura, altura in ((50, 100), (100, 200)):
        assert secoes.salvar_no_catalogo("Minha", secoes.esboco_do_modelo("chapa", {"b": largura, "h": altura})) == ""
        secao = es.propriedades(forma, None)[0]
        assert secao.area_mm2 == pytest.approx(largura * altura)
        assert secao.complemento is not None and secao.complemento.inercia_fora_mm4 == pytest.approx(altura * largura**3 / 12)


# ----------------------------------------------------------------------------- o que segura a peça de lado


def test_a_coluna_desenhada_em_pedacos_flamba_no_comprimento_inteiro() -> None:
    inteira = _verificacoes(_barra(3000.0, 1, deitada=False, cargas=[p.Forca(id="F", no="N1", fy=-50_000)], forma=_ret(50, 100)))["flambagem"]
    em_tres = _barra(3000.0, 3, deitada=False, cargas=[p.Forca(id="F", no="N3", fy=-50_000)], forma=_ret(50, 100))
    for peca in ("P1", "P2", "P3"):
        fl = _verificacoes(em_tres, peca)["flambagem"]
        assert fl.comprimento_efetivo_mm == pytest.approx(3000.0) and fl.resistente == pytest.approx(inteira.resistente, rel=1e-6)
    # outra peça que chega no nó do meio segura a coluna ali
    em_tres.nos.append(p.No(id="X", x=2000, y=1000))
    em_tres.pecas.append(p.Peca(id="V", no_i="N1", no_j="X", forma=_ret(50, 100), material=b.MaterialDaViga()))
    em_tres.apoios.append(p.Apoio(id="C", no="X", tipo="rolete"))
    linhas = lt.linhas(em_tres)
    assert linhas["P1"].comprimento == pytest.approx(1000.0) and linhas["P2"].comprimento == pytest.approx(2000.0)
    assert linhas["P2"] == linhas["P3"]


def test_travamento_informado_encurta_a_flambagem_e_o_trecho_destravado() -> None:
    cargas = [p.Forca(id="F", no="N1", fy=-50_000)]
    fl = _verificacoes(_barra(3000.0, deitada=False, cargas=cargas, forma=_ret(50, 100), travada_a_cada_mm=1000))["flambagem"]
    assert fl.resistente and fl.plano == "no_plano"  # de lado, com 1 m, ela já não governa
    portico = _barra(14_000.0, forma=W310)
    solta = _verificacoes(portico)["flambagem_lateral"]
    portico.pecas[0].travada_a_cada_mm = 7000.0
    metade = _verificacoes(portico)["flambagem_lateral"]
    assert metade.comprimento_efetivo_mm == pytest.approx(7000.0) and metade.u < 0.5 * solta.u
    assert metade.cb == pytest.approx(12.5 / (2.5 + 3 * 0.4375 + 4 * 0.75 + 3 * 0.9375), rel=1e-3)  # meia parábola
    portico.pecas[0].travada_a_cada_mm = 0.0
    assert "flambagem_lateral" not in _verificacoes(portico)


def test_balanco_tem_cb_igual_a_um_e_o_travamento_na_ponta_o_segura() -> None:
    portico = _barra(5000.0, topo=None, cargas=[p.Forca(id="F", no="N1", fy=-5_000)], forma=W310)
    flt = _verificacoes(portico)["flambagem_lateral"]
    assert flt.cb == 1.0 and flt.comprimento_efetivo_mm == pytest.approx(5000.0) and flt.s == pytest.approx(0.0)
    fora = lt.fora_do_plano(portico, portico.pecas[0])
    assert fora.kl == pytest.approx(10_000.0)
    portico.pecas[0].travada_a_cada_mm = 2500.0  # trava no meio e na ponta
    assert lt.fora_do_plano(portico, portico.pecas[0]).kl == pytest.approx(2500.0)
    portico.pecas[0].travada_a_cada_mm = 3000.0  # sobra um balanço de 2 m
    assert lt.fora_do_plano(portico, portico.pecas[0]).kl == pytest.approx(4000.0)


# ----------------------------------------------------------------------------- o momento resistente


def _propriedades(perfil: str) -> tuple[lt.Propriedades, Any]:
    with nucleo.TRAVA:
        nucleo.preparar()
        lido = section_catalog.obter_perfil(perfil)
    q = complemento.do_catalogo(perfil)
    assert q is not None and q.inercia_fora_mm4 and q.constante_torcao_mm4
    return lt.Propriedades(lido.area_mm2, q.inercia_fora_mm4, lido.sx_mm3, E, G, SY, q.constante_torcao_mm4, q.empenamento_mm6 or 0.0,
                           q.modulo_plastico_mm3 or 0.0, q.assimetria_mm, q.tipo), lido


@pytest.mark.parametrize("perfil", ["W 200 x 22,5", "W 310 x 38,7", "W 530 x 66,0", "HP 200 x 53,0 (H)", 'U 8" x 17,10'])
def test_perfis_batem_com_o_anexo_g_do_nucleo(perfil: str) -> None:
    q, lido = _propriedades(perfil)
    for lb in (1000.0, 2500.0, 4000.0, 7000.0, 12_000.0):
        r = nbr8800.verificar_flexao(lido, SY, E, G, 1.0, comprimento_destravado_mm=lb)
        flt = next(m for m in r.modos if m.nome.startswith("FLT"))
        esperado = min(flt.resistencia_Nmm * nbr8800.GAMMA_A1, SY * lido.sx_mm3)
        assert lt.resistir(q, lt.Trecho(lb, 1.0, 1.0, 0.0, True)).m_r == pytest.approx(esperado, rel=6e-3), lb


def test_retangulo_bate_com_timoshenko_e_com_a_norma() -> None:
    largura, altura, L = 10.0, 200.0, 4000.0
    portico = _barra(L, forma=_ret(largura, altura), cargas=[p.Distribuida(id="Q", peca="P1", wi=-0.5)])
    flt = _verificacoes(portico)["flambagem_lateral"]
    secao, material = es.do_nucleo(_ret(largura, altura), b.MaterialDaViga())
    j, iy = secao.constante_torcao_mm4, altura * largura**3 / 12
    exato = math.pi / L * math.sqrt(E * iy * material.modulo_cisalhamento_MPa * j)
    assert flt.regime == "elastico" and flt.cb == pytest.approx(1.136, rel=1e-3)
    assert flt.resistente == pytest.approx(1.136 * exato, rel=2e-3)
    # NBR 8800, Tabela G.1: M_cr = 2,00·C_b·E·√(J·A)/λ, com λ = L_b/r_y
    pela_norma = 2.0 * 1.136 * E * math.sqrt(j * largura * altura) / (L / (largura / math.sqrt(12)))
    assert flt.resistente == pytest.approx(pela_norma, rel=0.04)


def _t(altura: float, mesa: float) -> tuple[Any, p.ComplementoDaSecao]:
    esboco = secoes.esboco_do_modelo("t", {"d": altura, "bf": mesa, "tw": 8, "tf": 12})
    analise = secoes.analisar(secoes.impressao(secoes.derivar_partes(esboco)[0]))
    return analise.prop, complemento.da_analise(analise)


@pytest.mark.parametrize("mesa", [80, 120, 200])
def test_a_assimetria_do_t_bate_com_a_integral_feita_a_mao(mesa: float) -> None:
    """β_x = (1/I_x)·∫y·(x² + y²)·dA − 2·y_s, com a mesa e a alma integradas à parte e o centro de cisalhamento no
    encontro das duas."""
    altura, tw, tf = 200.0, 8.0, 12.0
    alma = altura - tf
    topo = (mesa * tf * tf / 2 + alma * tw * (tf + alma / 2)) / (mesa * tf + alma * tw)  # do topo ao centroide
    faixas = [(mesa, topo - tf, topo), (tw, topo - altura, topo - tf)]  # (largura, y de baixo, y de cima)
    inercia = sum(b_ * (y1**3 - y0**3) / 3 for b_, y0, y1 in faixas)
    integral = sum(b_ * (y1**4 - y0**4) / 4 + b_**3 / 12 * (y1**2 - y0**2) / 2 for b_, y0, y1 in faixas)
    a_mao = integral / inercia - 2 * (topo - tf / 2)
    q = _t(altura=altura, mesa=mesa)[1]
    assert q.assimetria_mm == pytest.approx(a_mao, rel=0.03)


@pytest.mark.parametrize("em_cima", [True, False])
def test_o_t_bate_com_a_formula_da_norma_nas_duas_faces(em_cima: bool) -> None:
    """NBR 8800, G.1: M_cr = π·√(E·I_y·G·J)/L_b·[B + √(1 + B²)], B = ±2,3·(d/L_b)·√(I_y/J), + com a mesa comprimida.
    O 2,3 arredonda a assimetria do T para 0,9·d; aqui ela é a da seção, daí a folga de 10 %."""
    pr, q = _t(altura=200, mesa=100)
    assert q.tipo == "outra" and q.assimetria_mm < 0  # mesa em cima
    assert q.inercia_fora_mm4 and q.constante_torcao_mm4
    flt = lt.Propriedades(pr.area, q.inercia_fora_mm4, pr.wx, E, G, SY, q.constante_torcao_mm4, q.empenamento_mm6 or 0.0, pr.zx, q.assimetria_mm, q.tipo)
    for lb in (3000.0, 6000.0, 9000.0):
        r = lt.resistir(flt, lt.Trecho(lb, 1.136, 1.0, 0.0, em_cima))
        assert r.cb == 1.0
        sinal = 1 if em_cima else -1
        bb = sinal * 2.3 * (200 / lb) * math.sqrt(q.inercia_fora_mm4 / q.constante_torcao_mm4)
        norma = math.pi * math.sqrt(E * q.inercia_fora_mm4 * G * q.constante_torcao_mm4) / lb * (bb + math.sqrt(1 + bb**2))
        assert r.m_cr == pytest.approx(norma, rel=0.10), lb


def test_sem_saber_a_face_comprimida_vale_a_pior() -> None:
    q = lt.Propriedades(4000, 8e6, 1e5, E, G, SY, 1.5e5, 0.0, 1.6e5, -180.0, "outra")
    m = {face: lt.resistir(q, lt.Trecho(6000, 1.0, 1.0, 0.0, face)).m_cr for face in (True, False, None)}
    assert m[None] == m[False] < m[True]


@pytest.mark.parametrize(("sentido", "inverte"), [(1, False), (-1, True)])
def test_a_face_comprimida_nao_depende_do_sentido_em_que_a_peca_foi_desenhada(sentido: int, inverte: bool) -> None:
    portico = _barra(6000.0, forma=W310)
    if inverte:
        portico.pecas[0].no_i, portico.pecas[0].no_j = portico.pecas[0].no_j, portico.pecas[0].no_i
    r = es.resolver(portico).casos[0]
    fora = lt.fora_do_plano(portico, portico.pecas[0])
    (trecho,) = lt.trechos(portico, portico.pecas[0], fora, {x.peca: x for x in r.pecas})
    assert trecho.em_cima is True and trecho.s == pytest.approx(3000.0, abs=60)


@pytest.mark.parametrize(("ma", "mb", "esperado"), [(1.0, 1.0, 1.0), (1.0, 0.0, 1.667), (1.0, -1.0, 2.273)])
def test_cb_dos_momentos_de_ponta(ma: float, mb: float, esperado: float) -> None:
    portico = _barra(6000.0, forma=W310, cargas=[
        p.Momento(id="M1", no="N0", mz=-ma * 1e7), p.Momento(id="M2", no="N1", mz=mb * 1e7)])
    r = es.resolver(portico).casos[0]
    fora = lt.fora_do_plano(portico, portico.pecas[0])
    (trecho,) = lt.trechos(portico, portico.pecas[0], fora, {x.peca: x for x in r.pecas})
    assert trecho.m == pytest.approx(1e7, rel=1e-6) and trecho.cb == pytest.approx(esperado, rel=2e-3)


def test_cb_da_carga_no_meio_e_da_viga_em_dois_pedacos() -> None:
    no_meio = _barra(6000.0, forma=W310, cargas=[p.Forca(id="F", peca="P1", s=3000, fy=-20_000)])
    assert _verificacoes(no_meio)["flambagem_lateral"].cb == pytest.approx(1.316, rel=2e-3)
    em_duas = _barra(6000.0, 2, forma=W310, cargas=[p.Forca(id="F", no="N1", fy=-20_000)])
    for peca in ("P1", "P2"):
        flt = _verificacoes(em_duas, peca)["flambagem_lateral"]
        assert flt.cb == pytest.approx(1.316, rel=2e-3) and flt.comprimento_efetivo_mm == pytest.approx(6000.0)


def test_nao_ha_flt_no_eixo_fraco_nem_na_secao_circular() -> None:
    for forma in (_ret(200, 10), b.SecaoDaViga(tipo="circular", medidas=[60]), b.SecaoDaViga(tipo="tubo", medidas=[100, 90]),
                  W310.model_copy(update={"eixo": "y"})):
        r = _da_peca(_barra(8000.0, forma=forma))
        assert "flambagem_lateral" not in {v.tipo for v in r.verificacoes} and not r.nao_conferidas, forma


def test_a_cantoneira_avisa_que_flete_fora_dos_eixos_principais() -> None:
    r = _da_peca(_barra(2000.0, forma=b.SecaoDaViga(tipo="perfil", perfil='L 3" x 1/4"')))
    assert [x.tipo for x in r.nao_conferidas] == ["flambagem_lateral"] and r.nao_conferidas[0].faltam == ["eixo_de_simetria"]


def test_normal_com_momento_usa_a_resistencia_da_flambagem_lateral() -> None:
    portico = _barra(8000.0, forma=W310, cargas=[p.Distribuida(id="Q", peca="P1", wi=-3.0), p.Forca(id="N", no="N1", fx=-60_000)])
    v = _verificacoes(portico)
    nm, flt = v["normal_e_momento"], v["flambagem_lateral"]
    assert nm.resistente == pytest.approx(flt.resistente) and nm.parcela_momento == pytest.approx(nm.solicitante / flt.resistente)
    assert nm.u > flt.u


# ----------------------------------------------------------------------------- sugestão e memorial


def test_a_sugestao_ja_escolhe_uma_secao_que_nao_flamba_de_lado(cliente: TestClient) -> None:
    portico = _barra(8000.0, forma=W310)
    portico.limite_flecha = 150  # senão governa a flecha
    resposta = cliente.post("/api/v1/assemblies/frame/suggest", json={"portico": portico.model_dump(mode="json"), "peca": "P1"}).json()
    assert resposta["governa"] == "flambagem_lateral" and resposta["u"] > 1 and resposta["opcoes"]
    portico.pecas[0].forma = b.SecaoDaViga.model_validate(resposta["opcoes"][0]["forma"])
    assert all(v.u <= 1 for v in _da_peca(portico).verificacoes)


def test_o_memorial_escreve_a_conta_e_o_que_ficou_de_fora(cliente: TestClient) -> None:
    calculo = memorial.calcular(_barra(8000.0, forma=W310))
    conta = next(c for c in calculo.contas if c.nome == memorial.LATERAL)
    assert conta.na_tela and not conta.passa and calculo.veredito[0] == "Não atende"
    assert any("M_cr" in q for q in conta.equacoes) and "L_b = 8.000 mm" in conta.texto.replace("8 000", "8.000").replace("8000", "8.000")
    postas, limites = memorial.hipoteses(calculo)
    assert any("Fora do plano" in x for x in postas) and not any("lateral com torção" in x for x in limites)
    curta = _barra(1500.0, secao=_chapa(origem="manual"), cargas=[p.Forca(id="F", peca="P1", s=750, fy=-2_000)])
    calculo = memorial.calcular(curta)
    situacao, _, leitura = calculo.veredito
    assert situacao == "Atende, em parte" and "flambagem lateral de P1 (falta" in leitura
    assert any(x.startswith("Ficou sem conferir: cisalhamento de P1") for x in memorial.hipoteses(calculo)[1])


def test_o_memorial_e_a_tela_dao_o_mesmo_na_secao_desenhada(cliente: TestClient) -> None:
    esboco = secoes.esboco_do_modelo("i", {"d": 300, "bf": 120, "tw": 6, "tf": 8})
    assert secoes.salvar_no_catalogo("Soldada", esboco) == ""
    secao = es.secao_do_catalogo("Soldada").model_copy(update={"origem": "secao", "documento": "d1", "versao": 1})
    portico = _barra(6000.0, secao=secao)
    calculo = memorial.calcular(portico, {"d1": FonteDeSecao("d1", "Soldada", 1, esboco)})
    na_tela = _verificacoes(portico)
    contas = {c.nome: c for c in calculo.contas}
    assert contas["Cisalhamento"].u == pytest.approx(na_tela["cisalhamento"].u, rel=1e-6)
    assert contas[memorial.LATERAL].u == pytest.approx(na_tela["flambagem_lateral"].u, rel=1e-6)
    assert all(c.na_tela for c in calculo.contas if not c.informativa)


def test_sem_flt_a_secao_verificada_nao_pede_nada() -> None:
    sec = vf.SecaoVerificada(area=1000, inercia=1e6, w=2e4, e=E, sy=SY)
    assert vf.resistencias_laterais(sec, [lt.Trecho(1000, 1, 1, 0, None)]) == [] and vf.pior_lateral(sec, []) is None
