"""Superfície da peça: STL, faces, ligação dos nós às faces e cor interpolada para o 3D.

A interpolação serve só para colorir. Máximos, tabelas e verificações usam o valor bruto do nó.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from app.calculo.fea.campos import Face, espacamento, identificar
from app.calculo.fea.leitura import ArquivoIlegivel, Inteiros, Vetor

#: Teto de triângulos da superfície colorida: passa disso o navegador sente e o olho não ganha nada.
MAXIMO_DE_TRIANGULOS = 160_000


@dataclass(slots=True)
class Superficie:
    vertices: Vetor
    triangulos: Inteiros

    def cantos(self) -> Vetor:
        return self.vertices[self.triangulos]


# --------------------------------------------------------------------------- contas guardadas

#: A forma refinada e as faces dependem só da superfície e dos pontos, não dos valores: trocar de etapa ou
#: de campo reaproveita. Poucas entradas, porque cada uma tem alguns MB.
_GUARDADAS: dict[tuple[str, bytes], Any] = {}
_QUANTAS = 24


def impressao(*partes: Any) -> bytes:
    """Resumo do conteúdo de arrays e valores simples: a chave das contas guardadas."""
    h = hashlib.blake2b(digest_size=16)
    for parte in partes:
        if isinstance(parte, np.ndarray):
            h.update(str((parte.dtype.str, parte.shape)).encode())
            h.update(np.ascontiguousarray(parte).tobytes())
        else:
            h.update(repr(parte).encode())
    return h.digest()


def _somente_leitura(valor: Any) -> Any:
    """O resultado guardado é partilhado: quem tentar alterá-lo recebe erro em vez de estragar a próxima conta."""
    if isinstance(valor, np.ndarray):
        valor.flags.writeable = False
    elif isinstance(valor, Superficie):
        _somente_leitura(valor.vertices), _somente_leitura(valor.triangulos)
    elif isinstance(valor, Face):
        _somente_leitura(valor.indices), _somente_leitura(valor.normal)
    elif isinstance(valor, tuple | list):
        for item in valor:
            _somente_leitura(item)
    return valor


def guardada[T](nome: str, chave: bytes, calcular: Callable[[], T]) -> T:
    if (pronta := _GUARDADAS.get((nome, chave))) is None:
        pronta = _somente_leitura(calcular())
        if len(_GUARDADAS) >= _QUANTAS:
            _GUARDADAS.pop(next(iter(_GUARDADAS)))
        _GUARDADAS[(nome, chave)] = pronta
    return pronta  # type: ignore[no-any-return]


def ler_stl(dados: bytes) -> Superficie:
    """STL binário ou de texto, com os vértices repetidos unidos."""
    if len(dados) >= 84 and len(dados) >= 84 + 50 * int.from_bytes(dados[80:84], "little") > 84:
        n = int.from_bytes(dados[80:84], "little")
        tipo = np.dtype([("normal", "<f4", 3), ("cantos", "<f4", (3, 3)), ("cor", "<u2")])
        cantos = np.frombuffer(dados, dtype=tipo, count=n, offset=84)["cantos"].astype(np.float64)
    else:
        texto = dados.decode("ascii", errors="ignore")
        valores = re.findall(r"vertex\s+(\S+)\s+(\S+)\s+(\S+)", texto, flags=re.IGNORECASE)
        if not valores or len(valores) % 3:
            raise ArquivoIlegivel("O STL está vazio ou incompleto. Salve de novo no SolidWorks.")
        try:
            cantos = np.array(valores, dtype=np.float64).reshape(-1, 3, 3)
        except ValueError as erro:
            raise ArquivoIlegivel("O STL tem coordenadas que não são números.") from erro
    if not np.isfinite(cantos).all():
        raise ArquivoIlegivel("O STL tem coordenadas inválidas.")
    chaves = np.round(cantos.reshape(-1, 3), 4) + 0.0
    vertices, indice = np.unique(chaves, axis=0, return_inverse=True)
    triangulos = np.asarray(indice, dtype=np.int64).reshape(-1, 3)
    a, b, c = triangulos.T
    inteiros = (a != b) & (b != c) & (a != c)
    if not inteiros.any():
        raise ArquivoIlegivel("O STL não tem nenhum triângulo com área.")
    return Superficie(vertices, triangulos[inteiros])


def normais(sup: Superficie) -> tuple[Vetor, Vetor]:
    """Normal unitária e área de cada triângulo."""
    p = sup.cantos()
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    dobro = np.linalg.norm(n, axis=1)
    return n / np.maximum(dobro, 1e-30)[:, None], dobro / 2


def arestas_soltas_pct(sup: Superficie) -> float:
    """Arestas que não dividem dois triângulos, em %. Superfície fechada dá zero; com rasgos ou triângulos trocados, sobe."""
    t = sup.triangulos
    arestas = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1)
    usos = np.unique(arestas, axis=0, return_counts=True)[1]
    return 100 * float((usos % 2 == 1).mean())


def _vizinhos(triangulos: Inteiros) -> Inteiros:
    """Pares de triângulos que dividem uma aresta."""
    n = len(triangulos)
    arestas = np.sort(np.concatenate([triangulos[:, [0, 1]], triangulos[:, [1, 2]], triangulos[:, [2, 0]]]), axis=1)
    dono = np.tile(np.arange(n), 3)
    ordem = np.lexsort((arestas[:, 1], arestas[:, 0]))
    a, d = arestas[ordem], dono[ordem]
    iguais = np.flatnonzero((a[1:] == a[:-1]).all(axis=1))
    return np.column_stack([d[iguais], d[iguais + 1]])


def _unir(n: int, pares: Inteiros) -> Inteiros:
    grafo = coo_matrix((np.ones(len(pares)), (pares[:, 0], pares[:, 1])), shape=(n, n))
    return np.asarray(connected_components(grafo, directed=False)[1], dtype=np.int64)


def faces_da_superficie(sup: Superficie) -> tuple[Inteiros, list[Face]]:
    """Faces do STL, guardadas pela superfície (ver ``_faces_da_superficie``)."""
    return guardada("faces", impressao(sup.vertices, sup.triangulos), lambda: _faces_da_superficie(sup))


def _faces_da_superficie(sup: Superficie) -> tuple[Inteiros, list[Face]]:
    """Faces do STL: manchas planas e, entre elas, as superfícies curvas (cilindros e raios).

    Devolve a face de cada triângulo e a lista, da maior área para a menor. Em ``Face.indices`` vão os triângulos.
    """
    nt = len(sup.triangulos)
    normal, area = normais(sup)
    pares = _vizinhos(sup.triangulos)
    cos = np.clip((normal[pares[:, 0]] * normal[pares[:, 1]]).sum(axis=1), -1, 1)
    plano = _unir(nt, pares[cos > np.cos(np.radians(0.2))])
    quantos = int(plano.max()) + 1
    area_da_mancha = np.bincount(plano, area, quantos)
    tamanho = np.bincount(plano, minlength=quantos)
    # Tira de cilindro: poucos triângulos, com vizinhas em ângulo suave e de área parecida.
    suave = (cos <= np.cos(np.radians(0.2))) & (cos > np.cos(np.radians(40)))
    ligadas = np.unique(np.sort(plano[pares[suave]], axis=1), axis=0)
    vizinhas: dict[int, list[int]] = {}
    for a, b in ligadas.tolist():
        vizinhas.setdefault(a, []).append(b)
        vizinhas.setdefault(b, []).append(a)
    curva = np.zeros(quantos, dtype=bool)
    for m, lista in vizinhas.items():
        menor = min(area_da_mancha[v] for v in lista)
        curva[m] = len(lista) >= 2 and tamanho[m] <= 4 and area_da_mancha[m] <= 4 * menor
    # A primeira e a última tira de um raio têm uma vizinha só do lado curvo.
    for m, lista in vizinhas.items():
        if not curva[m] and tamanho[m] <= 4 and any(curva[v] and area_da_mancha[m] <= 2 * area_da_mancha[v] for v in lista):
            curva[m] = True
    entre_curvas = suave & curva[plano[pares[:, 0]]] & curva[plano[pares[:, 1]]]
    face = _unir(nt, np.concatenate([pares[cos > np.cos(np.radians(0.2))], pares[entre_curvas]]))

    faces: list[Face] = []
    for k in np.unique(face):
        i = np.flatnonzero(face == k)
        soma = float(area[i].sum())
        if curva[plano[i[0]]]:
            faces.append(Face("", "curva", i, area=soma))
            continue
        n = (normal[i] * area[i, None]).sum(axis=0)
        n = n / max(float(np.linalg.norm(n)), 1e-30)
        maior = int(np.argmax(np.abs(n) > 0.1))
        n = n if n[maior] > 0 else -n
        faces.append(Face("", "plana", i, n, float(n @ sup.cantos()[i].reshape(-1, 3).mean(axis=0)), soma))
    faces.sort(key=lambda f: (-(f.area or 0), int(f.indices[0])))
    identificar(faces)
    do_triangulo = np.empty(nt, dtype=np.int64)
    for j, f in enumerate(faces):
        do_triangulo[f.indices] = j
    return do_triangulo, faces


# --------------------------------------------------------------------------- nós na superfície


def _distancia(p: Vetor, tri: Vetor) -> Vetor:
    """Distância de cada ponto ao seu triângulo (os dois com o mesmo tamanho)."""
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    n = np.cross(b - a, c - a)
    n2 = np.maximum((n * n).sum(axis=1), 1e-30)
    w = p - a
    gama = (np.cross(b - a, w) * n).sum(axis=1) / n2
    beta = (np.cross(w, c - a) * n).sum(axis=1) / n2
    dentro = (gama >= 0) & (beta >= 0) & (gama + beta <= 1)
    no_plano = np.abs((w * n).sum(axis=1)) / np.sqrt(n2)

    def segmento(u: Vetor, v: Vetor) -> Vetor:
        d = v - u
        t = np.clip(((p - u) * d).sum(axis=1) / np.maximum((d * d).sum(axis=1), 1e-30), 0, 1)
        return np.linalg.norm(p - u - t[:, None] * d, axis=1)

    borda = np.minimum(np.minimum(segmento(a, b), segmento(b, c)), segmento(c, a))
    return np.where(dentro, no_plano, borda)


def subdividir(cantos: Vetor, lado: float, teto: int, perto: cKDTree | None = None, alcance: float = 0.0) -> tuple[Vetor, Inteiros]:
    """Parte cada triângulo ao meio da maior aresta até ela caber em ``lado``.

    Com ``perto``, só refina o que pode ter dado por perto: o resto da peça fica com os triângulos do STL.
    """
    pai = np.arange(len(cantos))
    prontos: list[Vetor] = []
    pais: list[Inteiros] = []
    atual = cantos
    while len(atual):
        arestas = np.stack([np.linalg.norm(atual[:, (k + 1) % 3] - atual[:, k], axis=1) for k in range(3)], axis=1)
        maior = arestas.argmax(axis=1)
        partir = arestas.max(axis=1) > lado
        if perto is not None and partir.any():
            distancia = np.asarray(perto.query(atual.mean(axis=1))[0])
            partir &= distancia < alcance + arestas.max(axis=1)
        feitos = sum(len(x) for x in prontos)
        if feitos + len(atual) + int(partir.sum()) > teto:
            partir[:] = False
        prontos.append(atual[~partir])
        pais.append(pai[~partir])
        p, m, quem = atual[partir], maior[partir], pai[partir]
        linha = np.arange(len(p))
        a, b, c = p[linha, m], p[linha, (m + 1) % 3], p[linha, (m + 2) % 3]
        meio = (a + b) / 2
        atual = np.concatenate([np.stack([a, meio, c], axis=1), np.stack([meio, b, c], axis=1)])
        pai = np.concatenate([quem, quem])
    return np.concatenate(prontos), np.concatenate(pais)


def localizar(sup: Superficie, xyz: Vetor) -> tuple[Inteiros, Vetor]:
    """Triângulo mais próximo de cada ponto e a distância até ele."""
    cantos = sup.cantos()
    lado = max(2 * espacamento(xyz), float(np.ptp(sup.vertices, axis=0).max()) / 60)
    pedacos, pai = subdividir(cantos, lado, 60_000)
    arvore = cKDTree(pedacos.mean(axis=1))
    k = min(12, len(pedacos))
    _, i = arvore.query(xyz, k)
    candidatos = pai[np.asarray(i).reshape(len(xyz), k)]
    melhor = np.full(len(xyz), np.inf)
    quem = np.zeros(len(xyz), dtype=np.int64)
    for j in range(k):
        d = _distancia(xyz, cantos[candidatos[:, j]])
        troca = d < melhor - 1e-9
        melhor[troca], quem[troca] = d[troca], candidatos[troca, j]
    return quem, melhor


def encaixa(sup: Superficie, xyz: Vetor) -> float:
    """Fração dos nós que caem sobre a superfície (a folga cobre a flecha do STL nas curvas)."""
    folga = max(0.15, 1.5e-3 * float(np.ptp(sup.vertices, axis=0).max()))
    return float((localizar(sup, xyz)[1] <= folga).mean())


def _devolver_arestas(dona: Inteiros, faces: list[Face], xyz: Vetor) -> None:
    """Nó de aresta pertence às duas faces. Se uma delas só tem esses nós, ela não foi exportada: ficam na vizinha."""
    contagem = np.bincount(dona, minlength=len(faces))
    ordem = [int(j) for j in np.argsort(contagem, kind="stable") if contagem[j]]
    for posicao, j in enumerate(ordem):
        meus = np.flatnonzero(dona == j)
        minha = faces[j].normal
        for k in reversed(ordem[posicao + 1:]):
            n, d = faces[k].normal, faces[k].posicao
            if n is None or d is None or (minha is not None and abs(float(minha @ n)) > 0.99):
                continue
            if float(np.abs(xyz[meus] @ n - d).max()) <= 0.05:
                dona[meus] = k
                break


def faces_dos_nos(sup: Superficie, xyz: Vetor) -> list[Face]:
    """Nós separados pela face do STL em que estão."""
    return guardada("faces_dos_nos", impressao(sup.vertices, sup.triangulos, xyz), lambda: _faces_dos_nos(sup, xyz))


def _faces_dos_nos(sup: Superficie, xyz: Vetor) -> list[Face]:
    do_triangulo, faces = faces_da_superficie(sup)
    dona = do_triangulo[localizar(sup, xyz)[0]]
    _devolver_arestas(dona, faces, xyz)
    saida = []
    for j, f in enumerate(faces):
        indices = np.flatnonzero(dona == j)
        if len(indices):
            saida.append(Face(f.id, f.tipo, indices, f.normal, f.posicao, f.area))
    return sorted(saida, key=lambda f: -len(f.indices))


# --------------------------------------------------------------------------- cor


def alcance_dos_pontos(xyz: Vetor) -> Vetor:
    """Até onde cada nó responde: um pouco além do vizinho, para a malha grossa não deixar buracos."""
    k = min(5, len(xyz))
    d: Vetor = np.asarray(cKDTree(xyz).query(xyz, k)[0], dtype=np.float64).reshape(len(xyz), k)[:, -1]
    passo = espacamento(xyz)
    alcance: Vetor = np.clip(1.2 * d, 0.5 * passo, 6 * passo)
    return alcance


def colorir(posicoes: Vetor, xyz: Vetor, valores: Vetor, *, sem_limite: bool = False) -> Vetor:
    """Valor em cada posição pelos quatro nós mais próximos; longe de qualquer nó, NaN (cinza na tela)."""
    k = min(4, len(xyz))
    d, i = cKDTree(xyz).query(posicoes, k)
    d, i = np.asarray(d).reshape(len(posicoes), k), np.asarray(i).reshape(len(posicoes), k)
    peso = 1 / np.maximum(d, 1e-3) ** 2
    saida = (valores[i] * peso).sum(axis=1) / peso.sum(axis=1)
    if not sem_limite:
        saida[d[:, 0] > alcance_dos_pontos(xyz)[i[:, 0]]] = np.nan
    return np.asarray(saida, dtype=np.float64)


def superficie_colorida(sup: Superficie, xyz: Vetor, valores: Vetor, maximo: int = MAXIMO_DE_TRIANGULOS,
                        *, completa: bool = False) -> tuple[Superficie, Vetor, Inteiros]:
    """Superfície refinada onde há nós, o valor em cada vértice e o triângulo do STL de onde cada um saiu.

    ``completa``: a superfície é a da própria malha e tem dado em toda parte, então nenhum trecho fica cinza.
    """
    # A superfície da macro é feita dos nós da malha: refinada por ela mesma, a forma não muda com os nós de
    # cada etapa e de cada campo, e a tela e o memorial reaproveitam.
    nova, pai = refinada(sup, sup.vertices if completa else xyz, maximo)
    return nova, colorir(nova.vertices, xyz, valores, sem_limite=completa), pai


def refinada(sup: Superficie, xyz: Vetor, maximo: int = MAXIMO_DE_TRIANGULOS) -> tuple[Superficie, Inteiros]:
    """Superfície partida onde há nós e o triângulo do STL de onde cada pedaço saiu. Guardada: não depende dos valores."""
    def calcular() -> tuple[Superficie, Inteiros]:
        lado = max(0.8 * espacamento(xyz), float(np.ptp(sup.vertices, axis=0).max()) / 500)
        alcance = float(np.percentile(alcance_dos_pontos(xyz), 95))
        cantos, pai = subdividir(sup.cantos(), lado, maximo, cKDTree(xyz), alcance)
        vertices, indice = np.unique(np.round(cantos.reshape(-1, 3), 4) + 0.0, axis=0, return_inverse=True)
        return Superficie(vertices, np.asarray(indice, dtype=np.int64).reshape(-1, 3)), pai

    return guardada("refinada", impressao(sup.vertices, sup.triangulos, xyz, maximo), calcular)


def em_classes(sup: Superficie, cor: Vetor, xyz: Vetor, valores: Vetor) -> tuple[Superficie, Vetor]:
    """Um valor por triângulo, o do ponto mais perto: classe não tem meio-termo. Triângulo sem dado continua sem."""
    cantos = sup.vertices[sup.triangulos]
    do_triangulo = valores[np.asarray(cKDTree(xyz).query(cantos.mean(axis=1))[1])]
    do_triangulo = np.where(np.isnan(cor[sup.triangulos]).all(axis=1), np.nan, do_triangulo)
    # O vértice só se divide na fronteira entre classes: dentro de uma mancha os triângulos continuam ligados.
    classe = np.repeat(np.where(np.isnan(do_triangulo), -1, np.rint(do_triangulo)).astype(np.int64), 3)
    base = int(classe.max(initial=0)) + 2
    unicos, novo = np.unique(sup.triangulos.reshape(-1) * base + classe + 1, return_inverse=True)
    valor = (unicos % base - 1).astype(np.float64)
    valor[valor < 0] = np.nan
    return Superficie(sup.vertices[unicos // base], np.asarray(novo, dtype=np.int64).reshape(-1, 3)), valor


def contorno(sup: Superficie, do_triangulo: Inteiros) -> Vetor:
    """Arestas entre faces diferentes: o desenho da peça por cima das cores."""
    t = sup.triangulos
    arestas = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1)
    dono = np.tile(do_triangulo, 3)
    ordem = np.lexsort((arestas[:, 1], arestas[:, 0]))
    a, d = arestas[ordem], dono[ordem]
    iguais = (a[1:] == a[:-1]).all(axis=1)
    sozinha = ~(np.r_[False, iguais] | np.r_[iguais, False])
    quebra = np.flatnonzero(iguais & (d[1:] != d[:-1]))
    quais = np.concatenate([a[quebra], a[sozinha]])
    segmentos: Vetor = sup.vertices[quais]
    return segmentos
