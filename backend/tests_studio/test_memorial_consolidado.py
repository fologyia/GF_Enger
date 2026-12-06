"""Memorial consolidado do projeto (IN-002): índice com procedência, memoriais e bloqueio."""

import json
import zipfile
from io import BytesIO
from pathlib import Path

from docx import Document
from fastapi.testclient import TestClient

from app.engines import nucleo

REF_ANALISE = Path(__file__).resolve().parents[2] / "fixtures/referencias/analise_sobre_desenho.json"


def _paragrafos(dados: bytes) -> list[str]:
    return [p.text for p in Document(BytesIO(dados)).paragraphs]


def test_memorial_consolidado_reune_os_memoriais_e_bloqueia_vinculo_desatualizado(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto do memorial", "responsavel": "Eng."}).json()
    novo = f"/api/v1/projects/{projeto['id']}/documents"
    vazio = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert vazio.status_code == 409

    esboco = cliente.post("/api/v1/sections/model", json={"id": "i"}).json()["esboco"]
    secao = cliente.post(novo, json={"tipo": "section", "nome": "Seção I",
                                     "conteudo": {"formato": "gbenger-studio/secao/v1", "esboco": esboco}}).json()
    estado = cliente.post("/api/v1/formulas/solve", json={"acoes": [
        {"acao": "modelo", "nome": "Eixo: estática e fadiga"}]}).json()["estado"]
    referencias = {"n1": {"documento": secao["id"], "nome": "Seção I", "versao": secao["versao"]}}
    cliente.post(novo, json={"tipo": "formula", "nome": "Eixo", "conteudo": {
        "formato": "gbenger-studio/documento-formula/v1", "parte": "solidos", "estado": estado,
        "referencias": referencias}}).json()
    marca = json.loads(REF_ANALISE.read_text(encoding="utf-8"))["cenarios"][0]["marca"]
    cliente.post(novo, json={"tipo": "drawing", "nome": "Desenho", "conteudo": {
        "formato": "gbenger-studio/analise-desenho/v1", "estado": {"fundo": None, "marcas": [marca], "escala": None}}})

    r = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert r.status_code == 200, r.text
    assert r.headers["content-disposition"] == 'attachment; filename="memorial-consolidado.zip"'
    arquivos = zipfile.ZipFile(BytesIO(r.content))
    assert arquivos.namelist() == [
        "00-indice.docx", "01-Eixo.docx", "01-Eixo.xlsx", "02-Desenho.docx", "03-Seção_I.docx", "03-Seção_I.png",
    ]
    indice = Document(BytesIO(arquivos.read("00-indice.docx")))
    texto = "\n".join(p.text for p in indice.paragraphs)
    assert "Memorial consolidado — Projeto do memorial" in texto
    assert f"no commit {nucleo.procedencia()['commit_nucleo']}" in texto
    linhas = [[c.text for c in linha.cells] for linha in indice.tables[0].rows]
    assert [l[:3] for l in linhas[1:]] == [
        ["Eixo", "Montador de fórmulas", "1"], ["Desenho", "Análise sobre desenho", "1"],
        ["Seção I", "Desenhar seção", "1"]]
    # Cada memorial é o mesmo que o botão de cada ferramenta gera.
    individual = cliente.post("/api/v1/sections/report/docx", json={"esboco": esboco}).content
    assert _paragrafos(arquivos.read("03-Seção_I.docx")) == _paragrafos(individual)
    word = cliente.post("/api/v1/formulas/report/docx", json={"estado": estado}).content
    assert _paragrafos(arquivos.read("01-Eixo.docx")) == _paragrafos(word)

    # A seção muda depois de escolhida: o memorial não sai como atual.
    cliente.put(f"/api/v1/documents/{secao['id']}", json={"versao": secao["versao"], "conteudo": {
        "formato": "gbenger-studio/secao/v1", "esboco": esboco}})
    recusado = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert recusado.status_code == 409
    assert "a seção Seção I mudou depois de escolhida (versão 1 → 2)" in recusado.json()["detail"]


def test_montagem_sem_resposta_completa_entra_no_indice_com_o_motivo(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto incompleto"}).json()
    grafo = {"nos": [{"id": "n1", "tipo": "desenhada", "opcoes": {}, "x": 0, "y": 0}], "fios": []}
    estado = cliente.post("/api/v1/formulas/solve", json={"acoes": [
        {"acao": "limpar"}, {"acao": "grafo", "grafo": grafo}]}).json()["estado"]
    novo = f"/api/v1/projects/{projeto['id']}/documents"
    cliente.post(novo, json={"tipo": "formula", "nome": "Incompleta", "conteudo": {"estado": estado}})
    esboco = cliente.post("/api/v1/sections/model", json={"id": "i"}).json()["esboco"]
    cliente.post(novo, json={"tipo": "section", "nome": "Seção", "conteudo": {"esboco": esboco}})
    r = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert r.status_code == 200, r.text
    arquivos = zipfile.ZipFile(BytesIO(r.content))
    assert arquivos.namelist() == ["00-indice.docx", "02-Seção.docx", "02-Seção.png"]
    linhas = [[c.text for c in linha.cells] for linha in Document(BytesIO(arquivos.read("00-indice.docx"))).tables[0].rows]
    assert linhas[1][4] == "não entra: Preencha todos os valores da montagem para baixar o relatório."
