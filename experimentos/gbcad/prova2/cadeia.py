"""Prova 2: STEP -> malha (Netgen) -> CalculiX -> tensão, com as faces pelo nome de origem.

Uso: python -I cadeia.py [peça ...]     Unidades: mm, N, MPa.
"""
from __future__ import annotations

import ctypes
import json
import math
import subprocess
import sys
import time
from ctypes import wintypes
from pathlib import Path

import netgen.occ as occ
import numpy as np

AQUI = Path(__file__).resolve().parent
TMP = AQUI / ".tmp"
CCX = AQUI / "programas/calculix/ccx_i4_static.exe"
E, NU = 200_000.0, 0.3

#: Tetraedro de 10 nós na ordem do Netgen (meios 12, 13, 14, 23, 24, 34) para a do CalculiX (12, 23, 13, 14, 24, 34).
NETGEN_PARA_CALCULIX = [0, 1, 2, 3, 4, 7, 5, 6, 8, 9]
MEIOS = [(0, 1), (1, 2), (0, 2), (0, 3), (1, 3), (2, 3)]
#: Triângulo de 6 nós: o Netgen numera cada meio pelo canto oposto (23, 13, 12); aqui é 12, 23, 13.
TRIANGULO = [0, 1, 2, 5, 3, 4]


class CadeiaQuebrada(RuntimeError):
    pass


# ----------------------------------------------------------------- desenho -> malha

def abrir(peca: str, formato: str = "step"):
    """Lê a peça no OpenCASCADE do Netgen e dá a cada face o nome de origem, conferindo volume, área, centro e ordem."""
    ficha = json.loads((TMP / f"{peca}.json").read_text(encoding="utf-8"))
    forma = occ.OCCGeometry(str(TMP / f"{peca}.{formato}")).shape
    if abs(forma.mass / ficha["volume"] - 1) > 1e-6:
        raise CadeiaQuebrada(f"volume {forma.mass} contra {ficha['volume']} no desenho")
    faces = list(forma.faces)
    if len(faces) != len(ficha["faces"]):
        raise CadeiaQuebrada(f"{len(faces)} faces contra {len(ficha['faces'])} no desenho")
    usados, mesma_ordem = set(), True
    tamanho = ficha["volume"] ** (1 / 3)
    for i, f in enumerate(faces):
        c = f.center
        iguais = [j for j, d in enumerate(ficha["faces"]) if abs(f.mass / d["area"] - 1) < 1e-5 and math.dist((c.x, c.y, c.z), d["centro"]) < 1e-4 * tamanho]
        if len(iguais) != 1 or iguais[0] in usados:
            raise CadeiaQuebrada(f"a face {i} tem {len(iguais)} pares no desenho")
        usados.add(iguais[0])
        mesma_ordem &= iguais[0] == i
        f.name = ficha["faces"][iguais[0]]["nome"]
    return occ.OCCGeometry(forma), ficha, mesma_ordem


def malhar(geo, maxh: float, finas: dict[str, float] | None = None, grading: float = 0.3) -> dict:
    # O tamanho por face só vale se estiver na forma antes de a geometria ser montada: depois disso o Netgen o ignora calado.
    forma = geo.shape
    for f in forma.faces:
        f.maxh = (finas or {}).get(f.name, 1e9)
    m = occ.OCCGeometry(forma).GenerateMesh(maxh=maxh, grading=grading, segmentsperedge=1, curvaturesafety=2)
    m.SecondOrder()
    nos = np.array([p.p for p in m.Points()])
    tets = np.array([[v.nr for v in e.points] for e in m.Elements3D()])[:, NETGEN_PARA_CALCULIX] - 1
    faces: dict[str, list] = {}
    for e in m.Elements2D():
        faces.setdefault(m.GetBCName(e.index - 1), []).append([v.nr for v in e.points])
    faces = {n: np.array(t)[:, TRIANGULO] - 1 for n, t in faces.items()}
    # Orientação: o CalculiX pede volume positivo.
    a, b, c, d = (nos[tets[:, i]] for i in range(4))
    if (np.einsum("ij,ij->i", np.cross(b - a, c - a), d - a) < 0).any():
        tets = tets[:, [1, 0, 2, 3, 4, 6, 5, 8, 7, 9]]
        a, b = b, a
    volumes = np.einsum("ij,ij->i", np.cross(b - a, c - a), d - a) / 6
    if (volumes <= 0).any():
        raise CadeiaQuebrada(f"{(volumes <= 0).sum()} elementos invertidos")
    # A ordem dos nós é conferida pela geometria: o nó do meio tem de estar perto do meio dos cantos dele.
    for n, (i, j) in enumerate(MEIOS):
        desvio = np.linalg.norm(nos[tets[:, 4 + n]] - (nos[tets[:, i]] + nos[tets[:, j]]) / 2, axis=1) / np.linalg.norm(nos[tets[:, i]] - nos[tets[:, j]], axis=1)
        if desvio.max() > 0.3:
            raise CadeiaQuebrada(f"nó do meio fora do lugar: {desvio.max():.2f} do lado")
    for nome, h in (finas or {}).items():
        t = faces[nome]
        lado = np.median([np.linalg.norm(nos[t[:, i]] - nos[t[:, j]], axis=1) for i, j in ((0, 1), (1, 2), (0, 2))])
        if lado > 1.5 * h:
            raise CadeiaQuebrada(f"pedi {h} mm em {nome} e a malha saiu com {lado:.2f}")
    return {"nos": nos, "tets": tets, "faces": faces, "volume_dos_cantos": float(volumes.sum())}


# ----------------------------------------------------------------- cargas

_P = [(1 / 6, 1 / 6), (2 / 3, 1 / 6), (1 / 6, 2 / 3)]


def _forma(r: float, s: float):
    t = 1 - r - s
    n = np.array([t * (2 * t - 1), r * (2 * r - 1), s * (2 * s - 1), 4 * t * r, 4 * r * s, 4 * t * s])
    dr = np.array([1 - 4 * t, 4 * r - 1, 0, 4 * (t - r), 4 * s, -4 * s])
    ds = np.array([1 - 4 * t, 0, 4 * s - 1, -4 * r, 4 * r, 4 * (t - s)])
    return n, dr, ds


def _elementos_de_area(malha: dict, nome: str):
    tri, nos = malha["faces"][nome], malha["nos"]
    for r, s in _P:
        n, dr, ds = _forma(r, s)
        yield n, np.cross(np.einsum("i,eij->ej", dr, nos[tri]), np.einsum("i,eij->ej", ds, nos[tri])) / 6


def volume_pela_superficie(malha: dict) -> float:
    """Teorema da divergência: um terço da integral de x . n. Só dá o volume se toda face apontar para fora."""
    return sum(float(np.einsum("ej,ej->", np.einsum("i,eij->ej", n, malha["nos"][malha["faces"][f]]), da)) for f in malha["faces"] for n, da in _elementos_de_area(malha, f)) / 3


def na_face(malha: dict, nome: str, tracao) -> tuple[np.ndarray, float]:
    """Forças nos nós de uma tração (vetor em MPa, ou pressão contra a face quando é número), e a área integrada."""
    if nome not in malha["faces"]:
        raise CadeiaQuebrada(f"a face {nome} não chegou à malha")
    tri, nos = malha["faces"][nome], malha["nos"]
    f, area = np.zeros_like(nos), 0.0
    for n, para_fora in _elementos_de_area(malha, nome):
        da = np.linalg.norm(para_fora, axis=1)
        area += da.sum()
        t = -tracao * para_fora if np.isscalar(tracao) else da[:, None] * np.asarray(tracao, float)
        for i in range(6):
            np.add.at(f, tri[:, i], n[i] * t)
    return f, float(area)


# ----------------------------------------------------------------- CalculiX

class _Memoria(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("a", ctypes.c_size_t), ("b", ctypes.c_size_t), ("c", ctypes.c_size_t), ("d", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t)]


def _pico(processo: subprocess.Popen) -> float:
    m = _Memoria()
    m.cb = ctypes.sizeof(m)
    ler = ctypes.WinDLL("psapi").GetProcessMemoryInfo
    ler.argtypes = [wintypes.HANDLE, ctypes.POINTER(_Memoria), wintypes.DWORD]
    return m.PeakPagefileUsage / 2**20 if ler(int(processo._handle), ctypes.byref(m), m.cb) else float("nan")


def _linhas(rotulo: str, valores, por_linha: int = 8) -> str:
    v = [str(x) for x in valores]
    return f"{rotulo}\n" + "".join(", ".join(v[i:i + por_linha]) + ",\n" for i in range(0, len(v), por_linha))


def calcular_entrada(pasta: Path, malha: dict, presos: list[tuple[np.ndarray, int]], forcas: np.ndarray, solver: str = "SPOOLES") -> list[tuple[int, int]]:
    """Grava o arquivo de entrada do CalculiX e devolve os graus de liberdade travados."""
    pasta.mkdir(parents=True, exist_ok=True)
    for velho in pasta.glob("m.*"):
        velho.unlink()
    nos, tets = malha["nos"], malha["tets"]
    with open(pasta / "m.inp", "w", encoding="ascii") as a:
        a.write("*NODE, NSET=TODOS\n" + "".join(f"{i}, {x:.10g}, {y:.10g}, {z:.10g}\n" for i, (x, y, z) in enumerate(nos, 1)))
        a.write("*ELEMENT, TYPE=C3D10, ELSET=PECA\n" + "".join(f"{i}, " + ", ".join(map(str, e + 1)) + "\n" for i, e in enumerate(tets, 1)))
        a.write(f"*MATERIAL, NAME=ACO\n*ELASTIC\n{E}, {NU}\n*SOLID SECTION, ELSET=PECA, MATERIAL=ACO\n")
        travados = sorted({(int(n), d) for ns, d in presos for n in ns})
        a.write(_linhas("*NSET, NSET=PRESOS", sorted({n + 1 for n, _ in travados})))
        a.write("*BOUNDARY\n" + "".join(f"{n + 1}, {d}, {d}\n" for n, d in travados))
        a.write(f"*STEP\n*STATIC, SOLVER={solver}\n*CLOAD\n" + "".join(f"{i + 1}, {d + 1}, {forcas[i, d]:.12g}\n" for i, d in zip(*np.nonzero(forcas))))
        a.write("*NODE FILE\nU\n*EL FILE\nS\n*NODE PRINT, NSET=PRESOS, TOTALS=ONLY\nRF\n*END STEP\n")
    return travados


def calcular(peca: str, malha: dict, presos: list[tuple[np.ndarray, int]], forcas: np.ndarray, solver: str = "SPOOLES", nucleos: int = 4, limite_s: int = 50) -> dict:
    pasta, nos = TMP / f"ccx_{peca}", malha["nos"]
    travados = calcular_entrada(pasta, malha, presos, forcas, solver)
    t0 = time.perf_counter()
    with open(pasta / "m.log", "w") as log:
        p = subprocess.Popen([str(CCX), "m"], cwd=pasta, stdout=log, stderr=subprocess.STDOUT, env={"OMP_NUM_THREADS": str(nucleos), "SYSTEMROOT": "C:\\Windows", "TEMP": str(TMP)})
        try:
            codigo = p.wait(limite_s)
        except subprocess.TimeoutExpired:
            p.kill()
            raise CadeiaQuebrada(f"passou de {limite_s} s") from None
    tempo, texto = time.perf_counter() - t0, (pasta / "m.log").read_text(errors="replace")
    if codigo or "Job finished" not in texto:
        raise CadeiaQuebrada(f"o CalculiX terminou com {codigo}: {texto[-400:]}")
    campos = ler_frd(pasta / "m.frd", len(nos))
    total = [float(x) for x in (pasta / "m.dat").read_text().split() if _numero(x)][-3:]
    # O CalculiX imprime a força externa total no nó: a reação e também a carga aplicada nele. A reação é o que sobra.
    presos_ = sorted({n for n, _ in travados})
    return {**campos, "reacao": np.array(total) - forcas[presos_].sum(axis=0), "tempo_s": tempo, "pico_mb": _pico(p), "equacoes": 3 * len(nos) - len(travados)}


def _numero(x: str) -> bool:
    try:
        float(x)
    except ValueError:
        return False
    return True


#: Campos lidos do resultado: nome no arquivo, nome aqui e quantas colunas. O `ERROR` é o erro estimado pelo próprio CalculiX, em %.
CAMPOS = {"DISP": ("u", 3), "STRESS": ("s", 6), "ERROR": ("erro", 1)}


def ler_frd(arquivo: Path, n: int) -> dict:
    """Os campos do último passo. Colunas fixas: nó em 3-13, valores de 12 em 12."""
    saida, atual = {}, None
    for linha in arquivo.read_text(errors="replace").splitlines():
        if linha.startswith(" -4"):
            campo = CAMPOS.get(linha[5:13].strip())
            atual = saida.setdefault(campo[0], np.full((n, campo[1]), np.nan)) if campo else None
        elif linha.startswith(" -3"):
            atual = None
        elif atual is not None and linha.startswith(" -1"):
            atual[int(linha[3:13]) - 1, :] = [float(linha[13 + 12 * i:25 + 12 * i]) for i in range(atual.shape[1])]
    if any(c not in saida or np.isnan(saida[c]).any() for c in ("u", "s")):
        raise CadeiaQuebrada("o resultado veio incompleto")
    return saida


def mises(s: np.ndarray) -> np.ndarray:
    x, y, z, xy, yz, zx = s.T
    return np.sqrt(((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 3 * (xy**2 + yz**2 + zx**2))


# ----------------------------------------------------------------- peças

def nos_da(malha: dict, face: str) -> np.ndarray:
    if face not in malha["faces"]:
        raise CadeiaQuebrada(f"a face {face} não chegou à malha")
    return np.unique(malha["faces"][face])


def perto(malha: dict, ponto) -> int:
    return int(np.argmin(np.linalg.norm(malha["nos"] - np.asarray(ponto, float), axis=1)))


def viga(malha, r):
    P, L, b, h = 1000.0, 200.0, 20.0, 20.0
    inercia, G = b * h**3 / 12, E / (2 * (1 + NU))
    meio = perto(malha, (L / 2, b / 2, h))
    ponta = nos_da(malha, "E1/lado(b)")
    return {"flecha na ponta (mm)": (-r["u"][ponta, 2].mean(), P * L**3 / (3 * E * inercia) + P * L / (5 / 6 * G * b * h)),
            "tensão a meio vão (MPa)": (r["s"][meio, 0], P * (L - malha["nos"][meio, 0]) * h / 2 / inercia)}


def placa(malha, r):
    d_w = 0.2
    kt = (2 + (1 - d_w) ** 3) / (1 - d_w)
    borda = perto(malha, (0, 10, 0))
    longe = perto(malha, (150, 25, 5))
    return {"tensão na borda do furo (MPa)": (r["s"][borda, 0], 100 * kt), "tensão longe do furo (MPa)": (r["s"][longe, 0], 100.0)}


def tubo(malha, r):
    a, b, p = 20.0, 40.0, 100.0
    k, dentro, fora = a * a * p / (b * b - a * a), perto(malha, (a, 0, 15)), perto(malha, (b, 0, 15))
    return {"tensão circunferencial dentro (MPa)": (r["s"][dentro, 1], k * (1 + b * b / a / a)), "tensão circunferencial fora (MPa)": (r["s"][fora, 1], 2 * k),
            "deslocamento radial dentro (mm)": (r["u"][dentro, 0], k / E * ((1 - NU) * a + (1 + NU) * b * b / a))}


PECAS = {
    "viga": {"maxh": 7, "presos": [("E1/lado(d)", (1, 2, 3))], "carga": ("E1/lado(b)", (0, 0, -2.5)), "conta": viga},
    "placa": {"maxh": 10, "finas": {"F1/lado(c)": 1.5}, "presos": [("E1/lado(d)", (1,)), ("E1/lado(a)", (2,)), ("E1/fundo", (3,))], "carga": ("E1/lado(b)", (100, 0, 0)), "conta": placa},
    "tubo": {"maxh": 4, "presos": [("C1/lado(b)", (1,)), ("C2/lado(c)", (2,)), ("E1/fundo", (3,))], "carga": ("E1/lado(dentro)", 100.0), "conta": tubo},
    "suporte": {"maxh": 8, "finas": {"A1/a0": 3, "F1/lado(c)": 3, "F2/lado(c)": 3}, "presos": [("E1/fundo", (1, 2, 3))], "carga": ("E2/topo", (2.0, 0, 0)), "conta": None},
}


def rodar(peca: str, formato: str = "step", escala: float = 1.0, solver: str = "SPOOLES", nucleos: int = 4) -> dict:
    d, t0 = PECAS[peca], time.perf_counter()
    geo, ficha, mesma_ordem = abrir(peca, formato)
    malha = malhar(geo, d["maxh"] * escala, {n: h * escala for n, h in d.get("finas", {}).items()})
    t_malha = time.perf_counter() - t0
    faltam = sorted({f["nome"] for f in ficha["faces"]} ^ set(malha["faces"]))
    areas = max(abs(na_face(malha, f["nome"], (0, 0, 0))[1] / f["area"] - 1) for f in ficha["faces"] if not faltam)
    para_fora = volume_pela_superficie(malha) / ficha["volume"]
    if abs(para_fora - 1) > 0.01:
        raise CadeiaQuebrada(f"as faces da malha não apontam todas para fora: volume pela superfície {para_fora:.3f} do desenho")
    face, tracao = d["carga"]
    forcas, _ = na_face(malha, face, tracao)
    r = calcular(f"{peca}_{formato}_{solver}".replace(" ", ""), malha, [(nos_da(malha, f), g) for f, gs in d["presos"] for g in gs], forcas, solver, nucleos)
    sobra = float(np.abs(r["reacao"] + forcas.sum(axis=0)).max() / np.abs(forcas).sum())
    saida = {"peca": peca, "formato": formato, "solver": solver, "nos": len(malha["nos"]), "elementos": len(malha["tets"]), "equacoes": r["equacoes"], "faces": len(ficha["faces"]),
             "faces_que_faltam": faltam, "mesma_ordem_de_faces": mesma_ordem, "maior_erro_de_area_%": 100 * areas, "erro_de_volume_%": 100 * abs(para_fora - 1), "reacao_menos_carga_%": 100 * sobra,
             "malha_s": round(t_malha, 2), "calculix_s": round(r["tempo_s"], 2), "pico_mb": round(r["pico_mb"]), "mises_max": round(float(mises(r["s"]).max()), 2)}
    if d["conta"]:
        saida["comparacao"] = {n: {"programa": round(float(v), 5), "conta": round(float(c), 5), "diferenca_%": round(100 * (float(v) / float(c) - 1), 2)} for n, (v, c) in d["conta"](malha, r).items()}
    return saida


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for nome in sys.argv[1:] or PECAS:
        try:
            print(json.dumps(rodar(nome), ensure_ascii=False, indent=1))
        except CadeiaQuebrada as erro:
            print(f"{nome}: QUEBROU: {erro}")
