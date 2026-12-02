# Derivado de tests/test_beam_charts.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 7 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Testes da montagem de diagramas de viga como imagem (PNG) para o memorial."""

from io import BytesIO

from PIL import Image

from core import beam_analysis as vb
from core.beam_charts import (
    SerieDiagrama,
    imagens_do_resultado,
    renderizar_diagrama,
    series_da_envoltoria,
    series_do_resultado,
)


def _png_valido(png: bytes) -> tuple[int, int]:
    imagem = Image.open(BytesIO(png))
    assert imagem.format == "PNG"
    return imagem.size










def test_renderizar_diagrama_gera_png_no_tamanho_pedido():
    serie = SerieDiagrama(
        titulo="Momento fletor M (kN·m)",
        unidade="kN·m",
        pontos=((0.0, 0.0), (3.0, -30.0), (6.0, 0.0)),
    )
    imagem = renderizar_diagrama(serie, largura_px=400, altura_px=150)
    assert imagem.largura_px == 400
    assert imagem.altura_px == 150
    assert _png_valido(imagem.png) == (400, 150)
    assert imagem.legenda == serie.titulo


def test_renderizar_diagrama_recusa_serie_vazia():
    serie = SerieDiagrama(titulo="Vazia", unidade="kN", pontos=())
    try:
        renderizar_diagrama(serie)
    except ValueError as erro:
        assert "vazia" in str(erro)
    else:
        raise AssertionError("Deveria recusar série sem pontos.")


def test_renderizar_diagrama_em_faixa_desenha_superior_e_inferior():
    serie = SerieDiagrama(
        titulo="Envoltória de momento M (kN·m)",
        unidade="kN·m",
        pontos=((0.0, 10.0), (6.0, 5.0)),
        pontos_inferiores=((0.0, -10.0), (6.0, -5.0)),
    )
    assert serie.e_faixa
    imagem = renderizar_diagrama(serie)
    _png_valido(imagem.png)






