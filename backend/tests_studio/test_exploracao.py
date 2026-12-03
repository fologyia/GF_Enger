"""Paridade da aba Explorar com as tabelas e gráficos do programa original."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REFERENCIAS = Path(__file__).resolve().parents[2] / "fixtures/referencias"
ROTA = "/api/v1/formulas/explore"


def _ler(caminho: str) -> dict:
    return json.loads((REFERENCIAS / caminho).read_text(encoding="utf-8"))


def _montagem(cliente: TestClient, modelo: str) -> dict:
    resposta = cliente.post(
        "/api/v1/formulas/solve", json={"acoes": [{"acao": "modelo", "nome": modelo}]}
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def _variacao(fracao: float | None) -> str:
    if fracao is None:
        return "—"
    numero = fracao * 100
    if abs(numero) < 0.05:
        return "0 %"
    return f"{'+' if numero > 0 else '−'}{abs(numero):.1f} %".replace(".", ",")


@pytest.mark.parametrize(
    "arquivo", ["formula_propria", "eixo_estatica_e_fadiga", "eixo_com_trechos"]
)
def test_sensibilidade_igual_a_tabela_do_original(cliente: TestClient, arquivo: str):
    ref = _ler(f"montador/{arquivo}.json")
    tabela = next(t for t in ref["pagina"]["tabelas"] if t and "d com +10 %" in t[0])
    montagem = _montagem(cliente, ref["modelo"])
    assert montagem["motor"]["commit_nucleo"] == ref["origem"]["commit"]
    resposta = cliente.post(ROTA, json={"estado": montagem["estado"]})
    assert resposta.status_code == 200, resposta.text
    saida = resposta.json()
    linhas = [
        {
            "Letra": f"{p['letra']}: {p['nome']}",
            "Valor": p["valor"],
            "d com +10 %": _variacao(p["sobe"]),
            "d com −10 %": _variacao(p["desce"]),
            **(
                {"Passa a mandar": p["manda_depois"] or ""} if "Passa a mandar" in tabela[0] else {}
            ),
        }
        for p in saida["pesos"]
    ]
    assert linhas == tabela
    if arquivo == "eixo_com_trechos":
        assert saida["curvas_limitadas"]
        assert len(saida["uso"]["series"]) <= 8


def test_curvas_e_varredura_iguais_aos_graficos_do_original(cliente: TestClient):
    ref = _ler("curvas_de_exploracao.json")
    montagem = _montagem(cliente, ref["modelo"])
    assert montagem["motor"]["commit_nucleo"] == ref["commit"]
    estado = montagem["estado"]
    resposta = cliente.post(ROTA, json={"estado": estado})
    assert resposta.status_code == 200, resposta.text
    uso = resposta.json()["uso"]
    assert uso["x"] == "d (mm)"
    (serie,) = uso["series"]
    assert {linha["Condição"] for linha in ref["uso"]} == {serie["nome"]}
    assert [x for x, _ in serie["pontos"]] == pytest.approx([l[uso["x"]] for l in ref["uso"]])
    assert [y for _, y in serie["pontos"]] == pytest.approx([l["Uso"] for l in ref["uso"]])

    resposta = cliente.post(ROTA, json={"estado": estado, "letra": ref["letra"]})
    assert resposta.status_code == 200, resposta.text
    varre = resposta.json()["varredura"]
    assert varre["x"] == "M_x (kN·m)"
    assert varre["y"] == "d (mm)"
    (serie,) = varre["series"]
    assert [x for x, _ in serie["pontos"]] == pytest.approx(
        [l[varre["x"]] for l in ref["varredura"]]
    )
    assert [y for _, y in serie["pontos"]] == pytest.approx(
        [l[varre["y"]] for l in ref["varredura"]]
    )

    invalida = cliente.post(ROTA, json={"estado": estado, "letra": "d"})
    assert invalida.status_code == 422


def test_explorar_inclui_os_casos_de_carga_da_montagem_atual(cliente: TestClient):
    ref = _ler("casos_de_carga.json")
    montagem = _montagem(cliente, ref["modelo"])
    sem_casos = cliente.post(ROTA, json={"estado": montagem["estado"]}).json()
    alterado = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": montagem["estado"],
            "acoes": [{"acao": "casos", "casos": etapa["pedido"]} for etapa in ref["etapas"][:2]],
        },
    )
    assert alterado.status_code == 200, alterado.text
    com_casos = cliente.post(ROTA, json={"estado": alterado.json()["estado"]}).json()
    assert len(sem_casos["uso"]["series"]) == 1
    assert len(com_casos["uso"]["series"]) == 3
    assert any(s["nome"].startswith("Partida: ") for s in com_casos["uso"]["series"])
