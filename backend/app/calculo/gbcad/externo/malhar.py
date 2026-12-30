"""Gera a malha com o Netgen. Roda no Python do malhador, separado do programa: ``python -I malhar.py <pasta>``.

Lê ``peca.step`` e ``pedido.json`` e grava ``malha.npz``. Cada face recebe o número dela no desenho, conferido por volume, área
e centro: o desenho usa o OpenCASCADE 8.0.1 e a malha usa o 7.8.1. O que não confere para aqui, com o motivo.
"""

import json
import math
import sys
from pathlib import Path
from typing import Any

import netgen.occ as occ
import numpy as np

#: Tetraedro de 10 nós na ordem do Netgen (meios 12, 13, 14, 23, 24, 34) para a do CalculiX (12, 23, 13, 14, 24, 34).
TETRAEDRO = [0, 1, 2, 3, 4, 7, 5, 6, 8, 9]
#: Triângulo de 6 nós: o Netgen numera cada meio pelo canto oposto (23, 13, 12); aqui é 12, 23, 13.
TRIANGULO = [0, 1, 2, 5, 3, 4]


class Parou(Exception):
    def __init__(self, codigo: str, **dados: object) -> None:
        super().__init__(codigo)
        self.motivo = {"codigo": codigo, "dados": dados}


def abrir(arquivo: Path, pedido: dict[str, Any]) -> Any:
    forma = occ.OCCGeometry(str(arquivo)).shape
    if len(list(forma.solids)) != 1:
        raise Parou("maisDeUmCorpo", corpos=len(list(forma.solids)))
    if abs(forma.mass / pedido["volume_mm3"] - 1) > 1e-6:
        raise Parou("volumeDiferente", malha=forma.mass, desenho=pedido["volume_mm3"])
    faces, fichas = list(forma.faces), pedido["faces"]
    if len(faces) != len(fichas):
        raise Parou("facesDiferentes", malha=len(faces), desenho=len(fichas))
    folga, livres = 1e-4 * pedido["volume_mm3"] ** (1 / 3), set(range(len(fichas)))
    for face in faces:
        c = face.center
        pares = [j for j, f in enumerate(fichas)
                 if abs(face.mass / f["area_mm2"] - 1) < 1e-5 and math.dist((c.x, c.y, c.z), f["centro"]) < folga]
        if len(pares) != 1 or pares[0] not in livres:
            raise Parou("faceSemPar", area=face.mass)
        livres.discard(pares[0])
        face.name = f"F{pares[0]}"
    return forma


def malhar(forma: Any, pedido: dict[str, Any]) -> dict[str, Any]:
    finas: dict[str, float] = {}
    for i, tamanho in pedido["finas"]:
        finas[f"F{i}"] = min(tamanho, finas.get(f"F{i}", math.inf))
    # O tamanho por face só vale se estiver na forma antes de a geometria ser montada: depois disso o Netgen o ignora calado.
    for face in forma.faces:
        face.maxh = finas.get(face.name, 1e9)
    try:
        m = occ.OCCGeometry(forma).GenerateMesh(maxh=pedido["tamanho_mm"], grading=0.3, segmentsperedge=1, curvaturesafety=2)
        m.SecondOrder()
    except Exception as erro:
        raise Parou("malhaFalhou", detalhe=str(erro)[:300]) from erro
    nos = np.array([p.p for p in m.Points()])
    tets = np.array([[v.nr for v in e.points] for e in m.Elements3D()])
    if tets.ndim != 2 or tets.shape[1] != 10:
        raise Parou("malhaFalhou", detalhe="tetraedros incompletos")
    triangulos, donos = [], []
    for e in m.Elements2D():
        triangulos.append([v.nr for v in e.points])
        donos.append(int(m.GetBCName(e.index - 1)[1:]))
    return {"nos": nos, "tets": tets[:, TETRAEDRO] - 1, "triangulos": np.array(triangulos)[:, TRIANGULO] - 1, "donos": np.array(donos)}


def main() -> None:
    pasta = Path(sys.argv[1])
    pedido = json.loads((pasta / "pedido.json").read_text(encoding="utf-8"))
    try:
        np.savez(pasta / "malha.npz", **malhar(abrir(pasta / "peca.step", pedido), pedido))
        saida: dict[str, Any] = {"pronta": True}
    except Parou as parou:
        saida = {"falha": parou.motivo}
    (pasta / "malha.json").write_text(json.dumps(saida), encoding="utf-8")


if __name__ == "__main__":
    main()
