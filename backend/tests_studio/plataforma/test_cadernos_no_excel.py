"""O caderno em .xlsx: a fórmula viva com o valor junto; e a leitura de uma planilha, célula a célula."""

import json
from datetime import date
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook

DADOS = Path(__file__).resolve().parents[3] / "frontend" / "tests" / "unit" / "dados"


def _planilha() -> dict[str, object]:
    return {
        "nome": "Prova", "nomes": [{"nome": "Preço", "onde": "Contas!$B$2"}],
        "folhas": [
            {"nome": "Contas", "larguras": [20, 12], "congelar": 1, "celulas": [
                {"l": 1, "c": 0, "v": "Nome", "e": "cabeca"}, {"l": 2, "c": 0, "v": "Preço"},
                {"l": 2, "c": 1, "v": 9.8, "n": '"R$" #,##0.00', "e": "dado"}, {"l": 3, "c": 0, "v": "=1+1"},
                {"l": 3, "c": 1, "v": 19.6, "f": "Preço*2", "e": "conta"}, {"l": 4, "c": 1, "v": "a<b", "f": '"a<"&"b"'},
                {"l": 5, "c": 1, "v": True, "f": "Preço>1"}]},
            {"nome": "Peças do mês", "larguras": [10], "filtro": "A1:A3", "cores": "A2:A3", "celulas": [
                {"l": 1, "c": 0, "v": "Peso (kg)"}, {"l": 2, "c": 0, "v": 0.1, "f": "1/10"}, {"l": 3, "c": 0, "v": 3}]}],
    }


def test_baixar_leva_a_formula_e_o_valor(cliente: TestClient) -> None:
    resposta = cliente.post("/api/v1/notebooks/excel", json=_planilha())
    assert resposta.status_code == 200, resposta.text
    formulas, valores = load_workbook(BytesIO(resposta.content)), load_workbook(BytesIO(resposta.content), data_only=True)
    assert formulas.sheetnames == ["Contas", "Peças do mês"]
    assert [formulas["Contas"][f"B{n}"].value for n in (2, 3, 4, 5)] == [9.8, "=Preço*2", '="a<"&"b"', "=Preço>1"]
    # Quem abre no celular vê os resultados sem recalcular.
    assert [valores["Contas"][f"B{n}"].value for n in (2, 3, 4, 5)] == [9.8, 19.6, "a<b", True]
    assert valores["Peças do mês"]["A2"].value == 0.1
    assert formulas["Contas"]["B2"].number_format == '"R$" #,##0.00'
    assert formulas.defined_names["Preço"].attr_text == "Contas!$B$2"
    # Um texto que começa com "=" continua texto, e não vira fórmula.
    assert formulas["Contas"]["A3"].data_type == "s"


@pytest.mark.parametrize("nome", ["a/b", "x" * 32, ""])
def test_nome_de_aba_que_o_excel_recusa_nem_sai_daqui(cliente: TestClient, nome: str) -> None:
    pedido = _planilha()
    pedido["folhas"][0]["nome"] = nome  # type: ignore[index]
    assert cliente.post("/api/v1/notebooks/excel", json=pedido).status_code == 422


def _enviar(cliente: TestClient, dados: bytes, nome: str = "orçamento.xlsx"):  # type: ignore[no-untyped-def]
    return cliente.post("/api/v1/notebooks/read-excel", files={"arquivo": (nome, dados)})


def test_ler_devolve_valor_formula_formato_e_data(cliente: TestClient) -> None:
    livro = Workbook()
    aba = livro.active
    assert aba is not None
    aba.title = "Conta"
    aba["A1"], aba["B1"], aba["A2"], aba["B2"] = "Taxa", 0.05, "Dia", date(2026, 12, 22)
    aba["B1"].number_format = "0%"
    aba["B3"] = "=B1*2"
    livro.create_sheet("Vazia")
    arquivo = BytesIO()
    livro.save(arquivo)
    lida = _enviar(cliente, arquivo.getvalue()).json()
    assert lida["nome"] == "orçamento"
    assert [a["nome"] for a in lida["abas"]] == ["Conta"]
    celulas = {(c["l"], c["c"]): c for c in lida["abas"][0]["celulas"]}
    assert celulas[1, 1] == {"l": 1, "c": 1, "v": 0.05, "f": None, "n": "0%", "d": False}
    assert celulas[2, 1]["v"] == 46378 and celulas[2, 1]["d"] is True
    assert celulas[3, 1]["f"] == "B1*2"


def test_a_planilha_baixada_volta_inteira(cliente: TestClient) -> None:
    lida = _enviar(cliente, cliente.post("/api/v1/notebooks/excel", json=_planilha()).content).json()
    contas = {(c["l"], c["c"]): c for c in lida["abas"][0]["celulas"]}
    assert (contas[3, 1]["f"], contas[3, 1]["v"]) == ("Preço*2", 19.6)
    assert lida["nomes"] == [{"nome": "Preço", "onde": "Contas!$B$2"}]


def test_arquivo_que_nao_e_planilha_e_arquivo_bomba_sao_recusados(cliente: TestClient) -> None:
    for dados in (b"", b"nada", b"\xd0\xcf\x11\xe0 senha"):
        resposta = _enviar(cliente, dados)
        assert (resposta.status_code, resposta.json()["codigo"]) == (422, "planilha_nao_lida")
    bomba = BytesIO()
    with ZipFile(bomba, "w", ZIP_DEFLATED) as zip_:
        zip_.writestr("xl/workbook.xml", b"0" * (301 * 1024 * 1024))
    resposta = _enviar(cliente, bomba.getvalue())
    assert (resposta.status_code, resposta.json()["codigo"]) == (413, "planilha_grande")
    outro = BytesIO()
    with ZipFile(outro, "w") as zip_:
        zip_.writestr("word/document.xml", "<x/>")
    assert _enviar(cliente, outro.getvalue()).status_code == 422


def test_as_planilhas_de_exemplo_dos_testes_da_tela_saem_deste_leitor() -> None:
    """Os `*-lido.json` são a resposta do leitor: se o formato mudar, eles têm de ser refeitos."""
    lida = json.loads((DADOS / "financiamento-lido.json").read_text(encoding="utf-8"))
    assert {k for a in lida["abas"] for c in a["celulas"] for k in c} <= {"l", "c", "v", "f", "n", "d"}
