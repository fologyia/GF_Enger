"""O arquivo de regras de ligação usado pelo teste do editor continua igual ao núcleo."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]


def test_regras_de_ligacao_gravadas_sao_as_do_nucleo():
    especificacao = importlib.util.spec_from_file_location(
        "exportar_regras_de_ligacao", RAIZ / "scripts" / "exportar_regras_de_ligacao.py"
    )
    assert especificacao and especificacao.loader
    modulo = importlib.util.module_from_spec(especificacao)
    especificacao.loader.exec_module(modulo)
    gravadas = json.loads((RAIZ / "fixtures" / "referencias" / "ligacoes.json").read_text(encoding="utf-8"))
    assert gravadas == modulo.regras()
    # Sanidade: há pares que ligam e pares que não ligam.
    assert {p[2] for p in gravadas["pares"]} == {True, False}
