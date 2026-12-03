"""Exportações da mesma conta com o conteúdo dos arquivos do Montador original."""

import json
from io import BytesIO
from pathlib import Path

from docx import Document
from fastapi.testclient import TestClient
from openpyxl import load_workbook

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/relatorios.json"


def test_word_e_excel_reproduzem_os_arquivos_do_original(cliente: TestClient) -> None:
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))
    r = cliente.post("/api/v1/formulas/solve", json={"acoes": [
        {"acao": "modelo", "nome": ref["modelo"]}, {"acao": "adotado", "valor": ref["adotado"]},
    ]})
    assert r.status_code == 200, r.text
    assert r.json()["motor"]["commit_nucleo"] == ref["commit"]
    pedido = {"estado": r.json()["estado"]}
    word = cliente.post("/api/v1/formulas/report/docx", json=pedido)
    assert word.status_code == 200, word.text
    assert word.headers["content-type"].endswith("wordprocessingml.document")
    assert word.headers["content-disposition"] == 'attachment; filename="montagem.docx"'
    doc = Document(BytesIO(word.content))
    assert [p.text for p in doc.paragraphs] == ref["word"]["paragrafos"]
    assert [[[c.text for c in l.cells] for l in t.rows] for t in doc.tables] == ref["word"]["tabelas"]
    assert len(doc.element.xpath(".//m:oMath")) == ref["word"]["equacoes"] > 0
    assert len(doc.inline_shapes) == ref["word"]["figuras"] > 0

    excel = cliente.post("/api/v1/formulas/report/xlsx", json=pedido)
    assert excel.status_code == 200, excel.text
    assert excel.headers["content-type"].endswith("spreadsheetml.sheet")
    assert excel.headers["content-disposition"] == 'attachment; filename="montagem.xlsx"'
    planilha = load_workbook(BytesIO(excel.content))
    assert planilha.sheetnames == ref["excel"]["abas"]
    assert [list(linha) for linha in planilha.active.values] == ref["excel"]["linhas"]
    assert {k: v.attr_text for k, v in planilha.defined_names.items()} == ref["excel"]["nomes"]
    assert any(c.data_type == "f" for linha in planilha.active for c in linha)


def test_relatorio_exige_montagem_com_resposta_completa(cliente: TestClient) -> None:
    estado = cliente.post("/api/v1/formulas/solve", json={"acoes": [{"acao": "limpar"}]}).json()["estado"]
    for formato in ("docx", "xlsx"):
        r = cliente.post(f"/api/v1/formulas/report/{formato}", json={"estado": estado})
        assert r.status_code == 422
        assert "Preencha todos os valores" in r.json()["detail"]
    assert cliente.post("/api/v1/formulas/report/pdf", json={"estado": estado}).status_code == 422
