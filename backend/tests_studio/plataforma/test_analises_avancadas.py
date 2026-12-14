"""Paridade das análises avançadas e integração ao ciclo de registros."""

import json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/analises.json").read_text(encoding="utf-8")
)
ROTA = "/api/v1/analysis"


def _json(r):
    assert r.is_success, r.text
    return r.json()


def _previa(cliente, ferramenta, entrada):
    return _json(cliente.post(f"{ROTA}/{ferramenta}/preview", json={"entrada": entrada}))


@pytest.mark.parametrize(("chave", "ferramenta"), [
    ("estatica", "analise_estatica"), ("mohr", "circulo_mohr"), ("mohr_3d", "circulo_mohr"),
])
def test_tensoes_do_original(cliente: TestClient, chave: str, ferramenta: str) -> None:
    ref = REFERENCIA[chave]
    r = _previa(cliente, ferramenta, ref["entrada"])
    assert {k: r["dados"][k] for k in ref["dados"]} == pytest.approx(ref["dados"])
    assert len(r["circulos"]) == (3 if chave == "mohr_3d" else 1)
    if chave == "mohr":
        assert r["dados"]["criterios"][1]["Fator"] == pytest.approx(ref["fator"])
        assert r["dados"]["transformacao"]["sigma_x_linha"] == pytest.approx(ref["sigma_x_linha"])


@pytest.mark.parametrize("ref", REFERENCIA["fadiga"])
def test_marin_e_vida_do_original(cliente: TestClient, ref: dict) -> None:
    resultado = _previa(cliente, "analise_fadiga", ref["entrada"])
    assert {k: resultado["dados"][k] for k in ref["dados"]} == pytest.approx(ref["dados"])
    assert resultado["graficos"][1]["escala_x"] == "log"
    for formato, inicio in (("pdf", b"%PDF"), ("docx", b"PK")):
        resposta = cliente.post(f"{ROTA}/analise_fadiga/report/{formato}", json={"entrada": ref["entrada"]})
        assert resposta.is_success and resposta.content.startswith(inicio)


@pytest.mark.parametrize("ref", REFERENCIA["sensibilidade"])
def test_sensibilidade_reproduzivel(cliente: TestClient, ref: dict) -> None:
    resultado = _previa(cliente, "analise_sensibilidade", ref["entrada"])
    assert {k: resultado["dados"][k] for k in ref["dados"]} == pytest.approx(ref["dados"])
    assert [linha["Variável"] for linha in resultado["tabelas"][0]["linhas"]] == ref["ranking"]
    modelos = _json(cliente.get(ROTA + "/sensitivity/models"))
    assert any(m["id"] == ref["entrada"]["modelo_id"] for m in modelos)


def test_registra_estatica_e_reaproveita_entradas_na_sensibilidade(cliente: TestClient) -> None:
    projeto = _json(cliente.post("/api/v1/projects", json={"nome": "Análises de componentes"}))["id"]
    outro = _json(cliente.post("/api/v1/projects", json={"nome": "Outro projeto"}))["id"]
    base = f"{ROTA}/analise_estatica/projects/{projeto}"
    pedido = {"nome": "Furo A", "entrada": REFERENCIA["estatica"]["entrada"], "versao": 0}
    documento = _json(cliente.post(base, json=pedido))["documento"]
    id_ = documento["id"]
    assert cliente.put(f"{base}/{id_}", json=pedido).status_code == 409
    registro = _json(cliente.post(f"/api/v1/documents/{id_}/records", json={"versao_documento": 1}))[0]
    assert registro["capacidade"] == "analises.analise_estatica"
    rotas = lambda p: f"{ROTA}/projects/{p}/sensitivity/sources"
    origem, = _json(cliente.get(rotas(projeto)))
    assert origem["id"] == registro["id"] and origem["nominais"]["sigma_x_MPa"] == 110
    assert _json(cliente.get(rotas(outro))) == []
    novo = {"nome": "Dispersão", "entrada": {"modelo_id": origem["modelo_id"], "nominais": origem["nominais"]},
            "origem": origem["id"]}
    assert cliente.post(f"{ROTA}/analise_sensibilidade/projects/{outro}", json=novo).status_code == 422
    doc = _json(cliente.post(f"{ROTA}/analise_sensibilidade/projects/{projeto}", json=novo))
    assert doc["pedido"]["origem"] == registro["id"]
    separado = cliente.get(f"/api/v1/projects/{projeto}/records/{registro['id']}/report/docx")
    assert separado.is_success
    with ZipFile(BytesIO(separado.content)) as arquivo:
        assert "word/document.xml" in arquivo.namelist()
    assert cliente.get(f"/api/v1/projects/{projeto}/report/pdf").content.startswith(b"%PDF")
    csv = cliente.post(f"{ROTA}/analise_estatica/report/csv", json=pedido)
    assert csv.is_success and csv.content.startswith(b"\xef\xbb\xbfGrandeza")


def test_mohr_degenerado_e_normal_nula(cliente: TestClient) -> None:
    resposta = _previa(cliente, "circulo_mohr", {"sigma_x_MPa": 0, "sigma_y_MPa": 0, "tau_xy_MPa": 0, "Sy_MPa": 250})
    assert resposta["circulos"][0]["raio"] == 0
    assert resposta["dados"]["criterios"][0]["Fator"] == "∞"
    assert cliente.post(f"{ROTA}/circulo_mohr/preview", json={"entrada": {"estado": "espacial", "normal": [0, 0, 0]}}).status_code == 422
