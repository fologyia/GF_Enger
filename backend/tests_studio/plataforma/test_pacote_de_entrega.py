"""O pacote de entrega: o memorial e as planilhas do projeto num ZIP, com o que falta escrito."""

import zipfile
from io import BytesIO
from typing import Any

from docx import Document
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from pypdf import PdfReader

from app.modules import entrega
from tests_studio.plataforma.test_memorial_da_estrutura import _consultar
from tests_studio.plataforma.test_sequencia_da_estrutura import (
    ESQUELETO,
    SOLIDWORKS,
    _enviar,
    _mandar_ao_plano,
    _ok,
    _peca,
    _projeto,
)


def _pacote(cliente: TestClient, projeto: str, **pedido: Any) -> zipfile.ZipFile:
    resposta = cliente.post(f"{projeto}/delivery-package", json={"perfil": "completo", **pedido})
    assert resposta.is_success, resposta.text
    assert resposta.headers["content-type"] == "application/zip"
    return zipfile.ZipFile(BytesIO(resposta.content))


def test_o_pacote_leva_o_memorial_e_as_planilhas_com_as_ressalvas(cliente: TestClient) -> None:
    projeto, rota, cargas = _projeto(cliente)
    _enviar(cliente, rota, _peca())
    _enviar(cliente, rota, {n: a for n, a in SOLIDWORKS["arquivos"].items() if n != ESQUELETO})
    vista = _ok(cliente.get(rota))
    _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "aplicar_sugestoes": True}))
    for ferramenta in ("vento_estrutura_aberta", "cargas_esqueleto"):
        _mandar_ao_plano(cliente, cargas, ferramenta)
    _consultar(cliente, rota, "lista_de_material", "model_bom")

    antes = _ok(cliente.get(f"{projeto}/delivery-package"))
    assert antes["planilhas"][:2] == ["lista_de_material", "quadro_fundacoes"]
    assert {*antes["planilhas"], *antes["faltam"]} == {"lista_de_material", "quadro_fundacoes", "reacoes_nas_bases"}
    assert antes["casos_sem_resultado"] == ["PE", "W0", "W90", "W180", "W270"]

    pacote = _pacote(cliente, projeto, identificacao={"codigo": "MC-001", "revisao": "2"}, gravar=True)
    nomes = pacote.namelist()
    assert nomes[:5] == ["00-conteudo.txt", "MC-001_Rev2_memorial-geral.pdf", "MC-001_Rev2_memorial-geral.docx",
                         "MC-001_Rev2_lista-de-material.xlsx", "MC-001_Rev2_quadro-fundacoes.xlsx"]
    assert len(nomes) == 3 + len(antes["planilhas"])
    lista = load_workbook(BytesIO(pacote.read("MC-001_Rev2_lista-de-material.xlsx")))
    assert any("Peso" in str(c.value) or "Massa" in str(c.value) for folha in lista for linha in folha for c in linha)
    quadro = load_workbook(BytesIO(pacote.read("MC-001_Rev2_quadro-fundacoes.xlsx")))
    assert "Quadro" in quadro.sheetnames and quadro["Quadro"].max_row > 1
    conteudo = pacote.read("00-conteudo.txt").decode("utf-8-sig")
    assert all(nome in conteudo for nome in nomes[1:])
    assert "não trazem os casos PE, W0, W90, W180, W270" in conteudo
    # A identificação usada no pacote fica gravada, como na emissão do memorial.
    assert _ok(cliente.get(f"{projeto}/report-options"))["identificacao"]["codigo"] == "MC-001"


def test_o_cabecalho_do_memorial_traz_o_nome_do_programa(cliente: TestClient) -> None:
    projeto, rota, _ = _projeto(cliente)
    _enviar(cliente, rota, _peca())
    _consultar(cliente, rota, "lista_de_material", "model_bom")
    pacote = _pacote(cliente, projeto)
    assert pacote.namelist() == ["00-conteudo.txt", "memorial-geral.pdf", "memorial-geral.docx", "lista-de-material.xlsx"]
    pagina = PdfReader(BytesIO(pacote.read("memorial-geral.pdf"))).pages[1].extract_text()
    assert "GBEnger Studio | MEMORIAL DE CÁLCULO" in pagina
    word = Document(BytesIO(pacote.read("memorial-geral.docx")))
    cabecalho = "".join(word.sections[0].header._element.itertext())
    assert "GBEnger Studio | MEMORIAL DE CÁLCULO" in cabecalho and "TOOLKIT" not in cabecalho
    assert "Toolkit" not in f"{word.core_properties.author} {word.core_properties.comments}"


def test_sem_calculo_registrado_nao_ha_pacote(cliente: TestClient) -> None:
    projeto, _, _ = _projeto(cliente)
    assert _ok(cliente.get(f"{projeto}/delivery-package"))["planilhas"] == []
    assert cliente.post(f"{projeto}/delivery-package", json={}).status_code == 409


def test_nome_pronto_para_enviar() -> None:
    assert [entrega.prefixo(*p) for p in (("MC-001", "0"), ("MC 001/A", ""), ("", "3"))] == ["MC-001_Rev0_", "MC-001-A_", ""]
