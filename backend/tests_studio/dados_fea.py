"""Exportações do SolidWorks Simulation fabricadas a partir de soluções conhecidas.

Os arquivos reais de projeto não entram no repositório: aqui o campo sai de fórmula, então cada
número lido, medido ou verificado tem resposta exata para comparar.
"""

from __future__ import annotations

import struct

import numpy as np

E_MPA, NU, FY, ET = 205000.0, 0.29, 350.0, 800.0
RAZAO = 3 * E_MPA / (2 * (1 + NU))


def csv(
    ids: np.ndarray, xyz: np.ndarray, valores: np.ndarray, *, resultado: str = "von Mises", unidade: str = "N/mm^2 (MPa)",
    plotagem: str = "Não linear tensão nodal Tensão1", etapa: int | None = 13, tempo: float = 1, modelo: str = "peca",
    estudo: str = "Não linear 1", elemento: bool = False, virgula: bool = False, componente: str = "Corpo-1",
    cabecalhos: tuple[str, ...] = (),
) -> bytes:
    """Um CSV como o do Simulation: separador, decimal e unidade dos dois formatos que aparecem na prática."""
    sep = " ;" if virgula else " ,"

    def n(v: float, formato: str = "{:.6g}") -> str:
        texto = formato.format(v)
        return texto.replace(".", ",") if virgula else texto

    linhas = ["Data:  09:37; quinta-feira; dezembro 17; 2026", f"Nome do modelo: {modelo}",
              f"Nome do estudo: {estudo}(-Valor predeterminado-)", f"Tipo de plotagem: {plotagem}"]
    if etapa is not None:
        linhas.append(f"Etapa da plotagem: {etapa}   tempo : {n(tempo)} Segundos")
    linhas += [*cabecalhos, f"Tipo de resultado: {resultado}", "", ""]
    valor = f"Valor ({unidade})" if unidade else "Valor"
    linhas.append(sep.join([f"{'Elemento' if elemento else 'Nó'} ", f"{valor} ", "X (mm) ", "Y (mm) ", "Z (mm) ", "Componentes"]))
    linhas += [sep.join([f"{i} ", n(v, "{:.6e}") + "  ", *(n(c, "{:.8f}") + " " for c in p), componente])
               for i, v, p in zip(ids, valores, xyz, strict=True)]
    return ("\r\n".join(linhas) + "\r\n").encode("cp1252")


def placa_com_furo(sigma: float = 100.0, raio: float = 10.0, lado: float = 60.0, z: float = 5.0) -> tuple[np.ndarray, np.ndarray]:
    """Kirsch: placa larga tracionada em X com furo. von Mises no bordo, a 90° da carga, vale 3σ."""
    r = np.geomspace(raio, lado, 24)
    t = np.linspace(0, 2 * np.pi, 72, endpoint=False)
    rr, tt = (a.ravel() for a in np.meshgrid(r, t))
    k = (raio / rr) ** 2
    srr = sigma / 2 * (1 - k) + sigma / 2 * (1 - 4 * k + 3 * k**2) * np.cos(2 * tt)
    stt = sigma / 2 * (1 + k) - sigma / 2 * (1 + 3 * k**2) * np.cos(2 * tt)
    srt = -sigma / 2 * (1 + 2 * k - 3 * k**2) * np.sin(2 * tt)
    vm = np.sqrt(srr**2 - srr * stt + stt**2 + 3 * srt**2)
    return np.column_stack([rr * np.cos(tt), rr * np.sin(tt), np.full(len(rr), z)]), vm


def grade(nx: int, ny: int, dx: float = 2.0, z: float = 0.0) -> np.ndarray:
    x, y = np.meshgrid(np.arange(nx) * dx, np.arange(ny) * dx)
    return np.column_stack([x.ravel(), y.ravel(), np.full(nx * ny, z)])


def bilinear(tensao_elastica: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Tensão e ESTRN da lei bilinear para uma deformação imposta de ``tensao_elastica``/(3G)."""
    e = tensao_elastica / RAZAO
    ey = FY / RAZAO
    return np.where(e <= ey, e * RAZAO, FY + ET * (e - ey)), e


def stl(triangulos: np.ndarray) -> bytes:
    corpo = b"".join(struct.pack("<12fH", 0, 0, 0, *np.asarray(t, dtype=float).ravel(), 0) for t in triangulos)
    return b"teste".ljust(80, b"\0") + struct.pack("<I", len(triangulos)) + corpo


def caixa(a: tuple[float, float, float], b: tuple[float, float, float]) -> np.ndarray:
    """Os 12 triângulos de um bloco."""
    v = np.array([[x, y, z] for x in (a[0], b[0]) for y in (a[1], b[1]) for z in (a[2], b[2])], dtype=float)
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return np.array([v[[f[0], f[i], f[i + 1]]] for f in faces for i in (1, 2)])


def cilindro(raio: float, altura: float, lados: int = 48) -> np.ndarray:
    t = np.linspace(0, 2 * np.pi, lados, endpoint=False)
    c = np.column_stack([raio * np.cos(t), raio * np.sin(t)])
    saida = []
    for i in range(lados):
        a, b = c[i], c[(i + 1) % lados]
        a0, b0, a1, b1 = [*a, 0.0], [*b, 0.0], [*a, altura], [*b, altura]
        saida += [[a0, b0, b1], [a0, b1, a1], [[0, 0, altura], a1, b1], [[0, 0, 0], b0, a0]]
    return np.array(saida, dtype=float)
