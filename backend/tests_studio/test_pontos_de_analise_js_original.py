# Derivado de tests/test_pontos_de_analise.py (fologyia/engenering@7d2e5b2) por migration/derivar_testes_js.py:
# os testes do editor em Node, com o mesmo texto, lendo o editor gerado para o Studio.
# ruff: noqa
from __future__ import annotations

import json
import subprocess

import numpy as np
import pytest

import tests.test_pontos_de_analise as _base

globals().update({k: v for k, v in vars(_base).items() if not k.startswith(("__", "test"))})

import shutil
from pathlib import Path

NODE = shutil.which("node")
_EDITOR = Path(__file__).resolve().parents[2] / "frontend/src/modules/secao/prancheta/esboco.js"


def _programa() -> str:
    """O editor gerado, como script: o mesmo texto, sem as palavras de módulo."""
    texto = _EDITOR.read_text(encoding="utf-8")
    texto = texto.split("// ---- Studio: fechar a aba e o teste de paridade")[0]
    return texto.replace("export default function (component)", "function esAtualizar(component)")


import importlib.util as _util

_espec = _util.spec_from_file_location(
    "_edicao_js", Path(__file__).with_name("test_esboco_edicao_js_original.py")
)
te = _util.module_from_spec(_espec)
_espec.loader.exec_module(te)


precisa_do_node = pytest.mark.skipif(te.NODE is None, reason="Node não instalado")


@precisa_do_node
def test_ponto_novo_prende_no_canto_na_linha_ou_avisa():
    esboco = te._esboco(te._ret("a", -50, -10, 50, 10))
    r = te._node(
        esboco,
        """passo(edNovaAnalise(e, 50, 10, 1))
passo(edNovaAnalise(e, 0, -10.2, 1))
const longe = edNovaAnalise(e, 0, 0, 1)
if (!longe.erro) throw new Error("devia avisar")""",
    )
    a, b = r["esboco"]["analises"]
    assert (a["nome"], a["ponto"]) == ("A", "a3")
    assert (b["nome"], b["curva"]) == ("B", "al0")
    assert b["t"] == pytest.approx(0.5)
    lido = eb.esboco_de_dicionario(r["esboco"])
    assert [p.nome for p in lido.analises] == ["A", "B"]


@precisa_do_node
def test_ponto_volta_a_se_prender_depois_de_dividir_e_de_unir():
    esboco = te._esboco(te._ret("a", -50, -10, 50, 10), te._ret("b", -10, -60, 10, 0))
    r = te._node(
        esboco,
        """passo(edNovaAnalise(e, 30, 10, 1))
passo(edNovaAnalise(e, -10, -60, 1))
passo(edDividir(e, "al2", 0, 10))
passo(edUnir(e))""",
    )
    assert r["convergiu"] and r["lacos"] == 1
    analises = {a["nome"]: a for a in r["esboco"]["analises"]}
    assert set(analises) == {"A", "B"}
    for nome, lugar in (("A", (30.0, 10.0)), ("B", (-10.0, -60.0))):
        assert analises[nome]["xy"] == pytest.approx(lugar, abs=1e-6)
    lido = eb.esboco_de_dicionario(r["esboco"])
    sistema = eb.Sistema(lido)
    for a in lido.analises:
        x, y = eb.posicao_da_analise(sistema, a, sistema.q0[None, :])
        assert (float(x[0]), float(y[0])) == pytest.approx(analises[a.nome]["xy"], abs=1e-6)


@precisa_do_node
def test_renomear_recusa_nome_repetido_e_nome_ruim():
    esboco = te._esboco(te._ret("a", -50, -10, 50, 10))
    r = te._node(
        esboco,
        """passo(edNovaAnalise(e, 50, 10, 1))
passo(edNovaAnalise(e, -50, 10, 1))
if (!edRenomearAnalise(e, "a2", "A").erro) throw new Error("repetido passou")
if (!edRenomearAnalise(e, "a2", " -x").erro) throw new Error("nome ruim passou")
passo(edRenomearAnalise(e, "a2", "solda 1"))""",
    )
    assert [a["nome"] for a in r["esboco"]["analises"]] == ["A", "solda 1"]


@precisa_do_node
def test_ponto_anda_junto_quando_a_curva_dele_e_movida():
    esboco = te._esboco(te._ret("a", -50, -10, 50, 10))
    esboco["pontos"]["fc"] = [-20, 0]
    esboco["curvas"].append({"id": "furo", "tipo": "circulo", "pontos": ["fc"], "raio": 4})
    r = te._node(
        esboco,
        """passo(edNovaAnalise(e, -20, 4, 0.5))
passo(edTransformar(e, ["furo"], 15, 0, 0, [-20, 0], false))""",
    )
    (a,) = r["esboco"]["analises"]
    assert a["curva"] == "furo"
    assert a["xy"] == pytest.approx((-5.0, 4.0), abs=1e-6)
