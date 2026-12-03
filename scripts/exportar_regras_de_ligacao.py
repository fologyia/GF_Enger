"""Grava em fixtures/referencias/ligacoes.json a regra de ligação do núcleo para todos os pares.

O editor do Studio recusa na hora uma ligação errada com a regra de
``frontend/src/modules/formula-studio/lib/portas.ts``; ``frontend/tests/unit/portas.test.ts``
confere essa regra contra este arquivo, e ``backend/tests_studio/test_regras_de_ligacao.py``
confere que o arquivo continua igual ao que o núcleo decide. Rodar da pasta ``backend``::

    uv run python ../scripts/exportar_regras_de_ligacao.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "backend"))
DESTINO = RAIZ / "fixtures" / "referencias" / "ligacoes.json"


def regras() -> dict:
    from app.engines.mathematics import montador

    catalogo = montador.catalogo("solidos")
    vistas: dict[tuple, dict] = {}
    for bloco in catalogo["blocos"]:
        for porta in (*bloco["entradas"], *bloco["saidas"]):
            chave = (porta["tipo"], porta.get("dimensao"))
            vistas.setdefault(chave, {"tipo": porta["tipo"], "dimensao": porta.get("dimensao")})
    portas = sorted(vistas.values(), key=lambda p: (p["tipo"], str(p["dimensao"])))
    pares = [
        [i, j, montador.pode_ligar(saida, entrada)]
        for i, saida in enumerate(portas)
        for j, entrada in enumerate(portas)
    ]
    return {"formato": "gbenger-studio/regras-de-ligacao/v1", "portas": portas, "pares": pares}


if __name__ == "__main__":
    DESTINO.write_text(json.dumps(regras(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Regras gravadas em {DESTINO.relative_to(RAIZ)}")
