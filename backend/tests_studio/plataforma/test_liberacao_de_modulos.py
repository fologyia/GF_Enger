import re

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.modules.liberacao import liberacoes_da_conta


def test_politica_inicial_libera_todo_o_catalogo(cliente: TestClient) -> None:
    resposta = cliente.get("/api/v1/platform/modules")
    assert resposta.headers["Cache-Control"] == "private, no-store"
    modulos = resposta.json()
    assert modulos
    assert all(m["liberado"] and m["motivo_bloqueio"] is None for m in modulos)
    assert cliente.get("/api/v1/components").status_code == 200
    assert cliente.get("/api/v1/assemblies/units").status_code == 200
    assert cliente.get("/api/v1/beams/options").status_code == 200


def test_por_conta_protege_as_rotas_e_mantem_a_plataforma(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "por_conta")
    settings.obter.cache_clear()
    caminhos = cliente.get("/api/openapi.json").json()["paths"]
    prefixos = {
        "/components": "Cálculo e desenho",
        "/formulas/articles": "Fórmulas",
        "/formulas/received": "Fórmulas",
        "/formulas": "Cálculo e desenho",
        "/drawing-analysis": "Cálculo e desenho",
        "/assemblies": "Estruturas",
        "/beams": "Estruturas",
        "/modelo/scenes": "Modelo estrutural",
    }
    protegidos = 0
    for caminho, rotas in caminhos.items():
        relativo = caminho.removeprefix("/api/v1")
        modulo = next((m for p, m in prefixos.items() if relativo == p or relativo.startswith(p + "/")), None)
        if modulo is None:
            continue
        url = re.sub(r"\{[^}]+}", "exemplo", caminho)
        for metodo, rota in rotas.items():
            resposta = cliente.request(metodo, url)
            assert resposta.status_code == 403, (metodo, url, resposta.text)
            mensagem = f"Módulo {modulo} não liberado para esta conta"
            erro = resposta.json()
            assert erro["codigo"] == "modulo_bloqueado"
            assert erro["mensagem"] == erro["detail"] == mensagem
            assert erro["parametros"]["titulo_pt_br"] == modulo
            assert erro["parametros"]["titulo_en"]
            assert "403" in rota["responses"]
            protegidos += 1
    assert protegidos >= 40
    # O catálogo resulta da mesma política que as rotas. A plataforma permanece acessível.
    modulos = {m["id"]: m for m in cliente.get("/api/v1/platform/modules").json()}
    assert modulos["plataforma"]["liberado"]
    assert modulos["calculo"]["motivo_bloqueio"] == "Módulo Cálculo e desenho não liberado para esta conta"
    assert cliente.get("/api/v1/sections/sources").status_code == 200

    # A folha das Fórmulas calcula pelas rotas do Montador: quem tem só Fórmulas também usa.
    cliente.app.dependency_overrides[liberacoes_da_conta] = lambda: frozenset({"formulas"})
    assert cliente.get("/api/v1/components").status_code == 200
    assert cliente.get("/api/v1/formulas/articles").status_code == 200
    assert cliente.get("/api/v1/formulas/search/exemplo").status_code == 403

    cliente.app.dependency_overrides[liberacoes_da_conta] = lambda: frozenset({"estruturas"})
    assert cliente.get("/api/v1/assemblies/units").status_code == 200
    assert cliente.get("/api/v1/beams/options").status_code == 200
    assert cliente.get("/api/v1/components").status_code == 403
    assert cliente.get("/api/v1/formulas/articles").status_code == 403
    modulos = {m["id"]: m for m in cliente.get("/api/v1/platform/modules").json()}
    assert modulos["estruturas"]["liberado"] and modulos["estruturas"]["motivo_bloqueio"] is None
    assert not modulos["calculo"]["liberado"]


def test_bloqueio_preserva_documentos_e_backup_mas_impede_recalculo_no_zip(
    cliente: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto de teste"}).json()
    caminho = f"/api/v1/projects/{projeto['id']}"
    conteudo = {"estado": {"titulo": "Montagem de teste"}}
    documento = cliente.post(
        f"{caminho}/documents", json={"tipo": "formula", "nome": "Montagem", "conteudo": conteudo}
    ).json()

    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "por_conta")
    settings.obter.cache_clear()
    assert cliente.get(caminho).json()["documentos"][0]["id"] == documento["id"]
    assert cliente.get(f"/api/v1/documents/{documento['id']}").json() == documento
    assert cliente.get(f"{caminho}/export").json()["documentos"][0]["conteudo"] == conteudo
    resposta = cliente.post(f"{caminho}/memorial")
    assert resposta.status_code == 403
    assert resposta.json()["detail"] == "Módulo Cálculo e desenho não liberado para esta conta"
