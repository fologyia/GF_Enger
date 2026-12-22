"""A ordem de trabalho da estrutura metálica: a peça entra, as cargas saem, os resultados voltam e o memorial sai."""

import csv
import json
from io import StringIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

ORACULO = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/modelo_estrutural.json").read_text(encoding="utf-8")
)
SOLIDWORKS = ORACULO["solidworks"]
ESQUELETO = "portico_esqueleto.csv"
LISTA = "portico_lista_de_corte.csv"
Y, Z = "Y para cima — SolidWorks", "Z para cima"


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _projeto(cliente: TestClient) -> tuple[str, str, str]:
    id_ = _ok(cliente.post("/api/v1/projects", json={"nome": "Mesa de teste"}))["id"]
    return f"/api/v1/projects/{id_}", f"/api/v1/modelo/projects/{id_}", f"/api/v1/loads/projects/{id_}"


def _enviar(cliente: TestClient, rota: str, arquivos: dict[str, str], tipo: str = "solidworks") -> dict[str, Any]:
    versao = (_ok(cliente.get(rota))["documento"] or {"versao": 0})["versao"]
    return _ok(cliente.post(f"{rota}/import/{tipo}", data={"versao": versao}, files=[
        ("arquivos", (nome, texto.encode("cp1252" if tipo == "solidworks" else "utf-8"), "text/csv"))
        for nome, texto in arquivos.items()]))


def _etapas(cliente: TestClient, rota: str) -> tuple[dict[str, Any], dict[str, Any]]:
    sequencia = _ok(cliente.get(f"{rota}/sequence"))
    return sequencia, {e["id"]: e for e in sequencia["etapas"]}


def _chaves(etapa: dict[str, Any]) -> list[str]:
    return [d["chave"] for d in etapa["detalhes"]]


def _mandar_ao_plano(cliente: TestClient, cargas: str, ferramenta: str, registrar: bool = True) -> dict[str, Any]:
    aberta = _ok(cliente.get(f"{cargas}/{ferramenta}"))
    versao = (aberta["documento"] or {"versao": 0})["versao"]
    salva = _ok(cliente.put(f"{cargas}/{ferramenta}", json={"versao": versao, "dados": aberta["dados"]}))
    destino = _ok(cliente.post(f"{cargas}/{ferramenta}/plan", json={
        "versao": salva["documento"]["versao"], "versao_plano": salva["versao_plano"]}))
    if registrar:
        _registrar(cliente, salva["documento"])
    return destino


def _registrar(cliente: TestClient, doc: dict[str, Any]) -> None:
    _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": doc["versao"]}))


def _peca() -> dict[str, str]:
    return {LISTA: ORACULO["materiais"]["csv"], ESQUELETO: SOLIDWORKS["arquivos"][ESQUELETO]}


def test_lista_de_corte_e_esqueleto_entram_juntos_e_seguem_para_as_cargas(cliente: TestClient) -> None:
    _, rota, cargas = _projeto(cliente)
    vista = _enviar(cliente, rota, _peca())
    assert vista["geometria"] == ESQUELETO and vista["materiais"]
    assert vista["corpos"] > 0 and vista["itens_da_lista"] == len(ORACULO["materiais"]["linhas"])
    # As cargas e o vento abrem com a peça recebida, sem pedir o arquivo de novo.
    piso = _ok(cliente.get(f"{cargas}/cargas_esqueleto"))
    vento = _ok(cliente.get(f"{cargas}/vento_estrutura_aberta"))
    plano = _ok(cliente.get(f"{cargas}/plano_cargas"))
    assert piso["dados"]["metodo"] == "modelo" and piso["dados"]["modelo"]["arquivo"] == ESQUELETO
    assert vento["dados"]["metodo"] == "barras" and vento["dados"]["modelo"]["arquivo"] == ESQUELETO
    assert plano["dados"]["geometria"]["arquivo"] == ESQUELETO
    assert {d["dados"]["eixo_vertical"] for d in (piso, vento, plano)} == {vista["eixo"]}
    assert piso["esqueleto"] is vento["esqueleto"] is plano["esqueleto"] is None


@pytest.mark.parametrize(("eixo", "esperado"), [("Y", Y), ("Z", Z)])
def test_o_plano_novo_segue_o_eixo_do_modelo(cliente: TestClient, eixo: str, esperado: str) -> None:
    _, rota, cargas = _projeto(cliente)
    vista = _enviar(cliente, rota, _peca())
    _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "eixo": eixo}))
    assert _ok(cliente.get(f"{cargas}/plano_cargas"))["dados"]["eixos"].startswith(esperado)
    destino = _mandar_ao_plano(cliente, cargas, "vento_estrutura_aberta")
    assert destino["dados"]["eixos"].startswith(esperado)
    _, etapas = _etapas(cliente, rota)
    assert "planAxis" not in _chaves(etapas["plano"])


def test_o_eixo_trocado_inverte_o_vento_a_90_graus_e_a_sequencia_avisa(cliente: TestClient) -> None:
    _, rota, cargas = _projeto(cliente)
    _enviar(cliente, rota, _peca())
    destino = _mandar_ao_plano(cliente, cargas, "vento_estrutura_aberta")
    eixos = {e[0]: e for e in _ok(cliente.get("/api/v1/loads/catalog/plano_cargas"))["opcoes"]["eixos"]}

    def casos(convencao: str) -> list[list[str]]:
        dados = {**destino["dados"], "eixos": eixos[convencao]}
        arquivo = cliente.post("/api/v1/loads/files/plano_cargas/solidworks-casos.csv", json={"dados": dados})
        assert arquivo.is_success, arquivo.text
        texto = arquivo.content.decode("utf-8-sig", errors="replace")
        return list(csv.reader(StringIO(texto), delimiter=";" if ";" in texto else ","))

    assert casos("Y") != casos("Z")
    _ok(cliente.put(f"{cargas}/plano_cargas", json={
        "versao": destino["documento"]["versao"], "dados": {**destino["dados"], "eixos": eixos["Z"]}}))
    _, etapas = _etapas(cliente, rota)
    assert etapas["plano"]["estado"] == "atencao" and "planAxis" in _chaves(etapas["plano"])


def test_a_sequencia_acompanha_o_trabalho_na_ordem(cliente: TestClient) -> None:
    projeto, rota, cargas = _projeto(cliente)
    sequencia, etapas = _etapas(cliente, rota)
    assert list(etapas) == ["base", "modelo", "nomes", "piso", "vento", "plano", "ensaio", "barras", "pilares",
                            "reacoes", "bases", "ligacoes", "outras", "lista", "memorial"]
    assert sequencia["proxima"] == "base" and sequencia["concluidas"] == 0

    padroes = _ok(cliente.get(f"{projeto}/design-basis"))["padroes"]
    _ok(cliente.put(f"{projeto}/design-basis", json={"versao": 0, "base": padroes["anglo"]}))
    assert _etapas(cliente, rota)[0]["proxima"] == "modelo"
    _enviar(cliente, rota, _peca())
    assert _etapas(cliente, rota)[0]["proxima"] == "piso"

    # As cargas da própria peça vão ao plano; salvar sem enviar não conclui a etapa.
    aberta = _ok(cliente.get(f"{cargas}/cargas_esqueleto"))
    _ok(cliente.put(f"{cargas}/cargas_esqueleto", json={"versao": 0, "dados": aberta["dados"]}))
    assert _chaves(_etapas(cliente, rota)[1]["piso"]) == ["loadsNotSent"]
    # No plano sem registro o cálculo ficaria fora do memorial: a etapa diz.
    _mandar_ao_plano(cliente, cargas, "cargas_esqueleto", registrar=False)
    assert _chaves(_etapas(cliente, rota)[1]["piso"]) == ["notInReport"]
    _registrar(cliente, _ok(cliente.get(f"{cargas}/cargas_esqueleto"))["documento"])
    assert _etapas(cliente, rota)[0]["proxima"] == "vento"
    _mandar_ao_plano(cliente, cargas, "vento_estrutura_aberta")
    plano = _ok(cliente.get(f"{cargas}/plano_cargas"))
    _ok(cliente.put(f"{cargas}/plano_cargas", json={
        "versao": plano["documento"]["versao"], "dados": {**plano["dados"], "plano": SOLIDWORKS["plano"]}}))
    sequencia, etapas = _etapas(cliente, rota)
    assert etapas["plano"]["estado"] == "ok" and sequencia["proxima"] == "ensaio"
    assert _chaves(etapas["barras"]) == _chaves(etapas["bases"]) == ["afterResults"]

    # Os resultados voltam: o que falta fica escrito caso a caso.
    vista = _enviar(cliente, rota, {n: a for n, a in SOLIDWORKS["arquivos"].items() if n != ESQUELETO})
    recebidos = {e["codigo"]: e for e in vista["ensaios"]}
    assert recebidos["PP"]["forcas"] == "PP-forcas.csv" and recebidos["PP"]["reacoes"] == "PP-reacoes.csv"
    assert recebidos["PP"]["barras"] == SOLIDWORKS["barras"] and not recebidos["W0"]["forcas"]
    # Com os resultados de volta, o plano que os gerou tem de estar no memorial.
    sequencia, etapas = _etapas(cliente, rota)
    assert "notInReport" in _chaves(etapas["plano"]) and sequencia["proxima"] == "plano"
    _registrar(cliente, _ok(cliente.get(f"{cargas}/plano_cargas"))["documento"])
    sequencia, etapas = _etapas(cliente, rota)
    assert etapas["ensaio"]["detalhes"] == [{"chave": "runPartial", "valores": {"casos": "W0, W90, W180, W270"}}]
    assert sequencia["proxima"] == "ensaio" and _chaves(etapas["barras"]) == ["notSaved"]


def test_a_consulta_so_conclui_com_o_registro_atual(cliente: TestClient) -> None:
    _, rota, cargas = _projeto(cliente)
    _ok(cliente.put(f"{cargas}/plano_cargas", json={"versao": 0, "dados": {"plano": SOLIDWORKS["plano"]}}))
    vista = _enviar(cliente, rota, SOLIDWORKS["arquivos"])
    salvo = _ok(cliente.put(f"{rota}/consult/reacoes_nas_bases", json={
        "versao": 0, "fontes": vista["fontes"], "opcoes": {}}))
    assert _chaves(_etapas(cliente, rota)[1]["reacoes"]) == ["notRecorded"]
    doc = salvo["resultados"]["model_reactions"]
    _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": doc["versao"]}))
    etapas = _etapas(cliente, rota)[1]
    assert etapas["reacoes"]["estado"] == "ok" and "readyToIssue" in _chaves(etapas["memorial"])
    # Um modelo novo deixa a consulta velha, e é por ela que a sequência manda continuar.
    versao = _ok(cliente.get(rota))["documento"]["versao"]
    _ok(cliente.put(rota, json={"versao": versao, "eixo": "Z"}))
    sequencia, etapas = _etapas(cliente, rota)
    assert etapas["reacoes"]["desatualizada"] and sequencia["proxima"] == "reacoes"


def test_os_avisos_do_plano_aparecem_antes_de_levar_os_casos(cliente: TestClient) -> None:
    _, rota, cargas = _projeto(cliente)
    assert _enviar(cliente, rota, _peca())["avisos_do_plano"] == []
    _mandar_ao_plano(cliente, cargas, "vento_estrutura_aberta")
    avisos = _ok(cliente.get(rota))["avisos_do_plano"]
    assert any("Sem PP" in a for a in avisos) and any("Sem sobrecarga" in a for a in avisos)
    # O que o modelo não aceita vem antes do que só falta conferir: a tela mostra os primeiros.
    plano = _ok(cliente.get(f"{cargas}/plano_cargas"))
    dados = plano["dados"]["plano"]
    dados["acoes"][-1]["cargas"][0]["direcao"] = ""
    versao = _ok(cliente.put(f"{cargas}/plano_cargas", json={
        "versao": plano["documento"]["versao"], "dados": {"plano": dados}}))["documento"]["versao"]
    assert "sem direção" in _ok(cliente.get(rota))["avisos_do_plano"][0]
    _ok(cliente.put(f"{cargas}/plano_cargas", json={"versao": versao, "dados": {"plano": SOLIDWORKS["plano"]}}))
    assert _ok(cliente.get(rota))["avisos_do_plano"] == []


def test_com_o_robot_nao_ha_ida_ao_solidworks_e_as_cargas_sao_opcionais(cliente: TestClient) -> None:
    _, rota, cargas = _projeto(cliente)
    _enviar(cliente, rota, ORACULO["robot"]["arquivos"], "robot")
    sequencia, etapas = _etapas(cliente, rota)
    assert sequencia["origem"] == "Robot" and etapas["modelo"]["estado"] == "ok"
    assert not {"nomes", "ensaio", "pilares", "lista"} & set(etapas)
    assert all(etapas[e]["opcional"] for e in ("piso", "vento", "plano"))
    assert sequencia["proxima"] == "barras"
    assert _ok(cliente.get(f"{cargas}/plano_cargas"))["dados"]["eixos"].startswith(Z)
