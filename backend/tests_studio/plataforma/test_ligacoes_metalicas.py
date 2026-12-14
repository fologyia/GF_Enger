"""Paridade da F2 com o original e só uma fonte de revisões por verificação gravada."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

PASTA = Path(__file__).resolve().parents[3] / "fixtures/referencias"
ORACULO = json.loads((PASTA / "ligacoes_metalicas.json").read_text(encoding="utf-8"))["verificacoes"]
PREFIXO = "/api/v1/steel/checks"


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


@pytest.mark.parametrize(("ferramenta", "modo"), [(f, m) for f, modos in ORACULO.items() for m in modos])
def test_verificacoes_paridade(cliente: TestClient, ferramenta: str, modo: str) -> None:
    rota = f"{PREFIXO}/{ferramenta}"
    catalogo = _ok(cliente.get(rota + "/catalog"))
    assert any(m["modo"] == modo and m["esquema"]["properties"] for m in catalogo)
    r = _ok(cliente.post(rota + "/preview", json={"modo": modo, "entrada": {}}))
    assert r["status"]
    tabela = next(t for t in r["tabelas"] if t["titulo"] == "steel.verificacoes")
    assert [{k: v for k, v in zip(tabela["colunas"], l, strict=True) if v is not None}
            for l in tabela["linhas"]] == ORACULO[ferramenta][modo]
    if ferramenta in {"nos_tubulares", "ligacao_rigida", "emenda_pilar"}:
        assert r["cena"]["cena"]["barras"]
        assert r["vistas"]  # os desenhos vêm editáveis


def test_modos_4es_e_fadiga_axial(cliente: TestClient) -> None:
    r = _ok(cliente.post(f"{PREFIXO}/ligacao_rigida/preview", json={"modo": "enrijecida", "entrada": {}}))
    assert any(v["titulo"] == "steel.enrijecedor" for v in r["vistas"])
    junta = _ok(cliente.post(f"{PREFIXO}/projeto_parafusos/preview", json={
        "modo": "mecanico", "entrada": {"fadiga_axial": True},
    }))
    tabela = next(t for t in junta["tabelas"] if t["titulo"] == "steel.verificacoes")
    assert any("Goodman" in str(linha) for linha in tabela["linhas"])
    assert len(next(t for t in junta["tabelas"] if t["titulo"] == "steel.distribuicao")["linhas"]) == 4


def test_documento_registro_e_word(cliente: TestClient) -> None:
    p = _ok(cliente.post("/api/v1/projects", json={"nome": "Ligações da plataforma"}))["id"]
    rota = f"{PREFIXO}/ligacao_rigida"
    pedido = {"modo": "verificar", "entrada": {"M": 100}, "nome": "Nó A1", "versao": 0}
    salvo = _ok(cliente.post(f"{rota}/projects/{p}", json=pedido))
    doc = salvo["documento"]
    assert doc["tipo"] == "steel_moment_joint"
    assert doc["nome"] == "Nó A1"
    assert _ok(cliente.get(f"{rota}/projects/{p}"))[0]["pedido"]["entrada"]["M"] == 100
    registros = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    assert registros[0]["modulo"] == "metalica"
    assert registros[0]["capacidade"] == "metalica.ligacao_rigida"
    url = f"/api/v1/projects/{p}/records/{registros[0]['id']}/report/docx"
    assert cliente.get(url).content.startswith(b"PK")
    assert cliente.post(rota + "/word", json=pedido).content.startswith(b"PK")
    assert cliente.post(rota + "/csv", json=pedido).headers["content-type"].startswith("text/csv")
    rota_doc = f"{rota}/projects/{p}/{doc['id']}"
    assert cliente.put(rota_doc, json=pedido).status_code == 409
    _ok(cliente.put(rota_doc, json={**pedido, "versao": 1, "entrada": {"M": 110}}))
    assert _ok(cliente.get(f"/api/v1/projects/{p}/records"))[0]["situacao"] == "superado"


def test_base_consulta_modelo_robot_e_grava_revisao_da_fonte(cliente: TestClient) -> None:
    p = _ok(cliente.post("/api/v1/projects", json={"nome": "Bases do pórtico"}))["id"]
    arquivo = json.loads((PASTA / "modelo_estrutural.json").read_text(encoding="utf-8"))
    tabelas = [("arquivos", (nome, conteudo.encode("utf-8"), "text/plain"))
               for nome, conteudo in arquivo["robot"]["arquivos"].items()]
    _ok(cliente.post(f"/api/v1/modelo/projects/{p}/import/robot", files=tabelas, data={"versao": 0}))
    rota = f"{PREFIXO}/placa_de_base/projects/{p}"
    dados = _ok(cliente.get(rota + "/sources"))
    assert dados["fontes"] == {"structural_model": 1}
    assert all(r["motivo"] and not r["campos"]["casos"] for r in dados["repasses"])
    _ok(cliente.put(f"/api/v1/modelo/projects/{p}", json={
        "versao": 1, "membros": [{"barra": b, "eixo_forte": "Momento 2", "perfil": "W 250 x 32,7"}
                                  for b in ("1", "3")],
    }))
    dados = _ok(cliente.get(rota + "/sources"))
    repasse = next(r for r in dados["repasses"] if not r["motivo"])
    assert repasse["campos"]["casos"]
    pedido = {"modo": "verificar", "entrada": {}, "nome": repasse["titulo"], "repasse": repasse["chave"]}
    doc = _ok(cliente.post(rota, json={**pedido, "fontes": dados["fontes"]}))["documento"]
    _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    _ok(cliente.put(f"/api/v1/modelo/projects/{p}", json={"versao": 2, "eixo": "Z"}))
    assert not _ok(cliente.get(rota))[0]["atual"]
    assert _ok(cliente.get(f"/api/v1/projects/{p}/records"))[0]["situacao"] == "superado"


def test_listas_fechadas_das_ligacoes_contem_o_valor_padrao() -> None:
    """Cada lista vinda do núcleo precisa aceitar o valor de partida do próprio modo."""
    from app.calculo import ligacoes_metalicas
    from app.calculo.metalica.opcoes_das_ligacoes import opcoes_das_ligacoes

    for ferramenta, modos in opcoes_das_ligacoes().items():
        catalogo = {m.modo: m for m in ligacoes_metalicas.catalogo(ferramenta)}
        for modo, listas in modos.items():
            entrada = catalogo[modo].entrada
            for campo, valores in listas.items():
                if campo in entrada and isinstance(entrada[campo], str) and entrada[campo]:
                    assert entrada[campo] in valores, (ferramenta, modo, campo)
                    assert catalogo[modo].opcoes[campo] == valores
