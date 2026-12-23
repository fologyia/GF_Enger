"""Paridade dos elementos de máquinas e integração aos registros do projeto."""

import json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

ORACULO = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/maquinas.json").read_text(encoding="utf-8")
)
PREFIXO = "/api/v1/machines"
PECAS = PREFIXO + "/assistente_cargas"
AJUSTES = PREFIXO + "/ajustes_e_tolerancias"


def _ok(r):
    assert r.is_success, r.text
    return r.json()


@pytest.mark.parametrize("chave", tuple(ORACULO["pecas"]))
def test_pecas_do_original(cliente: TestClient, chave: str) -> None:
    ref = ORACULO["pecas"][chave]
    pedido = {"modo": ref["modo"], "entrada": ref["entrada"]}
    resposta = cliente.post(PECAS + "/preview", json=pedido)
    if "erro" in ref:
        assert resposta.status_code == 422 and ref["erro"] in resposta.text
        return
    resultado = _ok(resposta)
    assert resultado["resumo"] == ref["resumo"]
    assert resultado["status"] == ref["status"]
    assert resultado["metricas"] == ref["metricas"]
    assert len(resultado["graficos"]) == ref["graficos"]
    assert len(resultado["figuras"]) == ref["figuras"]


def test_catalogo_e_medidas_editaveis(cliente: TestClient) -> None:
    dados = _ok(cliente.get(PREFIXO + "/catalog"))
    assert len(dados["casos"]) == 69
    assert "parafuso_axial" in dados["mais_usados"]
    assert len({i for grupos in dados["painel"].values() for ids in grupos.values() for i in ids}) == 69
    assert _ok(cliente.get(PREFIXO + "/parts/parafuso_axial"))["campos"]
    antes = _ok(cliente.post(PREFIXO + "/sketch", json={"modo": "parafuso_axial"}))
    depois = _ok(cliente.post(PREFIXO + "/sketch", json={"modo": "parafuso_axial", "entrada": {"forca_kN": 50}}))
    # O croqui é desenhado na tela; daqui saem as cotas, com o valor de agora, e a geometria.
    assert set(depois) == {"cotas", "geometria"}
    assert antes["cotas"][0]["valor"] != 50
    assert depois["cotas"][0]["campo"] == "forca_kN" and depois["cotas"][0]["valor"] == 50
    estudo = _ok(cliente.post(PREFIXO + "/study", json={"modo": "parafuso_axial", "campo": "forca_kN"}))
    limite = next(o for o in estudo["opcoes"] if o["rotulo"] == "Maior que passa")
    assert limite["valor"] > 40
    assert cliente.post(PECAS + "/preview", json={"modo": "parafuso_axial", "entrada": {"forca_kN": []}}).status_code == 422


@pytest.mark.parametrize("ref", ORACULO["ajustes"])
def test_zonas_e_folgas_do_original(cliente: TestClient, ref: dict) -> None:
    r = _ok(cliente.post(AJUSTES + "/preview", json={"modo": "ajuste", "entrada": ref["entrada"]}))
    assert r["dados"]["tipo"] == ref["tipo"]
    assert [m["valor"] for m in r["metricas"]] == pytest.approx(ref["folgas"])
    assert [[z["inferior"], z["superior"]] for z in r["zonas"]] == ref["zonas"]


def test_aperto_escolha_e_cadeia(cliente: TestClient) -> None:
    a = _ok(cliente.post(AJUSTES + "/preview", json={"modo": "aperto", "entrada": {"eixo": "s6"}}))
    assert a["metricas"][2:] == ORACULO["aperto"]
    escolhas = _ok(cliente.post(AJUSTES + "/preview", json={"modo": "escolher", "entrada": {"avaliar_aperto": True}}))
    assert escolhas["dados"]["melhor"] == ORACULO["melhor"]
    assert cliente.post(AJUSTES + "/preview", json={"modo": "aperto"}).status_code == 422
    ref = ORACULO["cadeia"]
    cadeia = _ok(cliente.post(AJUSTES + "/preview", json={"modo": "cadeia", "entrada": ref["entrada"]}))
    assert [m["valor"] for m in cadeia["metricas"]] == pytest.approx(ref["valores"])
    for k in ("fora_abaixo", "fora_acima"):
        assert cadeia["dados"][k] == pytest.approx(ref[k])


@pytest.mark.parametrize(("rota", "pedido"), [
    (PECAS, {"modo": "parafuso_axial", "entrada": {"forca_kN": 50}}),
    (AJUSTES, {"modo": "cadeia", "entrada": ORACULO["cadeia"]["entrada"]}),
])
def test_memoriais_e_revisoes(cliente: TestClient, rota: str, pedido: dict) -> None:
    projeto = _ok(cliente.post("/api/v1/projects", json={"nome": "Máquinas"}))["id"]
    caminho = rota + f"/projects/{projeto}"
    novo = {**pedido, "nome": "Item A", "versao": 0}
    salvo = _ok(cliente.post(caminho, json=novo))
    doc = salvo["documento"]
    assert salvo["pedido"] == pedido
    listado, = _ok(cliente.get(caminho))
    assert listado["documento"]["id"] == doc["id"] and listado["pedido"] == pedido
    revisao = f"{caminho}/{doc['id']}"
    assert cliente.put(revisao, json=novo).status_code == 409
    assert _ok(cliente.put(revisao, json={**novo, "versao": 1}))["documento"]["versao"] == 1
    alterado = _ok(cliente.put(revisao, json={**novo, "versao": 1, "nome": "Item B"}))
    assert alterado["documento"]["versao"] == 2
    reg = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 2}))[0]
    assert reg["modulo"] == "maquinas"
    assert reg["capacidade"] == ("maquinas.calcular_peca" if rota == PECAS else "maquinas.cadeia_de_cotas")
    separado = cliente.get(f"/api/v1/projects/{projeto}/records/{reg['id']}/report/docx")
    word = cliente.post(rota + "/report/docx", json=pedido)
    for resposta in (separado, word):
        assert resposta.is_success, resposta.text
        with ZipFile(BytesIO(resposta.content)) as arquivo:
            assert "word/document.xml" in arquivo.namelist()
    csv = cliente.post(rota + "/report/csv", json=pedido)
    assert csv.is_success and "Grandeza;Valor;Unidade" in csv.content.decode("utf-8-sig")
    assert cliente.get(f"/api/v1/projects/{projeto}/report/pdf").content.startswith(b"%PDF")
