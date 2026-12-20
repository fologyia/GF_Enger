"""O memorial, a planilha e o registro da folha de fórmulas, e o Montador com fórmula por faixa."""

import io
from typing import Any

import pytest
from docx import Document
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.calculo.formulas import montador
from tests_studio.test_formulas_de_artigos import Folha
from tests_studio.test_formulas_salvas import Montagem, do_catalogo, salvar

QUEM = {"assunto": "Viga", "subtitulo": "Flexão", "fonte": "Autor (2020), p. 12", "limites": "λ ≤ 3"}
COLUNA = ("χ = se(λ <= 1,5; 0,658^(λ^2); 0,877/λ^2)", "σ_adm = χ*f_y", "σ = F/A", "σ <= σ_adm")


def baixar(cliente: TestClient, estado: dict[str, Any], formato: str, quem: Any = None) -> bytes:
    r = cliente.post(
        f"/api/v1/formulas/report/{formato}", json={"estado": estado, "identificacao": quem},
    )
    assert r.status_code == 200, r.text
    return r.content


def texto_do_word(conteudo: bytes) -> str:
    """Tudo o que se lê, também dentro das equações."""
    corpo = Document(io.BytesIO(conteudo)).element.body
    return "".join(x.text or "" for x in corpo.iter() if x.tag.endswith("}t"))


def formulas_do_excel(conteudo: bytes) -> list[str]:
    aba = load_workbook(io.BytesIO(conteudo)).active
    return [c.value for linha in aba.iter_rows() for c in linha if c.data_type == "f"]


@pytest.fixture
def coluna(cliente: TestClient) -> Folha:
    f = Folha(cliente, *COLUNA)
    for letra, valor, unidade in (("λ", 0.8, ""), ("f_y", 250, "MPa"), ("F", 100, "kN"), ("A", 1000, "mm^2")):
        f.faz(operacao="preencher", letra=letra, valor=valor, unidade=unidade)
    return f


def test_a_folha_que_termina_em_verificacao_procura_o_primeiro_lado(coluna: Folha):
    assert coluna.painel["resposta"]["nome"] == "σ"
    assert coluna.painel["resposta"]["valor"] == "100 MPa"


def test_word_da_folha(cliente: TestClient, coluna: Folha):
    lido = texto_do_word(baixar(cliente, coluna.estado, "docx", QUEM))
    for parte in ("Viga: Flexão", "Autor (2020), p. 12", "λ ≤ 3", "nos outros casos", "0,658", "Atende"):
        assert parte in lido, parte
    assert "Piecewise" not in lido and "<=" not in lido
    assert "Fonte não informada" in texto_do_word(baixar(cliente, coluna.estado, "docx"))


def test_excel_da_folha(cliente: TestClient, coluna: Folha):
    contas = formulas_do_excel(baixar(cliente, coluna.estado, "xlsx", QUEM))
    assert any("IF(v_λ<=" in c or "IF(v_lambda<=" in c for c in contas), contas
    assert any('"Atende"' in c for c in contas)


def test_o_texto_da_fonte_nao_vira_formula_do_excel(cliente: TestClient, coluna: Folha):
    contas = formulas_do_excel(baixar(cliente, coluna.estado, "xlsx", {**QUEM, "fonte": "=1+1"}))
    assert "=1+1" not in contas


def test_so_uma_verificacao_tambem_tem_memorial(cliente: TestClient):
    f = Folha(cliente, "F <= A*f_y")
    r = cliente.post("/api/v1/formulas/report/docx", json={"estado": f.estado})
    assert r.status_code == 422
    for letra, valor, unidade in (("F", 300, "kN"), ("A", 1000, "mm^2"), ("f_y", 250, "MPa")):
        f.faz(operacao="preencher", letra=letra, valor=valor, unidade=unidade)
    assert "Não atende: usa 120 %" in texto_do_word(baixar(cliente, f.estado, "docx"))
    baixar(cliente, f.estado, "xlsx")


def test_registro_do_projeto_cita_a_fonte_da_folha(coluna: Folha):
    r = montador.registrar("solidos", coluna.estado, "Coluna do artigo", QUEM)
    assert r["referencias"] == ["Autor (2020), p. 12"]
    assert r["resultados"]["σ (MPa)"] == pytest.approx(100.0)
    assert r["resultados"]["utilizacao"] == pytest.approx(100 / (250 * 0.658**0.64))
    assert r["entradas"]["F (kN)"] == pytest.approx(100.0)
    assert any(c.startswith("σ ≤ σ_adm: Atende") for c in r["criterios"])
    sem_fonte = montador.registrar("solidos", coluna.estado, "Coluna", None)
    assert sem_fonte["referencias"] == [] and "Fonte das fórmulas não informada." in sem_fonte["alertas"]


def test_montador_com_faixa_minimo_e_letras_d_e_d_maiusculo(cliente: TestClient):
    f = Folha(cliente, "k = se(d <= 20; 1; 0,8)", "σ = k*F/(D*min(d; 10))")
    bloco = do_catalogo(cliente, salvar(cliente, f, subtitulo="Com faixa")["id"])
    m = Montagem(cliente, bloco)
    m.por({"d": 16.0, "D": 50.0, "F": 10.0}, "σ")
    lido = texto_do_word(baixar(cliente, m.estado, "docx"))
    assert "Piecewise" not in lido and "nos outros casos" in lido and "mín" in lido
    planilha = load_workbook(io.BytesIO(baixar(cliente, m.estado, "xlsx")))
    nomes = [n.casefold() for n in planilha.defined_names]
    assert len(nomes) == len(set(nomes)) and {"v_d", "v_d__2"} <= set(nomes)
