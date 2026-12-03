"""Paridade do editor de fórmulas com os callbacks do inspetor original."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/editor_formula.json").read_text(
        encoding="utf-8"
    )
)
ROTA = "/api/v1/formulas/solve"


@pytest.mark.parametrize("caso", REFERENCIA["casos"], ids=lambda c: c["texto"])
def test_edicoes_reproduzem_o_inspetor_original(cliente: TestClient, caso: dict):
    acoes = [
        {"acao": "modelo", "nome": "Fórmula própria"},
        {"acao": "formula", "no": "n2", "texto": caso["texto"]},
    ]
    for campo in ("dimensoes", "saida"):
        if campo in caso:
            acoes.append({"acao": "formula", "no": "n2", campo: caso[campo]})

    resposta = cliente.post(ROTA, json={"acoes": acoes})
    assert resposta.status_code == 200, resposta.text
    dados = resposta.json()
    assert dados["motor"]["commit_nucleo"] == REFERENCIA["commit"]
    assert dados["estado"]["grafo"] == caso["grafo"]
    assert dados["estado"]["modelo_atual"] is None
    resultado = dados["resultado"]
    editor = resultado["editores_de_formula"]["n2"]
    assert editor.get("erro") == caso["erro"]
    assert editor.get("problemas", []) == caso["problemas"]
    campos = {f"mf_letra_n2_{letra['nome']}": letra["dimensao"] for letra in editor.get("letras", [])}
    if "saida" in editor:
        campos["mf_saida_n2"] = editor["saida"]["dimensao"]
    assert campos == caso["campos"]
    assert ((resultado["resposta"] or {}).get("texto") or None) == caso["resposta"]

    # O estado devolvido é o que será guardado e reaberto pelo Studio.
    reaberto = cliente.post(ROTA, json={"estado": dados["estado"]}).json()
    assert reaberto["resultado"]["assinatura"] == resultado["assinatura"]
    assert reaberto["resultado"]["editores_de_formula"]["n2"] == editor


def test_acao_recusa_edicao_em_outro_tipo_de_bloco(cliente: TestClient):
    resposta = cliente.post(
        ROTA,
        json={
            "acoes": [
                {"acao": "modelo", "nome": "Fórmula própria"},
                {"acao": "formula", "no": "n1", "texto": "2+2"},
            ]
        },
    )
    assert resposta.status_code == 422
    assert resposta.json()["detail"] == "Selecione um bloco de fórmula própria para editar."
