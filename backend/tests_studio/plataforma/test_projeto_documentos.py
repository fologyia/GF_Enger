"""Paridade e integração da carteira, base, validação e execução entre revisões."""

import json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from fastapi.testclient import TestClient

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/projeto_documentos.json").read_text(encoding="utf-8")
)


def _projeto(cliente: TestClient) -> str:
    dados = REFERENCIA["projeto"]
    r = cliente.post("/api/v1/projects", json={"nome": dados["nome"], "responsavel": dados["responsavel"]})
    assert r.status_code == 201, r.text
    return f"/api/v1/projects/{r.json()['id']}"


def _resultado(resposta):
    assert resposta.is_success, resposta.text
    return resposta.json()


def _base(cliente: TestClient, url: str, versao: int = 0, **campos):
    padrao = _resultado(cliente.get(f"{url}/design-basis"))["padroes"]["anglo"]
    return _resultado(cliente.put(f"{url}/design-basis", json={"versao": versao, "base": {**padrao, **campos}}))


def test_carteira_revisa_base_planejamento_e_validacao(cliente: TestClient) -> None:
    url = _projeto(cliente)
    painel = _resultado(cliente.get(f"{url}/dashboard"))
    assert painel["integridade"]["contagem"] == REFERENCIA["integridade"]
    assert painel["validacao"]["prontidao"] == REFERENCIA["prontidao"]
    assert painel["validacao"]["contagens"] == REFERENCIA["severidades"]
    assert painel["transicoes"] == REFERENCIA["transicoes"]
    assert [{k: p[k] for k in ("feito", "texto")} for p in painel["roteiro"]["passos"]] == REFERENCIA["roteiro"]
    base = _base(cliente, url)
    assert {**base["base"], "atualizado_em": ""} == REFERENCIA["base"]
    assert base["resumo"]["q_kN_m2"] == REFERENCIA["q_a_10_m"]
    assert {k: base["resumo"][k] for k in REFERENCIA["limite"]} == REFERENCIA["limite"]
    assert base["cena"]["cena"]["barras"]
    assert cliente.put(f"{url}/design-basis", json={"versao": 0, "base": base["base"]}).status_code == 409
    painel = _resultado(cliente.put(f"{url}/planning", json={
        "versao": 0, "planejamento": {"prioridade": "Alta", "progresso_manual": 25},
    }))
    carteira = _resultado(cliente.get("/api/v1/projects/portfolio"))["projetos"][0]
    assert carteira["progresso"] == REFERENCIA["carteira"]["progresso"]
    assert carteira["prioridade"] == REFERENCIA["carteira"]["prioridade"]
    versao = painel["documento"]["versao"]
    painel = _resultado(cliente.post(f"{url}/tasks", json={"versao": versao, "tarefa": {
        "titulo": "Revisar o modelo", "prazo": "2099-10-12", "prioridade": "Alta", "horas_previstas": 3,
    }}))
    assert _resultado(cliente.get("/api/v1/projects/portfolio"))["agenda"][0]["titulo"] == "Revisar o modelo"
    assert cliente.put(f"{url}/workflow", json={
        "versao": painel["documento"]["versao"], "destino": "Em verificação",
    }).status_code == 409
    achado = painel["validacao"]["achados"][0]
    painel = _resultado(cliente.post(f"{url}/checklist/findings", json={
        "versao": painel["documento"]["versao"], "chave": achado["chave"],
    }))
    assert painel["checklist"][0]["origem_validacao"] == achado["chave"]
    painel = _resultado(cliente.post(f"{url}/checklist/templates", json={
        "versao": painel["documento"]["versao"], "modelo": painel["modelos_checklist"][0]["id"],
    }))
    assert len(painel["checklist"]) > 1
    painel = _resultado(cliente.put(f"{url}/project-data", json={
        "versao": painel["documento"]["versao"], "cadastro": {"codigo": "G-001"},
    }))
    painel = _resultado(cliente.post(f"{url}/project-revisions", json={
        "versao": painel["documento"]["versao"], "motivo": "Cadastro e base de referência",
    }))
    revisoes = _resultado(cliente.get(f"/api/v1/documents/{painel['documento']['id']}/revisions"))
    numero = revisoes[-1]["numero"]
    painel = _resultado(cliente.put(f"{url}/project-data", json={
        "versao": painel["documento"]["versao"], "cadastro": {"codigo": "G-002"},
    }))
    diferencas = _resultado(cliente.get(f"{url}/project-revisions/{numero}/compare"))["diferencas"]
    assert REFERENCIA["diferencas"][0] in diferencas
    _base(cliente, url, versao=base["documento"]["versao"], local="Local alterado")
    restaurado = _resultado(cliente.post(f"{url}/project-revisions/restore", json={
        "versao": painel["documento"]["versao"], "numero": numero, "motivo": "Voltar à base de referência",
    }))
    assert restaurado["cadastro"]["codigo"] == "G-001"
    assert _resultado(cliente.get(f"{url}/design-basis"))["base"]["local"] == REFERENCIA["base"]["local"]


def test_capitulo_externo_emite_word_e_entra_no_projeto(cliente: TestClient) -> None:
    url = _projeto(cliente)
    capitulo = {
        "titulo": "Cálculo de fornecedor", "preenchimento": "Informado", "resultado_tecnico": "Atende",
        "responsavel": "Equipe de ensaios", "documento": "Relatório F-45", "metodo": "Ensaio de oficina",
        "resultados": REFERENCIA["modelo_externo"]["grandezas"],
    }
    externos = _resultado(cliente.post(f"{url}/external-calculations", json={"versao": 0, "capitulo": capitulo}))
    doc = externos["documentos"][0]["documento"]
    assert cliente.post(f"{url}/external-calculations", json={
        "versao": 0, "capitulo": {**capitulo, "resultados": []},
    }).status_code == 422
    registrados = _resultado(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    registro = registrados[0]
    assert registro["situacao"] == "atual"
    word = cliente.get(f"{url}/records/{registro['id']}/report/docx")
    assert word.status_code == 200
    xml = ZipFile(BytesIO(word.content)).read("word/document.xml").decode("utf-8")
    assert "Cálculo de fornecedor" in xml
    relatorio = cliente.get(f"{url}/report/docx")
    assert relatorio.status_code == 200
    xml = ZipFile(BytesIO(relatorio.content)).read("word/document.xml").decode("utf-8")
    assert "Cálculo de fornecedor" in xml and "Deslocamento" in xml
    duplicados = _resultado(cliente.post(f"{url}/external-calculations/{doc['id']}/duplicate", json={
        "versao": doc["versao"], "capitulo": {**capitulo, "titulo": "Outra peça"},
    }))
    assert duplicados["documentos"][-1]["capitulo"]["resultado_tecnico"] == "Pendente"
    assert not duplicados["documentos"][-1]["capitulo"]["resultados"][0]["valor"]


def test_recalcula_vinculo_dinamico_bloqueia_ciclo_e_preserva_vinculos_no_backup(cliente: TestClient) -> None:
    url = _projeto(cliente)
    _base(cliente, url)
    variaveis = {"variaveis": [{"nome": "altura", "valor_base": 8000, "dimensao": [0, 1, 0], "unidade": "m"}]}
    var = _resultado(cliente.post(f"{url}/documents", json={"tipo": "variables", "nome": "Variáveis", "conteudo": variaveis}))
    grafo = _resultado(cliente.post(f"{url}/linked-checks", json={"versao": 0, "nome": "A", "altura_m": 6, "pisos": 1}))
    a = next(iter(grafo["resultados"]))
    grafo = _resultado(cliente.post(f"{url}/linked-checks", json={"versao": 1, "nome": "B", "altura_m": 6, "pisos": 1}))
    b = next(x for x in grafo["resultados"] if x != a)
    pedido = {
        "versao": 2, "destino": a, "entrada": "altura_m", "modo": "dinamico", "revisao": 1,
        "origem": {"tipo": "documento", "id": var["id"], "caminho": "variaveis/altura"},
    }
    grafo = _resultado(cliente.post(f"{url}/document-links", json=pedido))
    fonte_a = next(x for x in grafo["fontes"] if x["origem"]["id"] == a and x["origem"]["caminho"] == "entradas/altura_m")
    grafo = _resultado(cliente.post(f"{url}/document-links", json={
        **pedido, "versao": 3, "destino": b, "origem": fonte_a["origem"], "revisao": fonte_a["revisao"],
    }))
    fonte_b = next(x for x in grafo["fontes"] if x["origem"]["id"] == b and x["origem"]["caminho"] == "entradas/altura_m")
    ciclo = cliente.post(f"{url}/document-links", json={
        **pedido, "versao": 4, "origem": fonte_b["origem"], "revisao": fonte_b["revisao"],
    })
    assert ciclo.status_code == 409
    assert ciclo.json()["codigo"] == "ciclo_de_documentos"
    grafo = _resultado(cliente.post(f"{url}/document-links/run", json={"versao": 4, "documento_id": b}))
    assert grafo["resultados"][a]["resultado"]["deslocamento_mm"] == 20
    base_b = _resultado(cliente.get(f"/api/v1/documents/{b}"))
    _resultado(cliente.post(f"/api/v1/documents/{b}/records", json={"versao_documento": base_b["versao"]}))
    variaveis["variaveis"][0]["valor_base"] = 12000
    _resultado(cliente.put(f"/api/v1/documents/{var['id']}", json={"versao": 1, "conteudo": variaveis}))
    grafo = _resultado(cliente.get(f"{url}/document-links"))
    assert all(item["situacao"] == "desatualizado" for item in grafo["vinculos"])
    assert _resultado(cliente.get(f"{url}/records"))[0]["situacao"] == "superado"
    assert cliente.get(f"{url}/report/docx").status_code == 409
    grafo = _resultado(cliente.post(f"{url}/document-links/run", json={"versao": 5, "documento_id": b}))
    assert grafo["resultados"][a]["resultado"]["deslocamento_mm"] == 30
    assert all(item["situacao"] == "em_dia" for item in grafo["vinculos"])
    pacote = _resultado(cliente.get(f"{url}/export"))
    restaurado = _resultado(cliente.post("/api/v1/projects/import", json=pacote))["projeto"]["id"]
    importado = _resultado(cliente.get(f"/api/v1/projects/{restaurado}/document-links"))
    assert all(not item["desatualizado"] for item in importado["resultados"].values())
    assert grafo["resultados"].keys().isdisjoint(importado["resultados"])
