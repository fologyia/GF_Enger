"""Integração dos vínculos de projeto da frente F1."""

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures/referencias"
PREFIXO = "/api/v1/steel/checks"


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _projeto(cliente: TestClient) -> str:
    return str(_ok(cliente.post("/api/v1/projects", json={"nome": "Projeto metálico vinculado"}))["id"])


def test_aberturas_importam_esforcos_simultaneos_e_guardam_revisao(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    modelo = f"/api/v1/modelo/projects/{projeto}"
    arquivos = json.loads((FIXTURES / "modelo_estrutural.json").read_text(encoding="utf-8"))["robot"]["arquivos"]
    _ok(cliente.post(modelo + "/import/robot", files=[
        ("arquivos", (nome, texto.encode("utf-8"), "text/plain")) for nome, texto in arquivos.items()
    ], data={"versao": 0}))
    _ok(cliente.put(modelo, json={"versao": 1, "membros": [
        {"barra": "2", "eixo_forte": "Momento 2", "perfil": "W 410 x 46,1"},
    ]}))
    rota = f"{PREFIXO}/aberturas_alma/projects/{projeto}"
    fonte = _ok(cliente.get(rota + "/sources"))
    repasse = next(item for item in fonte["repasses"] if item["chave"] == "2/2/ELU normal")
    assert not repasse["motivo"]
    pedido = {
        "modo": "verificar", "repasse": repasse["chave"], "fontes": fonte["fontes"],
        "entrada": {"L": 4000, "aberturas": [{"x": 1000}], "confirmar_viga_robot": True},
    }
    previa = _ok(cliente.post(rota + "/source-preview", json=pedido))
    tabela = next(t for t in previa["tabelas"] if "Esforços simultâneos" in t["titulo"])
    assert tabela["linhas"][0][1] == "x/L = 0.25"
    assert cliente.post(rota + "/source-files/word", json=pedido).content.startswith(b"PK")
    documento = _ok(cliente.post(rota, json={**pedido, "nome": "Abertura E1"}))
    assert documento["atual"]
    assert "esforcos" not in documento["pedido"]["entrada"]
    sem_ponto = {**pedido["entrada"], "aberturas": [{"x": 999}]}
    resposta = cliente.post(rota + "/source-preview", json={**pedido, "entrada": sem_ponto})
    assert resposta.status_code == 422 and "combinações exportadas" in resposta.text
    _ok(cliente.put(modelo, json={"versao": 2, "eixo": "Y"}))
    assert not _ok(cliente.get(rota))[0]["atual"]
    assert cliente.post(rota + "/source-preview", json=pedido).status_code == 409


def test_contraventamento_usa_base_e_vento_barra_a_barra(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    rota_base = f"/api/v1/projects/{projeto}/design-basis"
    base = _ok(cliente.get(rota_base))["padroes"]["anglo"]
    _ok(cliente.put(rota_base, json={"versao": 0, "base": {**base, "sobrecarga_kN_m2": 7.0}}))
    geometria = json.loads((FIXTURES / "cargas_e_vento.json").read_text(encoding="utf-8"))["piso"]["modelo"]
    rota_cargas = f"/api/v1/loads/projects/{projeto}/cargas_esqueleto"
    esqueleto = {"metodo": "modelo", "modelo": geometria, "eixo_vertical": "Y"}
    _ok(cliente.put(rota_cargas, json={"versao": 0, "dados": esqueleto}))
    rota = f"{PREFIXO}/contraventamento_estrutura/projects/{projeto}"
    fonte = _ok(cliente.get(rota + "/sources"))
    assert {r["chave"] for r in fonte["repasses"]} == {"base", "esqueleto", "base-esqueleto"}
    pedido = {
        "modo": "verificar", "repasse": "base-esqueleto", "fontes": fonte["fontes"],
        "entrada": {
            "comprimento_x_m": 6, "largura_y_m": 3, "cotas_m": [3],
            # O arquivo contém só o piso. As vigas estão em y = -0,15 m no sistema local.
            "opcoes_vento_modelo": {"cota_do_terreno_m": -3.15},
        },
    }
    previa = _ok(cliente.post(rota + "/source-preview", json=pedido))
    assert any("vento" in t["titulo"].lower() and "nível" in t["titulo"].lower() for t in previa["tabelas"])
    assert previa["cotas_do_esqueleto"] == [3.0]
    assert previa["forcas_para_chapa"]["criterio_anglo"]
    assert previa["forcas_para_chapa"]["P_tracao_kN"] > 0
    assert "contraventamento_vento_barra_a_barra.csv" in previa["arquivos"]
    csv = cliente.post(rota + "/source-files/contraventamento_vento_barra_a_barra.csv", json=pedido)
    assert csv.is_success and csv.headers["content-type"].startswith("text/csv")
    assert _ok(cliente.post(rota, json={**pedido, "nome": "Bracing A"}))["atual"]
    _ok(cliente.put(rota_cargas, json={"versao": 1, "dados": esqueleto}))
    assert not _ok(cliente.get(rota))[0]["atual"]
    assert cliente.post(rota + "/source-preview", json=pedido).status_code == 409


def test_exportacoes_originais_da_escada(cliente: TestClient) -> None:
    rota = f"{PREFIXO}/degrau_escada"
    pedido = {"modo": "verificar", "entrada": {}}
    resultado = _ok(cliente.post(rota + "/preview", json=pedido))
    assert resultado["arquivos"] == ["degrau_escada_verificacoes.csv", "degrau_escada_catalogo.csv", "degrau_escada.pdf"]
    assert any(url.startswith("data:image/png;base64,") for _, url in resultado["imagens"])
    pdf = cliente.post(rota + "/files/degrau_escada.pdf", json=pedido)
    assert pdf.is_success and pdf.content.startswith(b"%PDF")
    csv = cliente.post(rota + "/files/degrau_escada_catalogo.csv", json=pedido)
    assert csv.is_success and csv.headers["content-type"].startswith("text/csv")


def test_longarina_mostra_diagramas_do_lance_governante(cliente: TestClient) -> None:
    rota = f"{PREFIXO}/degrau_escada"
    pedido = {"modo": "verificar", "entrada": {"verificar_longarina": True}}
    calculo = _ok(cliente.post(rota + "/preview", json=pedido))
    assert len(calculo["imagens"]) == 6
    assert any("Reações de apoio" in titulo for titulo, _ in calculo["imagens"])
    assert any("ELS" in titulo for titulo, _ in calculo["imagens"])
