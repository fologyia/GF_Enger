# Derivado de tests/test_record_charts.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 2 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Gráficos redesenhados para os capítulos dos registros no memorial."""

from io import BytesIO

from docx import Document
from PIL import Image

from core.project_report import gerar_relatorio_industrial_word, montar_modelo_relatorio
from core.record_charts import imagens_do_registro, imagens_flambagem, imagens_mohr
from core.technical_records import criar_registro_tecnico, normalizar_registro_tecnico


def _png_valido(png: bytes) -> tuple[int, int]:
    imagem = Image.open(BytesIO(png))
    assert imagem.format == "PNG"
    return imagem.size


def test_mohr_2d_e_3d_geram_png():
    plano = imagens_mohr(
        {"sigma_x_MPa": 80, "sigma_y_MPa": -20, "tau_xy_MPa": 40, "theta_graus": 30},
        {
            "sigma_x_transformada_MPa": 89.6,
            "sigma_y_transformada_MPa": -29.6,
            "tau_transformada_MPa": -23.3,
            "von_mises_MPa": 121.2,
        },
    )
    assert len(plano) == 1 and "plano" in plano[0].titulo
    assert _png_valido(plano[0].png) == (plano[0].largura_px, plano[0].altura_px)

    tridimensional = imagens_mohr({}, {"sigma_1_MPa": 120, "sigma_2_MPa": 40, "sigma_3_MPa": -30})
    assert len(tridimensional) == 1 and "tridimensional" in tridimensional[0].titulo
    _png_valido(tridimensional[0].png)

    assert imagens_mohr({"sigma_x_MPa": "abc"}, {}) == []


def test_flambagem_gera_png_e_ignora_registro_incompleto():
    completo = imagens_flambagem(
        {
            "modulo_elasticidade_MPa": 200000.0,
            "escoamento_MPa": 250.0,
            "area_mm2": 1963.5,
            "forca_solicitante_kN": 70.0,
            "gamma_a1": 1.10,
        },
        {
            "esbeltez_governante": 160.0,
            "chi": 0.270,
            "lambda_0": 1.80,
            "fator_q": 1.0,
            "resistencia_kN": 120.7,
            "utilizacao": 0.58,
            "modo_governante": "Compressão N_c,Rd (5.3)",
        },
    )
    assert len(completo) == 1
    _png_valido(completo[0].png)
    assert imagens_flambagem({"modulo_elasticidade_MPa": 200000.0}, {}) == []


def test_flambagem_anota_a_interacao_e_o_q_reduzido():
    entradas = {
        "modulo_elasticidade_MPa": 200000.0,
        "escoamento_MPa": 250.0,
        "area_mm2": 1963.5,
        "forca_solicitante_kN": 50.0,
    }
    resultados = {
        "esbeltez_governante": 160.0,
        "chi": 0.270,
        "fator_q": 0.8,
        "resistencia_kN": 96.5,
        "indice_interacao": 0.49,
    }
    imagens = imagens_flambagem(entradas, resultados)
    assert len(imagens) == 1
    _png_valido(imagens[0].png)
    # Sem N_Sd registrado a linha da solicitante simplesmente não entra.
    sem = imagens_flambagem({**entradas, "forca_solicitante_kN": None}, resultados)
    assert len(sem) == 1




