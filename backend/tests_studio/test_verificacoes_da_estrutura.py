"""Estruturas: cisalhamento, flambagem e normal com momento de cada peça, e a sugestão de seção.

As contas são conferidas com as soluções fechadas: Euler da barra biarticulada e do balanço, o K do pórtico
que balança (equação do ábaco), o momento de segunda ordem exato do poste com força vertical e lateral,
τ = 1,5·V/A no retângulo e a parábola de Johnson na coluna curta."""

from __future__ import annotations

import math

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.calculo import estrutura as es
from app.calculo.conjuntos import sugestao
from app.calculo.conjuntos import verificacoes as vf
from app.schemas import barras as b
from app.schemas import portico as p

E = 200_000.0  # MPa, o aço pronto da linguagem
SY = 250.0


def _ret(largura: float, altura: float) -> b.SecaoDaViga:
    return b.SecaoDaViga(tipo="retangular", medidas=[largura, altura])


def _coluna(base: str, topo: str | None, forma: b.SecaoDaViga, L: float = 3000.0, P: float = 50_000.0, H: float = 0.0) -> p.Portico:
    apoios = [p.Apoio(id="S1", no="A", tipo=base)]
    if topo:
        apoios.append(p.Apoio(id="S2", no="B", tipo=topo, angulo_graus=90))
    return p.Portico(
        nos=[p.No(id="A", x=0, y=0), p.No(id="B", x=0, y=L)],
        pecas=[p.Peca(id="P1", nome="P1", no_i="A", no_j="B", forma=forma, material=b.MaterialDaViga())],
        apoios=apoios,
        cargas=[p.Forca(id="F", no="B", fx=H, fy=-P, caso="C1")],
    )


def _verificacoes(r: p.ResultadoDoPortico, peca: str = "P1", caso: int = 0) -> dict[str, p.VerificacaoDaPeca]:
    resultado = next(x for x in r.casos[caso].pecas if x.peca == peca)
    return {v.tipo: v for v in resultado.verificacoes}


def test_coluna_biarticulada_euler_no_plano_e_fora_do_plano() -> None:
    r = es.resolver(_coluna("pino", "rolete", _ret(50, 100)))
    fl = _verificacoes(r)["flambagem"]
    i_plano, i_fora, area = 50 * 100**3 / 12, 100 * 50**3 / 12, 5000.0
    # no plano: o fator do conjunto é a carga de Euler da barra biarticulada sobre a carga
    assert fl.fator_do_conjunto == pytest.approx(math.pi**2 * E * i_plano / 3000**2 / 50_000, rel=2e-3)
    # fora do plano (eixo fraco, travada nas pontas, K = 1) governa: Euler com L
    assert fl.plano == "fora_do_plano"
    assert fl.comprimento_efetivo_mm == pytest.approx(3000.0)
    assert fl.resistente == pytest.approx(math.pi**2 * E * i_fora / 3000**2, rel=1e-9)
    assert fl.u == pytest.approx(50_000 / (math.pi**2 * E * i_fora / 3000**2), rel=1e-9)
    assert fl.resistente < area * SY  # coluna longa: Euler, abaixo do escoamento


def test_balanco_tem_k_igual_a_dois_nos_dois_planos() -> None:
    r = es.resolver(_coluna("engaste", None, _ret(50, 100)))
    fl = _verificacoes(r)["flambagem"]
    i_plano, i_fora = 50 * 100**3 / 12, 100 * 50**3 / 12
    assert fl.fator_do_conjunto == pytest.approx(math.pi**2 * E * i_plano / 6000**2 / 50_000, rel=2e-3)
    assert fl.comprimento_efetivo_mm == pytest.approx(6000.0)
    assert fl.resistente == pytest.approx(math.pi**2 * E * i_fora / 6000**2, rel=1e-9)


def test_coluna_curta_cai_na_parabola_de_johnson() -> None:
    r = es.resolver(_coluna("pino", "rolete", _ret(100, 100), L=1500.0, P=1_000_000.0))
    fl = _verificacoes(r)["flambagem"]
    area, raio = 100 * 100.0, 100 / math.sqrt(12)
    esbeltez = 1500 / raio
    assert esbeltez < math.sqrt(2 * math.pi**2 * E / SY)  # abaixo da transição: Johnson
    assert fl.resistente == pytest.approx(area * (SY - (SY * esbeltez / (2 * math.pi)) ** 2 / E), rel=1e-6)


def test_portico_que_balanca_tem_o_k_do_abaco() -> None:
    """Pilares com pino na base e viga rígida no topo (G = 2): K resolve z·tg z = 3, z = π/K (K ≈ 2,634)."""
    forma = _ret(50, 100)
    portico = p.Portico(
        nos=[p.No(id="A", x=0, y=0), p.No(id="B", x=0, y=3000), p.No(id="C", x=6000, y=3000), p.No(id="D", x=6000, y=0)],
        pecas=[
            p.Peca(id="P1", no_i="A", no_j="B", forma=forma, material=b.MaterialDaViga()),
            p.Peca(id="V", no_i="B", no_j="C", forma=forma, material=b.MaterialDaViga()),
            p.Peca(id="P2", no_i="D", no_j="C", forma=forma, material=b.MaterialDaViga()),
        ],
        apoios=[p.Apoio(id="S1", no="A", tipo="pino"), p.Apoio(id="S2", no="D", tipo="pino")],
        cargas=[p.Forca(id="F1", no="B", fy=-50_000, caso="C1"), p.Forca(id="F2", no="C", fy=-50_000, caso="C1")],
    )
    z = 1.1925
    for _ in range(50):  # Newton em z·tg z = 3
        z -= (z * math.tan(z) - 3) / (math.tan(z) + z / math.cos(z) ** 2)
    k = math.pi / z
    r = es.resolver(portico)
    for pilar in ("P1", "P2"):
        fl = _verificacoes(r, pilar)["flambagem"]
        assert fl.plano == "no_plano"
        assert fl.comprimento_efetivo_mm == pytest.approx(k * 3000, rel=5e-3)
    assert "flambagem" not in _verificacoes(r, "V")  # a viga não está comprimida


def test_cada_peca_fica_com_o_modo_em_que_trabalha() -> None:
    """Duas colunas sem ligação entre si: a robusta não herda o modo da esbelta."""
    portico = p.Portico(
        nos=[p.No(id="A", x=0, y=0), p.No(id="B", x=0, y=3000), p.No(id="C", x=2000, y=0), p.No(id="D", x=2000, y=3000)],
        pecas=[
            p.Peca(id="E", no_i="A", no_j="B", forma=_ret(20, 40), material=b.MaterialDaViga()),
            p.Peca(id="R", no_i="C", no_j="D", forma=_ret(100, 100), material=b.MaterialDaViga()),
        ],
        apoios=[
            p.Apoio(id="S1", no="A", tipo="pino"), p.Apoio(id="S2", no="B", tipo="rolete", angulo_graus=90),
            p.Apoio(id="S3", no="C", tipo="pino"), p.Apoio(id="S4", no="D", tipo="rolete", angulo_graus=90),
        ],
        cargas=[p.Forca(id="F1", no="B", fy=-5_000, caso="C1"), p.Forca(id="F2", no="D", fy=-200_000, caso="C1")],
    )
    r = es.resolver(portico)
    esbelta = math.pi**2 * E * (20 * 40**3 / 12) / 3000**2 / 5_000
    robusta = math.pi**2 * E * (100 * 100**3 / 12) / 3000**2 / 200_000
    assert _verificacoes(r, "E")["flambagem"].fator_do_conjunto == pytest.approx(esbelta, rel=2e-3)
    assert _verificacoes(r, "R")["flambagem"].fator_do_conjunto == pytest.approx(robusta, rel=2e-3)


def test_normal_com_momento_usa_o_momento_exato_de_segunda_ordem() -> None:
    """Poste com P e H no topo: M_base = H·tg(αL)/α, α = √(P/EI)."""
    r = es.resolver(_coluna("engaste", None, _ret(50, 100), P=50_000.0, H=1_000.0))
    v = _verificacoes(r)
    nm, fl = v["normal_e_momento"], v["flambagem"]
    ei = E * 50 * 100**3 / 12
    alfa = math.sqrt(50_000 / ei)
    exato = 1_000 * math.tan(alfa * 3000) / alfa
    assert nm.solicitante == pytest.approx(exato, rel=1e-4)
    assert nm.amplificacao == pytest.approx(math.tan(alfa * 3000) / (alfa * 3000), rel=1e-4)
    assert nm.s == pytest.approx(0.0)
    w = 50 * 100**2 / 6
    assert nm.parcela_normal == pytest.approx(fl.u)
    assert nm.parcela_momento == pytest.approx(exato / (w * SY), rel=1e-4)
    assert nm.u == pytest.approx(fl.u + exato / (w * SY), rel=1e-4)


def test_segunda_ordem_das_combinacoes_usa_as_cargas_somadas() -> None:
    portico = _coluna("engaste", None, _ret(50, 100), P=0.0, H=0.0)
    portico.cargas = [
        p.Forca(id="P", no="B", fy=-20_000, caso="G"), p.Forca(id="H", no="B", fx=1_000, caso="W"),
    ]
    portico.casos = ["G", "W"]
    portico.combinacoes = [b.CombinacaoDaViga(nome="K1", fatores={"G": 1.5, "W": 1.4})]
    r = es.resolver(portico)
    combinada = next(x for x in r.combinacoes[0].pecas if x.peca == "P1")
    nm = next(v for v in combinada.verificacoes if v.tipo == "normal_e_momento")
    alfa = math.sqrt(30_000 / (E * 50 * 100**3 / 12))
    assert nm.solicitante == pytest.approx(1_400 * math.tan(alfa * 3000) / alfa, rel=1e-4)
    # o caso só com a força lateral não comprime: sem flambagem nem normal com momento
    so_vento = next(x for x in r.casos[1].pecas if x.peca == "P1")
    assert {v.tipo for v in so_vento.verificacoes} == {"cisalhamento"}


def test_cisalhamento_no_retangulo_e_no_perfil() -> None:
    r = es.resolver(_coluna("engaste", None, _ret(50, 100), P=0.0, H=10_000.0))
    cis = _verificacoes(r)["cisalhamento"]
    assert cis.solicitante == pytest.approx(1.5 * 10_000 / 5000, rel=1e-6)
    assert cis.resistente == pytest.approx(SY / math.sqrt(3))
    # perfil de catálogo, sem Q tabelado: V/Av, como o núcleo
    w = b.SecaoDaViga(tipo="perfil", perfil="W 150 x 13,0")
    secao, _ = es.do_nucleo(w, b.MaterialDaViga())
    r = es.resolver(_coluna("engaste", None, w, P=0.0, H=10_000.0))
    assert _verificacoes(r)["cisalhamento"].solicitante == pytest.approx(10_000 * vf.do_nucleo(secao, es.do_nucleo(w, None)[1]).tau_por_v, rel=1e-6)


def test_alem_da_flambagem_nao_ha_segunda_ordem() -> None:
    """Com a compressão acima da carga crítica (fator < 1) não há equilíbrio de segunda ordem: fica a
    flambagem, que já reprova a peça."""
    r = es.resolver(_coluna("engaste", None, _ret(30, 60), P=30_000.0, H=2_000.0))
    v = _verificacoes(r)
    assert v["flambagem"].fator_do_conjunto is not None and v["flambagem"].fator_do_conjunto < 1
    assert v["flambagem"].u > 1 and "normal_e_momento" not in v


def test_sem_compressao_so_o_cisalhamento_e_sem_sy_nada() -> None:
    r = es.resolver(_coluna("pino", "rolete", _ret(50, 100), P=-10_000.0))  # tração
    assert set(_verificacoes(r)) <= {"cisalhamento"}
    portico = _coluna("pino", "rolete", _ret(50, 100))
    portico.pecas[0].material = b.MaterialDaViga(tipo="proprio", E_GPa=200, G_GPa=80)
    r = es.resolver(portico)
    assert _verificacoes(r) == {}


def test_base_livre_respeita_os_apoios() -> None:
    linhas = [
        ("a", np.array([1.0, 0, 0, 0, 0]), "x"),
        ("b", np.array([0, -math.sin(0.5), math.cos(0.5), 0, 0]), "n"),
        ("b", np.array([0, 0, 0, 0, 1.0]), "r"),
    ]
    z = vf._base_livre(linhas, 5).toarray()
    c = np.array([v for _, v, _ in linhas])
    assert np.allclose(c @ z, 0)
    assert np.linalg.matrix_rank(z) == 5 - 3


# ----------------------------------------------------------------------------- sugestão


def test_sugestao_da_forma_por_medidas_passa_quando_aplicada() -> None:
    portico = _coluna("engaste", None, _ret(30, 60), P=30_000.0, H=2_000.0)
    s = sugestao.sugerir(p.PedidoDeSugestao(portico=portico, peca="P1"))
    assert s.u is not None and s.u > 1
    assert s.opcoes, s.aviso
    massas = [o.massa_kg_m for o in s.opcoes]
    assert massas == sorted(massas)
    primeira = s.opcoes[0]
    assert primeira.forma.tipo == "retangular" and primeira.u <= 1
    # aplicada, a peça passa mesmo (o U é o da tela: tensão, flecha e as verificações novas)
    portico.pecas[0].forma = primeira.forma
    aplicada = sugestao.sugerir(p.PedidoDeSugestao(portico=portico, peca="P1"))
    assert aplicada.u == pytest.approx(primeira.u, rel=1e-9)


def test_sugestao_do_catalogo_fica_na_familia() -> None:
    forma = b.SecaoDaViga(tipo="perfil", perfil="W 150 x 13,0")
    s = sugestao.sugerir(p.PedidoDeSugestao(portico=_coluna("engaste", None, forma, P=150_000.0, H=3_000.0), peca="P1"))
    assert s.u is not None and s.u > 1
    assert s.origem.startswith("perfis W")
    assert s.opcoes and all(o.forma.perfil.startswith("W ") and o.u <= 1 for o in s.opcoes)


def test_sugestao_explica_quando_nao_ha_o_que_sugerir() -> None:
    texto = b.SecaoDaViga(tipo="texto", linha="secao retangular 30 60")
    s = sugestao.sugerir(p.PedidoDeSugestao(portico=_coluna("engaste", None, texto, P=30_000.0, H=2_000.0), peca="P1"))
    assert not s.opcoes and "escrita à mão" in s.aviso
    s = sugestao.sugerir(p.PedidoDeSugestao(portico=_coluna("engaste", None, _ret(30, 60)), peca="X"))
    assert "não está no desenho" in s.aviso


def test_dimensiona_dois_grupos_com_peso_proprio_e_redistribuicao(cliente: TestClient) -> None:
    leve, pesado = "W 150 x 13,0", "W 200 x 46,1 (H)"
    forma = b.SecaoDaViga(tipo="perfil", perfil=pesado)
    portico = p.Portico(
        nos=[p.No(id="A", x=0, y=0), p.No(id="B", x=0, y=3000),
             p.No(id="C", x=6000, y=3000), p.No(id="D", x=6000, y=0)],
        pecas=[p.Peca(id=id_, no_i=i, no_j=j, forma=forma) for id_, i, j in
               [("P1", "A", "B"), ("V", "B", "C"), ("P2", "D", "C")]],
        apoios=[p.Apoio(id="S1", no="A", tipo="engaste"), p.Apoio(id="S2", no="D", tipo="engaste")],
        cargas=[p.Forca(id="F", no="B", fx=2000, fy=-5000)], peso_proprio=True,
    )
    grupos = [p.GrupoDePerfis(nome="Pilares", pecas=["P1", "P2"], perfis=[leve, pesado]),
              p.GrupoDePerfis(nome="Viga", pecas=["V"], perfis=[leve, pesado])]
    pedido = p.PedidoDeDimensionamento(portico=portico, grupos=grupos)
    resposta = cliente.post("/api/v1/assemblies/frame/size-groups", json=pedido.model_dump(mode="json"))
    assert resposta.is_success, resposta.text
    calculo = p.DimensionamentoDePerfis.model_validate(resposta.json())
    assert calculo.total_testadas == 4 and calculo.sem_solucao == 0
    melhores = [x for x in calculo.alternativas if x.atende]
    assert melhores and melhores[0].massa_kg < calculo.atual.massa_kg
    assert melhores[0].massa_kg == min(x.massa_kg for x in melhores)
    troca = next(x for x in calculo.alternativas if x.perfis == {"P1": pesado, "P2": pesado, "V": leve})
    assert troca.massa_kg < calculo.atual.massa_kg
    assert troca.deslocamento_horizontal_mm != pytest.approx(calculo.atual.deslocamento_horizontal_mm)
    antes = es.resolver(portico).casos[0]
    portico.pecas[1].forma = b.SecaoDaViga(tipo="perfil", perfil=leve)
    resolvido = es.resolver(portico).casos[0]
    assert resolvido.pecas[0].M_max != pytest.approx(antes.pecas[0].M_max)
    assert sum(apoio.ry for apoio in resolvido.reacoes) == pytest.approx(5000 + troca.massa_kg * es.GRAVIDADE)
    assert troca.deslocamento_horizontal_mm == pytest.approx(max(abs(v[0]) for v in resolvido.deslocamentos.values()))
    grupos[1].pecas.append("P1")
    assert cliente.post("/api/v1/assemblies/frame/size-groups", json=pedido.model_dump(mode="json")).status_code == 422


def test_api_devolve_as_verificacoes_e_a_sugestao(cliente: TestClient) -> None:
    portico = _coluna("engaste", None, _ret(30, 60), P=10_000.0, H=2_000.0)
    r = cliente.post("/api/v1/assemblies/frame/solve", json=portico.model_dump(mode="json"))
    assert r.status_code == 200
    tipos = {v["tipo"] for v in r.json()["casos"][0]["pecas"][0]["verificacoes"]}
    assert tipos == {"cisalhamento", "flambagem", "normal_e_momento"}
    r = cliente.post("/api/v1/assemblies/frame/suggest", json={"portico": portico.model_dump(mode="json"), "peca": "P1"})
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["opcoes"] and corpo["opcoes"][0]["u"] <= 1 and corpo["governa"] in ("tensao", "flecha", "normal_e_momento")
