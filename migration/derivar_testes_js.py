"""Leva os testes do editor de esboço em Node do programa original para o Studio.

No original, ``tests/test_esboco.py``, ``tests/test_esboco_edicao.py`` e
``tests/test_pontos_de_analise.py`` têm testes que rodam o JS da prancheta no Node e conferem o
resultado com o núcleo Python. ``copiar_testes.py`` os deixou de fora, porque leem
``components/esboco/*.js``. Aqui eles voltam **com o mesmo texto**, mas lendo o editor gerado
para o Studio (``frontend/src/modules/secao/prancheta/esboco.js``, de ``copiar_esboco_js.py``):

* cada função de teste que usa o Node é copiada como está;
* ``_node`` e as leituras de ``PASTA_JS`` passam a usar ``_programa()``, o editor gerado sem as
  palavras ``export``, para rodar como script no Node, igual aos arquivos colados do original;
* o resto (fábricas de esboço, auxiliares) vem dos módulos já copiados em ``backend/tests``.

Uso (da raiz do GF_Enger)::

    python migration/derivar_testes_js.py --origem ../fologyia/engenering
"""

from __future__ import annotations

import argparse
import ast
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "backend" / "tests_studio"

ARQUIVOS = {
    "test_esboco.py": "test_esboco_js_original.py",
    "test_esboco_edicao.py": "test_esboco_edicao_js_original.py",
    "test_pontos_de_analise.py": "test_pontos_de_analise_js_original.py",
}

_LEITURAS = [
    re.compile(r'"".join\(\s*\(PASTA_JS / n\)\.read_text\(encoding="utf-8"\)\s*for n in (?:\([^)]*\)|\w+)\s*\)', re.S),
    re.compile(r'\(PASTA_JS / "[a-z]+\.js"\)\.read_text\(encoding="utf-8"\)'),
]

_COMUM = '''
import shutil
from pathlib import Path

NODE = shutil.which("node")
_EDITOR = Path(__file__).resolve().parents[2] / "frontend/src/modules/secao/prancheta/esboco.js"


def _programa() -> str:
    """O editor gerado, como script: o mesmo texto, sem as palavras de módulo."""
    texto = _EDITOR.read_text(encoding="utf-8")
    texto = texto.split("// ---- Studio: fechar a aba e o teste de paridade")[0]
    return texto.replace("export default function (component)", "function esAtualizar(component)")
'''


def _usa_node(no: ast.FunctionDef, texto: str) -> bool:
    inicio = min([no.lineno] + [d.lineno for d in no.decorator_list]) - 1
    trecho = "".join(texto.splitlines(keepends=True)[inicio : no.end_lineno])
    return any(m in trecho for m in ("NODE", "precisa_do_node", "PASTA_JS", "_node("))


def _trocar_leituras(trecho: str) -> str:
    for padrao in _LEITURAS:
        trecho = padrao.sub("_programa()", trecho)
    return trecho


def derivar(origem: Path, commit: str) -> None:
    pasta = origem / "tests"
    for nome, destino in ARQUIVOS.items():
        texto = (pasta / nome).read_text(encoding="utf-8")
        arvore = ast.parse(texto)
        modulo = nome[:-3]
        blocos: list[str] = []
        nomes: list[str] = []
        for no in arvore.body:
            if isinstance(no, ast.FunctionDef) and (no.name == "_node" or (no.name.startswith("test") and _usa_node(no, texto))):
                inicio = min([no.lineno] + [d.lineno for d in no.decorator_list]) - 1
                linhas = texto.splitlines(keepends=True)[inicio : no.end_lineno]
                blocos.append(_trocar_leituras("".join(linhas)))
                nomes.append(no.name)
            elif isinstance(no, ast.Assign) and any(
                isinstance(a, ast.Name) and a.id == "precisa_do_node" for a in no.targets
            ):
                blocos.append(ast.get_source_segment(texto, no) + "\n")
        if not any(n.startswith("test") for n in nomes):
            raise SystemExit(f"{nome}: nenhum teste de Node encontrado")
        cabecalho = (
            f"# Derivado de tests/{nome} (fologyia/engenering@{commit[:7]}) por "
            "migration/derivar_testes_js.py:\n"
            "# os testes do editor em Node, com o mesmo texto, lendo o editor gerado para o Studio.\n"
            "# ruff: noqa\n"
            "from __future__ import annotations\n\n"
            "import json\nimport subprocess\n\nimport numpy as np\nimport pytest\n\n"
            f"import tests.{modulo} as _base\n\n"
            "globals().update({k: v for k, v in vars(_base).items() if not k.startswith(('__', 'test'))})\n"
        )
        extra = ""
        if modulo == "test_pontos_de_analise":
            # O original usa ``te._node`` (de test_esboco_edicao): o mesmo, lendo o editor gerado.
            extra = (
                "\nimport importlib.util as _util\n\n"
                "_espec = _util.spec_from_file_location(\n"
                '    "_edicao_js", Path(__file__).with_name("test_esboco_edicao_js_original.py")\n'
                ")\n"
                "te = _util.module_from_spec(_espec)\n"
                "_espec.loader.exec_module(te)\n"
            )
        (DESTINO / destino).write_text(
            cabecalho + _COMUM + extra + "\n\n" + "\n\n".join(blocos), encoding="utf-8"
        )
        print(f"{destino}: {sum(n.startswith('test') for n in nomes)} testes")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, required=True)
    args = parser.parse_args(argv)
    origem = args.origem.resolve()
    commit = subprocess.run(
        ["git", "-C", str(origem), "rev-parse", "HEAD"], capture_output=True, text=True, check=True
    ).stdout.strip()
    derivar(origem, commit)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
