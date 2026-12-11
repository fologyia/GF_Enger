"""Serve o Studio em loopback atrás do proxy HTTPS, com sessões por conta."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import uvicorn
from starlette.staticfiles import StaticFiles


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frontend", type=Path, required=True)
    parser.add_argument("--dados", type=Path, required=True)
    # A unidade do serviço anterior pode continuar passando este argumento durante a troca.
    parser.add_argument("--senha-arquivo", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--porta", type=int, default=18777)
    parser.add_argument("--postgresql", action="store_true", help="Usar PostgreSQL pela variável GBENGER_DATABASE_URL.")
    parser.add_argument("--somente-preparar", action="store_true", help="Criar as tabelas e sair.")
    args = parser.parse_args()
    if not (args.frontend / "index.html").is_file():
        parser.error("Informe a pasta da versão compilada do frontend.")

    os.environ["GBENGER_MODO_DE_ACESSO"] = "online"
    os.environ["GBENGER_DATA_DIR"] = str(args.dados.resolve())
    if args.postgresql:
        if not os.environ.get("GBENGER_DATABASE_URL", "").startswith("postgresql+psycopg://"):
            parser.error("Configure GBENGER_DATABASE_URL com postgresql+psycopg:// antes de iniciar.")
    else:
        # SQLite em <dados>/studio.sqlite3, sujeito à regra 8.
        os.environ["GBENGER_DATABASE_URL"] = ""
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

    if args.somente_preparar:
        from app.repositories import banco

        banco.criar_tabelas()
        print("Banco preparado.")
        return

    from app.main import criar_app

    # O app aplica a verificação da origem das gravações também atrás do proxy.
    app = criar_app(servir_tela=False)
    app.mount("/", StaticFiles(directory=args.frontend, html=True), name="studio")
    uvicorn.run(app, host="127.0.0.1", port=args.porta, access_log=False, forwarded_allow_ips="127.0.0.1")


if __name__ == "__main__":
    main()
