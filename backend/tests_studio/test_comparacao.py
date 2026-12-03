"""Compara a tabela A/B do Studio com as linhas capturadas do original."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REF = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/comparacao_ab.json").read_text(
        encoding="utf-8"
    )
)
ROTA = "/api/v1/formulas/compare"


@pytest.mark.parametrize("cenario", REF["cenarios"], ids=lambda c: c["nome"])
def test_comparacao_ab_reproduz_as_linhas_do_original(cliente: TestClient, cenario: dict):
    motor = cliente.get("/api/v1/system/engine").json()
    assert motor["commit_nucleo"] == REF["commit"]
    resposta = cliente.post(ROTA, json={k: cenario[k] for k in ("a", "b", "unidades")})
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["linhas"] == [
        {"rotulo": l[""], "a": l["A"], "b": l["Agora"], "diferenca": l["Diferença"]}
        for l in cenario["linhas"]
    ]


def test_compara_com_montagem_ainda_sem_resposta(cliente: TestClient):
    cenario = REF["cenarios"][0]
    resposta = cliente.post(
        ROTA,
        json={
            "a": cenario["a"],
            "b": {"grafo": {"nos": [], "fios": []}, "valores": {}},
            "unidades": cenario["unidades"],
        },
    )
    assert resposta.status_code == 200, resposta.text
    linhas = resposta.json()["linhas"]
    assert linhas[0]["b"] == "sem resposta"
    assert linhas[-1]["rotulo"] == "Blocos só em A"
