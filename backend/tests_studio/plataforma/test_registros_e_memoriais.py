import json
from io import BytesIO
from pathlib import Path

from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy import select

from app.models.tabelas import Registro
from app.repositories.banco import sessao
from core.technical_records import SCHEMA_REGISTRO, calcular_hash_registro


def _criar(cliente: TestClient, projeto: str, tipo: str, nome: str, conteudo: dict) -> dict:
    resposta = cliente.post(
        f"{projeto}/documents", json={"tipo": tipo, "nome": nome, "conteudo": conteudo},
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def _registrar(cliente: TestClient, documento: dict) -> list[dict]:
    resposta = cliente.post(
        f"/api/v1/documents/{documento['id']}/records", json={"versao_documento": documento["versao"]},
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def _texto_do_word(dados: bytes) -> str:
    doc = Document(BytesIO(dados))
    return "\n".join(
        [p.text for p in doc.paragraphs] + [c.text for tab in doc.tables for linha in tab.rows for c in linha.cells]
    )


def test_registra_os_tres_fluxos_e_emite_word_pdf_e_trecho(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto de registro"}).json()
    caminho = f"/api/v1/projects/{projeto['id']}"
    assert cliente.get(f"{caminho}/report/pdf").status_code == 409

    avaliada = cliente.post("/api/v1/formulas/solve", json={"acoes": [{"acao": "modelo", "nome": "Fórmula própria"}]})
    assert avaliada.status_code == 200
    formula = _criar(cliente, caminho, "formula", "Conta do eixo", {"estado": avaliada.json()["estado"]})
    esboco = cliente.post("/api/v1/sections/model", json={"id": "i", "medidas": {}}).json()["esboco"]
    secao = _criar(cliente, caminho, "section", "Seção do piso", {"esboco": esboco})
    portico = {
        "formato": "gbenger-studio/conjunto/v2",
        "nos": [{"id": "A", "x": 0, "y": 0}, {"id": "B", "x": 1500, "y": 0}, {"id": "C", "x": 3000, "y": 0}],
        "pecas": [{"id": "P1", "no_i": "A", "no_j": "B", "nome": "Barra oeste"},
                  {"id": "P2", "no_i": "B", "no_j": "C", "nome": "Barra leste"}],
        "apoios": [{"id": "X", "no": "A", "tipo": "pino"}, {"id": "Y", "no": "C", "tipo": "rolete"}],
        "cargas": [{"id": "F", "tipo": "forca", "no": "B", "fy": -10000}],
    }
    estrutura = _criar(cliente, caminho, "assembly", "Viga registrada", {"portico": portico})

    reg_formula, = _registrar(cliente, formula)
    assert _registrar(cliente, formula) == [reg_formula]
    reg_secao, = _registrar(cliente, secao)
    reg_estrutura = _registrar(cliente, estrutura)
    assert {r["componente"] for r in reg_estrutura} == {"peca:P1", "peca:P2"}
    assert len(cliente.get(f"{caminho}/records").json()) == 4
    banco_iter = sessao()
    banco = next(banco_iter)
    try:
        for registro in banco.scalars(select(Registro)):
            assert registro.conteudo["schema_registro"] == SCHEMA_REGISTRO
            assert registro.conteudo["hash_calculo"] == calcular_hash_registro(registro.conteudo)
    finally:
        banco_iter.close()

    trecho_secao = cliente.get(f"{caminho}/records/{reg_secao['id']}/report/docx")
    assert trecho_secao.status_code == 200
    doc = Document(BytesIO(trecho_secao.content))
    assert len(doc.inline_shapes) > 0
    assert "Seção do piso" in _texto_do_word(trecho_secao.content)
    barra_leste = next(r for r in reg_estrutura if r["componente"] == "peca:P2")
    trecho_estrutura = cliente.get(f"{caminho}/records/{barra_leste['id']}/report/docx")
    assert trecho_estrutura.status_code == 200
    assert Document(BytesIO(trecho_estrutura.content)).inline_shapes
    assert "Forças das ligações sobre a peça" in _texto_do_word(trecho_estrutura.content)

    word = cliente.get(f"{caminho}/report/docx")
    assert word.status_code == 200
    texto = _texto_do_word(word.content)
    assert all(nome in texto for nome in ("Conta do eixo", "Barra oeste", "Barra leste", "Seção do piso"))
    pdf = cliente.get(f"{caminho}/report/pdf?somente_capitulos=true")
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert "Barra leste" in " ".join(p.extract_text() for p in PdfReader(BytesIO(pdf.content)).pages)

    url = f"/api/v1/documents/{secao['id']}"
    assert cliente.put(url, json={"versao": secao["versao"], "conteudo": {"esboco": esboco}}).status_code == 200
    assert cliente.post(f"{url}/records", json={"versao_documento": secao["versao"]}).status_code == 409
    estados = {item["id"]: item["situacao"] for item in cliente.get(f"{caminho}/records").json()}
    assert estados[reg_secao["id"]] == "superado"
    antigo = cliente.get(f"{caminho}/records/{reg_secao['id']}/report/docx")
    assert "Figuras omitidas." in _texto_do_word(antigo.content)
    assert not Document(BytesIO(antigo.content)).inline_shapes
    geral_com_pendencia = cliente.get(f"{caminho}/report/docx")
    assert geral_com_pendencia.status_code == 200
    doc_com_pendencia = Document(BytesIO(geral_com_pendencia.content))
    assert "Seção do piso (versão 1). Registro e figuras omitidos. O documento de origem está na versão 2." in (
        _texto_do_word(geral_com_pendencia.content)
    )
    assert len(doc_com_pendencia.inline_shapes) < len(Document(BytesIO(word.content)).inline_shapes)

    pacote = cliente.get(f"{caminho}/export").json()
    assert len(pacote["registros"]) == 4
    importado = cliente.post("/api/v1/projects/import", json=pacote)
    assert importado.status_code == 201, importado.text
    novo = f"/api/v1/projects/{importado.json()['projeto']['id']}"
    recuperados = cliente.get(f"{novo}/records").json()
    assert len(recuperados) == 4
    assert {r["id"] for r in recuperados}.isdisjoint(estados)
    assert [r["titulo"] for r in recuperados if r["situacao"] == "superado"] == ["Seção do piso"]


def test_conjunto_avancado_tem_trecho_por_componente(cliente: TestClient) -> None:
    arquivo = Path(__file__).resolve().parents[3] / "fixtures/exemplos/duas_molas.conjunto.json"
    conjunto = json.loads(arquivo.read_text(encoding="utf-8"))
    projeto = cliente.post("/api/v1/projects", json={"nome": "Molas"}).json()
    caminho = f"/api/v1/projects/{projeto['id']}"
    documento = _criar(cliente, caminho, "assembly", "Duas molas", {"conjunto": conjunto})
    registros = _registrar(cliente, documento)
    assert {r["componente"] for r in registros} == {"conjunto", "instancia:placa"}
    placa = next(r for r in registros if r["componente"] == "instancia:placa")
    trecho = cliente.get(f"{caminho}/records/{placa['id']}/report/docx")
    assert trecho.status_code == 200
    assert "Reações nas interfaces" in _texto_do_word(trecho.content)
