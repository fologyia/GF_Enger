"""Instala os programas de simulação do GB CAD em ``programas/``, fora do código e do git.

    python scripts/instalar_simulador.py            instala o que falta
    python scripts/instalar_simulador.py --zip X    usa um pacote do CalculiX já baixado

- Malhador: Netgen com o OpenCASCADE dele (LGPL-2.1), num Python próprio. As DLLs ficam em
  ``programas/malhador/.venv`` e podem ser trocadas.
- Cálculo: CalculiX (GPL-2.0), executável oficial, baixado de quem o publica. O programa só troca
  arquivos com ele.

Só usa a biblioteca padrão. Rodar de novo com tudo instalado não baixa nada.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
CALCULIX = {
    "versao": "2.24",
    "endereco": "https://www.dhondt.de/calculix_2.24_4win.zip",
    "sha256_do_pacote": "8c22c627a2e134b988121a9028a4b0c20fa9aa834448c94040c5cefadee49905",
    "programa": "ccx_i4_static.exe",
    "sha256_do_programa": "169fd8aa08231db949e8e68ab7cbf84c3b6d477638bf154593ab085936270f71",
}
MALHADOR = ("netgen-mesher==6.2.2608", "netgen-occt==7.8.1", "numpy==2.6.0")
LEIA_ME = """Programas de simulação do GB CAD

calculix/  CalculiX CrunchiX {versao}, de Guido Dhondt. Licença GPL-2.0.
           Executável e código-fonte: https://www.dhondt.de/
malhador/  Netgen (https://github.com/NGSolve/netgen) e OpenCASCADE 7.8.1 (https://dev.opencascade.org).
           Licença LGPL-2.1, os dois; o OpenCASCADE tem uma exceção própria. As DLLs podem ser trocadas.

O GBEnger Studio só troca arquivos com esses programas. Apagar esta pasta desliga a simulação e nada mais.
"""


def _sha(arquivo: Path) -> str:
    with arquivo.open("rb") as aberto:
        return hashlib.file_digest(aberto, "sha256").hexdigest()


def pasta_dos_programas() -> Path:
    return Path(os.environ.get("GBENGER_PROGRAMAS_DIR") or RAIZ / "programas")


def instalar_calculix(pasta: Path, pacote: Path | None) -> str:
    alvo = pasta / "calculix" / CALCULIX["programa"]
    if alvo.is_file() and _sha(alvo) == CALCULIX["sha256_do_programa"]:
        return "já instalado"
    if sys.platform != "win32":
        return "só há pacote pronto para Windows; instale o ccx e aponte GBENGER_CALCULIX para ele"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=pasta) as tmp:
        if pacote is None:
            pacote = Path(tmp) / "calculix.zip"
            with urllib.request.urlopen(CALCULIX["endereco"], timeout=60) as resposta, pacote.open("wb") as saida:  # noqa: S310
                shutil.copyfileobj(resposta, saida)
        if _sha(pacote) != CALCULIX["sha256_do_pacote"]:
            raise SystemExit("O pacote do CalculiX não é o esperado (sha256 diferente). Nada foi instalado.")
        provisorio = Path(tmp) / CALCULIX["programa"]
        with zipfile.ZipFile(pacote) as aberto:
            nome = next(n for n in aberto.namelist() if n.rsplit("/", 1)[-1] == CALCULIX["programa"])
            with aberto.open(nome) as origem, provisorio.open("wb") as saida:
                shutil.copyfileobj(origem, saida)
        if _sha(provisorio) != CALCULIX["sha256_do_programa"]:
            raise SystemExit("O executável do CalculiX não é o esperado. Nada foi instalado.")
        provisorio.replace(alvo)
    return "instalado"


def python_do_malhador(pasta: Path) -> Path:
    venv = pasta / "malhador" / ".venv"
    return venv / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def _malhador_pronto(python: Path) -> bool:
    return python.is_file() and subprocess.run(
        [python, "-I", "-c", "import netgen.occ, numpy"], capture_output=True, check=False).returncode == 0


def instalar_malhador(pasta: Path) -> str:
    python = python_do_malhador(pasta)
    if _malhador_pronto(python):
        return "já instalado"
    uv = shutil.which("uv")
    if uv is None:
        raise SystemExit("Falta o uv (https://docs.astral.sh/uv/), que instala o Python do malhador.")
    subprocess.run([uv, "venv", "--quiet", "--clear", "--python", "3.12", python.parents[1]], check=True)
    # Copiar: a pasta do OneDrive recusa as ligações com o cache que o uv faz por padrão.
    subprocess.run([uv, "pip", "install", "--quiet", "--link-mode", "copy", "--python", python, *MALHADOR], check=True)
    if not _malhador_pronto(python):
        raise SystemExit("O Netgen foi instalado, mas não abre neste computador.")
    return "instalado"


def main() -> None:
    argumentos = argparse.ArgumentParser(description="Instala os programas de simulação do GB CAD.")
    argumentos.add_argument("--zip", type=Path, help="pacote do CalculiX já baixado")
    pedido = argumentos.parse_args()
    pasta = pasta_dos_programas()
    pasta.mkdir(parents=True, exist_ok=True)
    situacao = {"calculix": instalar_calculix(pasta, pedido.zip), "malhador": instalar_malhador(pasta)}
    (pasta / "LEIA-ME.txt").write_text(LEIA_ME.format(versao=CALCULIX["versao"]), encoding="utf-8")
    (pasta / "versoes.json").write_text(
        json.dumps({"calculix": CALCULIX["versao"], "malhador": list(MALHADOR)}, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8")
    for nome, texto in situacao.items():
        print(f"{nome}: {texto}")


if __name__ == "__main__":
    main()
