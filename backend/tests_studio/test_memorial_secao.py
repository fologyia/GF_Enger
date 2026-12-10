"""Memorial da seção (DS-006): o Word e o PNG iguais aos da tela original (``_registro``)."""

import hashlib
import json
from io import BytesIO
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from paridade import fonte_das_referencias, parecido
from PIL import Image

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_memorial.json"
CASOS = json.loads(REFERENCIA.read_text(encoding="utf-8"))["casos"]


@pytest.mark.parametrize("caso", CASOS, ids=[c["modelo"] for c in CASOS])
def test_word_e_png_iguais_aos_da_tela(cliente: TestClient, caso: dict) -> None:
    pedido = {"esboco": caso["esboco"]}
    word = cliente.post("/api/v1/sections/report/docx", json=pedido)
    assert word.status_code == 200, word.text
    assert word.headers["content-disposition"] == 'attachment; filename="secao_desenhada.docx"'
    doc = Document(BytesIO(word.content))
    assert parecido([p.text for p in doc.paragraphs], caso["word"]["paragrafos"])
    assert parecido([[[c.text for c in l.cells] for l in t.rows] for t in doc.tables], caso["word"]["tabelas"])
    assert len(doc.inline_shapes) == caso["word"]["figuras"]

    png = cliente.post("/api/v1/sections/report/png", json=pedido)
    assert png.status_code == 200, png.text
    assert png.headers["content-type"] == "image/png"
    if fonte_das_referencias():
        assert hashlib.sha256(png.content).hexdigest() == caso["png"]
    else:  # outra fonte nos rótulos: os pixels não são comparáveis (paridade.FONTE_DAS_REFERENCIAS)
        assert Image.open(BytesIO(png.content)).size[0] > 0


def test_memorial_exige_contorno_fechado(cliente: TestClient) -> None:
    r = cliente.post("/api/v1/sections/report/docx", json={"esboco": {"pontos": {}, "curvas": []}})
    assert r.status_code == 422
