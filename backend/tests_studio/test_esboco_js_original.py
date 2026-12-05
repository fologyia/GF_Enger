# Derivado de tests/test_esboco.py (fologyia/engenering@7d2e5b2) por migration/derivar_testes_js.py:
# os testes do editor em Node, com o mesmo texto, lendo o editor gerado para o Studio.
# ruff: noqa
from __future__ import annotations

import json
import subprocess

import numpy as np
import pytest

import tests.test_esboco as _base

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


def _node(esboco: dict, valores: dict) -> dict:
    programa = _programa()
    programa += f"""
const esb = {json.dumps(esboco)}
const s = esSistema(esb)
const r = esResolver(s, {json.dumps(valores)})
const g = esGraus(s, s.q0)
const c = esContornos(esb)
console.log(JSON.stringify({{ q: Array.from(r.q), convergiu: r.convergiu, livres: g.livres,
  redundantes: g.redundantes, lacos: c.lacos.length + c.circulos.length, soltas: c.soltas.length }}))
"""
    saida = subprocess.run(
        [NODE, "-"],
        input=programa,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=60,
    )
    return json.loads(saida.stdout)


@pytest.mark.skipif(NODE is None, reason="Node não instalado")
@pytest.mark.parametrize(
    ("fabrica", "valores"),
    [
        (chapa_com_furos, {"d": 16.0}),
        (rasgo, {"L": 85.0, "r": 7.5}),
        (trapezio, {"a": 105.0}),
        (retangulo_solto, {}),
    ],
)
def test_solver_do_navegador_da_os_mesmos_numeros(fabrica, valores):
    esboco = eb.esboco_resolvido(_ler(fabrica()))
    dados = esboco.como_dicionario()
    sistema = eb.Sistema(esboco)
    python = eb.resolver(sistema, valores)
    js = _node(dados, valores)
    assert js["convergiu"] and bool(python.convergiu[0])
    assert np.max(np.abs(np.array(js["q"]) - python.q[0])) < 1e-8 * sistema.tamanho
    graus = eb.graus_de_liberdade(sistema)
    assert js["livres"] == graus.livres
    assert js["redundantes"] == list(graus.redundantes)
    lacos, problemas = er.contornos(esboco)
    assert js["lacos"] == len(lacos) and js["soltas"] == sum(p.tipo == "ponta" for p in problemas)


@pytest.mark.skipif(NODE is None, reason="Node não instalado")
@pytest.mark.parametrize("texto", ["2*d + 5", "2,5*b", "L/2 - 10", "-d^2", "(a+b)*(a-b)", "pi*d"])
def test_conta_do_navegador_da_o_mesmo_numero(texto):
    valores = {"d": 3.0, "b": 4.0, "L": 100.0, "a": 5.0}
    programa = _programa()
    programa += f"\nconsole.log(JSON.stringify(avaliarConta(lerConta({json.dumps(texto)}), {json.dumps(valores)})))\n"
    saida = subprocess.run(
        [NODE, "-"],
        input=programa,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=30,
    )
    assert json.loads(saida.stdout) == pytest.approx(eb.avaliar_conta(eb.ler_conta(texto), valores))


@pytest.mark.skipif(NODE is None, reason="Node não instalado")
def test_arrastar_mexe_so_o_que_esta_livre():
    """Arrastar um canto do retângulo solto: as restrições continuam e o desenho acompanha."""
    esboco = eb.esboco_resolvido(_ler(retangulo_solto())).como_dicionario()
    programa = _programa()
    programa += f"""
const esb = {json.dumps(esboco)}
const s = esSistema(esb)
const i = s.colunas.get("p3")
const q = esArrastar(s, s.q0, [{{ coluna: i, valor: 80 }}, {{ coluna: i + 1, valor: 55 }}])
const f = esResiduos(s, q, esAlvos(s, {{}}))
console.log(JSON.stringify({{ p3: [q[i], q[i + 1]], erro: Math.max(...f.map(Math.abs)), p1: [q[s.colunas.get("p1")], q[s.colunas.get("p1") + 1]] }}))
"""
    saida = subprocess.run(
        [NODE, "-"],
        input=programa,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=30,
    )
    r = json.loads(saida.stdout)
    assert r["p3"] == pytest.approx([80.0, 55.0])
    assert r["erro"] < 1e-6
    assert r["p1"] == pytest.approx([10.0, 10.0], abs=1e-6)  # o canto oposto não precisou andar
