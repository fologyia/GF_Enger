"""A API de Análise sobre desenho reproduz as marcas da tela original."""

import json
from io import BytesIO, StringIO
from pathlib import Path

import ezdxf
import pytest
from docx import Document
from fastapi.testclient import TestClient
from PIL import Image

from tests.test_analise_com_esboco import SECAO, _marca_da_chapa, _salvar

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/analise_sobre_desenho.json"
BASE = "/api/v1/drawing-analysis"


def test_criacao_e_avaliacao_das_marcas_reproduzem_a_tela_original(cliente: TestClient) -> None:
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))
    resposta = cliente.post(f"{BASE}/evaluate", json={"marcas": ref["edicao"]["marcas"]})
    assert resposta.status_code == 200, resposta.text
    # O Studio acrescenta à marca a peça de "O que é isto?", as variáveis e as origens (vazias aqui).
    marca = resposta.json()[0]["marca"]
    assert {k: marca.pop(k) for k in ("variante", "vinculos", "origens")} == {
        "variante": "", "vinculos": {}, "origens": {},
    }
    assert marca == ref["marca_nova"]
    for cenario in ref["cenarios"]:
        resposta = cliente.post(f"{BASE}/evaluate", json={"marcas": [cenario["marca"]]})
        assert resposta.status_code == 200, resposta.text
        calculada = resposta.json()[0]
        assert calculada["resultado"] == cenario["resultado"], cenario["nome"]
        assert calculada["rotulo"] == cenario["rotulo"]
        if cenario["nome"] == "nota":
            assert not calculada["campos"]
        else:
            assert calculada["campos"]


def test_fundo_importado_e_word_da_analise(cliente: TestClient) -> None:
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))
    imagem = BytesIO()
    Image.new("RGB", (ref["fundo"]["largura"], ref["fundo"]["altura"]), "white").save(imagem, format="PNG")
    resposta = cliente.post(f"{BASE}/background/import", files={
        "arquivo": (ref["fundo"]["nome"], imagem.getvalue(), "image/png"),
    })
    assert resposta.status_code == 200, resposta.text
    fundo = resposta.json()["fundo"]
    assert {k: fundo[k] for k in ref["fundo"]} == ref["fundo"]
    assert resposta.json()["escala"] is None
    relatorio = cliente.post(f"{BASE}/report", json={
        "fundo": fundo, "escala": ref["edicao"]["escala"],
        "marcas": [ref["cenarios"][-1]["marca"]],
    })
    assert relatorio.status_code == 200, relatorio.text
    doc = Document(BytesIO(relatorio.content))
    texto = "\n".join(p.text for p in doc.paragraphs)
    assert "Escala do desenho: 0,5 mm por unidade." in texto
    assert "Verificar a ligação" in texto
    assert len(doc.inline_shapes) == 1


def test_pedido_invalido_de_marca_e_fundo(cliente: TestClient) -> None:
    marca = {"id": "m1", "x": 0, "y": 0}
    assert cliente.post(f"{BASE}/evaluate", json={"marcas": [marca, marca]}).status_code == 422
    assert cliente.post(f"{BASE}/background/paste", json={"imagem": "texto"}).status_code == 422
    assert cliente.post(f"{BASE}/report", json={}).status_code == 422
    assert cliente.post(f"{BASE}/report", json={"marcas": [marca], "fundo": {
        "tipo": "dxf", "nome": "Sem raio", "curvas": [{"tipo": "circulo", "c": [0, 0]}],
    }}).status_code == 422


def test_pdf_com_paginas_e_dxf_com_coordenadas_em_mm(cliente: TestClient) -> None:
    pdf = BytesIO()
    Image.new("RGB", (60, 40), "white").save(
        pdf, format="PDF", save_all=True, append_images=[Image.new("RGB", (80, 50), "white")],
    )
    arquivo = {"arquivo": ("desenhos.pdf", pdf.getvalue(), "application/pdf")}
    resposta = cliente.post(f"{BASE}/background/import?pagina=2", files=arquivo)
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["paginas"] == 2
    assert resposta.json()["pagina"] == 2
    assert resposta.json()["fundo"]["nome"].endswith("página 2")
    assert cliente.post(f"{BASE}/background/import?pagina=3", files=arquivo).status_code == 422

    dxf = ezdxf.new()
    dxf.units = ezdxf.units.M
    dxf.modelspace().add_circle((0.03, 0.04), radius=0.01)
    texto = StringIO()
    dxf.write(texto)
    resposta = cliente.post(f"{BASE}/background/import", files={
        "arquivo": ("furo.dxf", texto.getvalue().encode(), "application/dxf"),
    })
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["escala"] == 1.0
    assert resposta.json()["fundo"]["curvas"][0]["r"] == pytest.approx(10.0)


def test_esboco_de_fundo_atualiza_a_medida_e_busca_o_limite(cliente: TestClient) -> None:
    _salvar()
    fontes = cliente.get(f"{BASE}/sources").json()
    assert SECAO in fontes["esbocos"]
    resposta = cliente.post(f"{BASE}/background/sketch", json={"nome": SECAO, "letras": {"d": 12}})
    assert resposta.status_code == 200, resposta.text
    fundo = resposta.json()["fundo"]
    assert resposta.json()["escala"] == 1.0
    marca = _marca_da_chapa().como_dicionario()
    resposta = cliente.post(f"{BASE}/evaluate", json={"fundo": fundo, "marcas": [marca]})
    assert resposta.status_code == 200, resposta.text
    campo = next(c for c in resposta.json()[0]["campos"] if c["chave"] == "d_f")
    assert campo["valor"] == pytest.approx(12.0)
    assert campo["ligada"] == "d"
    limite = cliente.post(f"{BASE}/sketch/limit", json={"marca": marca, "secao": SECAO, "letra": "d"})
    assert limite.status_code == 200, limite.text
    assert limite.json()["seguro"] == pytest.approx(20.3)


def test_abrir_no_montador_leva_o_mesmo_que_a_tela_original(cliente: TestClient) -> None:
    """``_abrir_no_montador``: modelo, valores, letra pedida e adotado iguais aos do original."""
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))
    for cenario in ref["cenarios"]:
        pedido = {"marcas": [cenario["marca"]], "marca": cenario["marca"]["id"]}
        resposta = cliente.post(f"{BASE}/to-assembly", json=pedido)
        if "montador" not in cenario:
            assert resposta.status_code == 422
            continue
        assert resposta.status_code == 200, resposta.text
        assert resposta.json() == cenario["montador"], cenario["nome"]
        levado = resposta.json()
        conta = cliente.post("/api/v1/formulas/solve", json={"acoes": [{
            "acao": "abrir_com_valores", "nome": levado["modelo"], "valores": levado["valores"],
            "chave": levado["alvo"], "valor": levado["adotado"],
        }]})
        assert conta.status_code == 200, conta.text
        estado = conta.json()["estado"]
        assert estado["valores"] == levado["valores"]
        assert (estado["alvo"], estado["adotado"]) == (levado["alvo"], levado["adotado"])
