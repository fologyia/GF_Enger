"""As buscas do Studio passam pelo processo isolado e reproduzem o legado."""

import json
import os
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REF = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/buscas.json").read_text(
        encoding="utf-8"
    )
)
ROTA = "/api/v1/formulas/search"


def _modelo(cliente: TestClient, nome: str) -> dict:
    resposta = cliente.post(
        "/api/v1/formulas/solve", json={"acoes": [{"acao": "modelo", "nome": nome}]}
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["motor"]["commit_nucleo"] == REF["commit"]
    return resposta.json()["estado"]


def _iniciar(cliente: TestClient, pedido: dict) -> str:
    resposta = cliente.post(ROTA, json=pedido)
    assert resposta.status_code == 202, resposta.text
    dados = resposta.json()
    assert dados["situacao"] == "executando"
    assert dados["fase"] == "Preparando a montagem"
    return dados["id"]


def _esperar(cliente: TestClient, id_: str) -> dict:
    limite = time.monotonic() + 30
    while time.monotonic() < limite:
        resposta = cliente.get(f"{ROTA}/{id_}")
        assert resposta.status_code == 200, resposta.text
        dados = resposta.json()
        if dados["situacao"] not in ("executando", "cancelando"):
            return dados
        time.sleep(0.05)
    pytest.fail("O processo não terminou no tempo do teste.")


@pytest.mark.parametrize("referencia", REF["faixas"], ids=lambda r: r["modelo"])
def test_busca_em_faixas_reproduz_grade_e_convergencia_do_original(cliente: TestClient, referencia):
    estado = _modelo(cliente, referencia["modelo"])
    chaves = [f["chave"] for f in referencia["faixas"]]
    opcoes = cliente.post(f"{ROTA}/options", json={"estado": estado, "letras": chaves})
    assert opcoes.status_code == 200, opcoes.text
    dados = opcoes.json()
    assert referencia["objetivo"] in dados["objetivos"]
    id_ = _iniciar(
        cliente,
        {"tipo": "faixas", "estado": estado, **{k: referencia[k] for k in ("faixas", "objetivo")}},
    )
    job = _esperar(cliente, id_)
    assert job["situacao"] == "concluida", job
    busca = job["resultado"]
    assert busca["testadas"] == referencia["testadas"]
    assert busca["aprovadas"] == referencia["aprovadas"]
    rotulos = {
        item["chave"]: f"{item['texto']} ({item['unidade']})" if item["unidade"] else item["texto"]
        for item in dados["letras"]
    }
    final = referencia["convergido"]
    assert busca["convergido"]["valores"] == pytest.approx(
        {rotulos[k]: v for k, v in final["valores"]}
    )
    assert busca["convergido"]["uso"] == pytest.approx(final["uso"])
    assert busca["convergido"]["manda"] == final["manda"]
    assert len(busca["mapa"]["pontos"][0]) == len(chaves) + 1
    assert [
        {
            **{k: round(v, 4) for k, v in l["valores"].items()},
            "Uso (%)": round(l["uso"] * 100, 1),
            "Manda": l["manda"],
            **({"Área (mm²)": round(l["area"], 1)} if l["area"] is not None else {}),
        }
        for l in busca["grade"]
    ] == referencia["grade"]


def test_catalogo_reproduz_pecas_e_adota_medidas_com_origem(cliente: TestClient):
    ref = REF["catalogo"]
    estado = _modelo(cliente, ref["modelo"])
    opcoes = cliente.post(f"{ROTA}/options", json={"estado": estado}).json()
    assert any(f["no"] == ref["no"] and f["familias"] == ref["familias"] for f in opcoes["fontes"])
    id_ = _iniciar(
        cliente,
        {"tipo": "catalogo", "estado": estado, "no": ref["no"], "familias": ref["familias"]},
    )
    job = _esperar(cliente, id_)
    assert job["situacao"] == "concluida", job
    catalogo = job["resultado"]
    assert (catalogo["testadas"], catalogo["aprovadas"]) == (ref["testadas"], ref["aprovadas"])
    assert [
        {
            "Peça": l["nome"],
            "Massa (kg/m)": l["massa"],
            "Uso (%)": round(l["uso"] * 100, 1),
            "Manda": l["manda"],
            "Situação": "Passa" if l["passa"] else "Não passa",
        }
        for l in catalogo["linhas"]
    ] == ref["grade"]
    adotada = ref["adotada"]
    assert catalogo["melhor"]["nome"] == adotada["nome"]
    resposta = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": estado,
            "acoes": [{"acao": "catalogo", "no": ref["no"], "nome": adotada["nome"]}],
        },
    )
    assert resposta.status_code == 200, resposta.text
    novo = resposta.json()["estado"]
    assert novo["adotado"] == adotada["adotado"]
    for chave, origem in adotada["origens"].items():
        assert novo["origens"][chave] == origem
        assert novo["valores"][chave] == adotada["medidas"][chave]


def test_cancelar_encerra_o_processo_e_nao_publica_resultado(cliente: TestClient):
    ref = REF["faixas"][1]
    estado = _modelo(cliente, ref["modelo"])
    id_ = _iniciar(
        cliente,
        {"tipo": "faixas", "estado": estado, "faixas": ref["faixas"], "objetivo": ref["objetivo"]},
    )
    processo = cliente.app.state.executor_de_buscas._trabalhos[id_].processo
    assert processo.pid != os.getpid()
    assert processo.poll() is None
    resposta = cliente.delete(f"{ROTA}/{id_}")
    assert resposta.status_code == 200
    assert resposta.json()["situacao"] in ("cancelando", "cancelada")
    job = _esperar(cliente, id_)
    assert job["situacao"] == "cancelada"
    assert job["resultado"] is None
    assert processo.poll() is not None
