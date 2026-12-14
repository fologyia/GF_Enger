"""Montador de fluidos, térmico e de processos (FL-001, TE-001, TE-002) no fluxo do projeto.

A conta de cada modelo contra a página original está em ``test_regressao_montador.py``; aqui a
montagem é um documento ``formula`` com a parte guardada, gravado, registrado e emitido em Word.
"""

from __future__ import annotations

import re
from io import BytesIO
from typing import Any
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from core.montador_modelos import PARTE_FLUIDOS, PARTE_PROCESSOS, PARTE_TERMICA

PARTES = {"fluidos": PARTE_FLUIDOS, "termico": PARTE_TERMICA, "processos": PARTE_PROCESSOS}


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _texto_do_word(conteudo: bytes) -> str:
    with ZipFile(BytesIO(conteudo)) as zip_:
        return re.sub(r"<[^>]+>", "", zip_.read("word/document.xml").decode("utf-8"))


@pytest.mark.parametrize("parte", PARTES)
def test_biblioteca_e_primeiro_modelo_da_parte(cliente: TestClient, parte: str) -> None:
    catalogo = _ok(cliente.get(f"/api/v1/components?parte={parte}"))
    original = PARTES[parte]
    assert (catalogo["titulo"], catalogo["dominio"]) == (original.titulo, original.dominio)
    assert [m["nome"] for m in catalogo["modelos"]] == [m.nome for m in original.modelos]
    assert catalogo["lacos"] == list(original.lacos)
    # Documento novo: abre no primeiro modelo da parte, como a página.
    aberto = _ok(cliente.post("/api/v1/formulas/solve", json={"parte": parte, "estado": {}, "acoes": []}))
    assert aberto["estado"]["modelo_atual"] == original.modelos[0].nome


@pytest.mark.parametrize("parte", PARTES)
def test_montagem_da_parte_gravada_registrada_e_no_word(cliente: TestClient, parte: str) -> None:
    projeto = _ok(cliente.post("/api/v1/projects", json={"nome": f"Utilidades {parte}"}))["id"]
    doc = _ok(cliente.post(f"/api/v1/projects/{projeto}/documents", json={
        "tipo": "formula", "nome": f"Montagem {parte}", "conteudo": {"parte": parte},
    }))
    aberto = _ok(cliente.post("/api/v1/formulas/solve", json={"parte": parte, "estado": {}, "acoes": []}))
    conteudo = {
        "formato": "gbenger-studio/documento-formula/v1", "parte": parte, "estado": aberto["estado"],
        "assinatura": aberto["resultado"]["assinatura"], "referencias": {},
    }
    gravado = _ok(cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": doc["versao"], "conteudo": conteudo}))

    registros = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": gravado["versao"]}))
    assert len(registros) == 1 and registros[0]["componente"] == "montagem"
    trecho = cliente.get(f"/api/v1/projects/{projeto}/records/{registros[0]['id']}/report/docx")
    assert trecho.is_success, trecho.text
    assert PARTES[parte].modelos[0].nome in _texto_do_word(trecho.content) or registros[0]["titulo"] in _texto_do_word(trecho.content)
