"""Paridade das curvas e verificações da F3 com o original."""

import json
from base64 import b64decode
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

ORACULO = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/fadiga_incendio.json").read_text(encoding="utf-8")
)
PREFIXO = "/api/v1/steel/checks"


def _ok(r: Any) -> Any:
    assert r.is_success, r.text
    return r.json()


@pytest.mark.parametrize("chave", tuple(ORACULO["casos"]))
def test_verificacao_e_curvas_do_original(cliente: TestClient, chave: str) -> None:
    caso = ORACULO["casos"][chave]
    rota = f"{PREFIXO}/{caso['ferramenta']}"
    pedido = {"modo": "verificar", "entrada": caso["entrada"]}
    preview = _ok(cliente.post(rota + "/preview", json=pedido))
    linhas = next(t for t in preview["tabelas"] if t["titulo"] == "steel.verificacoes")
    assert [{k: v for k, v in zip(linhas["colunas"], l, strict=True) if v is not None}
            for l in linhas["linhas"]] == caso["linhas"]
    grandezas = next(t for t in preview["tabelas"] if t["titulo"] == caso["tabela"])
    assert dict(grandezas["linhas"]) == pytest.approx(caso["grandezas"])
    imagens = preview["imagens"]
    assert len(imagens) == caso["graficos"]
    docx = cliente.post(rota + "/word", json=pedido)
    assert docx.is_success, docx.text
    with ZipFile(BytesIO(docx.content)) as z:
        imagens_word = [z.read(n) for n in z.namelist() if n.startswith("word/media/")]
    assert all(b64decode(dados.split(",", 1)[1]) in imagens_word for _, dados in imagens)


def test_ciclos_e_temperatura_independentes_e_memorial_do_projeto(cliente: TestClient) -> None:
    entrada = {"ciclos_por_dia": 10, "dias_por_ano": 200, "anos": 30}
    rota_fadiga = f"{PREFIXO}/fadiga_estrutural"
    fa = _ok(cliente.post(rota_fadiga + "/preview", json={"modo": "verificar", "entrada": entrada}))
    tabela = next(t for t in fa["tabelas"] if t["titulo"] == "steel.ciclos")
    assert dict(tabela["linhas"])["steel.vidaUtil"] == 60_000
    assert cliente.post(rota_fadiga + "/preview", json={"modo": "verificar", "entrada": {"detalhes": []}}).status_code == 422

    p = _ok(cliente.post("/api/v1/projects", json={"nome": "Verificações especiais"}))["id"]
    pedido = {"modo": "verificar", "nome": "Pilar em incêndio", "entrada": {"temperatura_informada": 600}}
    doc = _ok(cliente.post(f"{PREFIXO}/incendio/projects/{p}", json=pedido))["documento"]
    registro = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))[0]
    assert registro["capacidade"] == "metalica.incendio"
    assert cliente.get(f"/api/v1/projects/{p}/report/pdf").content.startswith(b"%PDF")
