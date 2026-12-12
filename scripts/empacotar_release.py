"""Monta o pacote da VPS: o que o servidor precisa para rodar, a partir do que está no git.

Rodar da raiz do repositório, depois de ``pnpm build`` no frontend::

    python scripts/empacotar_release.py <saida.tar.gz>

Entram: o backend (sem testes), ``migration/manifesto_nucleo.json`` (procedência do motor),
``fixtures/exemplos`` (exemplos de conjunto), os scripts de serviço e de conta, a tela compilada
(``frontend/dist``) e ``VERSAO`` com o commit. Arquivo fora do git não entra (nada de .venv, banco
ou segredo), exceto a tela compilada.
"""

from __future__ import annotations

import subprocess
import sys
import tarfile
from io import BytesIO
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
ENTRAM = (
    "backend/", "migration/manifesto_nucleo.json", "fixtures/exemplos/",
    "scripts/servir_online.py", "scripts/criar_conta.py", "scripts/exportar_projetos_vps.py",
)
FICAM_FORA = ("backend/tests_studio/", "backend/tests/")


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=RAIZ, check=True, capture_output=True, text=True).stdout


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("Uso: python scripts/empacotar_release.py <saida.tar.gz>")
    tela = RAIZ / "frontend" / "dist"
    if not (tela / "index.html").is_file():
        sys.exit("Compile a tela antes: cd frontend && pnpm build")
    if _git("status", "--porcelain", "--", *ENTRAM).strip():
        sys.exit("Há mudança sem commit no que vai para a VPS: faça o commit antes.")
    arquivos = [
        a for a in _git("ls-files", "--", *ENTRAM).splitlines()
        if not a.startswith(FICAM_FORA) and "__pycache__" not in a
    ]
    commit = _git("rev-parse", "--short", "HEAD").strip()
    saida = Path(sys.argv[1])
    with tarfile.open(saida, "w:gz") as tar:
        for nome in arquivos:
            tar.add(RAIZ / nome, arcname=nome, recursive=False)
        tar.add(tela, arcname="frontend/dist")
        conteudo = f"{commit}\n".encode()
        versao = tarfile.TarInfo("VERSAO")
        versao.size = len(conteudo)
        tar.addfile(versao, BytesIO(conteudo))
    print(f"{saida} ({len(arquivos)} arquivos do git + tela compilada, commit {commit})")


if __name__ == "__main__":
    main()
