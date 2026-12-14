"""Copia para o Studio os componentes em JS do original usados por Fluidos e Térmica.

São componentes do ``st.components.v2`` (``html``, ``css`` e ``js``) que recebem ``data``,
``parentElement`` e ``setTriggerValue``: a prancheta da rede de tubos, a do circuito fechado e o
tocador de animações. O Studio os hospeda com a mesma ponte (``ComponenteDoOriginal.tsx``).

Cada arquivo é o original byte a byte; no JS só se acrescenta, no fim, ``desmontar(raiz)``, que
esquece o estado da prancheta quando a aba fecha. ``--conferir`` acusa se algo divergir.

Uso (da raiz do GF_Enger)::

    python migration/copiar_componentes_js.py --origem ../engenering
    python migration/copiar_componentes_js.py --origem ../engenering --conferir
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "frontend" / "src" / "components" / "original"

#: pasta no original (``components/<pasta>``) → nome dos três arquivos.
COMPONENTES = {
    "prancheta_rede": "rede",
    "prancheta_circuito": "circuito",
    "animacao": "animacao",
}

_FIM = """
// ---- Studio: fechar a aba ------------------------------------------------------------------------
export function desmontar(raiz) {
  ESTADOS.delete(raiz)
}
"""


def gerar(origem: Path) -> dict[Path, str]:
    commit = subprocess.run(
        ["git", "-C", str(origem), "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True
    ).stdout.strip()
    saida: dict[Path, str] = {}
    for pasta, nome in COMPONENTES.items():
        base = origem / "components" / pasta
        for extensao in ("html", "css"):
            saida[DESTINO / f"{nome}.{extensao}"] = (base / f"{nome}.{extensao}").read_text(encoding="utf-8")
        cabecalho = (
            f"// Copiado por migration/copiar_componentes_js.py de fologyia/engenering@{commit}:\n"
            f"// components/{pasta}/{nome}.js. Não edite à mão: rode o script de novo.\n"
        )
        texto = (base / f"{nome}.js").read_text(encoding="utf-8")
        saida[DESTINO / f"{nome}.js"] = cabecalho + texto + _FIM
    return saida


def main() -> int:
    argumentos = argparse.ArgumentParser(description=__doc__)
    argumentos.add_argument("--origem", type=Path, required=True)
    argumentos.add_argument("--conferir", action="store_true")
    opcoes = argumentos.parse_args()
    arquivos = gerar(opcoes.origem.resolve())
    if opcoes.conferir:
        diferentes = [str(c) for c, t in arquivos.items() if not c.exists() or c.read_text(encoding="utf-8") != t]
        for caminho in diferentes:
            print(f"diverge do original: {caminho}")
        return 1 if diferentes else 0
    DESTINO.mkdir(parents=True, exist_ok=True)
    for caminho, texto in arquivos.items():
        caminho.write_bytes(texto.encode("utf-8"))
        print(f"gerado: {caminho.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
