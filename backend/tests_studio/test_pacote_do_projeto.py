"""Cópia do projeto em arquivo (E7/E8): exportar e restaurar noutro lugar com os vínculos refeitos."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.calculo import nucleo
from core import section_catalog as catalogo


def _projeto_com_vinculos(cliente: TestClient) -> tuple[dict, dict]:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Original", "responsavel": "Eng."}).json()
    novo = f"/api/v1/projects/{projeto['id']}/documents"
    esboco = cliente.post("/api/v1/sections/model", json={"id": "i"}).json()["esboco"]
    assert cliente.post("/api/v1/sections/catalog", json={"nome": "I salva", "esboco": esboco}).status_code == 200
    secao = cliente.post(novo, json={"tipo": "section", "nome": "Seção I",
                                     "conteudo": {"formato": "gbenger-studio/secao/v1", "esboco": esboco,
                                                  "catalogo": "I salva"}}).json()
    # Uma revisão registrada na seção: versão 2.
    secao = cliente.put(f"/api/v1/documents/{secao['id']}", json={
        "versao": 1, "revisao": "emissão A", "conteudo": {"formato": "gbenger-studio/secao/v1", "esboco": esboco,
                                                         "catalogo": "I salva"}}).json()
    vinculo = {"documento": secao["id"], "nome": "I salva", "versao": secao["versao"]}
    cliente.post(novo, json={"tipo": "formula", "nome": "Eixo", "conteudo": {"referencias": {"n1": vinculo}}})
    cliente.post(novo, json={"tipo": "assembly", "nome": "Viga", "conteudo": {
        "formato": "gbenger-studio/conjunto/v1", "conjunto": {"id": "c", "nome": "c"},
        "portico": {"formato": "gbenger-studio/conjunto/v2",
                    "nos": [{"id": "N1", "x": 0, "y": 0}, {"id": "N2", "x": 1000, "y": 0}],
                    "pecas": [{"id": "P1", "no_i": "N1", "no_j": "N2", "secao": {
                        "nome": "I salva", "origem": "secao", "area_mm2": 1000, "inercia_mm4": 1e6,
                        "documento": secao["id"], "versao": secao["versao"]}}],
                    "apoios": [{"id": "A1", "no": "N1", "tipo": "pino"}, {"id": "A2", "no": "N2", "tipo": "rolete"}],
                    "cargas": [{"id": "F1", "tipo": "forca", "peca": "P1", "s": 500, "fy": -1000}]}}})
    return projeto, secao


def test_exporta_e_restaura_noutro_lugar_com_vinculos_refeitos(cliente: TestClient) -> None:
    projeto, secao = _projeto_com_vinculos(cliente)
    pacote = cliente.get(f"/api/v1/projects/{projeto['id']}/export").json()
    assert pacote["formato"] == "gbenger-studio/projeto/v1"
    assert pacote["motor"]["commit_nucleo"]
    assert [s["nome"] for s in pacote["secoes"]] == ["I salva"]
    assert len(pacote["documentos"]) == 3

    # "Outro computador": a seção salva não está no catálogo.
    with nucleo.TRAVA:
        nucleo.preparar()
        catalogo.remover_perfil("I salva")
    assert "I salva" not in cliente.get("/api/v1/sections/sources").json()["salvas"]

    arquivo = json.loads(json.dumps(pacote))  # o que vai para o disco e volta
    r = cliente.post("/api/v1/projects/import", json=arquivo)
    assert r.status_code == 201, r.text
    restaurado = r.json()["projeto"]
    assert r.json()["avisos"] == []
    assert restaurado["id"] != projeto["id"] and restaurado["nome"] == "Original"
    assert "I salva" in cliente.get("/api/v1/sections/sources").json()["salvas"]

    docs = {d["nome"]: cliente.get(f"/api/v1/documents/{d['id']}").json() for d in restaurado["documentos"]}
    nova_secao = docs["Seção I"]
    assert nova_secao["id"] != secao["id"] and nova_secao["versao"] == 2
    assert docs["Eixo"]["conteudo"]["referencias"]["n1"]["documento"] == nova_secao["id"]
    assert docs["Viga"]["conteudo"]["portico"]["pecas"][0]["secao"]["documento"] == nova_secao["id"]
    revisoes = cliente.get(f"/api/v1/documents/{nova_secao['id']}/revisions").json()
    assert [rv["motivo"] for rv in revisoes] == ["emissão A"]

    # Os vínculos continuam em dia: o memorial consolidado do restaurado sai.
    assert cliente.post(f"/api/v1/projects/{restaurado['id']}/memorial").status_code == 200
    # O original não foi tocado.
    original = cliente.get(f"/api/v1/projects/{projeto['id']}").json()["documentos"]
    assert secao["id"] in {d["id"] for d in original} and len(original) == 3


def test_secao_com_outro_desenho_no_catalogo_fica_a_de_la_com_aviso(cliente: TestClient) -> None:
    projeto, _ = _projeto_com_vinculos(cliente)
    pacote = cliente.get(f"/api/v1/projects/{projeto['id']}/export").json()
    outra = cliente.post("/api/v1/sections/model", json={"id": "u"}).json()["esboco"]
    assert cliente.post("/api/v1/sections/catalog", json={"nome": "I salva", "esboco": outra}).status_code == 200
    r = cliente.post("/api/v1/projects/import", json=pacote)
    assert r.status_code == 201
    assert r.json()["avisos"] == ["A seção I salva já existe no catálogo com outro desenho: ficou a de lá."]


def test_pacote_de_outro_formato_e_recusado(cliente: TestClient) -> None:
    r = cliente.post("/api/v1/projects/import", json={"formato": "outro", "projeto": {"nome": "x"}})
    assert r.status_code == 422
