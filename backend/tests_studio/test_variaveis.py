"""Variáveis do projeto: uma tabela por projeto, "Usada em" e o bloqueio do memorial."""

from __future__ import annotations

import zipfile
from io import BytesIO
from typing import Any

from docx import Document
from fastapi.testclient import TestClient


def _variaveis(**valores: float | None) -> dict[str, Any]:
    """O conteúdo como a tela grava: a conta e o resultado na base."""
    return {"formato": "gbenger-studio/variaveis/v1", "variaveis": [
        {"nome": nome, "expressao": "x", "unidade": "kN", "descricao": "", "valor_base": v,
         "dimensao": [1, 0, 0] if v is not None else None, "erro": None if v is not None else "Usa X, que tem erro."}
        for nome, v in valores.items()]}


def _projeto(cliente: TestClient) -> tuple[str, str, dict[str, Any]]:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto com variáveis"}).json()
    novo = f"/api/v1/projects/{projeto['id']}/documents"
    doc = cliente.post(novo, json={"tipo": "variables", "nome": "Variáveis do projeto",
                                   "conteudo": _variaveis(F=10000.0, F_pino=2500.0)})
    assert doc.status_code == 201, doc.text
    return projeto["id"], novo, doc.json()


def _conjunto_com_variavel() -> dict[str, Any]:
    portico = {"formato": "gbenger-studio/portico/v2", "nos": [{"id": "N1", "x": 0, "y": 0}, {"id": "N2", "x": 1000, "y": 0}],
               "pecas": [{"id": "P1", "no_i": "N1", "no_j": "N2"}],
               "apoios": [{"id": "A1", "no": "N1", "tipo": "engaste"}],
               "cargas": [{"id": "F1", "tipo": "forca", "no": "N2", "fy": -2500}]}
    return {"formato": "gbenger-studio/conjunto/v1", "conjunto": {"id": "c", "nome": "c"}, "portico": portico,
            "variaveis": {"F1:intensidade": {"expressao": "F_pino", "usa": {"F_pino": 2500.0}, "valor_base": 2500.0,
                                             "valor": 2.5, "unidade": "kN", "rotulo": "Força F1: intensidade"}}}


def test_uma_tabela_de_variaveis_por_projeto(cliente: TestClient) -> None:
    _, novo, _ = _projeto(cliente)
    outra = cliente.post(novo, json={"tipo": "variables", "nome": "Outras"})
    assert outra.status_code == 409
    assert "já tem as variáveis" in outra.json()["detail"]


def test_usada_em_diz_onde_e_se_esta_em_dia(cliente: TestClient) -> None:
    projeto, novo, doc = _projeto(cliente)
    cliente.post(novo, json={"tipo": "assembly", "nome": "Braço", "conteudo": _conjunto_com_variavel()})
    usos = cliente.get(f"/api/v1/projects/{projeto}/variables/usage").json()
    assert usos == [{"documento": usos[0]["documento"], "nome_do_documento": "Braço", "tipo": "assembly",
                     "chave": "F1:intensidade", "rotulo": "Força F1: intensidade", "expressao": "F_pino",
                     "variaveis": ["F_pino"], "valor": 2.5, "unidade": "kN", "situacao": "em dia"}]

    # F sobe para 12 kN: o pino passa a 3 kN e o campo do conjunto fica desatualizado.
    mudou = cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": 1, "conteudo": _variaveis(F=12000.0, F_pino=3000.0)})
    assert mudou.status_code == 200
    assert cliente.get(f"/api/v1/projects/{projeto}/variables/usage").json()[0]["situacao"] == "desatualizado"
    recusado = cliente.post(f"/api/v1/projects/{projeto}/memorial")
    assert recusado.status_code == 409
    assert "Braço: Força F1: intensidade (=F_pino) usa variável que mudou" in recusado.json()["detail"]

    # F_pino passa a ter erro: a referência fica quebrada.
    cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": 2, "conteudo": _variaveis(F=12000.0, F_pino=None)})
    assert cliente.get(f"/api/v1/projects/{projeto}/variables/usage").json()[0]["situacao"] == "quebrado"


def test_memorial_traz_a_tabela_das_variaveis(cliente: TestClient) -> None:
    projeto, novo, _ = _projeto(cliente)
    cliente.post(novo, json={"tipo": "assembly", "nome": "Braço", "conteudo": _conjunto_com_variavel()})
    r = cliente.post(f"/api/v1/projects/{projeto}/memorial")
    assert r.status_code == 200, r.text
    arquivos = zipfile.ZipFile(BytesIO(r.content))
    assert arquivos.namelist()[:2] == ["00-indice.docx", "01-Variáveis_do_projeto.docx"]
    tabela = Document(BytesIO(arquivos.read("01-Variáveis_do_projeto.docx"))).tables[0]
    assert [[c.text for c in linha.cells][:4] for linha in tabela.rows] == [
        ["Nome", "Conta", "Unidade", "Valor (base N, mm, s)"], ["F", "x", "kN", "10000"], ["F_pino", "x", "kN", "2500"]]
    indice = Document(BytesIO(arquivos.read("00-indice.docx"))).tables[0]
    assert [c.text for c in indice.rows[1].cells][:2] == ["Variáveis do projeto", "Variáveis do projeto"]


def test_pacote_leva_as_variaveis(cliente: TestClient) -> None:
    projeto, novo, _ = _projeto(cliente)
    pacote = cliente.get(f"/api/v1/projects/{projeto}/export").json()
    assert [d["tipo"] for d in pacote["documentos"]] == ["variables"]
    copia = cliente.post("/api/v1/projects/import", json=pacote)
    assert copia.status_code == 201, copia.text
