# Derivado de tests/test_bolted_help.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 5 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Os “?” da página Projeto de parafusos e o aviso que o usuário mandou tirar.

Dois contratos, sem abrir o Streamlit:

* todo texto de ``components/bolted_help.py`` é usado por algum campo, e todo campo usa um
  texto que existe (nada de “?” vazio nem de texto órfão);
* nenhum arquivo do programa volta a dizer que o Projeto NBR 8800:2024 “não tem valor
  normativo” — decisão do usuário, que já trabalha com o documento oficial.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from core import bolted_connection as bc
from core import bolted_joint_check as chk

RAIZ = Path(__file__).resolve().parent.parent
USO = re.compile(r'AJUDA\["([A-Za-z_0-9]+)"\]')












# ------------------------------------------------------------------ aviso de “valor normativo”
FRASES_PROIBIDAS = ("sem valor normativo", "não tem valor normativo", "nao tem valor normativo")


def test_rotulos_avisos_e_referencias_da_norma_2024_nao_falam_em_valor_normativo():
    textos = [
        *chk.NORMAS_ROTULOS.values(),
        *chk.AVISOS_FIXOS,
        *chk.REFERENCIAS_NORMA.values(),
        *chk.SUPERFICIES_ROTULOS.values(),
        *chk.FORA_DO_ESCOPO.values(),
        bc.__doc__ or "",
        *bc.CONFERIDOS_NBR8800_2008,
    ]
    for texto in textos:
        for frase in FRASES_PROIBIDAS:
            assert frase not in texto.lower(), texto
    # 28/10/2026: a NBR 8800:2025 é a versão oficial vigente (o código interno continua _2024).
    assert chk.NORMAS_ROTULOS["NBR8800_2024"] == "ABNT NBR 8800:2025"


def test_registro_da_norma_2024_nao_traz_o_aviso():
    entrada = chk.EntradaLigacao(norma="NBR8800_2024", V=32.0, excentricidade_mm=105.0, e=60.0)
    resultado = chk.verificar_ligacao(entrada)
    registro = chk.registro_ligacao(entrada, resultado, "M20")
    texto = " ".join(
        [
            *map(str, registro["alertas"]),
            *map(str, registro["referencias"]),
            *map(str, registro["premissas"]),
            str(registro["resumo"]),
            str(registro["conclusao"]),
        ]
    ).lower()
    for frase in FRASES_PROIBIDAS:
        assert frase not in texto
    assert "ABNT NBR 8800:2025" in " ".join(registro["referencias"])
    assert chk.NOTA_DA_VERSAO not in texto  # a nota de versão fica só na página


