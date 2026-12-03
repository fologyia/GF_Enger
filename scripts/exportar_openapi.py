"""Grava o contrato OpenAPI do backend em frontend/src/types/openapi.json.

O frontend gera os tipos a partir dele (``pnpm api:tipos``) sem precisar da API rodando. Rodar da
pasta ``backend`` depois de mudar uma rota ou um schema::

    uv run python ../scripts/exportar_openapi.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "backend"))

from app.main import criar_app  # noqa: E402

destino = RAIZ / "frontend" / "src" / "types" / "openapi.json"
destino.write_text(
    json.dumps(criar_app().openapi(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(f"Contrato gravado em {destino.relative_to(RAIZ)}")
