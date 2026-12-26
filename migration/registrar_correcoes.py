"""Registra as correções autorizadas do núcleo copiado (``migration/correcoes.json``).

O núcleo continua vindo do original sem edição, a não ser nos arquivos que o usuário autorizou
corrigir. Para cada um, este script grava o patch contra o original (``migration/correcoes/``) e o
sha256 do arquivo corrigido; ``verificar_nucleo.py`` aceita o arquivo só com esse sha.

Uso (da raiz do GF_Enger), depois de corrigir um arquivo de ``backend/core``::

    python migration/registrar_correcoes.py --origem ../fologyia/engenering
"""

from __future__ import annotations

import argparse
import difflib
import hashlib
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
MANIFESTO = RAIZ / "migration" / "manifesto_nucleo.json"
REGISTRO = RAIZ / "migration" / "correcoes.json"
PATCHES = RAIZ / "migration" / "correcoes"

#: Que defeito de ``documentation/defeitos_encontrados.md`` cada arquivo corrige.
DEFEITOS = {
    "core/esforcos_modelo.py": [13, 16, 18, 20],
    "core/verificacao_barras.py": [21],
    "core/project_report.py": [15],
    "core/memorial_word.py": [15],
    "core/fatigue_report.py": [15],
    "core/degrau_relatorio.py": [15],
    "core/exportacao_cargas.py": [15],
    "core/montador.py": [2, 3, 9],
    "core/montador_registro.py": [5, 6],
    "core/montador_casos.py": [5],
    "core/montador_sensibilidade.py": [4],
    "core/analise_desenho.py": [7],
    "core/memorial_estrutura.py": [11, 12],
    "core/leitura_do_modelo.py": [14],
    "macros_solidworks/exportar_lista_de_corte.bas": [14],
    "macros_solidworks/exportar_casos_de_carga.bas": [17],
    "data/perfis_ref_gerdau_u.json": [19],
}

#: Quando o usuário autorizou cada correção (as que não estão aqui: 06/12/2026).
AUTORIZADO_EM = {
    "core/verificacao_barras.py": "2026-12-26",
    "core/esforcos_modelo.py": "2026-12-23",
    "core/project_report.py": "2026-12-22",
    "core/memorial_word.py": "2026-12-22",
    "core/fatigue_report.py": "2026-12-22",
    "core/degrau_relatorio.py": "2026-12-22",
    "core/exportacao_cargas.py": "2026-12-22",
    "core/memorial_estrutura.py": "2026-12-15",
    "core/leitura_do_modelo.py": "2026-12-22",
    "macros_solidworks/exportar_lista_de_corte.bas": "2026-12-22",
    "macros_solidworks/exportar_casos_de_carga.bas": "2026-12-22",
    "data/perfis_ref_gerdau_u.json": "2026-12-23",
}


def _sha256(dados: bytes) -> str:
    return hashlib.sha256(dados).hexdigest()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, required=True)
    args = parser.parse_args(argv)
    manifesto = json.loads(MANIFESTO.read_text(encoding="utf-8"))
    destino = RAIZ / manifesto["destino"]
    originais = {r["arquivo"]: r["sha256"] for r in manifesto["arquivos"]}
    PATCHES.mkdir(exist_ok=True)
    registros = []
    for relativo, defeitos in sorted(DEFEITOS.items()):
        original = (args.origem / relativo).read_bytes()
        if _sha256(original) != originais[relativo]:
            raise SystemExit(f"{relativo}: a origem não é a do manifesto.")
        corrigido = (destino / relativo).read_bytes()
        diff = difflib.unified_diff(
            original.decode("utf-8").splitlines(keepends=True),
            corrigido.decode("utf-8").splitlines(keepends=True),
            fromfile=f"a/{relativo}", tofile=f"b/{relativo}",
        )
        patch = PATCHES / (relativo.replace("/", "__") + ".patch")
        patch.write_text("".join(diff), encoding="utf-8")
        registros.append({
            "arquivo": relativo,
            "defeitos": defeitos,
            "autorizado_em": AUTORIZADO_EM.get(relativo, "2026-12-06"),
            "sha256_original": originais[relativo],
            "sha256_corrigido": _sha256(corrigido),
            "patch": patch.relative_to(RAIZ).as_posix(),
        })
    REGISTRO.write_text(
        json.dumps({"correcoes": registros}, ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf-8",
    )
    print(f"{len(registros)} arquivo(s) corrigido(s) registrados em {REGISTRO.relative_to(RAIZ)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
