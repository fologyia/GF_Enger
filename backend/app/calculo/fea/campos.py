"""Contas sobre os pontos de um campo: estatística, faces, zonas, simetria, medidas e decaimento do pico.

Nada aqui interpola: toda medida usa o valor bruto do nó ou do elemento.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from app.calculo.fea.leitura import Inteiros, Tabela, Vetor
from app.schemas import resultados_fea as s

EIXOS = ("X", "Y", "Z")
#: Distância para dizer que dois nós ocupam a mesma posição (o SolidWorks exporta de 3 a 8 decimais).
MESMA_POSICAO_MM = 0.02


def ponto(p: Vetor) -> s.Ponto:
    return (round(float(p[0]), 4), round(float(p[1]), 4), round(float(p[2]), 4))


def estatistica(v: Vetor) -> s.Estatistica:
    mediana, p95, p99 = np.percentile(v, [50, 95, 99])
    return s.Estatistica(n=len(v), media=float(v.mean()), mediana=float(mediana), p95=float(p95), p99=float(p99),
                         minimo=float(v.min()), maximo=float(v.max()))


def medido(t: Tabela, v: Vetor, i: int, *, face: str = "", origem: str = "") -> s.PontoMedido:
    return s.PontoMedido(id=int(t.ids[i]), valor=float(v[i]), ponto=ponto(t.xyz[i]),
                         componente=t.componentes[t.componente[i]] if t.componentes else "", face=face, origem=origem)


def piores(t: Tabela, v: Vetor, quantos: int = 20, *, menor: bool = False) -> list[s.PontoMedido]:
    ordem = np.argsort(v if menor else -v, kind="stable")[:quantos]
    return [medido(t, v, int(i)) for i in ordem]


def histograma(v: Vetor, limites: list[float] | None = None, faixas: int = 12) -> list[s.Faixa]:
    """Contagem por faixa e fração acumulada até o fim de cada faixa."""
    baixo, alto = float(v.min()), float(v.max())
    if alto <= baixo:
        return [s.Faixa(de=baixo, ate=alto, n=len(v), acumulado_pct=100)]
    bordas = np.linspace(baixo, alto, faixas + 1) if limites is None else np.unique(np.r_[baixo, limites, alto])
    contagem, bordas = np.histogram(v, bordas)
    soma = np.cumsum(contagem)
    return [s.Faixa(de=float(a), ate=float(b), n=int(n), acumulado_pct=100 * float(c) / len(v))
            for a, b, n, c in zip(bordas[:-1], bordas[1:], contagem, soma, strict=True)]


def espacamento(xyz: Vetor) -> float:
    """Distância típica entre vizinhos: dá a escala da malha sem conhecer a conectividade."""
    if len(xyz) < 3:
        return 1.0
    d = np.asarray(cKDTree(xyz).query(xyz, 3)[0])[:, 1:]
    d = d[d > MESMA_POSICAO_MM]
    return float(np.median(d)) if len(d) else 1.0


# --------------------------------------------------------------------------- faces


@dataclass(slots=True)
class Face:
    """Pontos de uma face: plana (normal e posição) ou curva/mista (só a nuvem)."""

    id: str
    tipo: str
    indices: Inteiros
    normal: Vetor | None = None
    posicao: float | None = None
    area: float | None = None
    #: Peça da montagem; vazio quando o arquivo é de uma peça só.
    peca: str = ""


def _plano(p: Vetor) -> tuple[Vetor, float]:
    c = p.mean(axis=0)
    _, _, vt = np.linalg.svd(p - c, full_matrices=False)
    n = np.asarray(vt[2], dtype=np.float64)
    # Sinal fixo: a primeira componente relevante fica positiva, para a mesma face ter sempre o mesmo id.
    maior = int(np.argmax(np.abs(n) > 0.1))
    n = n if n[maior] > 0 else -n
    return n, float(n @ c)


def faces_dos_pontos(xyz: Vetor, *, minimo: int = 12) -> list[Face]:
    """Faces planas achadas só pelos nós, e o resto agrupado por vizinhança.

    Cada nó e os seus vizinhos propõem um plano; fica o que tem mais nós, sai da lista, e assim por diante.
    É determinístico: os mesmos pontos dão sempre as mesmas faces, com os mesmos nomes.
    """
    n = len(xyz)
    if n < minimo:
        return [Face("curva", "curva", np.arange(n))] if n else []
    passo = espacamento(xyz)
    tolerancia = max(MESMA_POSICAO_MM, 2e-5 * float(np.ptp(xyz, axis=0).max()))
    livres = np.ones(n, dtype=bool)
    planas: list[Face] = []
    _, vizinhos = cKDTree(xyz).query(xyz, min(10, n))
    propostas: list[tuple[Vetor, float]] = []
    vistos: set[tuple[int, ...]] = set()
    for grupo in np.atleast_2d(vizinhos):
        p = xyz[grupo]
        normal, d = _plano(p)
        if float(np.abs(p @ normal - d).max()) > tolerancia or np.linalg.matrix_rank(p - p[0], tol=0.05 * passo) < 2:
            continue
        chave = (*np.round(normal * 500).astype(int).tolist(), round(d / 0.1))
        if chave not in vistos:
            vistos.add(chave)
            propostas.append((normal, d))
    while propostas:
        contagens = [int((np.abs(xyz[livres] @ a - d) <= tolerancia).sum()) for a, d in propostas]
        melhor = int(np.argmax(contagens))
        if contagens[melhor] < minimo:
            break
        normal, d = propostas.pop(melhor)
        contagens.pop(melhor)
        dentro = np.flatnonzero(livres & (np.abs(xyz @ normal - d) <= tolerancia))
        normal, d = _plano(xyz[dentro])
        # Um plano pode cortar faces separadas: cada mancha ligada é uma face.
        for mancha in grupos(xyz[dentro], 4 * passo):
            if len(mancha) < minimo:
                continue
            indices = dentro[mancha]
            planas.append(Face("", "plana", indices, normal, d))
            livres[indices] = False
        propostas = [p for p, c in zip(propostas, contagens, strict=True) if c >= minimo]
    planas.sort(key=lambda f: -len(f.indices))
    curvas = []
    resto = np.flatnonzero(livres)
    if len(resto):
        curvas = [Face("", "curva", resto[g]) for g in grupos(xyz[resto], 4 * passo)]
        pequenas = [f for f in curvas if len(f.indices) < minimo]
        curvas = [f for f in curvas if len(f.indices) >= minimo]
        if pequenas:
            curvas.append(Face("", "curva", np.concatenate([f.indices for f in pequenas])))
    return identificar([*planas, *curvas])


def grupos(xyz: Vetor, raio: float) -> list[Inteiros]:
    """Pontos ligados a menos de ``raio`` uns dos outros, do grupo maior para o menor."""
    n = len(xyz)
    if n == 0:
        return []
    pares = cKDTree(xyz).query_pairs(raio, output_type="ndarray")
    grafo = coo_matrix((np.ones(len(pares)), (pares[:, 0], pares[:, 1])), shape=(n, n))
    quantos, rotulo = connected_components(grafo, directed=False)
    saida = [np.flatnonzero(rotulo == k) for k in range(quantos)]
    return sorted(saida, key=lambda g: (-len(g), int(g[0])))


def nome_da_face(f: Face) -> str:
    """Nome provisório que diz onde a face está, com a peça na frente; o usuário troca na tela."""
    nome = _lugar_da_face(f)
    return f"{f.peca}: {nome[0].lower()}{nome[1:]}" if f.peca else nome


def _lugar_da_face(f: Face) -> str:
    if f.tipo != "plana" or f.normal is None or f.posicao is None:
        return "Superfície curva ou arestas"
    eixo = int(np.argmax(np.abs(f.normal)))
    if abs(f.normal[eixo]) > 0.9999:
        return f"Plano {EIXOS[eixo]} = {virgula(f.posicao * float(np.sign(f.normal[eixo])), 2)} mm"
    for k, plano in ((2, (0, 1)), (1, (0, 2)), (0, (1, 2))):
        if abs(f.normal[k]) < 0.002:
            angulo = float(np.degrees(np.arctan2(f.normal[plano[1]], f.normal[plano[0]])))
            return (f"Plano inclinado, normal a {virgula(angulo, 1)}° em {EIXOS[plano[0]]}{EIXOS[plano[1]]}, "
                    f"d = {virgula(f.posicao, 1)} mm")
    return "Plano inclinado, normal (" + "; ".join(virgula(float(a), 2) for a in f.normal) + f"), d = {virgula(f.posicao, 1)} mm"


def virgula(valor: float, casas: int) -> str:
    """Número em pt-BR com sinal de menos tipográfico."""
    return f"{valor:.{casas}f}".replace(".", ",").replace("-", "−")


def identificar(faces: list[Face]) -> list[Face]:
    """Id pela geometria: a mesma face plana tem o mesmo id com outra etapa, outro campo ou com o STL."""
    usados: dict[str, int] = {}
    for f in faces:
        base = "curva"
        if f.tipo == "plana" and f.normal is not None and f.posicao is not None:
            base = "|".join(f"{round(float(a), 2) + 0.0:.2f}" for a in f.normal) + f"|{round(f.posicao, 1) + 0.0:.1f}"
        usados[base] = usados.get(base, 0) + 1
        f.id = base if usados[base] == 1 else f"{base}#{usados[base]}"
    return faces


def descrever_faces(
    t: Tabela, v: Vetor, faces: list[Face], nomes: dict[str, str], fy: float | Vetor | None, *, limite_sem_carga: float | None = None,
) -> list[s.FaceLida]:
    """Quadro por face. ``limite_sem_carga`` marca a face que praticamente não recebe tensão."""
    saida = []
    for f in faces:
        if not len(f.indices):
            continue
        p, w = t.xyz[f.indices], v[f.indices]
        nome = nomes.get(f.id) or nome_da_face(f)
        acima = 0 if fy is None else int((w > (fy[f.indices] if isinstance(fy, np.ndarray) else fy)).sum())
        est = estatistica(w)
        saida.append(s.FaceLida(
            id=f.id, nome=nome, tipo="plana" if f.tipo == "plana" else "curva",
            normal=ponto(f.normal) if f.normal is not None else None, posicao_mm=f.posicao,
            centro=ponto(p.mean(axis=0)), caixa_mm=ponto(np.ptp(p, axis=0)), area_mm2=f.area, estatistica=est,
            acima_fy_pct=100 * acima / len(w) if fy is not None else None, acima_fy_n=acima,
            pico=medido(t, v, int(f.indices[int(np.argmax(w))]), face=nome),
            sem_carga=f.tipo == "plana" and limite_sem_carga is not None and est.p95 <= limite_sem_carga,
        ))
    return saida


# --------------------------------------------------------------------------- zonas, simetria e medidas


def zonas(t: Tabela, v: Vetor, limite: float | Vetor, raio: float) -> tuple[list[s.Zona], int]:
    """Regiões ligadas com valor acima do limite, da maior para a menor, e o total de pontos."""
    acima = np.flatnonzero(v > limite)
    saida = []
    for g in grupos(t.xyz[acima], raio):
        i = acima[g]
        pico = int(i[int(np.argmax(v[i]))])
        saida.append(s.Zona(n=len(i), centro=ponto(t.xyz[i].mean(axis=0)), caixa_mm=ponto(np.ptp(t.xyz[i], axis=0)),
                            maximo=float(v[pico]), pico=medido(t, v, pico)))
    return saida, len(acima)


def simetrias(t: Tabela, v: Vetor, *, piso: float) -> list[s.Simetria]:
    """Compara cada ponto com o seu espelho, em torno do meio da peça em cada eixo.

    Só entra o eixo em que a geometria é de fato espelhada (metade dos pontos tem par) e só os
    pares com tensão acima do ``piso``, para ruído de tensão baixa não virar assimetria.
    """
    saida: list[s.Simetria] = []
    if len(v) < 30:
        return saida
    arvore = cKDTree(t.xyz)
    raio = max(0.6, 0.35 * espacamento(t.xyz))
    for k, eixo in enumerate(EIXOS):
        meio = float(t.xyz[:, k].min() + t.xyz[:, k].max()) / 2
        espelho = t.xyz.copy()
        espelho[:, k] = 2 * meio - espelho[:, k]
        d, i = arvore.query(espelho)
        com_par = (d < raio) & (i != np.arange(len(v)))
        if com_par.mean() < 0.5:
            continue
        m = com_par & (np.maximum(v, v[i]) > piso)
        if m.sum() < 20:
            continue
        a, b = v[m], v[i][m]
        dif = 100 * np.abs(a - b) / np.maximum(np.maximum(a, b), 1e-12)
        saida.append(s.Simetria(eixo=eixo, plano_mm=meio, pares=int(m.sum()),  # type: ignore[arg-type]
                                diferenca_mediana_pct=float(np.median(dif)), diferenca_p90_pct=float(np.percentile(dif, 90))))
    return saida


def pares_de_planos(faces: list[s.FaceLida]) -> list[tuple[s.FaceLida, s.FaceLida]]:
    """Faces planas paralelas, frente a frente e afastadas ao menos 0,5 mm."""
    saida = []
    planas = [f for f in faces if f.tipo == "plana" and f.normal and f.posicao_mm is not None]
    for i, a in enumerate(planas):
        for b in planas[i + 1:]:
            na, nb = np.array(a.normal), np.array(b.normal)
            if abs(float(na @ nb)) < 0.99999:
                continue
            # Só faces frente a frente: a distância no plano entre os centros é menor que o tamanho delas.
            delta = np.array(b.centro) - np.array(a.centro)
            lateral = float(np.linalg.norm(delta - (delta @ na) * na))
            if lateral <= 0.75 * max(max(a.caixa_mm), max(b.caixa_mm)) and abs(float(delta @ na)) >= 0.5:
                saida.append((a, b))
    return saida


def medidas(xyz: Vetor, faces: list[s.FaceLida], rotulo: str, quantas: int = 24) -> list[s.Medida]:
    """Distância entre faces planas paralelas, das maiores, e o envoltório dos pontos exportados."""
    saida: list[s.Medida] = []
    pares = pares_de_planos(faces)
    if len(pares) > quantas:
        # Entre peças diferentes a distância é folga de montagem, não medida da peça.
        pares = sorted((p for p in pares if p[0].id.partition("@")[2] == p[1].id.partition("@")[2]),
                       key=lambda p: -min(p[0].estatistica.n, p[1].estatistica.n))[:quantas]
    for a, b in pares:
        na = np.array(a.normal)
        de, ate = sorted((float(na @ np.array(a.centro)), float(na @ np.array(b.centro))))
        k = int(np.argmax(np.abs(na)))
        eixo = EIXOS[k] if abs(na[k]) > 0.9999 else "normal às faces"
        saida.append(s.Medida(nome=f"{a.nome} a {b.nome}", tipo="planos", eixo=eixo, de_mm=de, ate_mm=ate, valor_mm=ate - de))
    for k, eixo in enumerate(EIXOS):
        de, ate = float(xyz[:, k].min()), float(xyz[:, k].max())
        saida.append(s.Medida(nome=f"{rotulo} em {eixo}", tipo="envoltoria", eixo=eixo, de_mm=de, ate_mm=ate, valor_mm=ate - de))
    return saida


def decaimento(t: Tabela, v: Vetor, raios: tuple[float, ...] = (2, 5, 10, 20, 40)) -> list[s.RaioDoPico]:
    """Média da tensão em esferas crescentes em volta do pico: diz se ele é pontual ou de uma região."""
    centro = t.xyz[int(np.argmax(v))]
    d = np.linalg.norm(t.xyz - centro, axis=1)
    saida: list[s.RaioDoPico] = []
    for r in raios:
        m = d <= r
        if saida and int(m.sum()) == saida[-1].n:
            continue
        saida.append(s.RaioDoPico(raio_mm=r, n=int(m.sum()), media=float(v[m].mean()), minimo=float(v[m].min())))
    return saida


def na_posicao(origem: Tabela, valores: Vetor, alvo: Vetor, raio: float, vizinhos: int = 4) -> tuple[Vetor, Vetor]:
    """Valor da ``origem`` nas posições ``alvo`` pelo inverso do quadrado da distância. Devolve também a distância."""
    k = min(vizinhos, len(origem.xyz))
    d, i = cKDTree(origem.xyz).query(alvo, k)
    d, i = np.asarray(d).reshape(len(alvo), k), np.asarray(i).reshape(len(alvo), k)
    peso = 1 / np.maximum(d, 0.05) ** 2
    saida = (valores[i] * peso).sum(axis=1) / peso.sum(axis=1)
    saida[d[:, 0] > raio] = np.nan
    return saida, d[:, 0]
