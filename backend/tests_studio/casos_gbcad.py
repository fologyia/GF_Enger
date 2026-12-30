"""Peças com conta fechada do GB CAD, calculadas pela cadeia inteira: STEP, malha, CalculiX e conferência.

    python -m tests_studio.casos_gbcad      refaz app/calculo/gbcad/casos_do_motor.json, que o memorial cita
"""

from __future__ import annotations

import io
import json
import math
import shutil
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from app.calculo.gbcad import programas, simulacao
from app.schemas import gbcad as g

PECAS = Path(__file__).with_name("gbcad_pecas")
REGISTRO = Path(simulacao.__file__).with_name("casos_do_motor.json")
E, NU = 200_000.0, 0.3
_REF = g.RefDeFace(nome="x", origem=["x"], quantas=1, vizinhos="", lugar=[None, None, None])
type Campos = dict[str, np.ndarray[Any, Any]]


def pedir(peca: str, tamanho: float, apoios: list[tuple[str, str]], cargas: list[tuple[str, Any]], finas: list[tuple[str, float]] | None = None,
          so_malha: bool = False, **estudo: Any) -> tuple[g.EstudoGbCad, g.PedidoDeSimulacao]:
    """``apoios``: face e tipo. ``cargas``: face e a força (três números, em N) ou a pressão (um número, em MPa)."""
    ficha = json.loads((PECAS / f"{peca}.json").read_text(encoding="utf-8"))
    nomes = [f["nome"] for f in ficha["faces"]]
    escolhidas = {f"{letra}{i}": [nomes.index(x[0])] for letra, lista in (("A", apoios), ("C", cargas), ("R", finas or [])) for i, x in enumerate(lista, 1)}
    completo = g.EstudoGbCad.model_validate({
        "material": {"nome": "Aço", "E_MPa": E, "nu": NU, "fy_MPa": 350},
        "apoios": [{"id": f"A{i}", "tipo": tipo, "faces": [_REF]} for i, (_, tipo) in enumerate(apoios, 1)],
        "cargas": [{"id": f"C{i}", "faces": [_REF], **({"tipo": "pressao", "pressao_MPa": v} if isinstance(v, int | float) else {"tipo": "forca", "forca_N": v})}
                   for i, (_, v) in enumerate(cargas, 1)],
        "malha": {"refinos": [{"id": f"R{i}", "faces": [_REF], "tamanho_mm": h} for i, (_, h) in enumerate(finas or [], 1)]}, **estudo})
    return completo, g.PedidoDeSimulacao(
        versao=1, so_malha=so_malha, volume_mm3=ficha["volume"], tamanho_mm=tamanho, escolhidas=escolhidas,
        faces=[g.FaceDoDesenho(nome=f["nome"], area_mm2=f["area"], centro=tuple(f["centro"])) for f in ficha["faces"]])


def rodar(pasta: Path, peca: str, estudo: g.EstudoGbCad, pedido: g.PedidoDeSimulacao) -> tuple[Campos, g.ResumoDaSimulacao]:
    pasta.mkdir(parents=True, exist_ok=True)
    shutil.copy(PECAS / f"{peca}.step", pasta / "peca.step")
    simulacao.rodar(pasta, peca, estudo, pedido, lambda _: None)
    with np.load(io.BytesIO((pasta / "campo.npz").read_bytes()), allow_pickle=False) as z:
        campos = {k: z[k] for k in ("xyz", "u", "s")}
    return campos, g.ResumoDaSimulacao.model_validate_json((pasta / "resumo.json").read_text(encoding="utf-8"))


def em(c: Campos, *ponto: float) -> int:
    d = np.linalg.norm(c["xyz"] - np.array(ponto), axis=1)
    return int(np.argmin(d))


@dataclass(frozen=True)
class Caso:
    nome: str
    peca: str
    pedido: Callable[[], tuple[g.EstudoGbCad, g.PedidoDeSimulacao]]
    #: O que se confere: (nome, unidade, valor do programa, conta fechada, tolerância em %).
    medir: Callable[[Campos], list[tuple[str, str, float, float, float]]]


def _viga(c: Campos) -> list[tuple[str, str, float, float, float]]:
    p, vao, lado = 1000.0, 200.0, 20.0
    i, cis = lado**4 / 12, E / (2 * (1 + NU))
    ponta, meio = c["xyz"][:, 0] > vao - 1e-6, em(c, 100, 10, 20)
    return [("flecha na ponta", "mm", float(-c["u"][ponta, 2].mean()), p * vao**3 / (3 * E * i) + p * vao / (5 / 6 * cis * lado**2), 1.5),
            ("tensão a meio vão", "MPa", float(c["s"][meio, 0]), p * (vao - c["xyz"][meio, 0]) * lado / 2 / i, 0.5)]


def _placa(c: Campos) -> list[tuple[str, str, float, float, float]]:
    d_w = 0.2
    return [("tensão na borda do furo", "MPa", float(c["s"][em(c, 0, 10, 0), 0]), 100 * (2 + (1 - d_w) ** 3) / (1 - d_w), 4)]


def _tubo(c: Campos) -> list[tuple[str, str, float, float, float]]:
    a, b, p = 20.0, 40.0, 100.0
    k, dentro, fora = a * a * p / (b * b - a * a), em(c, a, 0, 15), em(c, b, 0, 15)
    return [("tensão circunferencial por dentro", "MPa", float(c["s"][dentro, 1]), k * (1 + b * b / a / a), 1),
            ("tensão circunferencial por fora", "MPa", float(c["s"][fora, 1]), 2 * k, 1),
            ("deslocamento do raio de dentro", "mm", float(c["u"][dentro, 0]), k / E * ((1 - NU) * a + (1 + NU) * b * b / a), 0.5)]


def _tubo_travado(c: Campos) -> list[tuple[str, str, float, float, float]]:
    # σr = A − B/r² e u = [(1 − ν)·A·r + (1 + ν)·B/r]/E, com σr(a) = −p e u(b) = 0.
    a, b, p = 20.0, 40.0, 100.0
    k = (1 - NU) / (1 + NU) * b * b
    ca = -p / (1 + k / a / a)
    u = ((1 - NU) * ca * a - (1 + NU) * k * ca / a) / E
    return [("deslocamento do raio de dentro", "mm", float(c["u"][em(c, a, 0, 15), 0]), u, 0.5),
            ("tensão radial por fora", "MPa", float(c["s"][em(c, b, 0, 15), 0]), ca + k * ca / b / b, 1)]


def _peso(c: Campos) -> list[tuple[str, str, float, float, float]]:
    ponta = c["xyz"][:, 0] > 200 - 1e-6
    return [("alongamento na ponta", "mm", float(c["u"][ponta, 0].mean()), 7.85e-9 * 9806.65 * 200**2 / (2 * E), 1)]


_SIMETRIA = [("C1/lado(b)", "deslizante"), ("C2/lado(c)", "deslizante"), ("E1/fundo", "deslizante")]
CASOS = {
    "viga": Caso("Viga em balanço de 20 × 20 × 200 mm, 1.000 N na ponta", "viga",
                 lambda: pedir("viga", 7, [("E1/lado(d)", "fixo")], [("E1/lado(b)", (0, 0, -1000))]), _viga),
    "placa": Caso("Placa de 100 mm com furo de 20 mm, 100 MPa", "placa",
                  lambda: pedir("placa", 10, [("E1/lado(d)", "deslizante"), ("E1/lado(a)", "deslizante"), ("E1/fundo", "deslizante")],
                                [("E1/lado(b)", -100)], [("F1/lado(c)", 1.5)]), _placa),
    "tubo": Caso("Tubo de raios 20 e 40 mm, 100 MPa por dentro", "tubo",
                 lambda: pedir("tubo", 4, _SIMETRIA, [("E1/lado(dentro)", 100)]), _tubo),
    "tubo_travado": Caso("O mesmo tubo dentro de um furo rígido", "tubo",
                         lambda: pedir("tubo", 4, [*_SIMETRIA, ("E1/lado(fora)", "deslizante")], [("E1/lado(dentro)", 100)]), _tubo_travado),
    "peso": Caso("Barra de 200 mm pendurada, só com o peso", "viga",
                 lambda: pedir("viga", 7, [("E1/lado(d)", "fixo")], [], peso_proprio="+x"), _peso),
}


def registrar(pasta: Path) -> dict[str, Any]:
    prog = programas.achar()
    assert prog is not None, "rode antes scripts/instalar_simulador.py"
    casos = []
    for chave, caso in CASOS.items():
        campos, _ = rodar(pasta / chave, caso.peca, *caso.pedido())
        casos.append({"caso": caso.nome, "itens": [{"o_que": n, "unidade": un, "programa": float(f"{v:.6g}"), "conta": float(f"{conta:.6g}")}
                                                   for n, un, v, conta, _ in caso.medir(campos)]})
    return {"programas": prog.versoes, "casos": casos}


if __name__ == "__main__":
    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        lido = registrar(Path(tmp))
    REGISTRO.write_text(json.dumps(lido, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    for c in lido["casos"]:
        for i in c["itens"]:
            print(f"{c['caso']} | {i['o_que']}: {i['programa']} contra {i['conta']} {i['unidade']} ({100 * (i['programa'] / i['conta'] - 1):+.2f} %)")
    assert math.isfinite(sum(i["programa"] for c in lido["casos"] for i in c["itens"]))
