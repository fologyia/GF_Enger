"""Compara a configuração e os resultados com o editor de casos do original."""

import json
from pathlib import Path

from fastapi.testclient import TestClient

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/casos_de_carga.json").read_text(
        encoding="utf-8"
    )
)
ROTA = "/api/v1/formulas/solve"


def test_casos_de_carga_reproduzem_o_original(cliente: TestClient):
    inicial = cliente.post(ROTA, json={"acoes": [{"acao": "modelo", "nome": REFERENCIA["modelo"]}]})
    assert inicial.status_code == 200, inicial.text
    atual = inicial.json()
    for etapa in REFERENCIA["etapas"]:
        resposta = cliente.post(
            ROTA,
            json={
                "estado": atual["estado"],
                "acoes": [{"acao": "casos", "casos": etapa["pedido"]}],
            },
        )
        assert resposta.status_code == 200, resposta.text
        atual = resposta.json()
        assert atual["motor"]["commit_nucleo"] == REFERENCIA["commit"]
        assert atual["estado"]["casos"] == etapa["casos"]
        resultado = atual["resultado"]
        editor = resultado["editor_de_casos"]
        assert resultado["resposta"]["texto"] == etapa["resposta"]
        assert editor["resumo"] == etapa["resumo"]
        if editor["ligado"]:
            rotulos = {
                i["chave"]: f"{i['texto']} ({i['unidade']})" if i["unidade"] else i["texto"]
                for i in editor["opcoes"]
            }
            linhas = [
                {
                    "Caso": item["nome"],
                    **{rotulos[k]: item["valores"].get(k) for k in editor["letras"]},
                }
                for item in editor["lista"]
            ]
            assert linhas == etapa["tabela"]

    arquivo = cliente.post("/api/v1/formulas/export", json={"estado": atual["estado"]})
    assert arquivo.status_code == 200
    importado = cliente.post(
        "/api/v1/formulas/import",
        files={"arquivo": ("montagem.json", arquivo.content, "application/json")},
    )
    assert importado.status_code == 200, importado.text
    assert importado.json()["estado"]["casos"] == atual["estado"]["casos"]
    assert importado.json()["resultado"]["editor_de_casos"]["resumo"] == editor["resumo"]


def test_recusa_letra_pedida_e_lista_acima_do_limite(cliente: TestClient):
    modelo = {"acao": "modelo", "nome": REFERENCIA["modelo"]}
    for alteracao in ({"letras": ["d"]}, {"lista": [{"nome": str(i)} for i in range(13)]}):
        resposta = cliente.post(
            ROTA, json={"acoes": [modelo, {"acao": "casos", "casos": alteracao}]}
        )
        assert resposta.status_code == 422
