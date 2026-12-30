"""A malha de tetraedros de 10 nós: conferências contra o desenho, qualidade, cargas nos nós e travas. Em mm, N e MPa."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from app.schemas import gbcad as s

type Vetor = NDArray[np.float64]
type Inteiros = NDArray[np.int64]

#: Nó do meio de cada aresta, na ordem do CalculiX: 5 = 1-2, 6 = 2-3, 7 = 1-3, 8 = 1-4, 9 = 2-4, 10 = 3-4.
MEIOS = ((0, 1), (1, 2), (0, 2), (0, 3), (1, 3), (2, 3))
GRAVIDADE_MM_S2 = 9806.65


class Parou(Exception):
    """A simulação parou por um motivo que a pessoa pode resolver; o texto sai da tela."""

    def __init__(self, codigo: str, **dados: str | float) -> None:
        super().__init__(codigo)
        self.motivo = s.Motivo(codigo=codigo, dados=dados)


@dataclass(slots=True)
class Malha:
    nos: Vetor
    tets: Inteiros
    #: Triângulos de 6 nós da casca e a face do desenho de cada um.
    triangulos: Inteiros
    donos: Inteiros
    endireitados: int = 0

    def da_face(self, i: int) -> Inteiros:
        t: Inteiros = self.triangulos[self.donos == i]
        if not len(t):
            raise Parou("faceForaDaMalha", face=i)
        return t


# --------------------------------------------------------------------------- funções de forma

_A, _B = (5 - np.sqrt(5)) / 20, (5 + 3 * np.sqrt(5)) / 20
#: Quatro pontos de Gauss do tetraedro, que integram exato até o segundo grau, e os dez nós.
_GAUSS = np.array([[_A, _A, _A], [_B, _A, _A], [_A, _B, _A], [_A, _A, _B]])
_CANTOS = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype=float)
_NOS = np.vstack([_CANTOS, [(_CANTOS[i] + _CANTOS[j]) / 2 for i, j in MEIOS]])


def _tetraedro(p: Vetor) -> tuple[Vetor, Vetor]:
    """Funções de forma dos 10 nós no ponto e as derivadas delas, uma linha por nó."""
    l4 = np.array([1 - p.sum(), *p])
    g = np.array([[-1, -1, -1], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype=float)
    n = np.concatenate([l4 * (2 * l4 - 1), [4 * l4[i] * l4[j] for i, j in MEIOS]])
    dn = np.vstack([(4 * l4 - 1)[:, None] * g, [4 * (l4[i] * g[j] + l4[j] * g[i]) for i, j in MEIOS]])
    return n, dn


def _triangulo(r: float, t: float) -> tuple[Vetor, Vetor, Vetor]:
    q = 1 - r - t
    n = np.array([q * (2 * q - 1), r * (2 * r - 1), t * (2 * t - 1), 4 * q * r, 4 * r * t, 4 * q * t])
    dr = np.array([1 - 4 * q, 4 * r - 1, 0, 4 * (q - r), 4 * t, -4 * t])
    dt = np.array([1 - 4 * q, 0, 4 * t - 1, -4 * r, 4 * r, 4 * (q - t)])
    return n, dr, dt


def _jacobianos(nos: Vetor, tets: Inteiros, pontos: Vetor) -> Vetor:
    """Determinante em cada ponto (coluna) de cada elemento (linha): seis vezes o volume local."""
    return np.column_stack([np.linalg.det(np.einsum("ik,eij->ekj", _tetraedro(p)[1], nos[tets])) for p in pontos])


# --------------------------------------------------------------------------- conferências


def montar(nos: Vetor, tets: Inteiros, triangulos: Inteiros, donos: Inteiros) -> Malha:
    """Orienta os elementos, confere a ordem dos nós e endireita as arestas curvas que viram o elemento do avesso."""
    a, b, c, d = (nos[tets[:, i]] for i in range(4))
    volume = np.einsum("ij,ij->i", np.cross(b - a, c - a), d - a)
    if (volume < 0).any():
        do_avesso = volume < 0
        tets[do_avesso] = tets[do_avesso][:, [1, 0, 2, 3, 4, 6, 5, 8, 7, 9]]
    if (volume == 0).any():
        raise Parou("elementoSemVolume", quantos=int((volume == 0).sum()))
    # O nó do meio tem de estar perto do meio dos cantos dele: ordem trocada aparece aqui.
    for n, (i, j) in enumerate(MEIOS, 4):
        pa, pb = nos[tets[:, i]], nos[tets[:, j]]
        if (np.linalg.norm(nos[tets[:, n]] - (pa + pb) / 2, axis=1) > 0.35 * np.linalg.norm(pa - pb, axis=1)).any():
            raise Parou("ordemDosNos")
    nos, endireitados = nos.copy(), 0
    for _ in range(4):
        ruins = np.flatnonzero(_jacobianos(nos, tets, np.vstack([_GAUSS, _NOS])).min(axis=1) <= 0)
        if not len(ruins):
            break
        endireitados += len(ruins)
        for n, (i, j) in enumerate(MEIOS, 4):
            nos[tets[ruins, n]] = (nos[tets[ruins, i]] + nos[tets[ruins, j]]) / 2
    else:
        raise Parou("elementoDoAvesso", quantos=len(ruins))
    return Malha(nos, tets, triangulos, donos, endireitados)


def _areas(m: Malha, tri: Inteiros) -> Iterator[tuple[Vetor, Vetor]]:
    """Em cada ponto de integração: as funções de forma e o vetor de área para fora de cada triângulo."""
    for r, t in ((1 / 6, 1 / 6), (2 / 3, 1 / 6), (1 / 6, 2 / 3)):
        n, dr, dt = _triangulo(r, t)
        yield n, np.cross(np.einsum("i,eij->ej", dr, m.nos[tri]), np.einsum("i,eij->ej", dt, m.nos[tri])) / 6


def area(m: Malha, face: int) -> float:
    return float(sum(np.linalg.norm(da, axis=1).sum() for _, da in _areas(m, m.da_face(face))))


def volume(m: Malha) -> float:
    return float(_jacobianos(m.nos, m.tets, _GAUSS).sum() / 24)


def volume_da_casca(m: Malha) -> float:
    """Teorema da divergência: só dá o volume se toda face da casca apontar para fora."""
    return float(sum(np.einsum("ej,ej->", np.einsum("i,eij->ej", n, m.nos[m.triangulos]), da) for n, da in _areas(m, m.triangulos)) / 3)


def conferir(m: Malha, pedido: s.PedidoDeSimulacao, finas: Sequence[tuple[int, float]]) -> float:
    """Compara a malha com o desenho e devolve a diferença de volume, em %."""
    casca = volume_da_casca(m) / pedido.volume_mm3 - 1
    dentro = volume(m) / pedido.volume_mm3 - 1
    if abs(casca) > 0.02 or abs(dentro) > 0.02:
        raise Parou("volumeDaMalha", pct=100 * max(abs(casca), abs(dentro)))
    usadas = {i for lista in pedido.escolhidas.values() for i in lista}
    for i in sorted(usadas):
        if abs(dif := area(m, i) / pedido.faces[i].area_mm2 - 1) > 0.02:
            raise Parou("areaDaMalha", face=pedido.faces[i].nome[:200], pct=100 * abs(dif))
    for i, h in finas:
        p = m.nos[m.da_face(i)]
        lado = float(np.median([np.linalg.norm(p[:, a] - p[:, b], axis=1) for a, b in ((0, 1), (1, 2), (0, 2))]))
        if lado > 1.5 * h:
            raise Parou("refinoIgnorado", face=pedido.faces[i].nome[:200], pedido=h, saiu=lado)
    return 100 * dentro


def razoes(m: Malha) -> Vetor:
    """Maior aresta sobre a menor altura de cada elemento, com 1 no tetraedro regular."""
    p = m.nos[m.tets[:, :4]]
    maior = np.max([np.linalg.norm(p[:, i] - p[:, j], axis=1) for i, j in MEIOS], axis=0)
    seis_v = np.abs(np.linalg.det(p[:, 1:] - p[:, :1]))
    faces = [np.linalg.norm(np.cross(p[:, j] - p[:, i], p[:, k] - p[:, i]), axis=1) for i, j, k in ((0, 1, 2), (0, 1, 3), (0, 2, 3), (1, 2, 3))]
    return np.asarray(maior * np.max(faces, axis=0) / seis_v * np.sqrt(2 / 3), dtype=np.float64)


def pior_jacobiano(m: Malha) -> float:
    """Maior sobre menor determinante nos nós de um elemento: 1 com arestas retas."""
    j = _jacobianos(m.nos, m.tets, _NOS)
    return float((j.max(axis=1) / j.min(axis=1)).max())


# --------------------------------------------------------------------------- cargas


def forcas(m: Malha, estudo: s.EstudoGbCad, escolhidas: dict[str, list[int]]) -> Vetor:
    """Força em cada nó, pela mesma interpolação do elemento: o mesmo número serve para qualquer motor de cálculo."""
    f = np.zeros_like(m.nos)
    for carga in estudo.cargas:
        faces = escolhidas[carga.id]
        total = sum(area(m, i) for i in faces)
        for i in faces:
            tri = m.da_face(i)
            for n, para_fora in _areas(m, tri):
                if carga.tipo == "pressao":
                    t = -carga.pressao_MPa * para_fora
                else:
                    t = np.linalg.norm(para_fora, axis=1)[:, None] * np.asarray(carga.forca_N, dtype=float) / total
                for k in range(6):
                    np.add.at(f, tri[:, k], n[k] * t)
    if estudo.peso_proprio != "nao":
        eixo = "xyz".index(estudo.peso_proprio[1])
        g = (1 if estudo.peso_proprio[0] == "+" else -1) * GRAVIDADE_MM_S2 * estudo.material.densidade_kg_m3 * 1e-12
        for p, det in zip(_GAUSS, _jacobianos(m.nos, m.tets, _GAUSS).T, strict=True):
            n = _tetraedro(p)[0]
            for k in range(10):
                np.add.at(f[:, eixo], m.tets[:, k], g * n[k] * det / 24)
    return f


# --------------------------------------------------------------------------- travas

#: Direções presas em cada nó: uma linha por direção, com os cossenos.
type Travas = dict[int, Vetor]
#: O que cada apoio prende em cada nó: o id do apoio e a direção.
type DosApoios = dict[int, list[tuple[str, Vetor]]]


def _normais(m: Malha, tri: Inteiros) -> dict[int, Vetor]:
    """Normal da face em cada nó dela, medida no próprio nó: numa cilíndrica é a direção do raio."""
    soma: dict[int, Vetor] = {}
    for k, (r, t) in enumerate(((0, 0), (1, 0), (0, 1), (0.5, 0), (0.5, 0.5), (0, 0.5))):
        _, dr, dt = _triangulo(r, t)
        n = np.cross(np.einsum("i,eij->ej", dr, m.nos[tri]), np.einsum("i,eij->ej", dt, m.nos[tri]))
        for no, v in zip(tri[:, k], n / np.linalg.norm(n, axis=1)[:, None], strict=True):
            soma[int(no)] = soma.get(int(no), 0) + v
    return {no: v / np.linalg.norm(v) for no, v in soma.items()}


def dos_apoios(m: Malha, apoios: Sequence[s.ApoioDaPeca], escolhidas: dict[str, list[int]]) -> DosApoios:
    linhas: DosApoios = {}
    for apoio in apoios:
        for i in escolhidas[apoio.id]:
            tri = m.da_face(i)
            if apoio.tipo == "deslizante":
                for no, n in _normais(m, tri).items():
                    linhas.setdefault(no, []).append((apoio.id, n))
            else:
                presas = np.eye(3)[[apoio.tipo == "fixo" or d for d in apoio.direcoes]]
                for no in np.unique(tri):
                    linhas.setdefault(int(no), []).extend((apoio.id, v) for v in presas)
    return linhas


def travas(linhas: DosApoios) -> Travas:
    saida = {}
    for no, vs in linhas.items():
        _, valores, vt = np.linalg.svd(np.array([v for _, v in vs]))
        # Direções a menos de uns 8 graus são a mesma: duas metades de um furo, vistas pela malha, não prendem o eixo dele.
        base = vt[: int((valores > 0.1 * valores[0]).sum())]
        saida[no] = np.eye(3) if len(base) == 3 else _escalonar(base)
    return saida


def _escalonar(base: Vetor) -> Vetor:
    """Cada linha com um pivô 1 numa direção que as outras não usam: é o que o CalculiX aceita como equação."""
    a = base.copy()
    livres = [0, 1, 2]
    for i in range(len(a)):
        j = max(livres, key=lambda c: abs(a[i, c]))
        livres.remove(j)
        a[i] /= a[i, j]
        for k in range(len(a)):
            if k != i:
                a[k] -= a[k, j] * a[i]
    a[np.abs(a) < 1e-9] = 0
    return a


def repartir(linhas: DosApoios, nos: Inteiros, reacao: Vetor) -> dict[str, Vetor]:
    """A reação de cada apoio. No nó que está em dois, cada um leva a parte nas direções que ele prende."""
    saida: dict[str, Vetor] = {}
    for no, r in zip(nos.tolist(), reacao, strict=True):
        n = np.array([v for _, v in linhas[no]])
        partes = np.linalg.lstsq(n.T, r, rcond=0.1)[0][:, None] * n
        for (apoio, _), parte in zip(linhas[no], partes, strict=True):
            saida[apoio] = saida.get(apoio, 0) + parte
    return saida


MOVIMENTOS = ("tx", "ty", "tz", "rx", "ry", "rz")


def conferir_apoios(m: Malha, presas: Travas) -> None:
    """Peça solta não tem resposta: os apoios precisam impedir os seis movimentos de corpo rígido."""
    if not presas:
        raise Parou("semApoio")
    centro, lado = m.nos.mean(axis=0), float(np.ptp(m.nos, axis=0).max())
    nos = np.repeat(list(presas), [len(v) for v in presas.values()])
    n = np.vstack(list(presas.values()))
    n /= np.linalg.norm(n, axis=1)[:, None]
    # n · (t + w × r) = n · t + w · (r × n)
    a = np.hstack([n, np.cross((m.nos[nos] - centro) / lado, n)])
    valores = np.linalg.svd(a, compute_uv=False)
    posto = int((valores > 1e-4 * valores[0]).sum())
    if posto < 6:
        soltos = [nome for k, nome in enumerate(MOVIMENTOS) if np.linalg.norm(a[:, k]) < 1e-3 * np.sqrt(len(a))]
        raise Parou("pecaSolta", quantos=6 - posto, movimentos=",".join(soltos))
