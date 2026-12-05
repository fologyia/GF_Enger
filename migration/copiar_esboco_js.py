"""Gera o editor de esboço do Studio a partir dos arquivos JS do programa original.

O Streamlit original juntava ``components/editor_numerico.js`` e ``components/esboco/*.js`` num
texto só (``components/esboco_ui.py``, ``ARQUIVOS_JS``) e entregava ao ``st.components.v2``. Aqui
fazemos a mesma junção, na mesma ordem, e acrescentamos só o necessário para o Studio:

* ``desmontar(raiz)``: desliga o observador de tamanho e o ouvinte de tela cheia ao fechar a aba;
* ``export { ... }``: as funções do solver e da conta, para o teste de paridade com o Python.

O resto do texto é o original, byte a byte. ``--conferir`` acusa se o arquivo gerado divergir.

Uso (da raiz do GF_Enger)::

    python migration/copiar_esboco_js.py --origem ../fologyia/engenering
    python migration/copiar_esboco_js.py --origem ../fologyia/engenering --conferir
"""

from __future__ import annotations

import argparse
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "frontend" / "src" / "modules" / "secao" / "prancheta"
ARQUIVOS_JS = ("conta.js", "solver.js", "contornos.js", "edicao.js", "esboco.js")

_TROCAS = [
    (
        '  document.addEventListener("fullscreenchange", () => {\n',
        "  const telaMudou = () => {\n",
    ),
    (
        "    setTimeout(() => desenhar(), 0)\n  })\n\n  // ---- Python → aqui",
        "    setTimeout(() => desenhar(), 0)\n  }\n"
        '  document.addEventListener("fullscreenchange", telaMudou)\n\n  // ---- Python → aqui',
    ),
    (
        "  new ResizeObserver(() => desenhar()).observe(svg)\n",
        "  const observador = new ResizeObserver(() => desenhar())\n"
        "  observador.observe(svg)\n"
        "  e.desmontar = () => {\n"
        "    observador.disconnect()\n"
        '    document.removeEventListener("fullscreenchange", telaMudou)\n'
        "    e.enviar = null\n"
        "  }\n",
    ),
]

_FIM = """
// ---- Studio: fechar a aba e o teste de paridade -------------------------------------------------
export function desmontar(raiz) {
  ES_ESTADOS.get(raiz)?.desmontar()
  ES_ESTADOS.delete(raiz)
}

export {
  avaliarConta,
  esAlvos,
  esArrastar,
  esContornos,
  esGraus,
  esResiduos,
  esResolver,
  esSistema,
  lerConta,
  lerValorDigitado,
}
"""


def gerar(origem: Path) -> dict[str, str]:
    pasta = origem / "components"
    commit = subprocess.run(
        ["git", "-C", str(origem), "rev-parse", "HEAD"], capture_output=True, text=True, check=True
    ).stdout.strip()
    partes = [(pasta / "editor_numerico.js").read_text(encoding="utf-8")]
    partes += [(pasta / "esboco" / nome).read_text(encoding="utf-8") for nome in ARQUIVOS_JS]
    texto = "".join(partes)
    for antes, depois in _TROCAS:
        if texto.count(antes) != 1:
            raise SystemExit(f"Trecho não encontrado (ou repetido) no original: {antes[:60]!r}")
        texto = texto.replace(antes, depois)
    cabecalho = (
        f"// Gerado por migration/copiar_esboco_js.py de fologyia/engenering@{commit[:7]}:\n"
        "// components/editor_numerico.js + components/esboco/{"
        + ",".join(ARQUIVOS_JS)
        + "}.\n// Não edite à mão: rode o script de novo.\n"
    )
    css = (pasta / "editor_numerico.css").read_text(encoding="utf-8") + (
        pasta / "esboco" / "esboco.css"
    ).read_text(encoding="utf-8")
    return {
        "esboco.js": cabecalho + texto + _FIM,
        "esboco.css": css,
        "esboco.html": (pasta / "esboco" / "esboco.html").read_text(encoding="utf-8"),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, required=True)
    parser.add_argument("--conferir", action="store_true")
    args = parser.parse_args(argv)
    arquivos = gerar(args.origem.resolve())
    if args.conferir:
        diferentes = [
            nome
            for nome, texto in arquivos.items()
            if not (DESTINO / nome).exists()
            or (DESTINO / nome).read_text(encoding="utf-8") != texto
        ]
        if diferentes:
            print("Divergem do original:", ", ".join(diferentes))
            return 1
        print("Editor de esboço igual ao gerado do original.")
        return 0
    DESTINO.mkdir(parents=True, exist_ok=True)
    for nome, texto in arquivos.items():
        (DESTINO / nome).write_text(texto, encoding="utf-8")
    print(f"Editor de esboço gerado em {DESTINO.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

