# Derivado de tests/test_vento_registro.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 17 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""O registro técnico do vento e o seu capítulo no memorial (Word e PDF).

O registro leva a tabela de verificações (aplicabilidade e valores de apoio), as tabelas de pressões
por zona, das vedações e das cargas do pórtico e o texto de destaque; o memorial as mostra como
"o que passou", "valores de apoio" e "não passou", com as tabelas do módulo entre uma coisa e outra.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from io import BytesIO

import pytest
from docx import Document
from pypdf import PdfReader

from core import memorial_verificacoes as mv
from core import vento_nbr6123 as v6123
from core.project_report import (
    gerar_relatorio_industrial_pdf,
    gerar_relatorio_industrial_word,
    montar_modelo_relatorio,
)
from core.project_store import novo_projeto_documento
from core.technical_records import identificar_peca_registro






# ------------------------------------------------------------------------------- o registro












# ------------------------------------------------------------------------------- o memorial


def capitulo_do_vento(modelo) -> dict:
    capitulos = [s for s in modelo["secoes"] if "blocos" in s]
    assert len(capitulos) == 1
    return capitulos[0]
















# ------------------------------------------------------------------------------- o desenho




# ------------------------------------------------------------------------------- auxiliares




def test_s3_do_projeto_nunca_fica_abaixo_do_grupo():
    assert v6123.fator_s3_do_projeto(3) == (1.0, None)
    valor, aviso = v6123.fator_s3_do_projeto(3, 0.63, 50.0)  # 0,999: arredondamento da norma
    assert valor == 1.0 and aviso is None
    valor, aviso = v6123.fator_s3_do_projeto(3, 0.5, 25.0)
    assert valor == 1.0 and aviso and "abaixo do mínimo do grupo 3" in aviso
    valor, aviso = v6123.fator_s3_do_projeto(1, 0.1, 100.0)
    assert valor == pytest.approx(v6123.fator_s3_estatistico(0.1, 100.0)) and aviso is None
    valor, _ = v6123.fator_s3_do_projeto(4, 0.63, 50.0)  # 0,999 > 0,95 do grupo 4
    assert valor == pytest.approx(0.9989, abs=1e-3)




def test_vento_tem_o_seu_fluxo_sugerido_sem_mudar_o_dos_outros_modulos():
    from core import module_sequencing as seq

    assert seq.fluxos_do_modulo("vento_nbr6123") == ["vento", "contraventamento"]
    etapas = seq.montar_sequencia(None, "vento_nbr6123")
    assert [e.modulo_id for e in etapas] == [
        "casos_carga",
        "vento_nbr6123",
        "estruturas_aco",
        "flambagem_colunas",
    ]
    assert {e.modulo_id: e.situacao for e in etapas}["vento_nbr6123"] == "atual"
    # Quem já tinha fluxo continua com o primeiro deles quando nada foi concluído.
    assert [e.modulo_id for e in seq.montar_sequencia(None, "flambagem_colunas")] == [
        "casos_carga",
        "assistente_cargas",
        "flambagem_colunas",
        "analise_sensibilidade",
    ]
