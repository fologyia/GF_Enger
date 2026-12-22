"""Para onde a fórmula vai: o Montador, os módulos e as áreas escritas à mão."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.modules.liberacao import liberacoes_da_conta
from tests_studio.test_formulas_de_artigos import VIGA, Folha
from tests_studio.test_formulas_gerais import Geral
from tests_studio.test_formulas_salvas import SALVAS, salvar

RECEBIDAS = "/api/v1/formulas/received"


def nomes(cliente: TestClient, area: str) -> list[str]:
    r = cliente.get(RECEBIDAS, params={"area": area})
    assert r.status_code == 200, r.text
    return [f["subtitulo"] for f in r.json()]


def no_montador(cliente: TestClient) -> list[str]:
    return [b["nome"] for b in cliente.get("/api/v1/components").json()["blocos"] if b["chave"].startswith("artigo:")]


def custo(cliente: TestClient, **campos: Any) -> Any:
    f = Geral(cliente, "C_t = C_f + c_v*q")
    r = cliente.post(SALVAS, json={
        "assunto": "Custos", "subtitulo": "Custo total", "parte": "geral", "estado": f.estado, **campos,
    })
    return r


def test_vai_so_para_as_areas_marcadas(cliente: TestClient):
    salvar(cliente, Folha(cliente, *VIGA), areas=["fluidos", "Contabilidade"])
    assert nomes(cliente, "fluidos") == ["Flexão do pino"]
    assert nomes(cliente, "Contabilidade") == ["Flexão do pino"]
    assert nomes(cliente, "maquinas") == []
    assert no_montador(cliente) == []  # o Montador não foi marcado


def test_area_escrita_com_nome_de_modulo_vira_o_modulo(cliente: TestClient):
    ficha = salvar(cliente, Folha(cliente, *VIGA), areas=[" fluidos ", "Montador de Fórmulas", "contabilidade", "Contabilidade"])
    assert ficha["areas"] == ["fluidos", "montador", "contabilidade"]
    # A segunda vez, escrita de outro jeito, vai para a que já existe.
    outra = salvar(cliente, Folha(cliente, *VIGA), subtitulo="Corte", areas=["CONTABILIDADE"])
    assert outra["areas"] == ["contabilidade"]
    areas = {a["id"]: a for a in cliente.get(f"{SALVAS}/areas").json()}
    assert areas["fluidos"]["modulo"] == "fluidos" and areas["fluidos"]["titulo_pt_br"] == "Fluidos"
    assert areas["contabilidade"]["quantas"] == 2 and areas["contabilidade"]["modulo"] is None
    assert list(areas)[:2] == ["montador", "maquinas"]


def test_sem_areas_vai_para_as_da_parte(cliente: TestClient):
    ficha = salvar(cliente, Folha(cliente, *VIGA))
    assert ficha["areas"] == ["montador", "maquinas"]
    assert no_montador(cliente) == ["Flexão do pino"]


def test_formula_antiga_sem_areas(cliente: TestClient, dados_do_studio: Path):
    ficha = salvar(cliente, Folha(cliente, *VIGA))
    arquivo = settings.obter().data_dir / "formulas" / f"{ficha['id']}.json"
    dados = json.loads(arquivo.read_text(encoding="utf-8"))
    del dados["versoes"][-1]["areas"]
    arquivo.write_text(json.dumps(dados), encoding="utf-8")
    assert nomes(cliente, "maquinas") == ["Flexão do pino"] and no_montador(cliente) == ["Flexão do pino"]


def test_geral_vai_para_contabilidade_e_nao_para_o_montador(cliente: TestClient):
    r = custo(cliente, areas=["Contabilidade", "fluidos"])
    assert r.status_code == 201, r.text
    assert nomes(cliente, "Contabilidade") == ["Custo total"] and nomes(cliente, "fluidos") == ["Custo total"]
    assert custo(cliente, subtitulo="Outro", areas=["montador"]).status_code == 422
    assert custo(cliente, subtitulo="Sem área").json()["areas"] == ["geral"]


def test_recebida_abre_com_o_desenho_so_na_area_certa(cliente: TestClient):
    ficha = custo(cliente, areas=["fluidos"]).json()
    r = cliente.get(f"{RECEBIDAS}/{ficha['id']}", params={"area": "fluidos"})
    assert r.status_code == 200 and r.json()["grafo"]["nos"]
    assert cliente.get(f"{RECEBIDAS}/{ficha['id']}", params={"area": "termica"}).status_code == 404


def test_quem_tem_so_a_area_ve_o_que_recebeu(cliente: TestClient, monkeypatch: pytest.MonkeyPatch):
    ficha = custo(cliente, areas=["fluidos", "Contabilidade"]).json()
    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "por_conta")
    settings.obter.cache_clear()
    cliente.app.dependency_overrides[liberacoes_da_conta] = lambda: frozenset({"fluidos"})
    assert nomes(cliente, "fluidos") == ["Custo total"]
    assert cliente.get(f"{RECEBIDAS}/{ficha['id']}", params={"area": "fluidos"}).status_code == 200
    assert cliente.get(RECEBIDAS, params={"area": "Contabilidade"}).status_code == 403
    assert cliente.get(RECEBIDAS, params={"area": "termica"}).status_code == 403
    assert cliente.get(SALVAS, params={"parte": "geral"}).status_code == 403


def test_a_tela_formulas_lista_as_de_todas_as_partes(cliente: TestClient):
    """A folha lista só as da parte dela; a tela do módulo mostra todas, da última salva para a primeira."""
    salvar(cliente, Folha(cliente, *VIGA))
    custo(cliente)
    assert [f["subtitulo"] for f in cliente.get(SALVAS).json()] == ["Flexão do pino"]
    todas = cliente.get(SALVAS, params={"all": True}).json()
    assert [f["subtitulo"] for f in todas] == ["Custo total", "Flexão do pino"]
    assert {f["parte"] for f in todas} == {"geral", "solidos"}
