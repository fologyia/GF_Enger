"""Tensões na seção contra a tela original (``_tensoes``, ``_juncoes``, ``_nos_pontos_de_analise``).

Referências: ``migration/gerar_referencias.py --secoes-tensoes`` (5 cenários de esforços em I, U e
tubo, com cortante pelo centro de cisalhamento e pelo de gravidade, e um ponto de análise K1).
"""

from __future__ import annotations

import base64
import hashlib
import json
import math
from io import BytesIO
from pathlib import Path

import pytest
from paridade import fonte_das_referencias, parecido
from PIL import Image

from app.modules import secoes

REF = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_tensoes.json").read_text(
        encoding="utf-8"
    )
)["casos"]


def _parecido(a: object, b: object) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_parecido(a[k], b[k]) for k in a)
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(_parecido(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, float) and isinstance(b, float):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)
    return a == b


def _miniatura(png: bytes) -> list[list[int]]:
    """A mesma redução de ``migration/gerar_referencias.py::_miniatura``."""
    imagem = Image.open(BytesIO(png)).convert("L").resize((32, 32), Image.Resampling.BOX)
    pixels = list(imagem.getdata())
    return [pixels[i : i + 32] for i in range(0, 32 * 32, 32)]


def _mesma_figura(a: list[list[int]], b: list[list[int]]) -> bool:
    diferencas = [abs(x - y) for la, lb in zip(a, b, strict=True) for x, y in zip(la, lb, strict=True)]
    # Até 16 de 1024 células podem mudar (um rótulo da escala que mudou de casa); a média fica baixa.
    return sum(d > 6 for d in diferencas) <= 16 and sum(diferencas) / len(diferencas) <= 0.5


@pytest.mark.parametrize("ref", REF, ids=[f"{c['modelo']}-{i}" for i, c in enumerate(REF)])
def test_tensoes_iguais_as_da_tela(ref: dict) -> None:
    r = secoes.tensoes(ref["esboco"], ref["esforcos"])
    assert parecido([{k: c[k] for k in ("rotulo", "valor", "unidade", "ajuda")} for c in r["cartoes"]], ref["cartoes"])
    assert r["avisos"] + r["avisos_da_norma"] == ref["avisos"]
    assert _parecido(json.loads(json.dumps(r["verificacoes"])), ref["verificacoes"])
    tabelas = [t for t in (r["juncoes"], r["pontos"]) if t]
    assert _parecido(tabelas, ref["tabelas"])
    for rotulo, figura in ref["figuras"].items():
        png = base64.b64decode(r["figuras"][rotulo]["png"].split(",", 1)[1])
        if not fonte_das_referencias():  # outra fonte nos rótulos: pixels não comparáveis
            assert Image.open(BytesIO(png)).size[0] > 0
        elif hashlib.sha256(png).hexdigest() != figura["sha256"]:
            # As últimas casas da malha mudam conforme o processador e mexem em alguns pixels.
            assert _mesma_figura(_miniatura(png), figura["miniatura"]), rotulo
        assert r["figuras"][rotulo]["legenda"] == figura["legenda"]


def test_tensoes_sem_contorno_dizem_o_motivo() -> None:
    from core import secao_desenhada as sd

    with pytest.raises(sd.ErroDeSecao, match="Feche um contorno"):
        secoes.tensoes(secoes.esboco_vazio(), {})
