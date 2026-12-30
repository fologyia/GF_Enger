"""Onde estão o malhador e o CalculiX, e quanto do computador a simulação pode usar.

Os dois ficam em ``programas/``, fora do código (``scripts/instalar_simulador.py``). A conta só troca arquivos com eles.
"""

from __future__ import annotations

import ctypes
import json
import math
import os
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

from app.calculo.nucleo import RAIZ_DO_BACKEND

#: O que fica livre para o resto do computador.
RESERVA_MB = 700


@dataclass(frozen=True, slots=True)
class Programas:
    python_do_malhador: Path
    calculix: Path
    versoes: dict[str, str]


def pasta() -> Path:
    return Path(os.environ.get("GBENGER_PROGRAMAS_DIR") or RAIZ_DO_BACKEND.parent / "programas")


def achar() -> Programas | None:
    """``None`` quando falta um dos dois."""
    raiz, windows = pasta(), sys.platform == "win32"
    python = raiz / "malhador" / ".venv" / ("Scripts/python.exe" if windows else "bin/python")
    informado = os.environ.get("GBENGER_CALCULIX") or (None if windows else shutil.which("ccx"))
    calculix = Path(informado) if informado else raiz / "calculix" / "ccx_i4_static.exe"
    if not python.is_file() or not calculix.is_file():
        return None
    try:
        lidas = json.loads((raiz / "versoes.json").read_text(encoding="utf-8"))
        pacotes = dict(p.split("==", 1) for p in lidas["malhador"])
        versoes = {"calculix": str(lidas["calculix"]), "netgen": pacotes["netgen-mesher"], "opencascade": pacotes["netgen-occt"]}
    except (OSError, ValueError, KeyError):
        versoes = {"calculix": "", "netgen": "", "opencascade": ""}
    return Programas(python, calculix, versoes)


def memoria_livre_mb() -> float:
    if sys.platform == "win32":
        class Estado(ctypes.Structure):
            _fields_ = [("tamanho", ctypes.c_ulong), ("uso", ctypes.c_ulong), *((n, ctypes.c_ulonglong) for n in (
                "total", "livre", "total_com_disco", "livre_com_disco", "total_virtual", "livre_virtual", "estendida"))]

        estado = Estado()
        estado.tamanho = ctypes.sizeof(estado)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(estado))
        return float(estado.livre) / 2**20
    for linha in Path("/proc/meminfo").read_text(encoding="ascii").splitlines():
        if linha.startswith("MemAvailable:"):
            return int(linha.split()[1]) / 1024
    return 0.0


def limite_de_memoria_mb() -> float:
    """Quanto a simulação inteira pode ocupar agora: o que está livre menos a reserva, ou o teto fixado no servidor."""
    livre = max(memoria_livre_mb() - RESERVA_MB, 0.0)
    fixado = float(os.environ.get("GBENGER_SIMULACAO_MEMORIA_MB") or 0)
    return min(livre, fixado) if fixado > 0 else livre


def memoria_prevista_mb(equacoes: int) -> float:
    """Pico da simulação inteira: 200 MB do programa, 300 MB fixos do CalculiX e a matriz fatorada, que cresce com n^(4/3).

    Medido na prova 3 com o solucionador direto em um núcleo: 392 MB em 54 mil equações, 952 MB em 138 mil e 1.250 MB em 183 mil, só o
    CalculiX. A conta fica um pouco acima. Além de 183 mil é extrapolação.
    """
    return 500 + 1e-4 * math.pow(equacoes, 4 / 3)
