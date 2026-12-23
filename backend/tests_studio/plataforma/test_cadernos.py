"""Os cadernos de Cálculos: cada conta com os seus, sem perder nada quando duas janelas salvam."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.modules.liberacao import liberacoes_da_conta

ROTA = "/api/v1/notebooks"
CONTEUDO: dict[str, Any] = {
    "contas": [{"id": "a", "texto": "L = 4 m"}, {"id": "b", "texto": "L^2 -> m²", "casas": 1}],
    "blocos": [{"id": "e", "tipo": "estudo", "resultado": "b", "linhas": {"conta": "a", "de": 2, "ate": 6, "passos": 9, "un": "m"}}],
}


def _novo(cliente: TestClient, nome: str = "Viga", **campos: Any) -> dict[str, Any]:
    r = cliente.post(ROTA, json={"nome": nome, "conteudo": CONTEUDO, **campos})
    assert r.status_code == 201, r.text
    return r.json()


def test_guarda_abre_e_lista_do_ultimo_mexido(cliente: TestClient) -> None:
    viga = _novo(cliente, pasta="Estudos", resumo={"nome": "L²", "valor": "16 m²"})
    outro = _novo(cliente, "Viagem")
    assert [c["nome"] for c in cliente.get(ROTA).json()] == ["Viagem", "Viga"]
    aberto = cliente.get(f"{ROTA}/{viga['id']}").json()
    assert aberto["conteudo"]["contas"][1] == {"id": "b", "texto": "L^2 -> m²", "casas": 1}
    assert aberto["conteudo"]["blocos"] == CONTEUDO["blocos"]
    assert (aberto["pasta"], aberto["resumo"]["valor"], aberto["versao"]) == ("Estudos", "16 m²", 1)
    salvo = cliente.put(f"{ROTA}/{viga['id']}", json={**aberto, "nome": "Viga 2"})
    assert salvo.status_code == 200 and salvo.json()["versao"] == 2 and "conteudo" not in salvo.json()
    assert [c["nome"] for c in cliente.get(ROTA).json()] == ["Viga 2", "Viagem"]
    assert outro["id"] != viga["id"]


def test_a_segunda_janela_nao_apaga_a_primeira(cliente: TestClient) -> None:
    viga = _novo(cliente)
    assert cliente.put(f"{ROTA}/{viga['id']}", json={**viga, "nome": "Da primeira"}).status_code == 200
    r = cliente.put(f"{ROTA}/{viga['id']}", json={**viga, "nome": "Da segunda"})
    assert r.status_code == 409 and r.json()["codigo"] == "caderno_mudou"
    assert cliente.get(f"{ROTA}/{viga['id']}").json()["nome"] == "Da primeira"


def test_muda_nome_e_pasta_sem_mexer_na_data_nem_na_versao(cliente: TestClient) -> None:
    viga = _novo(cliente)
    r = cliente.patch(f"{ROTA}/{viga['id']}", json={"pasta": "Obra 12"}).json()
    assert (r["nome"], r["pasta"], r["versao"], r["atualizado_em"]) == ("Viga", "Obra 12", 1, viga["atualizado_em"])
    assert cliente.patch(f"{ROTA}/{viga['id']}", json={"nome": "  "}).status_code == 422


def test_excluir_se_desfaz(cliente: TestClient) -> None:
    viga = _novo(cliente)
    assert cliente.delete(f"{ROTA}/{viga['id']}").status_code == 204
    assert cliente.get(ROTA).json() == []
    assert cliente.get(f"{ROTA}/{viga['id']}").status_code == 404
    assert cliente.post(f"{ROTA}/{viga['id']}/restore").json()["nome"] == "Viga"
    assert cliente.get(f"{ROTA}/{viga['id']}").json()["conteudo"]["contas"][0]["texto"] == "L = 4 m"
    assert cliente.post(f"{ROTA}/{viga['id']}/restore").status_code == 404


@pytest.mark.parametrize("id_", ["nada", "0123456789abcdef", "..%2F..%2Fsegredo", "0123456789ABCDEF"])
def test_id_que_nao_e_de_caderno(cliente: TestClient, id_: str) -> None:
    assert cliente.get(f"{ROTA}/{id_}").status_code == 404


def test_arquivo_estragado_nao_derruba_a_lista(cliente: TestClient) -> None:
    viga = _novo(cliente)
    arquivo = next(Path(settings.obter().data_dir).glob(f"cadernos/*/{viga['id']}.json"))
    _novo(cliente, "Boa")
    arquivo.write_text("{quebrado", encoding="utf-8")
    assert [c["nome"] for c in cliente.get(ROTA).json()] == ["Boa"]


def test_so_quem_tem_o_modulo_abre(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _novo(cliente)
    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "por_conta")
    settings.obter.cache_clear()
    cliente.app.dependency_overrides[liberacoes_da_conta] = lambda: frozenset({"fluidos"})
    assert cliente.get(ROTA).status_code == 403
