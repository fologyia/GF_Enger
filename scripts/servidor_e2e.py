"""Inicia a API E2E com armazenamento isolado e descartável."""

import os
import sys
import tempfile
from pathlib import Path

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

with tempfile.TemporaryDirectory(prefix="gbenger-e2e-") as pasta:
    os.environ["GBENGER_DATA_DIR"] = pasta
    os.environ["GBENGER_POLITICA_DE_MODULOS"] = "todos"
    os.environ["GBENGER_MODO_DE_ACESSO"] = "local"
    os.environ['GBENGER_CORS_ORIGINS'] = '["http://127.0.0.1:15173"]'
    os.environ["GBENGER_DATABASE_URL"] = f"sqlite:///{(Path(pasta) / 'e2e.sqlite3').as_posix()}"
    uvicorn.run("app.main:app", host="127.0.0.1", port=18080, log_level="warning")
