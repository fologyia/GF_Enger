"""Compara as tabelas e a conta com o editor Streamlit original."""

import base64
import json
from copy import deepcopy
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/editor_eixo.json").read_text(
        encoding="utf-8"
    )
)
ROTA = "/api/v1/formulas/solve"


def _normalizar_grafo(grafo: dict) -> dict:
    for no in grafo["nos"]:
        for campo in ("trechos", "elementos"):
            if campo in no.get("opcoes", {}):
                no["opcoes"][campo] = json.loads(no["opcoes"][campo])
    return grafo


@pytest.mark.parametrize("caso", REFERENCIA["casos"], ids=lambda c: c["nome"])
def test_editor_de_eixo_reproduz_as_tabelas_e_o_calculo_originais(cliente: TestClient, caso: dict):
    acoes = [{"acao": "modelo", "nome": "Eixo com trechos"}]
    if caso["unidades"]:
        acoes.append({"acao": "unidades", "escolhas": caso["unidades"]})
    inicial = cliente.post(ROTA, json={"acoes": acoes})
    assert inicial.status_code == 200, inicial.text
    if caso["pedido"]:
        resposta = cliente.post(
            ROTA,
            json={
                "estado": inicial.json()["estado"],
                "acoes": [{"acao": "eixo", "no": "n1", **caso["pedido"]}],
            },
        )
        assert resposta.status_code == 200, resposta.text
    else:
        resposta = inicial
    dados = resposta.json()
    resultado = dados["resultado"]
    eixo = resultado["editores_de_eixo"]["n1"]
    assert dados["motor"]["commit_nucleo"] == REFERENCIA["commit"]
    assert _normalizar_grafo(dados["estado"]["grafo"]) == _normalizar_grafo(deepcopy(caso["grafo"]))
    assert eixo["trechos"] == caso["tabelas"]["trechos"]
    assert eixo["elementos"] == caso["tabelas"]["elementos"]
    assert eixo["problemas"] == caso["problemas"]
    assert bool(eixo["figura"]) == caso["figura"]
    if eixo["figura"]:
        assert base64.b64decode(eixo["figura"]["png"]).startswith(b"\x89PNG\r\n\x1a\n")
    colunas = (
        "secao",
        "trecho",
        "x",
        "entalhe",
        "kt",
        "diametro",
        "momento",
        "torque",
        "fadiga",
        "escoamento",
    )
    assert eixo["secoes"] == [dict(zip(colunas, s.values(), strict=True)) for s in caso["secoes"]]
    assert ((resultado["resposta"] or {}).get("texto") or None) == caso["resposta"]
