"""Exporta os projetos de um SQLite anterior às contas usando o backend que os gravou."""

from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", type=Path, required=True)
    parser.add_argument("--dados", type=Path, required=True)
    parser.add_argument("--saida", type=Path, required=True)
    args = parser.parse_args()

    arquivo = args.dados.resolve() / "studio.sqlite3"
    if not arquivo.is_file():
        return
    uri = arquivo.as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as conexao:
        colunas = {coluna[1] for coluna in conexao.execute("PRAGMA table_info(projetos)")}
    if not colunas or "dono_id" in colunas:
        return

    os.environ["GBENGER_DATA_DIR"] = str(args.dados.resolve())
    os.environ["GBENGER_DATABASE_URL"] = ""
    sys.path.insert(0, str(args.backend.resolve()))
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import Session

    from app.models.tabelas import Projeto
    from app.modules.pacote import exportar

    args.saida.mkdir(mode=0o700)
    motor = create_engine("sqlite://", creator=lambda: sqlite3.connect(uri, uri=True))
    try:
        with Session(motor) as banco:
            projetos = banco.scalars(select(Projeto).order_by(Projeto.id)).all()
            for indice, projeto in enumerate(projetos, start=1):
                pacote = exportar(projeto)
                (args.saida / f"projeto-{indice:02}.gbenger.json").write_text(
                    pacote.model_dump_json(indent=2) + "\n", encoding="utf-8",
                )
            print(f"Projetos exportados no formato projeto/v1: {len(projetos)}")
    finally:
        motor.dispose()


if __name__ == "__main__":
    main()
