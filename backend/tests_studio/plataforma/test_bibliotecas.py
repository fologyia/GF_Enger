"""Paridade e integração das bibliotecas do Studio."""

import json
import sqlite3
from datetime import date
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from reportlab.pdfgen.canvas import Canvas
from sqlalchemy.orm import Session

from app.config import settings
from app.main import criar_app
from app.modules import contas
from app.repositories import banco

PREFIXO = "/api/v1/platform/library"
REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/bibliotecas.json").read_text(encoding="utf-8")
)


def _json(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _projeto(cliente: TestClient) -> str:
    projeto = _json(cliente.post("/api/v1/projects", json={"nome": "Bibliotecas / C"}))
    return f"/api/v1/projects/{projeto['id']}"


def test_catalogos_gerdau_coerencia_desenho_e_importacao_lote(cliente: TestClient) -> None:
    perfis = _json(cliente.get(f"{PREFIXO}/catalogs/profiles"))["itens"]
    esperado = REFERENCIA["perfil"]
    perfil = next(p for p in perfis if p["nome"] == esperado["nome"])
    assert {campo: perfil["dados"][campo] for campo in esperado} == esperado
    assert perfil["origem"] == REFERENCIA["origem_perfil"]
    desenho = cliente.get(f"{PREFIXO}/profile-drawing", params={"nome": perfil["nome"]})
    assert desenho.is_success and desenho.content.startswith(b"\x89PNG")
    csv_ = cliente.get(f"{PREFIXO}/catalogs/profiles/csv")
    assert perfil["nome"] in csv_.content.decode("utf-8-sig")

    materiais = _json(cliente.get(f"{PREFIXO}/catalogs/materials"))["itens"]
    ref = REFERENCIA["material"]
    original = next(m for m in materiais if m["nome"] == ref["nome"])
    assert {chave: original["dados"][chave] for chave in ref} == ref
    lote = _json(cliente.post(f"{PREFIXO}/catalogs/materials/batch", json={
        "origem": "Lista do fabricante",
        "tabela": "nome;categoria;Sy_MPa;Sut_MPa\nLiga Q;aco;235,5;400,1\nLiga ruim;aco;450;3",
    }))
    assert lote["cadastrados"] == ["Liga Q"] and lote["rejeitados"][0][0] == "Liga ruim"
    materiais = _json(cliente.get(f"{PREFIXO}/catalogs/materials"))["itens"]
    qr = next(m for m in materiais if m["nome"] == "Liga Q")
    assert qr["dados"]["Sy_MPa"] == 235.5
    assert cliente.delete(f"{PREFIXO}/catalogs/materials", params={"nome": ref["nome"]}).status_code == 422
    assert cliente.delete(f"{PREFIXO}/catalogs/materials", params={"nome": "Liga Q"}).status_code == 204


def test_material_do_projeto_rastreavel_componente_versao_e_backup(cliente: TestClient) -> None:
    url = _projeto(cliente)
    cadastro = {"componentes": [{"id": "peca-18", "tag": "P-18", "descricao": "Chapa do pórtico"}]}
    _json(cliente.put(f"{url}/project-data", json={"versao": 0, "cadastro": cadastro}))
    origem = REFERENCIA["material_de_projeto"]
    dados = {**origem, "vinculacoes": ["peca-18"]}
    rejeitado = cliente.post(f"{url}/project-materials", json={
        "versao": 0, "material": {**dados, "vinculacoes": ["outro-projeto"]},
    })
    assert rejeitado.status_code == 422
    vista = _json(cliente.post(f"{url}/project-materials", json={"versao": 0, "material": dados}))
    documento = vista["documento"]
    material = vista["materiais"][0]
    assert documento["tipo"] == "project_materials"
    avaliacao = dict(material["avaliacao"])
    date.fromisoformat(avaliacao.pop("avaliado_em"))
    assert avaliacao == REFERENCIA["avaliacao_do_material"]
    assert material["vinculacoes"] == ["peca-18"]
    assert cliente.put(f"{url}/project-materials/{material['id']}", json={
        "versao": 0, "material": dados,
    }).status_code == 409
    alterado = _json(cliente.put(f"{url}/project-materials/{material['id']}", json={
        "versao": 1, "material": {**dados, "observacoes": "Conferido com o lote"},
    }))
    assert alterado["documento"]["id"] == documento["id"]
    assert alterado["materiais"][0]["id"] == material["id"]
    backup = _json(cliente.get("/api/v1/platform/backup/portfolio"))
    assert backup["projetos"][0]["pacote"]["documentos"][-1]["tipo"] == "project_materials"
    duplicado = _json(cliente.post("/api/v1/platform/backup/portfolio/restore", json=backup))
    assert duplicado["ignorados"] == ["Bibliotecas / C"]
    assert cliente.delete(url).status_code == 204
    restaurado = _json(cliente.post("/api/v1/platform/backup/portfolio/restore", json=backup))
    assert restaurado["importados"] == ["Bibliotecas / C"]
    material = _json(cliente.get(f"{url}/project-materials"))["materiais"][0]
    assert material["observacoes"] == "Conferido com o lote"
    assert material["vinculacoes"] == ["peca-18"]


def test_conversor_assistente_e_guia_original(cliente: TestClient) -> None:
    conversao = _json(cliente.post(f"{PREFIXO}/units/convert", json=REFERENCIA["temperatura"]))
    assert conversao["resultado"] == REFERENCIA["temperatura_convertida"]
    assert conversao["equivalencias"] == REFERENCIA["equivalencias"]
    pedido = REFERENCIA["assistente"]
    sugestao = _json(cliente.post(f"{PREFIXO}/assistant/evaluate", json=pedido))
    assert sugestao["rota"] == {k: v for k, v in REFERENCIA["rota"].items() if k != "icone"}
    assert [x["chave"] for x in sugestao["sequencia"]] == REFERENCIA["sequencia"]
    criado = _json(cliente.post(f"{PREFIXO}/assistant/projects", json={
        **pedido, "nome": "Roteiro inicial", "conferidos": ["Casos de carga"],
    }))
    url = f"/api/v1/projects/{criado['projeto']['id']}"
    assert _json(cliente.get(f"{url}/assistant-plan")) == sugestao
    checklist = _json(cliente.get(f"{url}/dashboard"))["checklist"]
    assert any(x["item"] == "Casos de carga" and x["status"] == "Concluído" for x in checklist)
    guia = _json(cliente.get(f"{PREFIXO}/guide"))
    assert guia["commit"] == REFERENCIA["commit"] and len(guia["capitulos"]) == 48
    assert all(c["blocos"] for c in guia["capitulos"])
    assert any(p["tipo"] == "figura" for c in guia["capitulos"] for p in c["blocos"])
    assert _json(cliente.get(f"{PREFIXO}/guide/scene"))["cena"]["barras"]


def _pdf_de_teste() -> bytes:
    buffer = BytesIO()
    pdf = Canvas(buffer)
    pdf.drawString(50, 770, "Primeira página. Identificação da referência.")
    pdf.showPage()
    pdf.drawString(50, 770, "Rastreabilidade do lote. Inspeção de conformidade e relatório dimensional.")
    pdf.save()
    return buffer.getvalue()


def test_normas_indice_da_pagina_pdf_e_vinculo_na_matriz(cliente: TestClient) -> None:
    url = _projeto(cliente)
    dados = _json(cliente.get(f"{PREFIXO}/standards"))
    assert len(dados["catalogo"]) == REFERENCIA["total_normas"]
    norma = REFERENCIA["norma"]
    assert any(r["id"] == norma["id"] for r in dados["catalogo"])
    vinculada = _json(cliente.post(f"{url}/normative-references", json={"versao": 0, "norma_id": norma["id"]}))
    assert vinculada["tipo"] == "project_data"
    duplo = _json(cliente.post(f"{url}/normative-references", json={"versao": 0, "norma_id": norma["id"]}))
    assert duplo["versao"] == vinculada["versao"]
    mat = _json(cliente.get(f"{url}/dashboard"))["cadastro"]["normas"]
    assert mat[0]["codigo"] == norma["codigo"] and len(mat) == 1

    original = _pdf_de_teste()
    arquivo = _json(cliente.post(f"{PREFIXO}/standards/pdfs", files={
        "arquivo": ("ABNT NBR ISO 12100 - exemplo.pdf", original, "application/pdf"),
    }))
    assert arquivo["paginas"] == 2
    assert arquivo["norma_id"] == norma["id"]
    achados = _json(cliente.post(f"{PREFIXO}/standards/search", json={"consulta": "inspecao dimensional"}))
    assert [(a["arquivo_id"], a["pagina"]) for a in achados] == [(arquivo["id"], 2)]
    assert "relatório dimensional" in achados[0]["trecho"]
    caminho = f"{PREFIXO}/standards/pdfs/{arquivo['id']}"
    pdf = cliente.get(caminho)
    assert pdf.content == original and pdf.headers["Content-Type"] == "application/pdf"
    assert cliente.delete(caminho).status_code == 204
    assert cliente.get(caminho).status_code == 404


def test_backup_sqlite_integro_e_preferencia_de_agenda(cliente: TestClient, tmp_path: Path) -> None:
    url = _projeto(cliente)
    painel = _json(cliente.post(f"{url}/tasks", json={"versao": 0, "tarefa": {
        "titulo": "Revisar o material", "responsavel": "Ana",
    }}))
    _json(cliente.post(f"{url}/tasks", json={"versao": painel["documento"]["versao"], "tarefa": {
        "titulo": "Digitalizar o certificado", "responsavel": "Bruno",
    }}))
    agenda = _json(cliente.get("/api/v1/projects/portfolio", params={"responsavel": "ana"}))["agenda"]
    assert [x["titulo"] for x in agenda] == ["Revisar o material"]
    snapshot = _json(cliente.post("/api/v1/platform/backup/database"))
    assert snapshot in _json(cliente.get("/api/v1/platform/backup/database"))
    arquivo = cliente.get(f"/api/v1/platform/backup/database/{snapshot['id']}")
    assert arquivo.status_code == 200
    destino = tmp_path / "validacao.sqlite3"
    destino.write_bytes(arquivo.content)
    with sqlite3.connect(destino) as conexao:
        assert conexao.execute("pragma integrity_check").fetchone() == ("ok",)
        assert conexao.execute("select count(*) from projetos").fetchone() == (1,)


def test_pdf_e_backup_ficam_na_conta_que_enviou(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GBENGER_MODO_DE_ACESSO", "online")
    settings.obter.cache_clear()
    senha = "Credencial sintética da biblioteca"
    origem = "https://studio.example.invalid"
    emails = ("alice@example.invalid", "bob@example.invalid")

    with TestClient(criar_app(), base_url=origem) as alice:
        with Session(banco.motor()) as sessao:
            for email in emails:
                contas.criar_conta(sessao, email, senha, "usuario")
        _json(alice.post("/api/v1/auth/login", json={"email": emails[0], "senha": senha}))
        _projeto(alice)
        exemplo = _json(alice.post(f"{PREFIXO}/standards/pdfs", files={
            "arquivo": ("Minha referência.pdf", _pdf_de_teste(), "application/pdf"),
        }))
        with TestClient(alice.app, base_url=origem) as bob:
            _json(bob.post("/api/v1/auth/login", json={"email": emails[1], "senha": senha}))
            assert _json(bob.get(f"{PREFIXO}/standards"))["arquivos"] == []
            assert _json(bob.get("/api/v1/platform/backup/portfolio"))["projetos"] == []
            assert bob.get(f"{PREFIXO}/standards/pdfs/{exemplo['id']}").status_code == 404
            assert bob.put(f"{PREFIXO}/catalogs/profiles", json={
                "dados": {"nome": "Não autorizado"},
            }).status_code == 403
            assert bob.get("/api/v1/platform/backup/database").status_code == 403
