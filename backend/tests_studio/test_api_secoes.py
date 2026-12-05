"""Contrato da API de Desenhar seção."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from core import secao_desenhada as sd

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_tela.json"


def test_fontes_listam_os_17_modelos(cliente: TestClient) -> None:
    modelos = cliente.get("/api/v1/sections/sources").json()["modelos"]
    assert [m["id"] for m in modelos] == [m.id for m in sd.MODELOS]
    assert all(m["medidas"] for m in modelos)


def test_modelo_e_avaliacao_iguais_a_tela_original(cliente: TestClient) -> None:
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))["casos"][0]
    esboco = cliente.post(
        "/api/v1/sections/model", json={"id": ref["id"], "medidas": ref["medidas"]}
    ).json()["esboco"]
    resposta = cliente.post("/api/v1/sections/evaluate", json={"esboco": esboco})
    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["quadro"]["forma"]["nome"] == ref["selo"]
    assert [c["valor"] for c in corpo["quadro"]["cartoes"]] == [c["valor"] for c in ref["cartoes"]]
    assert corpo["exatas"]["area"] > 0
    assert corpo["motor"]["repositorio"] == "fologyia/engenering"


def test_medida_invalida_volta_422_com_o_motivo(cliente: TestClient) -> None:
    modelo = sd.MODELOS[0]
    resposta = cliente.post(
        "/api/v1/sections/model",
        json={"id": modelo.id, "medidas": {m.chave: -5 for m in modelo.medidas}},
    )
    assert resposta.status_code == 422 and resposta.json()["detail"]


def test_documento_de_secao_grava_e_reabre(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    esboco = cliente.post("/api/v1/sections/model", json={"id": sd.MODELOS[0].id}).json()["esboco"]
    doc = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents",
        json={"tipo": "section", "nome": "Seção", "conteudo": {"esboco": esboco}},
    ).json()
    reaberto = cliente.get(f"/api/v1/documents/{doc['id']}").json()
    avaliado = cliente.post(
        "/api/v1/sections/evaluate", json={"esboco": reaberto["conteudo"]["esboco"]}
    )
    assert avaliado.json()["quadro"]["forma"]["nome"]
