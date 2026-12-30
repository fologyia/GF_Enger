"""Prova 3: tempo e pico de memória do CalculiX por solucionador e por fase, com teto de memória.

Uso, com o Python da prova 2: python -I tamanho.py peça escala solucionador [núcleos] [teto em GB] [limite em s]
"""
import ctypes
import json
import re
import subprocess
import sys
import time
from ctypes import wintypes
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent / "prova2"))
import cadeia as c  # noqa: E402

FASES = [("preparo da matriz", "Determining the structure"), ("montagem", "symmetric stiffness/mass"), ("solução", "Factoring the system|Solving the system|using the symmetric|iterative solver|solver"), ("tensões", "Job finished|Using up to .* stress calculation")]


class _Estado(ctypes.Structure):
    _fields_ = [("tamanho", wintypes.DWORD), ("uso", wintypes.DWORD), *[(n, ctypes.c_ulonglong) for n in ("total", "livre", "a", "b", "e", "d", "f")]]


def memoria_livre_gb() -> float:
    e = _Estado()
    e.tamanho = ctypes.sizeof(e)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(e))
    return e.livre / 2**30


def _agora_mb(processo) -> float:
    m = c._Memoria()
    m.cb = ctypes.sizeof(m)
    ler = ctypes.WinDLL("psapi").GetProcessMemoryInfo
    ler.argtypes = [wintypes.HANDLE, ctypes.POINTER(c._Memoria), wintypes.DWORD]
    return m.PagefileUsage / 2**20 if ler(int(processo._handle), ctypes.byref(m), m.cb) else 0.0


def vigiar(pasta: Path, nucleos: int, teto_gb: float, limite_s: float) -> dict:
    """Roda e acompanha: a memória a cada 50 ms e a última linha escrita pelo programa, que diz a fase."""
    t0, amostras, motivo = time.perf_counter(), [], None
    with open(pasta / "m.log", "w") as log:
        p = subprocess.Popen([str(c.CCX), "m"], cwd=pasta, stdout=log, stderr=subprocess.STDOUT, env={"OMP_NUM_THREADS": str(nucleos), "SYSTEMROOT": "C:\\Windows", "TEMP": str(pasta)})
        while p.poll() is None:
            t, mb = time.perf_counter() - t0, _agora_mb(p)
            amostras.append((t, mb, (pasta / "m.log").stat().st_size))
            if mb > teto_gb * 1024 or memoria_livre_gb() < 1.0:
                motivo = f"passou do teto de memória ({mb / 1024:.1f} GB)"
            elif t > limite_s:
                motivo = f"passou de {limite_s:.0f} s"
            if motivo:
                p.kill()
                p.wait()
                break
            time.sleep(0.05)
    total, texto = time.perf_counter() - t0, (pasta / "m.log").read_text(errors="replace")
    fases: dict[str, dict] = {}
    for (ta, mb, fim), (tb, *_ ) in zip(amostras, [*amostras[1:], (total, 0, 0)]):
        visto, fase = texto[:fim], "leitura"
        for nome, marca in FASES:
            if re.search(marca, visto):
                fase = nome
        f = fases.setdefault(fase, {"s": 0.0, "pico_mb": 0.0})
        f["s"] += tb - ta
        f["pico_mb"] = max(f["pico_mb"], mb)
    return {"tempo_s": round(total, 2), "pico_mb": round(max(m for _, m, _ in amostras)), "terminou": motivo is None and p.returncode == 0 and "Job finished" in texto,
            "motivo": motivo or (texto.strip().splitlines()[-1][:160] if p.returncode else None), "fases": {n: {"s": round(f["s"], 2), "pico_mb": round(f["pico_mb"])} for n, f in fases.items()}}


def principal(peca: str, escala: float, solver: str, nucleos: int = 8, teto_gb: float = 8.0, limite_s: float = 50.0) -> dict:
    d = c.PECAS[peca]
    geo, _, _ = c.abrir(peca)
    malha = c.malhar(geo, d["maxh"] * escala, {n: h * escala for n, h in d.get("finas", {}).items()})
    forcas, _ = c.na_face(malha, *d["carga"])
    presos = [(c.nos_da(malha, f), g) for f, gs in d["presos"] for g in gs]
    pasta = c.TMP / f"p3_{peca}_{escala}_{solver}".replace(" ", "")
    # Grava a entrada pela mesma função da prova 2, mas o cálculo é vigiado aqui.
    c.calcular_entrada(pasta, malha, presos, forcas, solver)
    r = vigiar(pasta, nucleos, teto_gb, limite_s)
    if r["terminou"]:
        campos = c.ler_frd(pasta / "m.frd", len(malha["nos"]))
        r["mises_max"], r["u_max"] = float(c.mises(campos["s"]).max()), float((campos["u"] ** 2).sum(axis=1).max() ** 0.5)
    for pesado in pasta.glob("m.*"):
        if pesado.suffix not in (".log",):
            pesado.unlink()
    travados = {(int(n), g) for ns, g in presos for n in ns}
    return {"peca": peca, "escala": escala, "solver": solver, "nucleos": nucleos, "elementos": len(malha["tets"]), "equacoes": 3 * len(malha["nos"]) - len(travados), **r}


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    a = sys.argv[1:]
    r = principal(a[0], float(a[1]), a[2], *(int(x) for x in a[3:4]), *(float(x) for x in a[4:6]))
    (AQUI / "resultados").mkdir(exist_ok=True)
    with open(AQUI / "resultados/tamanho.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(json.dumps(r, ensure_ascii=False))
