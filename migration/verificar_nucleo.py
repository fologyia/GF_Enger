"""Confere que o núcleo copiado continua idêntico ao do programa original.

Compara cada arquivo listado em ``migration/manifesto_nucleo.json`` com o sha256 gravado na cópia
e acusa arquivos alterados, ausentes ou acrescentados em ``backend/core``. O núcleo copiado não se
edita, a não ser por correção autorizada: o arquivo corrigido tem que bater com o sha256 gravado em
``migration/correcoes.json`` (por ``registrar_correcoes.py``, com o patch contra o original) e o
defeito fica registrado em ``documentation/defeitos_encontrados.md``.

Com ``--origem`` também confere a cópia contra um clone do repositório original.

Uso (da raiz do GF_Enger)::

    python migration/verificar_nucleo.py
    python migration/verificar_nucleo.py --origem ../fologyia/engenering
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
MANIFESTO = RAIZ / "migration" / "manifesto_nucleo.json"
CORRECOES = RAIZ / "migration" / "correcoes.json"


def _sha256(caminho: Path) -> str:
    return hashlib.sha256(caminho.read_bytes()).hexdigest()


def conferir(origem: Path | None = None) -> list[str]:
    manifesto = json.loads(MANIFESTO.read_text(encoding="utf-8"))
    destino = RAIZ / manifesto["destino"]
    problemas: list[str] = []
    listados = set()
    corrigidos = {}
    if CORRECOES.exists():
        for item in json.loads(CORRECOES.read_text(encoding="utf-8"))["correcoes"]:
            corrigidos[item["arquivo"]] = item["sha256_corrigido"]
            if not (RAIZ / item["patch"]).exists():
                problemas.append(f"correção sem patch: {item['arquivo']}")
    for registro in manifesto["arquivos"]:
        relativo = registro["arquivo"]
        listados.add(relativo)
        copia = destino / relativo
        if not copia.exists():
            problemas.append(f"ausente: {relativo}")
            continue
        esperado = corrigidos.get(relativo, registro["sha256"])
        if _sha256(copia) != esperado:
            problemas.append(f"alterado: {relativo}")
        if origem is not None:
            original = origem / relativo
            if not original.exists():
                problemas.append(f"não existe mais na origem: {relativo}")
            elif _sha256(original) != registro["sha256"]:
                problemas.append(f"a origem mudou desde a cópia: {relativo}")
    for extra in sorted((destino / "core").rglob("*.py")):
        relativo = extra.relative_to(destino).as_posix()
        if relativo not in listados:
            problemas.append(f"acrescentado sem manifesto: {relativo}")
    return problemas


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, default=None)
    args = parser.parse_args(argv)
    problemas = conferir(args.origem.resolve() if args.origem else None)
    manifesto = json.loads(MANIFESTO.read_text(encoding="utf-8"))
    if problemas:
        print(f"O núcleo copiado diverge do manifesto ({len(problemas)} problema(s)):")
        for p in problemas:
            print("  -", p)
        return 1
    corrigidos = len(json.loads(CORRECOES.read_text(encoding="utf-8"))["correcoes"]) if CORRECOES.exists() else 0
    print(
        f"Núcleo íntegro: {len(manifesto['arquivos']) - corrigidos} arquivos idênticos ao commit "
        f"{manifesto['origem']['commit'][:7]} de {manifesto['origem']['repositorio']}"
        + (f" e {corrigidos} com correção autorizada (migration/correcoes.json)." if corrigidos else ".")
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
