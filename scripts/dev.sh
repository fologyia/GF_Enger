#!/usr/bin/env bash
# Sobe a API (porta 8000) e o frontend (porta 5173) para desenvolvimento.
# Uso: ./scripts/dev.sh   (Ctrl+C encerra os dois)
set -euo pipefail
raiz="$(cd "$(dirname "$0")/.." && pwd)"
(cd "$raiz/backend" && uv sync --quiet && uv run uvicorn app.main:app --reload --port 8000) &
api=$!
trap 'kill $api 2>/dev/null || true' EXIT
cd "$raiz/frontend" && pnpm install --silent && pnpm dev
