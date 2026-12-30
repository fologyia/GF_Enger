import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import modules
from app.main import criar_app
from app.schemas.modulos import ManifestoDeModulo
from core.navegacao import todos_os_itens


def test_catalogo_preserva_paginas_e_apelidos_do_original(cliente: TestClient) -> None:
    resposta = cliente.get("/api/v1/platform/modules")
    assert resposta.status_code == 200
    catalogo = [ManifestoDeModulo.model_validate(m) for m in resposta.json()]
    assert [m.id for m in catalogo] == [
        "plataforma", "calculo", "formulas", "calculos", "estruturas", "cargas", "modelo", "metalica", "maquinas",
        "pecas", "gbcad", "analises", "fluidos", "termica",
    ]
    assert {m.id: m.situacao for m in catalogo} == {
        "plataforma": "disponivel", "calculo": "disponivel", "formulas": "disponivel", "calculos": "disponivel",
        "estruturas": "disponivel", "cargas": "disponivel",
        "modelo": "disponivel", "metalica": "disponivel", "maquinas": "disponivel", "pecas": "disponivel", "gbcad": "disponivel", "analises": "disponivel",
        "fluidos": "disponivel", "termica": "disponivel",
    }
    ferramentas = {f.id: f for m in catalogo for f in m.ferramentas}
    assert len(ferramentas) == sum(len(m.ferramentas) for m in catalogo)
    for item in todos_os_itens():
        ferramenta = ferramentas[Path(item.pagina).stem]
        assert ferramenta.titulo.en
        nomes = {ferramenta.titulo.pt_br, *ferramenta.outros_nomes}
        assert {item.titulo, *item.outros_nomes} <= nomes
        if item.secao:
            assert ferramenta.secao == item.secao
    assert ferramentas["vigas_eixos"].tipos_documento == ("assembly", "beam")
    assert ferramentas["desenhar_secao"].area == "bibliotecas"
    assert ferramentas["modelo_3d"].situacao == "disponivel"
    assert ferramentas["assistente_cargas"].tipos_documento == ("machine_part",)
    assert ferramentas["ajustes_e_tolerancias"].tipos_documento == ("machine_fit",)
    assert ferramentas["materiais_tecnicos"].tipos_documento == ("project_materials",)
    for id_ in ("catalogo_perfis", "catalogo_materiais", "materiais_tecnicos", "guia_geral",
                "assistente_projeto", "normas_tecnicas", "conversor_unidades"):
        assert ferramentas[id_].situacao == "disponivel"


def test_descobre_manifesto_e_rotas_de_um_novo_pacote(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pacote = tmp_path / "exemplo_a1"
    pacote.mkdir()
    (pacote / "__init__.py").touch()
    (pacote / "modulo.py").write_text(
        'from app.modules.manifestos import manifesto\n'
        'MANIFESTO = manifesto("exemplo_a1", "Exemplo", "Example", "box", 100, ())\n',
        encoding="utf-8",
    )
    (pacote / "api.py").write_text(
        'from fastapi import APIRouter\n'
        'router = APIRouter(prefix="/exemplo_a1")\n'
        '@router.get("/teste")\n'
        'def teste():\n'
        '    return {"descoberto": True}\n',
        encoding="utf-8",
    )
    monkeypatch.setattr(modules, "__path__", [*modules.__path__, str(tmp_path)])
    nome = f"{modules.__name__}.{pacote.name}"
    try:
        with TestClient(criar_app(), base_url="http://127.0.0.1", client=("127.0.0.1", 50000)) as cliente:
            assert cliente.get("/api/v1/platform/modules").json()[-1]["id"] == "exemplo_a1"
            assert cliente.get("/api/v1/exemplo_a1/teste").json() == {"descoberto": True}
    finally:
        for sufixo in ("", ".api", ".modulo"):
            sys.modules.pop(nome + sufixo, None)
        if hasattr(modules, pacote.name):
            delattr(modules, pacote.name)
