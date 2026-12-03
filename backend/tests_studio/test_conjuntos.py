"""Paridade ao agrupar e contrato das versões de biblioteca."""

import json
from pathlib import Path

from fastapi.testclient import TestClient

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/conjuntos.json"


def _avaliar(cliente: TestClient, estado: dict | None = None, *acoes: dict) -> dict:
    resposta = cliente.post("/api/v1/formulas/solve", json={"estado": estado or {}, "acoes": acoes})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def _grupo(grafo: dict, id_: str) -> dict:
    return next(n for n in grafo["nos"] if n["id"] == id_)


def test_agrupar_e_desagrupar_reproduzem_o_original(cliente: TestClient) -> None:
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))
    inicio = _avaliar(cliente, None, {"acao": "modelo", "nome": ref["modelo"]})
    agrupado = _avaliar(cliente, inicio["estado"], {
        "acao": "conjunto", "operacao": "agrupar", "ids": ref["ids"],
    })
    assert agrupado["motor"]["commit_nucleo"] == ref["commit"]
    assert agrupado["estado"]["grafo"] == ref["agrupado"]
    assert agrupado["resultado"]["editores_de_conjunto"]["c2"] == ref["edicao"]
    assert agrupado["resultado"]["resposta"]["texto"] == inicio["resultado"]["resposta"]["texto"]
    aberto = _avaliar(cliente, agrupado["estado"], {
        "acao": "conjunto", "operacao": "desagrupar", "no": "c2",
    })
    assert aberto["estado"]["grafo"] == ref["desagrupado"]


def test_agrupar_no_subfluxo_mantem_a_interface_externa(cliente: TestClient) -> None:
    inicio = _avaliar(cliente, None, {"acao": "modelo", "nome": "Eixo: estática e fadiga"})
    agrupado = _avaliar(cliente, inicio["estado"], {
        "acao": "conjunto", "operacao": "agrupar", "caminho": ["c1"], "ids": ["n3", "n4"],
    })
    grafo = agrupado["estado"]["grafo"]
    pai = _grupo(grafo, "c1")
    filho = _grupo(pai["grafo"], "c1")
    publica = pai["portas"]["saidas"][0]
    assert publica["no"] == filho["id"]
    assert publica["chave"] == "s1"
    assert grafo["fios"] == inicio["estado"]["grafo"]["fios"]
    assert agrupado["resultado"]["resposta"]["texto"] == "d ≥ 41,48 mm"

    desagrupado = _avaliar(cliente, agrupado["estado"], {
        "acao": "conjunto", "operacao": "desagrupar", "caminho": ["c1"], "no": "c1",
    })
    pai = _grupo(desagrupado["estado"]["grafo"], "c1")
    assert pai["portas"]["saidas"][0]["no"] == "n4"
    assert desagrupado["resultado"]["resposta"]["texto"] == "d ≥ 41,48 mm"


def test_biblioteca_guarda_e_recupera_versoes_independentes(cliente: TestClient) -> None:
    estado = _avaliar(cliente, None, {"acao": "modelo", "nome": "Eixo: estática e fadiga"})["estado"]
    grupo = _grupo(estado["grafo"], "c1")
    nome = grupo["nome"]

    def salvar(grafo: dict) -> dict:
        resposta = cliente.post("/api/v1/formulas/groups", json={"grafo": grafo, "no": "c1"})
        assert resposta.status_code == 201, resposta.text
        return resposta.json()

    assert salvar(estado["grafo"]) == {"nome": nome, "versao": 1}
    grafo = _avaliar(cliente, estado, {
        "acao": "conjunto", "operacao": "portas", "no": "c1",
        "entradas_publicas": [], "saidas_publicas": [["n4", "saida"], ["n1", "saida"]],
    })["estado"]["grafo"]
    assert salvar(grafo) == {"nome": nome, "versao": 2}
    resposta = cliente.get("/api/v1/components")
    assert resposta.status_code == 200, resposta.text
    antigos = [n for n in resposta.json()["blocos"] if n.get("conjunto", {}).get("nome") == nome]
    assert [n["versao"] for n in antigos] == [2, 1]
    assert [len(n["saidas"]) for n in antigos] == [2, 1]
    assert antigos[0]["chave"] != antigos[1]["chave"]


def test_conjunto_recusa_resultado_e_salvamento_de_bloco_comum(cliente: TestClient) -> None:
    estado = _avaliar(cliente, None, {"acao": "modelo", "nome": "Eixo: estática e fadiga"})["estado"]
    resposta = cliente.post("/api/v1/formulas/solve", json={"estado": estado, "acoes": [{
        "acao": "conjunto", "operacao": "agrupar", "ids": ["n5", "n6"],
    }]})
    assert resposta.status_code == 422
    assert "Em função de" in resposta.json()["detail"]
    resposta = cliente.post("/api/v1/formulas/groups", json={"grafo": estado["grafo"], "no": "n6"})
    assert resposta.status_code == 422
