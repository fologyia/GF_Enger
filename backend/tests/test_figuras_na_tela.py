# Derivado de tests/test_figuras_na_tela.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 10 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Tamanho das figuras: branco aparado, dobro de pixels e nada esticado na tela."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from core import beam_charts as bc
from core import desenho_tensoes as dt
from core import elementos_catalogo as cat
from core.elementos_base import Grafico, calcular_caso

RAIZ = Path(__file__).resolve().parents[1]


def _quadro(caixa: tuple[int, int, int, int], tamanho=(2000, 1000)) -> Image.Image:
    imagem = Image.new("RGB", tamanho, "#ffffff")
    ImageDraw.Draw(imagem).rectangle(caixa, fill="#334155")
    return imagem


def _abrir(figura: bc.ImagemDiagrama) -> Image.Image:
    return Image.open(io.BytesIO(figura.png)).convert("RGB")


def test_apara_o_branco_e_deixa_a_margem():
    figura = bc.figura_final(_quadro((900, 400, 1499, 599)), "t", "l")
    folga = bc.MARGEM_DA_FIGURA * bc.DENSIDADE
    assert _abrir(figura).size == (600 + 2 * folga, 200 + 2 * folga)
    assert _abrir(figura).getpixel((folga, folga)) != (255, 255, 255)
    assert _abrir(figura).getpixel((folga - 1, folga - 1)) == (255, 255, 255)




@pytest.mark.parametrize("caixa", [(10, 10, 1000, 300), (10, 10, 1001, 300), (10, 10, 1000, 301)])
def test_tamanho_de_tela_e_exato_com_medida_impar(caixa):
    figura = bc.figura_final(_quadro(caixa), "t", "l")
    assert _abrir(figura).size == (2 * figura.largura_px, 2 * figura.altura_px)


def test_desenho_alto_ganha_branco_dos_lados_para_nao_passar_da_folha_no_word():
    figura = bc.figura_final(_quadro((900, 100, 1000, 900)), "t", "l")
    assert figura.largura_px / figura.altura_px == pytest.approx(bc.PROPORCAO_MINIMA, abs=0.01)
    imagem = _abrir(figura)
    meio = imagem.width // 2
    assert imagem.getpixel((meio, imagem.height // 2)) != (255, 255, 255)
    assert imagem.getpixel((5, imagem.height // 2)) == (255, 255, 255)


def test_quadro_em_branco_nao_quebra():
    figura = bc.figura_final(Image.new("RGB", (400, 200), "#ffffff"), "t", "l")
    assert (figura.largura_px, figura.altura_px) == (200, 100)


def test_so_a_conta_nao_gasta_tempo_com_a_figura():
    with bc.so_a_conta():
        figura = bc.figura_final(_quadro((1, 1, 50, 50)), "t", "l")
    assert figura.png == b"" and figura.largura_px == 0














def test_elementos_do_mohr_cabem_na_pagina_sem_encolher():
    assert dt.figura_dos_elementos(80.0, -20.0, 35.0, 25.0).largura_px <= 1000








