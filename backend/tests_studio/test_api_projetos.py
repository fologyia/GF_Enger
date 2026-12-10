"""Contrato da API de projetos e documentos."""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_criar_listar_alterar_e_apagar_projeto(cliente: TestClient):
    criado = cliente.post("/api/v1/projects", json={"nome": "Eixo da bomba"}).json()
    assert criado["nome"] == "Eixo da bomba" and criado["documentos"] == []
    assert [p["id"] for p in cliente.get("/api/v1/projects").json()] == [criado["id"]]
    alterado = cliente.patch(
        f"/api/v1/projects/{criado['id']}", json={"responsavel": "Eng. Ana"}
    ).json()
    assert alterado["responsavel"] == "Eng. Ana"
    assert cliente.delete(f"/api/v1/projects/{criado['id']}").status_code == 204
    assert cliente.get(f"/api/v1/projects/{criado['id']}").status_code == 404


def test_projeto_sem_nome_e_recusado(cliente: TestClient):
    assert cliente.post("/api/v1/projects", json={"nome": ""}).status_code == 422


def test_documento_grava_com_controle_de_versao(cliente: TestClient):
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    doc = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents",
        json={"tipo": "formula", "nome": "Eixo", "conteudo": {"estado": {}}},
    ).json()
    assert doc["versao"] == 1
    gravado = cliente.put(
        f"/api/v1/documents/{doc['id']}", json={"versao": 1, "conteudo": {"estado": {"a": 1}}}
    ).json()
    assert gravado["versao"] == 2 and gravado["conteudo"] == {"estado": {"a": 1}}
    # Quem leu a versão 1 não sobrescreve a 2.
    conflito = cliente.put(
        f"/api/v1/documents/{doc['id']}", json={"versao": 1, "conteudo": {"estado": {"b": 2}}}
    )
    assert conflito.status_code == 409
    assert cliente.get(f"/api/v1/documents/{doc['id']}").json()["conteudo"] == {"estado": {"a": 1}}
    lista = cliente.get(f"/api/v1/projects/{projeto['id']}").json()["documentos"]
    assert [d["nome"] for d in lista] == ["Eixo"]


def test_renomear_documento_nao_muda_a_versao(cliente: TestClient):
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    doc = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents",
        json={"tipo": "formula", "nome": "Montagem", "conteudo": {"estado": {}}},
    ).json()
    renomeado = cliente.patch(f"/api/v1/documents/{doc['id']}", json={"nome": "  Eixo da bomba  "})
    assert renomeado.status_code == 200
    assert renomeado.json()["nome"] == "Eixo da bomba" and renomeado.json()["versao"] == 1
    # O editor que leu a versão 1 continua gravando.
    gravado = cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": 1, "conteudo": {"a": 1}})
    assert gravado.status_code == 200 and gravado.json()["nome"] == "Eixo da bomba"
    assert cliente.patch(f"/api/v1/documents/{doc['id']}", json={"nome": "   "}).status_code == 422
    assert cliente.patch("/api/v1/documents/nada", json={"nome": "X"}).status_code == 404


def test_revisao_registrada_guarda_a_foto(cliente: TestClient):
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    doc = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents",
        json={"tipo": "formula", "nome": "Eixo"},
    ).json()
    cliente.put(
        f"/api/v1/documents/{doc['id']}",
        json={"versao": 1, "conteudo": {"x": 1}, "revisao": "Emissão inicial"},
    )
    revisoes = cliente.get(f"/api/v1/documents/{doc['id']}/revisions").json()
    assert [(r["numero"], r["motivo"]) for r in revisoes] == [(1, "Emissão inicial")]


def test_apagar_projeto_apaga_os_documentos(cliente: TestClient):
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    doc = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents", json={"tipo": "section", "nome": "S"}
    ).json()
    cliente.delete(f"/api/v1/projects/{projeto['id']}")
    assert cliente.get(f"/api/v1/documents/{doc['id']}").status_code == 404


def test_tipo_de_documento_desconhecido_e_recusado(cliente: TestClient):
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    resposta = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents", json={"tipo": "planilha", "nome": "X"}
    )
    assert resposta.status_code == 422
