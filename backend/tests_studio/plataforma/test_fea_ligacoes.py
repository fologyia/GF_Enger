"""Resultados do SolidWorks ligados à Análise de fadiga e às Juntas aparafusadas."""

from __future__ import annotations

from math import sqrt
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.fea import ligacoes
from app.schemas import resultados_fea as s
from tests_studio.plataforma.test_fea_aceite import _estudo, _texto
from tests_studio.plataforma.test_resultados_fea import _ciclos
from tests_studio.plataforma.test_resultados_fea_api import RAIZ

FADIGA = "/api/v1/analysis/analise_fadiga"
JUNTAS = "/api/v1/machines/bolted-joints"


def _vm(sx: float, txy: float, txz: float, tyz: float) -> float:
    return sqrt(sx**2 + 3 * (txy**2 + txz**2 + tyz**2))


def test_ponto_da_fadiga_pelo_pico_e_pelo_alivio() -> None:
    _, _, r = _ciclos()
    chave = next(p for p in r.para_fadiga if p.peca == "Chave-1")
    # Pico: σx 352 com τxy 30, τxz −20, τyz 10; alívio: σx 120. A porca, fora da verificação, não entra.
    assert [p.peca for p in r.para_fadiga] == ["Chave-1"]
    assert (chave.metodo, chave.pico, chave.alivio) == ("ciclo", 2, 3)
    assert chave.sigma_a_MPa == pytest.approx(_vm(232, 30, -20, 10) / 2, rel=1e-4)
    assert chave.sigma_m_MPa == pytest.approx(_vm(236, 15, -10, 5), rel=1e-4)
    assert chave.sigma_max_MPa == pytest.approx(_vm(352, 30, -20, 10), rel=1e-4)
    assert (chave.Sut_MPa, chave.Sy_MPa) == (pytest.approx(450), pytest.approx(350)) and chave.escoa


def test_ponto_da_fadiga_so_com_o_pico_vai_de_zero_a_ele(cliente: TestClient) -> None:
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": _estudo(cliente)}).json()["resultado"]["rodadas"][0]
    (p,) = r["para_fadiga"]
    assert p["metodo"] == "pulsante" and p["alivio"] is None
    assert p["sigma_a_MPa"] == pytest.approx(p["sigma_max_MPa"] / 2) == pytest.approx(p["sigma_m_MPa"])
    assert p["sigma_max_MPa"] == pytest.approx(r["tensao_maxima_MPa"], rel=1e-6)


def test_parafusos_vao_para_as_juntas_e_os_pinos_nao() -> None:
    def c(etapa: int, nome: str, axial: float) -> s.ConectorDoEstudo:
        return s.ConectorDoEstudo(etapa=etapa, nome=nome, cortante_N=axial / 4, axial_N=axial, fletor_Nm=1, torque_Nm=2)

    solver = s.DadosDoSolver(conectores=[c(e, n, 1000 * e) for e in (1, 2, 3) for n in ("Parafuso M16-1", "Conector de pino-1")])
    ciclos = [s.CicloDoEstudo(pico=2, alivio=3, carga_do_pico=1, carga_do_alivio=0)]
    (j,) = ligacoes.para_juntas(solver, ciclos)
    assert (j.nome, j.diametro_mm, [x.etapa for x in j.casos]) == ("Parafuso M16-1", 16, [2])
    # Sem picos marcados, vão todas as etapas.
    assert [x.etapa for x in ligacoes.para_juntas(solver, [])[0].casos] == [1, 2, 3]


def _projeto_com_estudo(cliente: TestClient, estudo: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """O estudo gravado e registrado: a análise de fadiga cita o registro da versão de onde saiu o ponto."""
    projeto = cliente.post("/api/v1/projects", json={"nome": "Chave"}).json()["id"]
    gravado = cliente.post(f"{RAIZ}/projects/{projeto}", json={"estudo": estudo, "nome": "Bloco", "versao": 0}).json()
    doc = gravado["documento"]
    r = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": doc["versao"]})
    assert r.status_code == 200, r.text
    gravado["registro_id"] = r.json()[0]["id"]
    return projeto, gravado


def _fadiga(cliente: TestClient, projeto: str, origem: str, ponto: dict[str, Any], *, Sut: float = 400,
            versao: int = 0, doc: str = "") -> dict[str, Any]:
    entrada = {"Sut_MPa": Sut, "Sy_MPa": 200, "sigma_a_nominal_MPa": ponto["sigma_a_MPa"], "sigma_m_MPa": ponto["sigma_m_MPa"],
               "entalhe": "sem", "fator_minimo": 1.0}
    pedido = {"entrada": entrada, "origem": origem, "versao": versao, "nome": "Fadiga do bloco"}
    r = cliente.put(f"{FADIGA}/projects/{projeto}/{doc}", json=pedido) if doc else cliente.post(f"{FADIGA}/projects/{projeto}", json=pedido)
    assert r.status_code in (200, 201), r.text
    return r.json()["documento"]  # type: ignore[no-any-return]


def test_fadiga_volta_ao_parecer_e_confere_o_ponto(cliente: TestClient) -> None:
    estudo = _estudo(cliente)
    estudo["escopo"]["modos"] = ["fadiga"]
    projeto, gravado = _projeto_com_estudo(cliente, estudo)
    doc = gravado["documento"]
    ponto = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).json()["resultado"]["rodadas"][0]["para_fadiga"][0]
    fadiga = _fadiga(cliente, projeto, gravado["registro_id"], ponto)

    (lig,) = cliente.get(f"{RAIZ}/projects/{projeto}/{doc['id']}/links").json()["fadiga"]
    assert (lig["documento_id"], lig["versao"], lig["versao_do_estudo"]) == (fadiga["id"], 1, 1)
    assert lig["sigma_a_MPa"] == pytest.approx(ponto["sigma_a_MPa"]) and lig["status"] in ("Atende", "Não atende")

    estudo["escopo"]["fadiga_ligada"] = {k: lig[k] for k in ("documento_id", "versao", "nome", "status", "sigma_a_MPa", "sigma_m_MPa", "fator", "vida")}
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).json()["resultado"]["rodadas"][0]
    v = next(x for x in r["verificacoes"] if x["codigo"] == "fadiga")
    assert v["status"] == {"Atende": "PASS", "Não atende": "FAIL"}[lig["status"]] and "Fadiga do bloco" in v["substituicao"]

    # O ponto gravado na análise não é mais o do estudo: a fadiga volta a faltar.
    estudo["escopo"]["fadiga_ligada"]["sigma_a_MPa"] *= 1.2
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).json()["resultado"]["rodadas"][0]
    v = next(x for x in r["verificacoes"] if x["codigo"] == "fadiga")
    assert v["status"] == "NOT_EVALUATED" and "mudou" in v["texto"] and v["destino"] == "escopo"


def test_aceite_confere_a_fadiga_ligada(cliente: TestClient) -> None:
    estudo = _estudo(cliente)
    estudo["escopo"]["modos"] = ["elastico", "fadiga"]
    projeto, gravado = _projeto_com_estudo(cliente, estudo)
    doc = gravado["documento"]
    ponto = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).json()["resultado"]["rodadas"][0]["para_fadiga"][0]
    fadiga = _fadiga(cliente, projeto, gravado["registro_id"], ponto)
    (lig,) = cliente.get(f"{RAIZ}/projects/{projeto}/{doc['id']}/links").json()["fadiga"]
    estudo["escopo"]["fadiga_ligada"] = {k: lig[k] for k in ("documento_id", "versao", "nome", "status", "sigma_a_MPa", "sigma_m_MPa", "fator", "vida")}
    doc = cliente.put(f"{RAIZ}/projects/{projeto}/{doc['id']}", json={"estudo": estudo, "nome": "Bloco", "versao": doc["versao"]}).json()["documento"]

    # A análise de fadiga mudou depois de ligada: o aceite recusa.
    _fadiga(cliente, projeto, gravado["registro_id"], ponto, Sut=380, versao=fadiga["versao"], doc=fadiga["id"])
    r = cliente.post(f"{RAIZ}/projects/{projeto}/{doc['id']}/accept", json={"versao": doc["versao"], "nome": "Eng."})
    assert r.status_code == 409 and r.json()["codigo"] == "fadiga_desatualizada"

    (lig,) = cliente.get(f"{RAIZ}/projects/{projeto}/{doc['id']}/links").json()["fadiga"]
    assert lig["versao"] == 2 and lig["versao_do_estudo"] == 1
    estudo["escopo"]["fadiga_ligada"] = {k: lig[k] for k in ("documento_id", "versao", "nome", "status", "sigma_a_MPa", "sigma_m_MPa", "fator", "vida")}
    doc = cliente.put(f"{RAIZ}/projects/{projeto}/{doc['id']}", json={"estudo": estudo, "nome": "Bloco", "versao": doc["versao"]}).json()["documento"]
    r = cliente.post(f"{RAIZ}/projects/{projeto}/{doc['id']}/accept", json={"versao": doc["versao"], "nome": "Eng."})
    assert r.status_code == 200, r.text
    memorial = _texto(cliente.get(f"{RAIZ}/projects/{projeto}/{doc['id']}/memorial").content)
    assert "Ligação com outras análises" in memorial and "Ponto para a Análise de fadiga" in memorial and "Fadiga do bloco" in memorial


def test_juntas_feitas_com_os_esforcos_do_estudo(cliente: TestClient) -> None:
    projeto, gravado = _projeto_com_estudo(cliente, _estudo(cliente))
    doc = gravado["documento"]
    caso = {"nome": "Etapa 2", "Fx_N": 5000, "Fz_N": 20000,
            "origem": {"modulo": "Resultados do SolidWorks", "documento_id": doc["id"], "versao": doc["versao"], "elemento": "Parafuso M16-1"}}
    junta = {"nome": "Junta do M16", "cargas": [caso]}
    r = cliente.post(f"{JUNTAS}/projects/{projeto}", json={"junta": junta, "nome": "Junta do M16", "versao": 0})
    assert r.status_code == 201, r.text
    (j,) = cliente.get(f"{RAIZ}/projects/{projeto}/{doc['id']}/links").json()["juntas"]
    assert (j["nome"], j["versao_do_estudo"], j["conectores"]) == ("Junta do M16", 1, ["Parafuso M16-1"]) and j["conclusao"]
