"""Memorial do conjunto (E7): o Word com premissas, esquema, resultados, procedência e limitações,
a entrada dele no memorial consolidado e o vínculo de versão da peça com a seção do projeto."""

from __future__ import annotations

import json
import zipfile
from io import BytesIO
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient

from app.modules.conjuntos import memorial
from app.schemas import conjuntos as c
from app.schemas import portico as pt

EXEMPLO = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/exemplos/viga_pinos_chapas.conjunto.json").read_text(encoding="utf-8")
)
#: Viga Gerber: engaste em A, pino em B (1 m), rolete em C (2 m) e 10 kN a 0,5 m de B.
GERBER = {
    "formato": "gbenger-studio/conjunto/v2",
    "nos": [{"id": "N1", "x": 0, "y": 0}, {"id": "N2", "x": 1000, "y": 0, "ligacao": "pino"}, {"id": "N3", "x": 2000, "y": 0}],
    "pecas": [{"id": "P1", "nome": "Balanço", "no_i": "N1", "no_j": "N2"}, {"id": "P2", "nome": "Apoiada", "no_i": "N2", "no_j": "N3"}],
    "apoios": [{"id": "A1", "no": "N1", "tipo": "engaste"}, {"id": "A2", "no": "N3", "tipo": "rolete"}],
    "cargas": [{"id": "F1", "tipo": "forca", "peca": "P2", "s": 500, "fy": -10000}],
}


def _texto(dados: bytes) -> str:
    doc = Document(BytesIO(dados))
    partes = [p.text for p in doc.paragraphs]
    for tabela in doc.tables:
        partes += [celula.text for linha in tabela.rows for celula in linha.cells]
    return "\n".join(partes)


def test_memorial_do_modelo_das_tabelas_traz_a_solucao_global() -> None:
    dados = memorial.gerar("Viga com pinos", 3, None, c.Conjunto.model_validate(EXEMPLO))
    texto = _texto(dados)
    assert "Versão do documento: 3" in texto and "commit" in texto
    assert "Equilíbrio determinado" in texto
    assert "35·λ kN" in texto and "25·λ kN" in texto
    assert "λ = 1,4" in texto
    assert "chapaA (Esmagamento da chapa A)" in texto
    assert "Limitações" in texto and "dados à mão" not in texto  # os critérios do exemplo têm modelo


def test_memorial_do_conjunto_desenhado_tem_esquema_e_reacoes() -> None:
    dados = memorial.gerar("Gerber", None, pt.Portico.model_validate(GERBER), None)
    doc = Document(BytesIO(dados))
    assert len(doc.inline_shapes) == 2  # o esquema e os diagramas
    texto = _texto(dados)
    assert "isostático" in texto
    # R_A = R_C = 5 kN e M_A = 5 kN·m.
    assert "Balanço" in texto and "Apoiada" in texto
    tabelas = [[[celula.text for celula in linha.cells] for linha in tabela.rows] for tabela in doc.tables]
    linhas = next(tb for tb in tabelas if tb[0] == ["Apoio", "Nó", "Rx (kN)", "Ry (kN)", "M (kN·m)"])
    a1 = next(linha for linha in linhas if linha[0] == "A1")
    assert float(a1[3].replace(",", ".")) == pytest.approx(5) and abs(float(a1[4].replace(",", "."))) == pytest.approx(5)
    assert "Peça sem seção" in texto  # nenhuma peça tem seção


def test_memorial_vazio_e_recusado() -> None:
    with pytest.raises(ValueError, match="vazio"):
        memorial.gerar("Vazio", 1, pt.Portico(), None)


def test_api_do_memorial(cliente: TestClient) -> None:
    r = cliente.post("/api/v1/assemblies/report/docx", json={"nome": "Os dois", "versao": 2, "portico": GERBER,
                                                             "conjunto": EXEMPLO})
    assert r.status_code == 200, r.text
    texto = _texto(r.content)
    assert "Estrutura desenhada" in texto and "Modelo das tabelas" in texto
    assert cliente.post("/api/v1/assemblies/report/docx", json={"nome": "x"}).status_code == 422


def test_consolidado_traz_o_conjunto_e_bloqueia_a_secao_da_peca_desatualizada(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto com conjunto"}).json()
    novo = f"/api/v1/projects/{projeto['id']}/documents"
    esboco = cliente.post("/api/v1/sections/model", json={"id": "i"}).json()["esboco"]
    secao = cliente.post(novo, json={"tipo": "section", "nome": "Seção I",
                                     "conteudo": {"formato": "gbenger-studio/secao/v1", "esboco": esboco}}).json()
    portico = json.loads(json.dumps(GERBER))
    portico["pecas"][0]["secao"] = {"nome": "Seção I", "origem": "secao", "area_mm2": 1000, "inercia_mm4": 1e6,
                                    "documento": secao["id"], "versao": secao["versao"]}
    cliente.post(novo, json={"tipo": "assembly", "nome": "Gerber", "conteudo": {
        "formato": "gbenger-studio/conjunto/v1", "conjunto": {"id": "c", "nome": "c"}, "portico": portico}})

    r = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert r.status_code == 200, r.text
    arquivos = zipfile.ZipFile(BytesIO(r.content))
    nomes = arquivos.namelist()
    conjunto = next(n for n in nomes if n.endswith("Gerber.docx"))
    assert "Estrutura desenhada" in _texto(arquivos.read(conjunto))

    # A seção muda depois de ir para a peça: o memorial não sai como atual.
    cliente.put(f"/api/v1/documents/{secao['id']}", json={"versao": secao["versao"], "conteudo": {
        "formato": "gbenger-studio/secao/v1", "esboco": esboco}})
    recusado = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert recusado.status_code == 409
    assert "Gerber: a seção Seção I mudou depois de escolhida (versão 1 → 2)" in recusado.json()["detail"]
