from io import BytesIO
from zipfile import ZipFile

from docx import Document
from fastapi.testclient import TestClient

from app.calculo import cenas
from core import cena_3d as c3
from core import cena_3d_png

ROTA = "/api/v1/modelo/scenes"


def test_json_preserva_a_cena_nativa_e_a_orientacao_dos_perfis(cliente: TestClient) -> None:
    cena = cenas.exemplo()
    original = c3.cena_para_dicionario(cena)
    resposta = cliente.get(f"{ROTA}/example")
    assert resposta.status_code == 200, resposta.text
    saida = resposta.json()
    assert saida["cena"] == original
    assert len(saida["perfis"]) == 2
    for barra, varredura in zip(cena.barras, saida["varreduras"], strict=True):
        assert barra.secao is not None
        eixo = c3._unitario(c3._sub(barra.fim, barra.inicio))
        assert eixo is not None
        mesa, alma = c3._base_da_secao(eixo, barra.alma)
        assert varredura["mesa"] == list(mesa)
        assert varredura["alma"] == list(alma)
        assert saida["perfis"][varredura["perfil"]] == [list(p) for p in barra.secao.contorno()]
    assert cliente.post(ROTA, json=original).json() == saida

    dados = c3.cena_para_dicionario(c3.Cena(
        barras=(c3.BarraCena("Sem comprimento", (0., 0., 0.), (0., 0., 0.)),),
    ))
    limpa = cliente.post(ROTA, json=dados)
    assert limpa.status_code == 200
    assert limpa.json()["cena"]["barras"] == []
    assert "Sem comprimento" in limpa.json()["avisos"][0]
    assert cliente.post(ROTA, json={"barras": [["Dado incompleto"]]}).status_code == 422


def test_a_vista_do_word_usa_exatamente_o_png_nativo(cliente: TestClient) -> None:
    cena = cliente.get(f"{ROTA}/example").json()["cena"]
    resposta = cliente.post(f"{ROTA}/report/docx", json={"cena": cena, "azimute": -90, "elevacao": 40})
    assert resposta.status_code == 200, resposta.text
    documento = Document(BytesIO(resposta.content))
    assert any(p.text == cena["titulo"] for p in documento.paragraphs)
    with ZipFile(BytesIO(resposta.content)) as docx:
        imagens = [arq for arq in docx.namelist() if arq.startswith("word/media/")]
        assert len(imagens) == 1
        desenho = c3.projetar(c3.cena_de_dicionario(cena), azimute=-90, elevacao=40)
        assert docx.read(imagens[0]) == cena_3d_png.png_da_cena(desenho)
