"""O fluxo do Studio conserva as verificações dos motores originais da F1."""

import csv
import json
from base64 import b64decode
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.ligacoes_metalicas import serializar
from app.calculo.metalica import barras_vigas
from core import (
    aberturas_alma,
    cena_3d,
    contraventamento_plataforma,
    degrau_escada,
    escada_marinheiro,
    forcas_localizadas,
    monovia,
    tercas,
    viga_mista,
)
from core.verificacao import csv_verificacoes, linhas_para_registro
from core.verificacao_modulo import decisivas

PREFIXO = "/api/v1/steel/checks"


def _json(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


@pytest.mark.parametrize(("ferramenta", "motor", "entrada", "campos"), [
    ("contraventamento_estrutura", contraventamento_plataforma,
     contraventamento_plataforma.EntradaContraventamento, {"comprimento_x_m": 15.0}),
    ("degrau_escada", degrau_escada, degrau_escada.EntradaDegrau, {}),
    ("escada_marinheiro", escada_marinheiro, escada_marinheiro.EntradaMarinheiro, {}),
    ("forcas_localizadas", forcas_localizadas, forcas_localizadas.EntradaForcas, {"comprimento_destravado": 3600.0}),
    ("monovia", monovia, monovia.EntradaMonovia, {"capacidade": 40.0}),
    ("viga_mista", viga_mista, viga_mista.EntradaMista, {"L": 6700.0}),
    ("aberturas_alma", aberturas_alma, aberturas_alma.EntradaAberturas, {"q": 45.0}),
    ("tercas", tercas, tercas.EntradaTerca, {"L": 3600.0}),
])
def test_verifica_com_motor_do_original(
    cliente: TestClient, ferramenta: str, motor: Any, entrada: Any, campos: dict[str, Any],
) -> None:
    rota = f"{PREFIXO}/{ferramenta}"
    catalogo = _json(cliente.get(rota + "/catalog"))[0]
    assert catalogo["modo"] == "verificar"
    resultado = _json(cliente.post(rota + "/preview", json={"modo": "verificar", "entrada": campos}))
    tabela = next(t for t in resultado["tabelas"] if t["titulo"] == "steel.verificacoes")
    assert tabela["linhas"]
    if ferramenta in {"monovia", "aberturas_alma", "viga_mista", "tercas", "forcas_localizadas"}:
        assert resultado["resultado_padrao"]["grupos"]
        assert resultado["resultado_padrao"]["grafico"]
        assert resultado["desenhos"][0]["itens"]
    if ferramenta == "degrau_escada":
        assert resultado["cena"]["cena"]["barras"]
        assert any("Degrau" in str(linha) for linha in tabela["linhas"])
    else:
        original = motor.calcular(entrada(**campos))
        linhas = decisivas(original.grupos) if hasattr(original, "grupos") else original.verificacoes
        esperado = serializar(linhas_para_registro(linhas))
        assert tabela["linhas"] == [[linha.get(c) for c in tabela["colunas"]] for linha in esperado]
        assert resultado["imagens"]
        assert b64decode(resultado["imagens"][0][1].split(",", 1)[1]).startswith(b"<svg")


@pytest.mark.parametrize("modo", ["barra", "trelica", "portico"])
def test_barra_trelica_e_portico(cliente: TestClient, modo: str) -> None:
    rota = f"{PREFIXO}/estruturas_aco"
    entrada = {"N_kN": 15.0, "Mx_kNm": 2.0} if modo == "barra" else {}
    pedido = {"modo": modo, "entrada": entrada}
    r = _json(cliente.post(rota + "/preview", json=pedido))
    assert r["tabelas"]
    combinado = cliente.post(rota + "/csv", json=pedido)
    assert combinado.is_success
    if modo != "barra":
        assert r["imagens"]
        assert "Esforços dos elementos" in combinado.text
    if modo == "trelica":
        reacoes = next(t for t in r["tabelas"] if t["titulo"] == "Reações nodais")
        componente_y = reacoes["colunas"].index("ry_N")
        assert sum(linha[componente_y] for linha in reacoes["linhas"]) == pytest.approx(100_000)
        arquivo = cliente.post(rota + "/files/estrutura_aco_2d_reacoes.csv", json=pedido)
        assert arquivo.is_success
        linhas = csv.DictReader(arquivo.content.decode("utf-8-sig").splitlines())
        assert sum(float(l["ry_kN"]) for l in linhas) == pytest.approx(100)


def test_documento_reaberto_com_registro_e_word(cliente: TestClient) -> None:
    rota = f"{PREFIXO}/monovia"
    projeto = _json(cliente.post("/api/v1/projects", json={"nome": "Galpão"}))["id"]
    pedido = {"modo": "verificar", "entrada": {"capacidade": 25.0}, "nome": "Monovia A"}
    salvo = _json(cliente.post(f"{rota}/projects/{projeto}", json=pedido))["documento"]
    assert salvo["tipo"] == "steel_monorail"
    reaberto = _json(cliente.get(f"{rota}/projects/{projeto}"))[0]
    assert reaberto["pedido"]["entrada"] == pedido["entrada"]
    registros = _json(cliente.post(f"/api/v1/documents/{salvo['id']}/records", json={"versao_documento": 1}))
    assert registros[0]["capacidade"] == "metalica.monovia"
    word = cliente.post(rota + "/word", json=pedido)
    assert word.is_success, word.text
    assert word.content.startswith(b"PK")
    invalido = cliente.post(rota + "/preview", json={**pedido, "entrada": {"L": -1}})
    assert invalido.status_code == 422


ORACULOS = Path(__file__).resolve().parents[3] / "fixtures/referencias/metalica"


@pytest.mark.parametrize(("ferramenta", "campos"), [
    ("forcas_localizadas", {"comprimento_destravado": 3600.0}),
    ("monovia", {"capacidade": 40.0}),
    ("viga_mista", {"L": 6700.0}),
    ("aberturas_alma", {"q": 45.0}),
    ("tercas", {"L": 3600.0}),
])
def test_pagina_original_verificacoes_e_desenhos(ferramenta: str, campos: dict[str, Any]) -> None:
    from dataclasses import replace

    fixture = json.loads((ORACULOS / f"{ferramenta}.json").read_text(encoding="utf-8"))
    padrao = barras_vigas.VERIFICACOES[ferramenta].entrada
    for caso, entrada in (("padrao", padrao), ("variacao", replace(padrao, **campos))):
        r = barras_vigas.executar(ferramenta, entrada)
        registro, desenhos = r.registro, r.desenhos
        tela = fixture["casos"][caso]["tela"]
        assert tela["registro"] is not None
        assert registro["status"] == tela["registro"]["status"]
        assert serializar(registro["resultados"]["verificações"]) == tela["registro"]["resultados"]["verificações"]
        assert serializar([cena_3d.desenho_para_dicionario(d) for d in desenhos]) == tela["desenhos"]


def test_pdf_da_verificacao_no_molde_original(cliente: TestClient) -> None:
    resposta = cliente.post(f"{PREFIXO}/tercas/files/memorial_terca.pdf", json={"modo": "verificar", "entrada": {}})
    assert resposta.is_success, resposta.text
    assert resposta.content.startswith(b"%PDF")


def test_escada_marinheiro_desenhos_e_verificacoes_da_pagina_original() -> None:
    from dataclasses import replace

    fixture = json.loads((ORACULOS / "escada_marinheiro.json").read_text(encoding="utf-8"))["casos"]
    padrao = escada_marinheiro.EntradaMarinheiro()
    for caso, e in (
        ("padrao", padrao),
        ("lances_e_arcos", replace(padrao, altura_m=12, lances=2,
                                  tipo_gaiola=escada_marinheiro.GAIOLA_ARCOS, arcos_mm=300)),
        ("sem_gaiola", replace(padrao, altura_m=3, gaiola=False)),
    ):
        r = barras_vigas.executar("escada_marinheiro", e)
        tela = fixture[caso]["tela"]
        assert r.registro["status"] == tela["registro"]["status"]
        assert r.registro["resultados"]["verificações"] == tela["registro"]["resultados"]["verificações"]
        assert serializar([cena_3d.desenho_para_dicionario(d) for d in r.desenhos]) == tela["desenhos"]
        assert r.arquivos["escada_marinheiro_verificacoes.csv"]() == csv_verificacoes(r.linhas)
