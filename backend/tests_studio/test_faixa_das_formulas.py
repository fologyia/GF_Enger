"""Do resultado desejado para as incógnitas da folha de fórmulas."""

import math
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests_studio.test_formulas_de_artigos import Folha

ROTA = "/api/v1/formulas/articles/range"
BARRA = ("F_x = F*sen(2*θ)", "σ = F_x/A")


def pedir(cliente: TestClient, f: Folha, no: str, minimo: Any, maximo: Any, *nomes: Any,
           par: Any = None, espera: int = 200) -> Any:
    def v(x: Any) -> Any:
        return None if x is None else {"valor": x[0], "unidade": x[1]}

    r = cliente.post(ROTA, json={
        "estado": f.estado, "no": no, "minimo": v(minimo), "maximo": v(maximo), "par": par,
        "incognitas": [
            {"nome": n} if isinstance(n, str) else {"nome": n[0], "de": v(n[1]), "ate": v(n[2])}
            for n in nomes
        ],
    })
    assert r.status_code == espera, r.text
    return r.json() if espera == 200 else r.json()["detail"]


def trechos(incognita: dict[str, Any]) -> list[tuple[float, float]]:
    return [(x["de"], x["ate"]) for x in incognita["trechos"]]


@pytest.fixture
def barra(cliente: TestClient) -> Folha:
    return Folha(cliente, *BARRA).valores(F=(100, "kN"), A=(1000, "mm²"), θ=(30, "°"))


def test_valor_exato_acha_os_dois_angulos(cliente: TestClient, barra: Folha):
    r = pedir(cliente, barra, "n2", (50, "MPa"), (50, "MPa"), "θ", "F", "A")
    theta, forca, area = r["incognitas"]
    assert theta["agora"] == pytest.approx(30)
    assert [x[0] for x in trechos(theta)] == pytest.approx([15, 75])
    assert trechos(forca)[0] == pytest.approx((50 / math.sin(math.pi / 3),) * 2)
    assert trechos(area)[0][0] == pytest.approx(1000 * 100 * math.sin(math.pi / 3) / 50)
    assert r["niveis"] == []


def test_o_maximo_exato_do_seno_tambem_e_solucao(cliente: TestClient, barra: Folha):
    r = pedir(cliente, barra, "n2", (100, "MPa"), (100, "MPa"), "θ")["incognitas"][0]
    assert trechos(r)[0][0] == pytest.approx(45, abs=1e-2) and len(r["trechos"]) == 1


def test_faixa_da_os_trechos_e_os_niveis(cliente: TestClient, barra: Folha):
    r = pedir(cliente, barra, "n2", (50, "MPa"), (0.08, "GPa"), "θ", "F")
    a = math.degrees(math.asin(0.8)) / 2
    assert [x for t in trechos(r["incognitas"][0]) for x in t] == pytest.approx([15, a, 90 - a, 75])
    assert [n["resultado"] for n in r["niveis"]][::8] == pytest.approx([50, 80])
    assert r["niveis"][0]["valores"][0] == pytest.approx([15, 75])
    assert len(r["niveis"][4]["valores"][1]) == 1


def test_so_maximo_fica_aberto_embaixo(cliente: TestClient, barra: Folha):
    t = pedir(cliente, barra, "n2", None, (50, "MPa"), "F")["incognitas"][0]["trechos"][0]
    assert t["aberto_de"] and not t["aberto_ate"]
    assert t["ate"] == pytest.approx(50 / math.sin(math.pi / 3))


def test_sem_solucao_diz_ate_onde_o_resultado_vai(cliente: TestClient, barra: Folha):
    r = pedir(cliente, barra, "n2", (150, "MPa"), (200, "MPa"), "θ")["incognitas"][0]
    assert r["trechos"] == [] and r["alcance"] == pytest.approx([0, 100], abs=1e-9)


def test_incognita_em_branco_e_outras_faltando(cliente: TestClient):
    f = Folha(cliente, *BARRA).valores(F=(100, "kN"), A=(1000, "mm²"))
    r = pedir(cliente, f, "n2", (50, "MPa"), (50, "MPa"), "θ", "F")["incognitas"]
    assert [x[0] for x in trechos(r[0])] == pytest.approx([15, 75]) and r[0]["agora"] is None
    assert r[1]["faltam"] == ["θ"]


def test_par_diz_a_forca_para_cada_angulo(cliente: TestClient):
    f = Folha(cliente, *BARRA).valores(A=(1000, "mm²"))
    r = pedir(cliente, f, "n2", (50, "MPa"), (80, "MPa"), ("θ", (20, "°"), (60, "°")), "F", par=["θ", "F"])
    colunas = r["par"]["colunas"]
    assert (colunas[0]["x"], colunas[-1]["x"]) == pytest.approx((20, 60))
    for c in colunas:
        s = math.sin(math.radians(2 * c["x"]))
        assert trechos(c)[0] == pytest.approx((50 / s, 80 / s))
    sem = pedir(cliente, f, "n2", (50, "MPa"), (80, "MPa"), "θ", "F", par=["F", "θ"])
    assert "Diga de quanto a quanto testar F" in sem["par"]["aviso"]


def test_verificacao_usa_o_uso_em_porcento(cliente: TestClient):
    f = Folha(cliente, "σ = F/A", "σ <= f_y").valores(F=(100, "kN"), A=(1000, "mm²"), f_y=(250, "MPa"))
    r = pedir(cliente, f, "n2", (80, "%"), (100, "%"), "F")
    assert r["unidade"] == "%" and trechos(r["incognitas"][0])[0] == pytest.approx((200, 250))


def test_salto_da_faixa_nao_vira_solucao(cliente: TestClient):
    f = Folha(cliente, "k = se(λ <= 1; 2; 5)", "y = k*λ").valores(λ=(0.5, ""))
    # y vai de 0 a 2, salta para 5 e sobe: nada dá 3.
    assert pedir(cliente, f, "n2", (3, ""), (3, ""), "λ")["incognitas"][0]["trechos"] == []
    # Onde a conta é constante, a solução é um trecho.
    t = pedir(cliente, f, "n1", (2, ""), (2, ""), "λ")["incognitas"][0]["trechos"]
    assert len(t) == 1 and t[0]["aberto_de"] and t[0]["ate"] == pytest.approx(1)


def test_letra_que_nao_influi_e_pedidos_errados(cliente: TestClient, barra: Folha):
    assert not pedir(cliente, barra, "n1", (50, "kN"), (50, "kN"), "A")["incognitas"][0]["muda"]
    assert "Diga o resultado" in pedir(cliente, barra, "n2", None, None, "F", espera=422)
    assert "antes do maior" in pedir(cliente, barra, "n2", (9, "MPa"), (1, "MPa"), "F", espera=422)
    assert "não é uma entrada" in pedir(cliente, barra, "n2", None, (1, "MPa"), "σ", espera=422)


def test_resultado_que_so_se_aproxima_nao_e_solucao(cliente: TestClient, barra: Folha):
    r = pedir(cliente, barra, "n2", (0, "MPa"), (0, "MPa"), "A", "θ")["incognitas"]
    assert r[0]["trechos"] == []
    assert [x[0] for x in trechos(r[1])] == pytest.approx([0, 90])


def test_comparar_maximo_e_empirica(cliente: TestClient):
    f = Folha(cliente, "τ_1 = F/A", "τ_2 = max(4*F/(3*A); 20)").valores(F=(9, "kN"), A=(300, "mm²"))
    f.faz(operacao="comparar", ids=["n1", "n2"])
    no = next(n["id"] for n in f.estado["grafo"]["nos"] if n["id"] not in ("n1", "n2"))
    f.faz(operacao="comparar", no=no, criterio="Maior valor")
    r = pedir(cliente, f, no, (30, "MPa"), (60, "MPa"), "F")["incognitas"][0]
    assert trechos(r)[0] == pytest.approx((6.75, 13.5))
    e = Folha(cliente, {"texto": "F_a = 0,6*d^1,5", "fixa": True}).valores(d=(20, "mm"))
    r = pedir(cliente, e, "n1", (0.6 * 30**1.5, "N"), (0.6 * 30**1.5, "N"), "d")["incognitas"][0]
    assert trechos(r)[0][0] == pytest.approx(30)
