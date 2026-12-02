# Derivado de tests/test_project_report.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 12 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
from io import BytesIO

import pytest
from docx import Document
from pypdf import PdfReader

from core.materials_registry import criar_material_projeto
from core.pdf_fonts import fonte_pdf
from core.project_report import (
    A_PREENCHER,
    MODULOS_FORA_DO_MEMORIAL,
    SECOES_RELATORIO,
    avaliar_integridade_registro,
    gerar_relatorio_industrial_pdf,
    gerar_relatorio_industrial_word,
    montar_modelo_relatorio,
    sintetizar_calculos,
)
from core.project_store import criar_item
from core.technical_records import criar_registro_tecnico


def _texto_word(conteudo: bytes) -> str:
    documento = Document(BytesIO(conteudo))
    paragrafos = [paragrafo.text for paragrafo in documento.paragraphs]
    celulas = [
        celula.text
        for tabela in documento.tables
        for linha in tabela.rows
        for celula in linha.cells
    ]
    return "\n".join(paragrafos + celulas)


def _texto_pdf(conteudo: bytes) -> str:
    return "\n".join(pagina.extract_text() or "" for pagina in PdfReader(BytesIO(conteudo)).pages)




















def test_sintese_conta_as_situacoes_declaradas_pelos_modulos():
    registros = [
        {"status": "Atende"},
        {"status": "Atende"},
        {"status": "Atenção"},
        {"status": "Não atende"},
        {"status": "Calculado"},
    ]
    sintese = sintetizar_calculos(registros)
    assert sintese["atendem"] == 2
    assert sintese["nao_atendem"] == 1
    assert sintese["outros"] == 1
    assert (
        sintese["texto"]
        == "5 cálculos — 2 atendem · 1 com atenção · 1 não atende · 1 sem verificação de critério"
    )
    assert sintetizar_calculos([{"status": "Atende"}])["texto"] == "1 cálculo — 1 atende"








def test_numeros_grandes_nao_saem_em_notacao_cientifica():
    from core.project_report import _valor

    assert _valor(200000.0) == "200.000"
    assert _valor(123456.7) == "123.457"
    assert _valor(1963.5) == "1963,5"
    assert _valor(0.66051) == "0,66051"
    assert _valor(1e-7) == "1e-07"


def test_larguras_da_tabela_de_lista_nao_cortam_a_maior_palavra_do_cabecalho():
    from core.project_report import _larguras_por_conteudo

    cabecalhos = [
        "Verificação",
        "Solicitante",
        "Resistente",
        "Unidade",
        "Aproveitamento [%]",
        "Status",
        "Fórmula",
        "Referência",
    ]
    linhas = [
        [
            "Compressão axial N_c,Rd (todos os modos)",
            "72.0",
            "120.705",
            "kN",
            "60.0",
            "OK",
            "N_c,Rd = χ·Q·A_g·f_y/γ_a1 = 0.270·1.000·1963·250/1.10 = 120.71 kN",
            "NBR 5.3.2 / AISC E3",
        ]
    ] * 3
    larguras = _larguras_por_conteudo(cabecalhos, linhas)
    assert len(larguras) == 8 and sum(larguras) == 9360 and min(larguras) > 0
    # "Aproveitamento" em negrito 6,8 pt na DejaVu mede 61,8 pt: com 3 pt de folga de cada lado
    # pede 67,8 pt = 1 356 DXA. Em colunas iguais (1 170) a palavra seria partida ao meio.
    assert larguras[4] >= 1356
    assert larguras[0] > larguras[3] and larguras[6] > larguras[5]  # texto longo ganha a sobra
    # Tabela que já cabe em colunas iguais fica como estava.
    assert (
        _larguras_por_conteudo(["x (m)", "Apoio", "Fy (kN)"], [["0", "pino", "45"]]) == [3120] * 3
    )
    # Se nem os mínimos cabem, divisão igual (a soma continua sendo a largura útil).
    muitas = [f"Aproveitamento{i}" for i in range(8)]
    assert _larguras_por_conteudo(muitas, [["1"] * 8]) == [1170] * 8
