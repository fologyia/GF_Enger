"""Pórtico plano do conjunto desenhado: rigidez direta com 3 graus por nó.

Cada peça é uma barra reta subdividida em segmentos (nos nós que caem sobre ela, nos pontos de carga e
em ``DIVISOES`` partes iguais, sem a divisão que cairia quase em cima de um deles). Ligação "pino" dá a
cada peça a sua própria rotação no nó. Apoios entram por multiplicadores de Lagrange (o multiplicador é a
reação), molas somam rigidez. Isostático e hiperestático saem do mesmo sistema; mecanismo é sistema
singular, e o vetor nulo é o modo livre.

O apoio distribuído é uma base elástica (Winkler): dentro do trecho cada segmento ganha a rigidez
consistente ∫Nᵀ·k·N ds, perpendicular à peça e ao longo dela, e a reação r(s) = −k·v(s) entra na
integral de N, V e M como uma carga distribuída a mais.

O apoio distribuído rígido prende o deslocamento perpendicular e o giro (e o deslocamento ao longo, se não
desliza) em todos os nós de cálculo do trecho, por multiplicadores. Dentro dele a peça não deforma: a carga
distribuída volta direto pela base, e o que vem de fora entra nas bordas do trecho, como num engaste.
"""

from __future__ import annotations

import math
from bisect import bisect_left
from dataclasses import dataclass, field, replace
from typing import Any

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import splu

from app.schemas import portico as p

DIVISOES = 20
#: Divisão a menos desta fração do trecho de um nó ou de uma carga não entra: o trecho minúsculo que sobraria deixa a
#: matriz mal condicionada, e a estrutura estável passaria por mecanismo.
FOLGA_DA_DIVISAO = 0.05
#: Trechos por apoio distribuído, no máximo; a malha acompanha o comprimento característico da base.
DIVISOES_DA_BASE = 200
TOL_MM = 1e-6
SECAO_PADRAO = p.SecaoDaPeca(nome="padrão", area_mm2=1.0e4, inercia_mm4=1.0e8)


@dataclass
class _Segmento:
    peca: str
    a: int  # nó de cálculo
    b: int
    ra: int  # índice do grau de rotação
    rb: int
    s0: float
    s1: float
    c: float
    sn: float
    ea: float
    ei: float
    # carga distribuída local no segmento (axial px, transversal py) nas pontas
    pxi: float = 0.0
    pxj: float = 0.0
    pyi: float = 0.0
    pyj: float = 0.0
    # base elástica do apoio distribuído (N/mm por mm): perpendicular e ao longo da peça
    kv: float = 0.0
    ku: float = 0.0
    # apoio distribuído rígido: o id de quem segura o segmento, perpendicular e ao longo da peça
    rv: str | None = None
    ru: str | None = None

    @property
    def l(self) -> float:
        return self.s1 - self.s0

    def transformacao(self) -> np.ndarray:
        c, s = self.c, self.sn
        t = np.zeros((6, 6))
        for k in (0, 3):
            t[k, k], t[k, k + 1] = c, s
            t[k + 1, k], t[k + 1, k + 1] = -s, c
            t[k + 2, k + 2] = 1.0
        return t

    def rigidez_local(self) -> np.ndarray:
        l, ea, ei = self.l, self.ea, self.ei
        k = np.zeros((6, 6))
        a = ea / l
        k[0, 0] = k[3, 3] = a
        k[0, 3] = k[3, 0] = -a
        b = ei / l**3
        idx = (1, 2, 4, 5)
        m = b * np.array(
            [
                [12, 6 * l, -12, 6 * l],
                [6 * l, 4 * l * l, -6 * l, 2 * l * l],
                [-12, -6 * l, 12, -6 * l],
                [6 * l, 2 * l * l, -6 * l, 4 * l * l],
            ]
        )
        for i, ii in enumerate(idx):
            for j, jj in enumerate(idx):
                k[ii, jj] = m[i, j]
        if self.kv or self.ku:
            base = self.kv * l / 420 * np.array(
                [
                    [156, 22 * l, 54, -13 * l],
                    [22 * l, 4 * l * l, 13 * l, -3 * l * l],
                    [54, 13 * l, 156, -22 * l],
                    [-13 * l, -3 * l * l, -22 * l, 4 * l * l],
                ]
            )
            k[np.ix_(idx, idx)] += base
            k[np.ix_((0, 3), (0, 3))] += self.ku * l / 6 * np.array([[2, 1], [1, 2]])
        return k

    def deslocamentos(self, ul: np.ndarray, xi: float) -> tuple[float, float]:
        """O deslocamento local (ao longo, perpendicular) na fração ``xi`` do segmento."""
        l = self.l
        v = (
            (1 - 3 * xi**2 + 2 * xi**3) * ul[1] + l * (xi - 2 * xi**2 + xi**3) * ul[2]
            + (3 * xi**2 - 2 * xi**3) * ul[4] + l * (-(xi**2) + xi**3) * ul[5]
        )
        return float((1 - xi) * ul[0] + xi * ul[3]), float(v)

    def reacao_da_base(self, ul: np.ndarray, xi: float) -> tuple[float, float, float]:
        """Da ponta inicial até ``xi``: a reação da base ao longo e perpendicular à peça e o momento da
        perpendicular em relação ao ponto (as mesmas integrais da carga distribuída)."""
        l = self.l
        x = xi * l
        # Trecho rígido: a carga distribuída volta inteira, no mesmo lugar em que entrou.
        rx = -(self.pxi * x + (self.pxj - self.pxi) * x * x / (2 * l)) if self.ru else 0.0
        ry = -(self.pyi * x + (self.pyj - self.pyi) * x * x / (2 * l)) if self.rv else 0.0
        rm = -(self.pyi * x * x / 2 + (self.pyj - self.pyi) * x**3 / (6 * l)) if self.rv else 0.0
        if not (self.kv or self.ku):
            return rx, ry, rm
        ao_longo = l * ((xi - xi**2 / 2) * ul[0] + xi**2 / 2 * ul[3])
        soma = l * (
            (xi - xi**3 + xi**4 / 2) * ul[1] + l * (xi**2 / 2 - 2 * xi**3 / 3 + xi**4 / 4) * ul[2]
            + (xi**3 - xi**4 / 2) * ul[4] + l * (-(xi**3) / 3 + xi**4 / 4) * ul[5]
        )
        momento = l * l * (
            (xi**2 / 2 - xi**4 / 4 + xi**5 / 10) * ul[1] + l * (xi**3 / 6 - xi**4 / 6 + xi**5 / 20) * ul[2]
            + (xi**4 / 4 - xi**5 / 10) * ul[4] + l * (-(xi**4) / 12 + xi**5 / 20) * ul[5]
        )
        return float(rx - self.ku * ao_longo), float(ry - self.kv * soma), float(rm - self.kv * momento)

    def carga_que_deforma(self) -> tuple[float, float, float, float]:
        """A carga distribuída (pxi, pxj, pyi, pyj) sem a parte que o trecho rígido devolve ali mesmo."""
        return (*((0.0, 0.0) if self.ru else (self.pxi, self.pxj)), *((0.0, 0.0) if self.rv else (self.pyi, self.pyj)))

    def engastamento_local(self) -> np.ndarray:
        """Forças nodais equivalentes (locais) da carga do segmento."""
        l = self.l
        pxi, pxj, wi, wj = self.carga_que_deforma()
        fx = (l * (2 * pxi + pxj) / 6, l * (pxi + 2 * pxj) / 6)
        fy = (
            l * (7 * wi + 3 * wj) / 20,
            l * l * (3 * wi + 2 * wj) / 60,
            l * (3 * wi + 7 * wj) / 20,
            -l * l * (2 * wi + 3 * wj) / 60,
        )
        return np.array([fx[0], fy[0], fy[1], fx[1], fy[2], fy[3]])

    def graus(self) -> list[int]:
        return [2 * self.a, 2 * self.a + 1, self.ra, 2 * self.b, 2 * self.b + 1, self.rb]


@dataclass
class _Modelo:
    n_nos: int = 0
    rot: dict[tuple[int, str | None], int] = field(default_factory=dict)
    segmentos: list[_Segmento] = field(default_factory=list)
    no_de_estrutura: dict[str, int] = field(default_factory=dict)
    # por peça: lista ordenada (s, nó de cálculo)
    estacoes: dict[str, list[tuple[float, int]]] = field(default_factory=dict)
    # por peça: cosseno e seno do eixo (de i para j)
    eixo: dict[str, tuple[float, float]] = field(default_factory=dict)

    def novo_no(self) -> int:
        self.n_nos += 1
        return self.n_nos - 1


def _distancia(portico: p.Portico, pc: p.Peca) -> float:
    pos = {n.id: (n.x, n.y) for n in portico.nos}
    return math.dist(pos[pc.no_i], pos[pc.no_j])


def _trecho(apoio: p.ApoioDistribuido, comprimento: float) -> tuple[float, float]:
    """O trecho do apoio distribuído dentro da peça, em ordem (mm, do início dela)."""
    a, b = apoio.a, comprimento if apoio.b is None else apoio.b
    return max(0.0, min(a, b)), min(comprimento, max(a, b))


def _divisoes_da_base(kv: float, ku: float, ea: float, ei: float, l: float) -> int:
    """Quantos trechos: 1/3 do comprimento característico (4EI/k)^¼ na flexão e 1/5 de (EA/kt)^½ na normal
    deixam a reação a menos de 0,5 % da exata."""
    flexao = 3 * l * (kv / (4 * ei)) ** 0.25
    normal = 5 * l * math.sqrt(ku / ea)
    return min(DIVISOES_DA_BASE, max(4, int(math.ceil(max(flexao, normal)))))


def _pendencias(portico: p.Portico) -> list[p.Pendencia]:
    falta: list[p.Pendencia] = []
    ids = {n.id for n in portico.nos}
    pecas = {pc.id: pc for pc in portico.pecas}
    if not portico.pecas:
        falta.append(
            p.Pendencia(
                mensagem="Desenhe uma peça: escolha Peça (P) na barra de ferramentas e clique no início e no fim."
            )
        )
        return falta
    for pc in portico.pecas:
        if pc.no_i not in ids or pc.no_j not in ids:
            falta.append(p.Pendencia(mensagem=f"{pc.nome or pc.id}: ponta sem nó.", alvo=pc.id))
    for a in portico.apoios:
        if a.no not in ids:
            falta.append(p.Pendencia(mensagem=f"Apoio {a.id} fora de um nó.", alvo=a.id))
        if a.tipo == "mola" and not (a.kx_N_mm or a.ky_N_mm or a.kr_Nmm_rad):
            falta.append(p.Pendencia(mensagem=f"A mola {a.id} precisa de rigidez.", alvo=a.id))
    for ad in portico.apoios_distribuidos:
        if ad.peca not in pecas:
            falta.append(p.Pendencia(mensagem=f"Apoio distribuído {ad.id} fora de uma peça.", alvo=ad.id))
        elif not (ad.rigido or ad.k_N_mm2 or ad.kt_N_mm2):
            falta.append(p.Pendencia(mensagem=f"O apoio distribuído {ad.id} precisa de rigidez.", alvo=ad.id))
        elif pecas[ad.peca].no_i in ids and pecas[ad.peca].no_j in ids:
            a_, b_ = _trecho(ad, _distancia(portico, pecas[ad.peca]))
            if b_ - a_ < TOL_MM * 1e3:
                falta.append(p.Pendencia(mensagem=f"O apoio distribuído {ad.id} tem comprimento zero.", alvo=ad.id))
    for c in portico.cargas:
        if isinstance(c, p.Distribuida | p.Torque) or c.peca:
            if c.peca not in pecas:
                falta.append(p.Pendencia(mensagem=f"Carga {c.id} fora de uma peça.", alvo=c.id))
        elif c.no not in ids:
            falta.append(p.Pendencia(mensagem=f"Carga {c.id} fora de um nó.", alvo=c.id))
        elif isinstance(c, p.Forca) and c.direcao == "local":
            falta.append(p.Pendencia(mensagem=f"A força {c.id} ao longo da peça precisa estar numa peça.", alvo=c.id))
    if not portico.apoios and not portico.apoios_distribuidos:
        falta.append(p.Pendencia(mensagem="Ponha pelo menos um apoio: sem apoio o conjunto voa."))
    if not portico.cargas:
        falta.append(
            p.Pendencia(mensagem="Ponha uma carga (força, momento ou distribuída).", grave=False)
        )
    return falta


def _geometria(
    portico: p.Portico,
) -> tuple[dict[str, tuple[float, float]], dict[str, tuple[float, float, float, float]]]:
    pos = {n.id: (n.x, n.y) for n in portico.nos}
    eixo: dict[str, tuple[float, float, float, float]] = {}
    for pc in portico.pecas:
        (x0, y0), (x1, y1) = pos[pc.no_i], pos[pc.no_j]
        comp = math.hypot(x1 - x0, y1 - y0)
        if comp < TOL_MM:
            raise ValueError(f"A peça {pc.nome or pc.id} tem comprimento zero.")
        eixo[pc.id] = (x0, y0, (x1 - x0) / comp, (y1 - y0) / comp)
    return pos, eixo


def _comprimento(
    eixo: dict[str, tuple[float, float, float, float]],
    pos: dict[str, tuple[float, float]],
    pc: p.Peca,
) -> float:
    x0, y0, _, _ = eixo[pc.id]
    x1, y1 = pos[pc.no_j]
    return math.hypot(x1 - x0, y1 - y0)


def _montar(
    portico: p.Portico, divisoes: int = DIVISOES, pontos_de_carga: bool = True
) -> tuple[_Modelo, dict[str, float], dict[str, bool]]:
    """O modelo de cálculo. ``divisoes`` e ``pontos_de_carga=False`` dão o modelo enxuto da flambagem,
    que só precisa dos nós e de poucos trechos por peça."""
    pos, eixo = _geometria(portico)
    nos_por_id = {n.id: n for n in portico.nos}
    m = _Modelo()
    for n in portico.nos:
        m.no_de_estrutura[n.id] = m.novo_no()
    comprimentos: dict[str, float] = {}
    padrao: dict[str, bool] = {}
    # nós que caem sobre cada peça (inclusive as pontas)
    for pc in portico.pecas:
        x0, y0, c, s = eixo[pc.id]
        comp = _comprimento(eixo, pos, pc)
        comprimentos[pc.id] = comp
        tol = max(TOL_MM, comp * 1e-9) * 1e3
        marcas: dict[float, int | None] = {
            0.0: m.no_de_estrutura[pc.no_i],
            comp: m.no_de_estrutura[pc.no_j],
        }
        for n in portico.nos:
            if n.id in (pc.no_i, pc.no_j):
                continue
            dx, dy = n.x - x0, n.y - y0
            ao_longo, fora = dx * c + dy * s, -dx * s + dy * c
            if abs(fora) <= tol and tol < ao_longo < comp - tol:
                marcas[ao_longo] = m.no_de_estrutura[n.id]
        for carga in portico.cargas if pontos_de_carga else []:
            if getattr(carga, "peca", None) != pc.id:
                continue
            if isinstance(carga, p.Distribuida):
                for v in (carga.a, comp if carga.b is None else carga.b):
                    marcas.setdefault(min(max(v, 0.0), comp), None)
            else:
                marcas.setdefault(min(max(carga.s, 0.0), comp), None)
        secao = pc.secao or SECAO_PADRAO
        e = pc.modulo_elasticidade_MPa
        ea, ei = e * secao.area_mm2, e * secao.inercia_mm4
        bases = [(*_trecho(ad, comp), ad) for ad in portico.apoios_distribuidos if ad.peca == pc.id]
        for a_, b_, ad in bases:
            partes = 1 if ad.rigido else _divisoes_da_base(ad.k_N_mm2, ad.kt_N_mm2, ea, ei, b_ - a_)
            for k in range(partes + 1):
                marcas.setdefault(a_ + (b_ - a_) * k / partes, None)
        firmes = sorted(marcas)
        for k in range(1, divisoes):
            sv = comp * k / divisoes
            i = bisect_left(firmes, sv)
            if min(abs(sv - f) for f in firmes[max(i - 1, 0) : i + 1]) >= FOLGA_DA_DIVISAO * comp / divisoes:
                marcas[sv] = None
        juntas: list[tuple[float, int | None]] = []
        for sv in sorted(marcas):
            if juntas and sv - juntas[-1][0] < tol:
                if marcas[sv] is not None:  # o nó de estrutura vence o ponto de carga
                    juntas[-1] = (juntas[-1][0], marcas[sv])
                continue
            juntas.append((sv, marcas[sv]))
        # O nó de cálculo só nasce depois da junção: nascido antes e vencido, ficaria sem peça nenhuma (matriz singular).
        ordenadas = [(sv, m.novo_no() if no is None else no) for sv, no in juntas]
        m.estacoes[pc.id] = ordenadas
        m.eixo[pc.id] = (c, s)
        padrao[pc.id] = pc.secao is None
        estrutura = {v: k for k, v in m.no_de_estrutura.items()}

        soltas = {
            m.no_de_estrutura[nid]
            for nid, solta in ((pc.no_i, pc.articulada_i), (pc.no_j, pc.articulada_j))
            if solta
        }

        def rotacao(
            no: int, pc: p.Peca = pc, estrutura: dict[int, str] = estrutura, soltas: set[int] = soltas
        ) -> int:
            nome = estrutura.get(no)
            propria = no in soltas or (nome is not None and nos_por_id[nome].ligacao == "pino")
            chave = (no, pc.id) if propria else (no, None)
            if chave not in m.rot:
                m.rot[chave] = len(m.rot)
            return m.rot[chave]

        for (sa, na), (sb, nb) in zip(ordenadas, ordenadas[1:], strict=False):
            meio = (sa + sb) / 2
            dentro = [ad for a_, b_, ad in bases if a_ < meio < b_]
            m.segmentos.append(
                _Segmento(
                    pc.id,
                    na,
                    nb,
                    rotacao(na),
                    rotacao(nb),
                    sa,
                    sb,
                    c,
                    s,
                    ea,
                    ei,
                    kv=sum(ad.k_N_mm2 for ad in dentro if not ad.rigido),
                    ku=sum(ad.kt_N_mm2 for ad in dentro if not ad.rigido),
                    rv=next((ad.id for ad in dentro if ad.rigido), None),
                    ru=next((ad.id for ad in dentro if ad.rigido and not ad.desliza), None),
                )
            )
    return m, comprimentos, padrao


def _rotacoes_do_no(m: _Modelo, no: int) -> list[int]:
    return [v for (n, _), v in m.rot.items() if n == no]


def _rotacao_da_peca_no_no(m: _Modelo, no: int, peca: str | None) -> int:
    if peca is not None and (no, peca) in m.rot:
        return m.rot[(no, peca)]
    if (no, None) in m.rot:
        return m.rot[(no, None)]
    return _rotacoes_do_no(m, no)[0]


def _no_na_peca(m: _Modelo, peca: str, s: float) -> int:
    return min(m.estacoes[peca], key=lambda e: abs(e[0] - s))[1]


def _componentes(carga: p.Forca | p.Momento, m: _Modelo) -> tuple[float, float, float]:
    """A força ou o momento em componentes globais (fx, fy, mz), com a excentricidade da axial."""
    if isinstance(carga, p.Momento):
        return 0.0, 0.0, carga.mz
    c, s = m.eixo.get(carga.peca or "", (1.0, 0.0))
    if carga.direcao == "local" and carga.peca:
        fx, fy = carga.fx * c - carga.fy * s, carga.fx * s + carga.fy * c
    else:
        fx, fy = carga.fx, carga.fy
    mz = 0.0
    if carga.excentricidade_mm and carga.peca:
        mz = -carga.excentricidade_mm * (fx * c + fy * s)
    return fx, fy, mz


def _carregar(
    portico: p.Portico, m: _Modelo, caso: str, comprimentos: dict[str, float]
) -> np.ndarray:
    n_desl = 2 * m.n_nos
    f = np.zeros(n_desl + len(m.rot))
    for seg in m.segmentos:
        seg.pxi = seg.pxj = seg.pyi = seg.pyj = 0.0
    for carga in portico.cargas:
        if carga.caso != caso:
            continue
        if isinstance(carga, p.Distribuida):
            comp = comprimentos[carga.peca]
            a, b = carga.a, comp if carga.b is None else carga.b
            a, b = max(0.0, min(a, b)), min(comp, max(a, b))
            wf = carga.wi if carga.wf is None else carga.wf
            if b - a < TOL_MM:
                continue

            def w(
                sv: float, a: float = a, b: float = b, wf: float = wf, wi: float = carga.wi
            ) -> float:
                return wi + (wf - wi) * (sv - a) / (b - a)

            for seg in m.segmentos:
                if seg.peca != carga.peca or seg.s1 <= a + TOL_MM or seg.s0 >= b - TOL_MM:
                    continue
                wa, wb = w(seg.s0), w(seg.s1)
                if carga.direcao == "local":
                    seg.pyi += wa
                    seg.pyj += wb
                elif carga.direcao == "axial":
                    seg.pxi += wa
                    seg.pxj += wb
                else:  # vertical global por mm de peça: axial = w·sen, transversal = w·cos
                    seg.pxi += wa * seg.sn
                    seg.pxj += wb * seg.sn
                    seg.pyi += wa * seg.c
                    seg.pyj += wb * seg.c
            continue
        if isinstance(carga, p.Torque):  # sai do plano: fica com o núcleo de vigas (barra reta)
            continue
        if carga.peca:
            no = _no_na_peca(m, carga.peca, carga.s)
            peca = carga.peca
        else:
            no = m.no_de_estrutura[carga.no]  # type: ignore[index]
            peca = None
        fx, fy, mz = _componentes(carga, m)
        f[2 * no] += fx
        f[2 * no + 1] += fy
        if mz:
            f[n_desl + _rotacao_da_peca_no_no(m, no, peca)] += mz
    for seg in m.segmentos:
        fe = seg.transformacao().T @ seg.engastamento_local()
        for g, v in zip(_graus_globais(seg, n_desl), fe, strict=True):
            f[g] += v
    return f


def _graus_globais(seg: _Segmento, n_desl: int) -> list[int]:
    return [2 * seg.a, 2 * seg.a + 1, n_desl + seg.ra, 2 * seg.b, 2 * seg.b + 1, n_desl + seg.rb]


def _rigidez(m: _Modelo) -> sparse.lil_matrix:
    """Rigidez global esparsa (cada peça é subdividida: a matriz densa cresceria com o quadrado)."""
    n_desl = 2 * m.n_nos
    n = n_desl + len(m.rot)
    linhas: list[np.ndarray] = []
    colunas: list[np.ndarray] = []
    valores: list[np.ndarray] = []
    for seg in m.segmentos:
        t = seg.transformacao()
        kg = t.T @ seg.rigidez_local() @ t
        g = np.array(_graus_globais(seg, n_desl))
        linhas.append(np.repeat(g, 6))
        colunas.append(np.tile(g, 6))
        valores.append(kg.ravel())
    if not valores:
        return sparse.lil_matrix((n, n))
    return sparse.coo_matrix(
        (np.concatenate(valores), (np.concatenate(linhas), np.concatenate(colunas))), shape=(n, n)
    ).tolil()


def _restricoes(portico: p.Portico, m: _Modelo, k: sparse.lil_matrix) -> list[tuple[str, np.ndarray, str]]:
    """Linhas de restrição (apoio, vetor, componente). Molas vão direto para k."""
    n_desl = 2 * m.n_nos
    linhas: list[tuple[str, np.ndarray, str]] = []
    direcoes: dict[int, list[tuple[float, float]]] = {}  # por nó, as direções já presas
    giros: set[int] = set()

    def linha(apoio: str, componentes: dict[int, float], qual: str) -> None:
        v = np.zeros(k.shape[0])
        for g, a in componentes.items():
            v[g] = a
        linhas.append((apoio, v, qual))
        if qual == "r":
            giros.update(componentes)
        else:
            no = min(componentes) // 2
            direcoes.setdefault(no, []).append((componentes.get(2 * no, 0.0), componentes.get(2 * no + 1, 0.0)))

    def prender(apoio: str, no: int, dx: float, dy: float, qual: str) -> None:
        """Prende o nó na direção dada, se ele ainda corre nela: restrição repetida deixaria o sistema singular."""
        ja = direcoes.get(no, [])
        if len(ja) < 2 and all(abs(dx * y - dy * x) > 1e-6 for x, y in ja):
            linha(apoio, {2 * no: dx, 2 * no + 1: dy}, qual)

    for a in portico.apoios:
        no = m.no_de_estrutura[a.no]
        rot = _rotacoes_do_no(m, no)
        if a.tipo in ("engaste", "pino"):
            linha(a.id, {2 * no: 1.0}, "x")
            linha(a.id, {2 * no + 1: 1.0}, "y")
            if a.tipo == "engaste":
                for r in rot:
                    linha(a.id, {n_desl + r: 1.0}, "r")
        elif a.tipo in ("rolete", "deslizante"):
            th = math.radians(a.angulo_graus)
            linha(a.id, {2 * no: -math.sin(th), 2 * no + 1: math.cos(th)}, "n")
            if a.tipo == "deslizante":
                for r in rot:
                    linha(a.id, {n_desl + r: 1.0}, "r")
        else:
            k[2 * no, 2 * no] += a.kx_N_mm
            k[2 * no + 1, 2 * no + 1] += a.ky_N_mm
            for r in rot:
                k[n_desl + r, n_desl + r] += a.kr_Nmm_rad / len(rot)
    for seg in m.segmentos:
        for no, giro in ((seg.a, n_desl + seg.ra), (seg.b, n_desl + seg.rb)):
            if seg.rv:
                prender(seg.rv, no, -seg.sn, seg.c, "v")
                if giro not in giros:
                    linha(seg.rv, {giro: 1.0}, "r")
            if seg.ru:
                prender(seg.ru, no, seg.c, seg.sn, "u")
    return linhas


def _grau(portico: p.Portico, m: _Modelo, linhas: list[tuple[str, np.ndarray, str]]) -> int:
    em_nos = {a.id for a in portico.apoios}
    reacoes = sum(apoio in em_nos for apoio, _, _ in linhas) + sum(
        (a.kx_N_mm > 0) + (a.ky_N_mm > 0) + (a.kr_Nmm_rad > 0)
        for a in portico.apoios
        if a.tipo == "mola"
    )
    # O apoio distribuído vale aqui pela resultante: a força e o momento perpendiculares, e a força ao longo.
    reacoes += sum(
        2 + (not a.desliza) if a.rigido else 2 * (a.k_N_mm2 > 0) + (a.kt_N_mm2 > 0) for a in portico.apoios_distribuidos
    )
    return 3 * len(m.segmentos) + reacoes - (2 * m.n_nos + len(m.rot))


def _fatorar(a: sparse.csc_matrix, tolerancia: float = 1e-10) -> tuple[Any, np.ndarray | None]:
    """LU esparsa da matriz (simétrica, já escalada) e, se for mecanismo, o vetor do modo livre.

    O mecanismo é a matriz (quase) singular: σ_min < tolerância·σ_max. σ_max vem de iteração de
    potência e σ_min, com o vetor correspondente, de iteração inversa sobre a mesma fatoração; num
    mecanismo a razão entre o menor autovalor e o seguinte é enorme e converge em poucos passos.
    Só a matriz exatamente singular (a LU recusa) cai na SVD densa.
    """
    n = a.shape[0]
    gerador = np.random.default_rng(0)
    v = gerador.standard_normal(n)
    v /= np.linalg.norm(v)
    sigma_max = 1.0
    for _ in range(30):
        w = a @ v
        sigma_max = float(np.linalg.norm(w)) or 1.0
        v = w / sigma_max

    def menor(fator: Any) -> tuple[float, np.ndarray]:
        """Iteração inversa: o menor |autovalor| (≈ σ_min, a matriz é simétrica) e o vetor dele."""
        x = gerador.standard_normal(n)
        x /= np.linalg.norm(x)
        sigma = math.inf
        for _ in range(30):
            y = fator.solve(x)
            norma = float(np.linalg.norm(y))
            if not math.isfinite(norma) or norma == 0.0:
                return 0.0, x
            anterior, sigma = sigma, 1.0 / norma
            x = y / norma
            if abs(anterior - sigma) <= 1e-3 * sigma:
                break
        return sigma, x

    try:
        fator = splu(a)
    except RuntimeError:
        # Exatamente singular: o modo livre sai da matriz com um deslocamento mínimo na diagonal.
        deslocada = splu((a + sparse.identity(n, format="csc") * (1e-13 * sigma_max)).tocsc())
        return None, menor(deslocada)[1]
    sigma_min, x = menor(fator)
    if sigma_min < tolerancia * sigma_max:
        return None, x
    return fator, None


def _sistema(portico: p.Portico, m: _Modelo) -> tuple[sparse.lil_matrix, list[tuple[str, np.ndarray, str]]]:
    """A rigidez (com as molas) e as restrições dos apoios. Nó solto (sem peça) não entra na conta."""
    usados = {seg.a for seg in m.segmentos} | {seg.b for seg in m.segmentos}
    soltos = [nid for nid, idx in m.no_de_estrutura.items() if idx not in usados]
    k = _rigidez(m)
    for nid in soltos:
        idx = m.no_de_estrutura[nid]
        k[2 * idx, 2 * idx] = k[2 * idx + 1, 2 * idx + 1] = 1.0
    linhas = _restricoes(portico, m, k)
    apoio_solto = {a.id for a in portico.apoios if a.no in soltos}
    return k, [ln for ln in linhas if ln[0] not in apoio_solto]


def resolver(portico: p.Portico) -> p.ResultadoDoPortico:
    pendencias = _pendencias(portico)
    if any(x.grave for x in pendencias):
        return p.ResultadoDoPortico(
            estado="vazio" if not portico.pecas else "invalido", pendencias=pendencias
        )
    try:
        m, comprimentos, padrao = _montar(portico)
    except ValueError as erro:
        return p.ResultadoDoPortico(estado="invalido", pendencias=[p.Pendencia(mensagem=str(erro))])
    k, linhas = _sistema(portico, m)
    n = k.shape[0]
    c = sparse.csr_matrix(np.array([v for _, v, _ in linhas]).reshape(len(linhas), n))
    rigidez = k.tocsr()
    aumentada = sparse.bmat([[rigidez, c.T], [c, None]], format="csc") if linhas else rigidez.tocsc()
    # escala de Jacobi nos graus de liberdade; as linhas de restrição já são unitárias
    d = np.ones(aumentada.shape[0])
    diag = np.abs(rigidez.diagonal())
    d[:n] = 1.0 / np.sqrt(np.where(diag > 0, diag, 1.0))
    if linhas:  # cada restrição escalada para ter coeficientes de ordem 1
        d[n:] = 1.0 / np.maximum(abs(c @ sparse.diags(d[:n])).max(axis=1).toarray().ravel(), 1e-300)
    escala = sparse.diags(d)
    escalada = (escala @ aumentada @ escala).tocsc()
    fator, livre = _fatorar(escalada)
    grau = _grau(portico, m, linhas)
    nomes = {v: k_ for k_, v in m.no_de_estrutura.items()}
    if livre is not None:
        nulo = livre * d
        modo = {nomes[i]: [float(nulo[2 * i]), float(nulo[2 * i + 1])] for i in nomes}
        maior = max((math.hypot(*v) for v in modo.values()), default=1.0) or 1.0
        modo = {kk: [v[0] / maior, v[1] / maior] for kk, v in modo.items()}
        return p.ResultadoDoPortico(
            estado="mecanismo",
            grau=grau,
            modo_livre=modo,
            pendencias=pendencias
            + [
                p.Pendencia(
                    mensagem="O conjunto se mexe sem resistência (mecanismo): falta apoio ou há pino demais. A animação mostra para onde ele escapa."
                )
            ],
        )
    resultados: list[p.ResultadoDoCaso] = []
    for caso in portico.casos or ["C1"]:
        f = _carregar(portico, m, caso, comprimentos)
        rhs = np.concatenate([f, np.zeros(len(linhas))])
        sol = fator.solve(rhs * d) * d
        u, lam = sol[:n], sol[n:]
        resultados.append(_pos_processar(portico, m, u, lam, linhas, caso, comprimentos, padrao))
    if any(not ad.rigido for ad in portico.apoios_distribuidos):
        grau = max(1, grau)  # a distribuição ao longo do trecho depende sempre das rigidezes
    avisos = []
    if grau > 0 and any(padrao.values()):
        avisos.append(
            "Hiperestático com peça sem seção: as reações dependem das rigidezes. Escolha a seção de cada peça."
        )
    if any(padrao.values()):
        avisos.append("Peça sem seção usa uma seção padrão: a flecha é só indicativa.")
    avisos += avisos_das_bases(portico, m)
    return p.ResultadoDoPortico(
        estado="isostatico" if grau == 0 else "hiperestatico",
        grau=grau,
        casos=resultados,
        pendencias=pendencias,
        avisos=avisos,
    )


def avisos_das_bases(portico: p.Portico, m: _Modelo) -> list[str]:
    """A base tão rígida que a malha não acompanha a curva da reação junto às bordas do trecho."""
    saida = []
    for ad in portico.apoios_distribuidos:
        if ad.rigido:
            continue
        segs = [s for s in m.segmentos if s.peca == ad.peca and s.kv > 0]
        if any(s.l * (s.kv / (4 * s.ei)) ** 0.25 > 1.0 for s in segs):
            saida.append(
                f"O apoio distribuído {ad.id} é rígido demais para a peça: a reação se concentra nas bordas do "
                "trecho, e o valor por metro ali é aproximado (a resultante está certa)."
            )
    return saida


def aviso_de_sentido(distribuidas: list[p.ReacaoDistribuida]) -> set[str]:
    """Os apoios distribuídos em que a reação troca de sentido ao longo do trecho (mais de 5 % do pico)."""
    return {
        d.apoio for d in distribuidas
        if not d.rigido and min(d.q_max, -d.q_min) > 0.05 * max(d.q_max, -d.q_min)
    }


#: Por apoio rígido, o que ele faz em cada nó de cálculo do trecho: s, nó e (fx, fy, mz) globais.
_NosDoRigido = dict[str, list[tuple[float, int, np.ndarray]]]


def _nos_dos_rigidos(
    portico: p.Portico, m: _Modelo, lam: np.ndarray, linhas: list[tuple[str, np.ndarray, str]]
) -> _NosDoRigido:
    n_desl = 2 * m.n_nos
    saida: _NosDoRigido = {}
    for ad in portico.apoios_distribuidos:
        if not ad.rigido:
            continue
        forca = np.zeros(n_desl + len(m.rot))
        for (apoio, vetor, _), l_ in zip(linhas, lam, strict=True):
            if apoio == ad.id:
                forca -= l_ * vetor
        giro = {no: g for seg in m.segmentos if seg.peca == ad.peca for no, g in ((seg.a, seg.ra), (seg.b, seg.rb))}
        todos = [
            (s, no, np.array([forca[2 * no], forca[2 * no + 1], forca[n_desl + giro[no]]])) for s, no in m.estacoes[ad.peca]
        ]
        comp = m.estacoes[ad.peca][-1][0]
        tamanho = [math.hypot(v[0], v[1]) + abs(v[2]) / comp for _, _, v in todos]
        limiar = 1e-9 * max(tamanho, default=0.0)
        # O resto numérico de cada componente vira zero: não é reação.
        saida[ad.id] = [
            (s, no, np.where(np.abs(v) > np.array([limiar, limiar, limiar * comp]), v, 0.0))
            for (s, no, v), t in zip(todos, tamanho, strict=True) if t > limiar
        ]
    return saida


def _reacoes_distribuidas(
    portico: p.Portico, m: _Modelo, u: np.ndarray, rigidos: _NosDoRigido
) -> list[p.ReacaoDistribuida]:
    """A reação de cada apoio distribuído: r = −k·v (e −kt·u ao longo) nos pontos do trecho e as resultantes.
    No rígido, a carga distribuída que volta por ele e as forças nos nós do trecho."""
    n_desl = 2 * m.n_nos
    saida = []
    for ad in portico.apoios_distribuidos:
        segs = [s for s in m.segmentos if s.peca == ad.peca]
        a, b = _trecho(ad, segs[-1].s1)
        segs = [s for s in segs if a < (s.s0 + s.s1) / 2 < b]
        c, sn = segs[0].c, segs[0].sn
        ao_longo = transversal = momento = 0.0
        pontos: list[p.PontoDaReacao] = []
        for seg in segs:
            ul = seg.transformacao() @ u[_graus_globais(seg, n_desl)]
            # As integrais do segmento valem para a soma das bases: aqui só a parte deste apoio.
            parte = replace(
                seg, kv=0.0 if ad.rigido else ad.k_N_mm2, ku=0.0 if ad.rigido else ad.kt_N_mm2,
                rv=seg.rv if seg.rv == ad.id else None, ru=seg.ru if seg.ru == ad.id else None,
            )
            fx, fy, mom = parte.reacao_da_base(ul, 1.0)
            ao_longo += fx
            transversal += fy
            # mom é em relação ao fim do segmento, com o braço para trás: momento da reação no meio do trecho.
            momento += fy * (seg.s1 - (a + b) / 2) - mom
            for xi in (0.0, 0.5, 1.0):
                if ad.rigido:  # os três pontos de cada segmento: a reação salta onde a carga começa
                    pontos.append(p.PontoDaReacao(
                        s=seg.s0 + xi * seg.l,
                        q=-(seg.pyi + (seg.pyj - seg.pyi) * xi) if parte.rv else 0.0,
                        qt=-(seg.pxi + (seg.pxj - seg.pxi) * xi) if parte.ru else 0.0,
                    ))
                    continue
                if xi == 0.0 and pontos:
                    continue
                ua, v = seg.deslocamentos(ul, xi)
                pontos.append(p.PontoDaReacao(s=seg.s0 + xi * seg.l, q=-ad.k_N_mm2 * v, qt=-ad.kt_N_mm2 * ua))
        concentradas = []
        for s, _, (fx, fy, mz) in rigidos.get(ad.id, []):
            f, ft = float(-fx * sn + fy * c), float(fx * c + fy * sn)
            concentradas.append(p.ReacaoConcentrada(s=s, f=f, ft=ft, mz=float(mz)))
            ao_longo += ft
            transversal += f
            momento += float(mz) + f * (s - (a + b) / 2)
        saida.append(reacao_distribuida(
            ad, a, b, ao_longo * c - transversal * sn, ao_longo * sn + transversal * c, momento, transversal, pontos, concentradas,
        ))
    return saida


def reacao_distribuida(
    ad: p.ApoioDistribuido, a: float, b: float, rx: float, ry: float, mz: float, transversal: float,
    pontos: list[p.PontoDaReacao], concentradas: list[p.ReacaoConcentrada] | None = None,
) -> p.ReacaoDistribuida:
    """Junta a resultante e a curva; a posição da resultante só existe se ela pesa perto do pico da curva."""
    pico = max((abs(pt.q) for pt in pontos), default=0.0)
    s = None
    if ad.rigido:
        tem = abs(transversal) > 1e-3 * (pico * (b - a) + sum(abs(x.f) for x in concentradas or []))
    else:
        tem = abs(transversal) > 1e-3 * pico * (b - a) and pico > 0
    if tem:
        s = (a + b) / 2 + mz / transversal
    return p.ReacaoDistribuida(
        apoio=ad.id, peca=ad.peca, a=a, b=b, rx=rx, ry=ry, mz=mz, s_resultante=s,
        q_max=max((pt.q for pt in pontos), default=0.0), q_min=min((pt.q for pt in pontos), default=0.0), pontos=pontos,
        rigido=ad.rigido, concentradas=concentradas or [],
    )


def _pos_processar(
    portico: p.Portico,
    m: _Modelo,
    u: np.ndarray,
    lam: np.ndarray,
    linhas: list[tuple[str, np.ndarray, str]],
    caso: str,
    comprimentos: dict[str, float],
    padrao: dict[str, bool],
) -> p.ResultadoDoCaso:
    n_desl = 2 * m.n_nos
    nomes = {v: k for k, v in m.no_de_estrutura.items()}
    # reações: a força do apoio sobre a estrutura é -λ·c
    reacoes: dict[str, list[float]] = {a.id: [0.0, 0.0, 0.0] for a in portico.apoios}
    rigidos = _nos_dos_rigidos(portico, m, lam, linhas)
    for (apoio, vetor, _), l_ in zip(linhas, lam, strict=True):
        if apoio not in reacoes:  # de um apoio distribuído rígido
            continue
        forca = -l_ * vetor
        no = m.no_de_estrutura[next(a.no for a in portico.apoios if a.id == apoio)]
        reacoes[apoio][0] += forca[2 * no]
        reacoes[apoio][1] += forca[2 * no + 1]
        reacoes[apoio][2] += forca[n_desl:].sum()
    for a in portico.apoios:
        if a.tipo == "mola":
            no = m.no_de_estrutura[a.no]
            rot = _rotacoes_do_no(m, no)
            reacoes[a.id][0] -= a.kx_N_mm * u[2 * no]
            reacoes[a.id][1] -= a.ky_N_mm * u[2 * no + 1]
            reacoes[a.id][2] -= sum(a.kr_Nmm_rad / len(rot) * u[n_desl + r] for r in rot)
    lista_reacoes = [
        p.ReacaoDoApoio(
            apoio=a.id, no=a.no, rx=reacoes[a.id][0], ry=reacoes[a.id][1], mz=reacoes[a.id][2]
        )
        for a in portico.apoios
    ]

    pecas: list[p.ResultadoDaPeca] = []
    secoes = {pc.id: pc.secao for pc in portico.pecas}
    for pc in portico.pecas:
        segs = [s for s in m.segmentos if s.peca == pc.id]
        pontos: list[p.PontoDoDiagrama] = []
        fim_local: dict[int, np.ndarray] = {}
        das_bases = np.zeros(3)  # a reação das bases (globais) e o momento da perpendicular em relação ao início
        for seg in segs:
            t = seg.transformacao()
            g = _graus_globais(seg, n_desl)
            ue = u[g]
            fl = seg.rigidez_local() @ (t @ ue) - seg.engastamento_local()
            # acumula força nodal (global) que o nó faz sobre a peça
            fg = t.T @ fl
            for no, parte in ((seg.a, fg[:3]), (seg.b, fg[3:])):
                fim_local[no] = fim_local.get(no, np.zeros(3)) + parte
            ul = t @ ue
            bx, by, bm = seg.reacao_da_base(ul, 1.0)
            das_bases += [bx * seg.c - by * seg.sn, bx * seg.sn + by * seg.c, by * seg.s1 - bm]
            for frac in (0.0, 0.5, 1.0):
                x = frac * seg.l
                dpx, dpy = seg.pxj - seg.pxi, seg.pyj - seg.pyi
                int_px = seg.pxi * x + dpx * x * x / (2 * seg.l)
                int_py = seg.pyi * x + dpy * x * x / (2 * seg.l)
                mom_py = seg.pyi * x * x / 2 + dpy * x**3 / (6 * seg.l)
                r_x, r_y, r_m = seg.reacao_da_base(ul, frac)
                normal = -fl[0] - int_px - r_x
                cortante = fl[1] + int_py + r_y
                momento = -fl[2] + fl[1] * x + mom_py + r_m
                # flecha: Hermite nas pontas (+ parcela da carga do segmento é pequena com 20 divisões)
                ua, vt = seg.deslocamentos(ul, frac)
                ux, uy = ua * seg.c - vt * seg.sn, ua * seg.sn + vt * seg.c
                secao = secoes[pc.id]
                sigma = None
                if secao and secao.modulo_resistente_mm3:
                    sigma = (
                        abs(normal) / secao.area_mm2 + abs(momento) / secao.modulo_resistente_mm3
                    )
                pontos.append(
                    p.PontoDoDiagrama(
                        s=seg.s0 + x,
                        N=normal,
                        V=cortante,
                        M=momento,
                        flecha=vt,
                        ux=ux,
                        uy=uy,
                        sigma_max_MPa=sigma,
                    )
                )
        # forças das ligações sobre a peça, nos nós de estrutura que tocam a peça
        cargas_no_no: dict[int, np.ndarray] = {}
        for carga in portico.cargas:
            if carga.caso != caso or isinstance(carga, p.Distribuida | p.Torque) or carga.peca != pc.id:
                continue
            no = _no_na_peca(m, pc.id, carga.s)
            v = cargas_no_no.setdefault(no, np.zeros(3))
            v += _componentes(carga, m)
        # o que os apoios rígidos fazem na peça, em pontos: não é força da ligação
        da_base: dict[int, np.ndarray] = {}
        for ad in portico.apoios_distribuidos:
            if ad.peca == pc.id:
                for _, no, vet in rigidos.get(ad.id, []):
                    da_base[no] = da_base.get(no, np.zeros(3)) + vet
        ligacoes: list[p.ForcaNaPeca] = []
        s_de = {no: sv for sv, no in m.estacoes[pc.id]}
        for no, total in fim_local.items():
            if no not in nomes:
                continue
            liq = total - cargas_no_no.get(no, np.zeros(3)) - da_base.get(no, np.zeros(3))
            ligacoes.append(
                p.ForcaNaPeca(
                    no=nomes[no], s=s_de[no], fx=float(liq[0]), fy=float(liq[1]), mz=float(liq[2])
                )
            )
        # conferência do corpo livre: ligações + cargas próprias (distribuídas por resultante)
        no_i = next(n for n in portico.nos if n.id == pc.no_i)
        x0, y0, c, s = no_i.x, no_i.y, segs[0].c, segs[0].sn
        soma = np.zeros(3)
        for lg in ligacoes:
            px, py = x0 + c * lg.s, y0 + s * lg.s
            soma += [lg.fx, lg.fy, lg.mz + px * lg.fy - py * lg.fx]
        for no, vet in (*cargas_no_no.items(), *da_base.items()):
            sv = s_de[no]
            px, py = x0 + c * sv, y0 + s * sv
            soma += [vet[0], vet[1], vet[2] + px * vet[1] - py * vet[0]]
        for seg in segs:
            l = seg.l
            for frac, peso in ((0.0, 1 / 6), (0.5, 4 / 6), (1.0, 1 / 6)):
                px_ = seg.pxi + (seg.pxj - seg.pxi) * frac
                py_ = seg.pyi + (seg.pyj - seg.pyi) * frac
                gx, gy = (px_ * c - py_ * s) * l * peso, (px_ * s + py_ * c) * l * peso
                sv = seg.s0 + frac * l
                qx, qy = x0 + c * sv, y0 + s * sv
                soma += [gx, gy, qx * gy - qy * gx]
        # a reação dos apoios distribuídos, com o braço a partir do início da peça
        soma += [das_bases[0], das_bases[1], das_bases[2] + x0 * das_bases[1] - y0 * das_bases[0]]
        em_pontos = sum(math.hypot(v[0], v[1]) for v in da_base.values())
        escala = max(1.0, abs(das_bases[0]) + abs(das_bases[1]) + em_pontos, max((abs(lg.fx) + abs(lg.fy) for lg in ligacoes), default=1.0))
        sigmas = [pt.sigma_max_MPa for pt in pontos if pt.sigma_max_MPa is not None]
        pecas.append(
            p.ResultadoDaPeca(
                peca=pc.id,
                comprimento=comprimentos[pc.id],
                pontos=pontos,
                forcas_nas_ligacoes=sorted(ligacoes, key=lambda x: x.s),
                residuo_forca=float(math.hypot(soma[0], soma[1]) / escala),
                residuo_momento=float(abs(soma[2]) / (escala * max(comprimentos[pc.id], 1.0))),
                N_max=_maior(pontos, "N"),
                V_max=_maior(pontos, "V"),
                M_max=_maior(pontos, "M"),
                flecha_max=_maior(pontos, "flecha"),
                sigma_max_MPa=max(sigmas) if sigmas else None,
                secao_padrao=padrao[pc.id],
            )
        )
    deslocamentos = {nome: [float(u[2 * i]), float(u[2 * i + 1])] for i, nome in nomes.items()}
    return p.ResultadoDoCaso(
        caso=caso,
        reacoes=lista_reacoes,
        pecas=pecas,
        deslocamentos=deslocamentos,
        usos=_usos(portico, lista_reacoes, pecas),
        distribuidas=_reacoes_distribuidas(portico, m, u, rigidos),
    )


def _uso(cap: p.Resistencia, forca: float, momento: float) -> float:
    razoes = [forca / cap.forca_N] if cap.forca_N else []
    if cap.momento_Nmm:
        razoes.append(momento / cap.momento_Nmm)
    return max(razoes, default=0.0)


def _usos(
    portico: p.Portico, reacoes: list[p.ReacaoDoApoio], pecas: list[p.ResultadoDaPeca]
) -> list[p.UsoDaCapacidade]:
    """Esforço contra capacidade: no apoio, a reação; na ligação, o maior esforço que ela passa a uma
    das peças que chegam ao nó (numa ligação de duas peças sem carga no nó, as duas são iguais)."""
    usos: list[p.UsoDaCapacidade] = []
    por_apoio = {r.apoio: r for r in reacoes}
    for a in portico.apoios:
        if not a.capacidade or a.id not in por_apoio:
            continue
        r = por_apoio[a.id]
        forca, momento = math.hypot(r.rx, r.ry), abs(r.mz)
        usos.append(
            p.UsoDaCapacidade(
                alvo=a.id, tipo="apoio", no=a.no, forca_N=forca, momento_Nmm=momento,
                capacidade_forca_N=a.capacidade.forca_N,
                capacidade_momento_Nmm=a.capacidade.momento_Nmm,
                uso=_uso(a.capacidade, forca, momento),
            )
        )
    for n in portico.nos:
        if not n.capacidade:
            continue
        nas_pecas = [lg for r in pecas for lg in r.forcas_nas_ligacoes if lg.no == n.id]
        if not nas_pecas:
            continue
        forca = max(math.hypot(lg.fx, lg.fy) for lg in nas_pecas)
        momento = max(abs(lg.mz) for lg in nas_pecas)
        usos.append(
            p.UsoDaCapacidade(
                alvo=n.id, tipo="ligacao", no=n.id, forca_N=forca, momento_Nmm=momento,
                capacidade_forca_N=n.capacidade.forca_N,
                capacidade_momento_Nmm=n.capacidade.momento_Nmm,
                uso=_uso(n.capacidade, forca, momento),
            )
        )
    return usos


def _maior(pontos: list[p.PontoDoDiagrama], atributo: str) -> float:
    """O valor de maior módulo, com sinal."""
    return max((getattr(pt, atributo) for pt in pontos), key=abs, default=0.0)
