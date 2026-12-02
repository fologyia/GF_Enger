# Derivado de tests/apoio_paginas.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 0 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Apoio comum aos testes das páginas de verificação (abrir, ajuda em tudo, memorial, registro)."""

from __future__ import annotations

import io
import json
import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any



RAIZ = Path(__file__).resolve().parent.parent
ISENTOS = {("text_input", "Nome do novo projeto")}






def conferir_textos_de_ajuda(pagina: str, ajuda: Mapping[str, str]) -> None:
    """Todo texto é usado pela página (como chave entre aspas) e termina com pontuação."""
    usadas = set(re.findall(r'"([A-Za-z_0-9]+)"', (RAIZ / pagina).read_text(encoding="utf-8")))
    assert set(ajuda) <= usadas, sorted(set(ajuda) - usadas)
    for chave, texto in ajuda.items():
        assert texto.strip() == texto and texto[-1] in ".!:)" and 10 < len(texto) <= 900, chave




def conferir_registro_e_memorial(registro: Mapping[str, Any], modulo_id: str) -> None:
    """O registro passa pelo JSON, não leva linhas N/A e gera o memorial em Word e em PDF."""
    import docx

    from core import verificacao_modulo as vm

    reg = json.loads(json.dumps(registro))
    assert reg["modulo_id"] == modulo_id
    assert not [v for v in reg["resultados"]["verificações"] if v["status"] == "N/A"]
    w = vm.memorial(reg)
    d = docx.Document(io.BytesIO(w))
    titulos = [p.text for p in d.paragraphs if p.style.name.startswith("Heading")]
    assert titulos and "Conclusão" in titulos, titulos
    texto = " ".join(p.text for p in d.paragraphs).lower()
    assert "valor normativo" not in texto and "página" not in texto
    pdf = vm.memorial(reg, formato="pdf")
    assert pdf[:4] == b"%PDF"


def conferir_entradas_curadas(registro: Mapping[str, Any], modulo_id: str) -> None:
    from core import memorial_verificacoes as mv

    curadas = {c for c, *_ in mv.ENTRADAS_CURADAS[modulo_id]}
    assert set(registro["entradas"]) <= curadas, set(registro["entradas"]) - curadas
