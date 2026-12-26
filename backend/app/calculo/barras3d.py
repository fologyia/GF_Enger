"""Pórtico espacial de barras por rigidez direta, com 6 graus de liberdade por nó.

Serve ao que o programa calcula sozinho a partir do esqueleto do modelo (:mod:`app.calculo.estabilidade`): a rigidez
lateral de cada andar, os deslocamentos em serviço e a frequência natural. Os esforços das barras continuam vindo do
SolidWorks ou do Robot: isto aqui não os substitui.

* Barra reta de Euler-Bernoulli: axial, torção de Saint-Venant e flexão nos dois planos, sem a deformação do
  cortante (numa barra curta a rigidez sai um pouco maior que a real).
* Eixos da barra: x ao longo dela, y na direção da alma, z perpendicular aos dois. ``i_forte`` é a flexão no plano
  da alma.
* Ponta articulada solta os dois momentos (ou só o do plano da alma) e mantém a torção; a ponta pode ficar fora do nó
  (braço rígido). Apoio articulado é o nó preso com a ponta da barra solta: com o giro do nó livre, a barra rodaria em
  torno do próprio eixo.
* A carga no meio da barra vira a força nas pontas que dá o mesmo deslocamento nos nós (funções de forma da própria
  barra, com a ponta articulada condensada): nos nós, a resposta é a exata.
* A massa é a consistente, condensada do mesmo jeito.

Unidades: mm, N, MPa e kg.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np
from scipy import linalg, sparse
from scipy.sparse import linalg as esparsa

E_ACO = 200_000.0
G_ACO = 77_000.0
DENSIDADE_ACO = 7.85e-6  # kg/mm³
RIGIDEZ_DO_CONTATO = 1e8  # N/mm: muito acima da flexão das barras que se cruzam, sem estragar a conta

ENGASTE = (True,) * 6

Vetor = tuple[float, float, float]


class EstruturaInstavel(ValueError):
    """Alguma parte do modelo se move sem resistência; a mensagem diz qual."""


@dataclass(frozen=True)
class Secao:
    area: float  # mm²
    i_forte: float  # mm⁴, flexão no plano da alma
    i_fraco: float
    j: float


@dataclass(frozen=True)
class Barra:
    nome: str
    a: int  # nós
    b: int
    secao: Secao
    alma: Vetor = (0.0, 0.0, 1.0)
    solta_a: bool = False
    solta_b: bool = False
    #: A ponta solta gira só no plano da alma (a viga que o piso trava em planta).
    solta_so_na_alma: bool = False
    #: Onde a ponta fica, se não for em cima do nó (mm).
    ponta_a: Vetor | None = None
    ponta_b: Vetor | None = None
    massa_por_mm: float = 0.0  # kg/mm: a barra e o que ela carrega
    e: float = E_ACO
    g: float = G_ACO


@dataclass(frozen=True)
class Contato:
    """Duas barras contínuas que se cruzam encostadas: andam juntas no ponto e giram cada uma por si."""

    a: int  # nós
    b: int
    ponto: Vetor


@dataclass(frozen=True)
class Modelo:
    nos: tuple[Vetor, ...]  # mm, com z para cima
    barras: tuple[Barra, ...]
    apoios: Mapping[int, tuple[bool, ...]]
    massas: Mapping[int, float] = field(default_factory=dict)  # kg em cada nó, nas três direções
    contatos: tuple[Contato, ...] = ()


@dataclass(frozen=True)
class Modo:
    frequencia_hz: float
    #: Deslocamento de cada nó (n × 6), com o maior deslocamento igual a 1.
    forma: np.ndarray
    #: Quanto da massa total se move em X, Y e Z neste modo (0 a 1).
    participacao: Vetor


# --------------------------------------------------------------------------------------------- barra


def _eixos(barra: Barra, a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, float]:
    """(3×3 com x, y e z da barra nas linhas, comprimento)."""
    x = b - a
    comprimento = float(np.linalg.norm(x))
    if comprimento <= 0:
        raise EstruturaInstavel(f"A barra {barra.nome} tem comprimento zero.")
    x = x / comprimento
    for candidata in (barra.alma, (0.0, 0.0, 1.0), (1.0, 0.0, 0.0)):
        y = np.asarray(candidata, dtype=float)
        y = y - (y @ x) * x
        if (norma := float(np.linalg.norm(y))) > 1e-3:
            break
    y = y / norma
    return np.vstack((x, y, np.cross(x, y))), comprimento


def _rigidez_local(s: Secao, comp: float, e: float, g: float) -> np.ndarray:
    k = np.zeros((12, 12))
    ea, gj = e * s.area / comp, g * s.j / comp
    k[0, 0] = k[6, 6] = ea
    k[0, 6] = k[6, 0] = -ea
    k[3, 3] = k[9, 9] = gj
    k[3, 9] = k[9, 3] = -gj
    for i, (v1, g1, v2, g2), sinal in ((s.i_forte, (1, 5, 7, 11), 1.0), (s.i_fraco, (2, 4, 8, 10), -1.0)):
        ei = e * i
        c12, c6, c4, c2 = 12 * ei / comp**3, sinal * 6 * ei / comp**2, 4 * ei / comp, 2 * ei / comp
        k[np.ix_((v1, g1, v2, g2), (v1, g1, v2, g2))] = [
            [c12, c6, -c12, c6], [c6, c4, -c6, c2], [-c12, -c6, c12, -c6], [c6, c2, -c6, c4]]
    return k


def _massa_local(s: Secao, comp: float, por_mm: float) -> np.ndarray:
    m = np.zeros((12, 12))
    total = por_mm * comp
    m[0, 0] = m[6, 6] = total / 3
    m[0, 6] = m[6, 0] = total / 6
    # Na torção só gira o aço da barra: o que ela carrega não acompanha a seção.
    giro = DENSIDADE_ACO * (s.i_forte + s.i_fraco) * comp
    m[3, 3] = m[9, 9] = giro / 3
    m[3, 9] = m[9, 3] = giro / 6
    q = total / 420
    for (v1, g1, v2, g2), sinal in (((1, 5, 7, 11), 1.0), ((2, 4, 8, 10), -1.0)):
        a, b = sinal * 22 * comp, sinal * 13 * comp
        c, d = 4 * comp**2, -3 * comp**2
        m[np.ix_((v1, g1, v2, g2), (v1, g1, v2, g2))] = [
            [156 * q, a * q, 54 * q, -b * q], [a * q, c * q, b * q, d * q],
            [54 * q, b * q, 156 * q, -a * q], [-b * q, d * q, -a * q, c * q]]
    return m


def _condensar(k: np.ndarray, soltos: Sequence[int]) -> np.ndarray:
    """12×12 que leva os graus dos nós aos da barra: nos soltos, o giro que zera o momento."""
    t = np.eye(12)
    if soltos:
        presos = [i for i in range(12) if i not in soltos]
        t[np.ix_(soltos, soltos)] = 0.0
        t[np.ix_(soltos, presos)] = -np.linalg.solve(k[np.ix_(soltos, soltos)], k[np.ix_(soltos, presos)])
    return t


def _braco(r: np.ndarray) -> np.ndarray:
    """6×6 do nó para um ponto ligado a ele pelo braço rígido ``r``: u + θ × r."""
    m = np.eye(6)
    m[:3, 3:] = [[0.0, r[2], -r[1]], [-r[2], 0.0, r[0]], [r[1], -r[0], 0.0]]
    return m


def _nas_pontas(x: float, comp: float) -> np.ndarray:
    """12×3: a força (3 componentes locais) em ``x`` levada às pontas pelas funções de forma da barra."""
    t = x / comp
    n = np.zeros((12, 3))
    n[0, 0], n[6, 0] = 1 - t, t
    v1, g1 = 1 - 3 * t**2 + 2 * t**3, comp * (t - 2 * t**2 + t**3)
    v2, g2 = 3 * t**2 - 2 * t**3, comp * (t**3 - t**2)
    n[[1, 5, 7, 11], 1] = v1, g1, v2, g2
    n[[2, 4, 8, 10], 2] = v1, -g1, v2, -g2
    return n


#: Pontos e pesos de Gauss (0 a 1) para integrar as funções de forma: exatos até o sétimo grau.
_GAUSS = [((1 + x) / 2, w / 2) for x, w in zip(*np.polynomial.legendre.leggauss(4), strict=True)]


@dataclass(frozen=True)
class _Elemento:
    k_local: np.ndarray  # com os momentos soltos já zerados
    m_local: np.ndarray
    t: np.ndarray  # deslocamentos dos nós (globais) → da barra (locais)
    graus: np.ndarray
    comprimento: float
    solta: np.ndarray  # a condensação das pontas articuladas
    eixos: np.ndarray  # x, y e z da barra nas linhas


# --------------------------------------------------------------------------------------------- sistema


class Sistema:
    """O modelo montado e fatorado: resolve vários carregamentos e acha os modos."""

    def __init__(self, modelo: Modelo):
        self.modelo = modelo
        self.nos = np.asarray(modelo.nos, dtype=float).reshape(-1, 3)
        self.n = 6 * len(self.nos)
        self.elementos = [self._elemento(b) for b in modelo.barras]
        presos = np.zeros(self.n, dtype=bool)
        for no, graus in modelo.apoios.items():
            presos[6 * no:6 * no + 6] = graus
        self.k = self._montar("k_local") + self._contatos() + self._giros_sem_rigidez(presos)
        self.livres = np.flatnonzero(~presos)
        if not self.livres.size:
            raise EstruturaInstavel("Todos os nós estão presos: não há o que calcular.")
        reduzida = self.k[self.livres][:, self.livres]
        diagonal = np.sqrt(np.maximum(reduzida.diagonal(), 1e-300))
        self._escala = 1.0 / diagonal
        escalada = sparse.csc_matrix(sparse.diags(self._escala) @ reduzida @ sparse.diags(self._escala))
        try:
            self._fator = _fatorar(escalada)
            estavel = bool(np.abs(self._fator.U.diagonal()).min() > 1e-10)
        except RuntimeError:  # um pivô exatamente nulo
            estavel = False
        if not estavel:
            raise EstruturaInstavel(self._o_que_anda(escalada))

    def _elemento(self, b: Barra) -> _Elemento:
        no_a, no_b = self.nos[b.a], self.nos[b.b]
        a = no_a if b.ponta_a is None else np.asarray(b.ponta_a, dtype=float)
        c = no_b if b.ponta_b is None else np.asarray(b.ponta_b, dtype=float)
        eixos, comp = _eixos(b, a, c)
        k = _rigidez_local(b.secao, comp, b.e, b.g)
        giros = (5,) if b.solta_so_na_alma else (4, 5)
        soltos = [*(giros if b.solta_a else ()), *((6 + i for i in giros) if b.solta_b else ())]
        solta = _condensar(k, soltos)
        giro = np.kron(np.eye(4), eixos)
        bracos = linalg.block_diag(_braco(a - no_a), _braco(c - no_b))
        massa = _massa_local(b.secao, comp, b.massa_por_mm) if b.massa_por_mm > 0 else np.zeros((12, 12))
        return _Elemento(solta.T @ k @ solta, solta.T @ massa @ solta, giro @ bracos,
                         np.r_[6 * b.a:6 * b.a + 6, 6 * b.b:6 * b.b + 6], comp, solta, eixos)

    def _montar(self, qual: str) -> sparse.csr_matrix:
        linhas, colunas, valores = [], [], []
        for el in self.elementos:
            local = getattr(el, qual)
            if not local.any():
                continue
            linhas.append(np.repeat(el.graus, 12))
            colunas.append(np.tile(el.graus, 12))
            valores.append((el.t.T @ local @ el.t).ravel())
        return self._esparsa(linhas, colunas, valores)

    def _contatos(self) -> sparse.csr_matrix:
        linhas, colunas, valores = [], [], []
        for c in self.modelo.contatos:
            ponto = np.asarray(c.ponto, dtype=float)
            b = np.hstack((_braco(ponto - self.nos[c.a])[:3], -_braco(ponto - self.nos[c.b])[:3]))
            graus = np.r_[6 * c.a:6 * c.a + 6, 6 * c.b:6 * c.b + 6]
            linhas.append(np.repeat(graus, 12))
            colunas.append(np.tile(graus, 12))
            valores.append((RIGIDEZ_DO_CONTATO * b.T @ b).ravel())
        return self._esparsa(linhas, colunas, valores)

    def _esparsa(self, linhas: list[np.ndarray], colunas: list[np.ndarray], valores: list[np.ndarray],
                 ) -> sparse.csr_matrix:
        if not valores:
            return sparse.csr_matrix((self.n, self.n))
        return sparse.csr_matrix((np.concatenate(valores), (np.concatenate(linhas), np.concatenate(colunas))),
                                 shape=(self.n, self.n))

    def _giros_sem_rigidez(self, presos: np.ndarray) -> sparse.csr_matrix:
        """Num nó em que todas as barras chegam articuladas, girar o nó não custa nada: uma mola segura esse giro, que
        não leva esforço a ninguém."""
        blocos = np.zeros((len(self.nos), 6, 6))
        for el in self.elementos:
            global_ = el.t.T @ el.k_local @ el.t
            blocos[el.graus[0] // 6] += global_[:6, :6]
            blocos[el.graus[6] // 6] += global_[6:, 6:]
        linhas, colunas, valores = [], [], []
        for no, bloco in enumerate(blocos):
            livres = np.flatnonzero(~presos[6 * no + 3:6 * no + 6]) + 3
            if not livres.size:
                continue
            autovalores, vetores = np.linalg.eigh(bloco[np.ix_(livres, livres)])
            referencia = max(float(autovalores[-1]), float(np.trace(bloco[:3, :3])) * 1e4, 1.0)
            nulos = vetores[:, autovalores < 1e-9 * referencia]
            if nulos.size:
                graus = 6 * no + livres
                linhas.append(np.repeat(graus, len(graus)))
                colunas.append(np.tile(graus, len(graus)))
                valores.append((nulos @ nulos.T * referencia).ravel())
        return self._esparsa(linhas, colunas, valores)

    def _o_que_anda(self, escalada: sparse.csc_matrix) -> str:
        """As barras que mais se movem no movimento sem resistência, para a mensagem."""
        quase = _fatorar(sparse.csc_matrix(escalada + 1e-9 * sparse.identity(escalada.shape[0])))
        x = np.random.default_rng(1).standard_normal(len(self.livres))
        for _ in range(4):
            x = quase.solve(x)
            x = x / np.abs(x).max()
        graus = np.zeros(self.n)
        graus[self.livres] = x * self._escala
        u = graus.reshape(-1, 6)
        anda = np.linalg.norm(u[:, :3], axis=1)
        if anda.max() < 1e-6 * np.abs(u[:, 3:]).max() * 1000:  # só gira: a translação é resto de conta
            anda = np.linalg.norm(u[:, 3:], axis=1)
        no = int(np.argmax(anda))
        nomes = list(dict.fromkeys(b.nome for b in self.modelo.barras if no in (b.a, b.b)))[:3]
        return ("A estrutura não está presa: uma parte dela se move sem resistência, perto de "
                f"{', '.join(nomes)}. Confira as ligações e os apoios.")

    # ------------------------------------------------------------------ respostas

    def resolver(self, forcas: np.ndarray) -> np.ndarray:
        """Deslocamentos (graus × casos) para as forças nos nós (graus × casos): N, N·mm → mm, rad."""
        f = np.asarray(forcas, dtype=float).reshape(self.n, -1)
        u = np.zeros_like(f)
        escala = self._escala[:, None]
        u[self.livres] = escala * self._fator.solve(escala * f[self.livres])
        return u

    def na_barra(self, qual: int, forca: Sequence[float] | np.ndarray, de: float, ate: float) -> np.ndarray:
        """As 12 forças nas pontas da barra, nos eixos dela, que valem pela ``forca`` (N, global) espalhada de ``de`` a
        ``ate`` (mm da ponta a): some ``t.T @ f`` às forças dos nós (:meth:`somar`) e desconte ``f`` dos esforços."""
        el = self.elementos[qual]
        local = el.eixos @ np.asarray(forca, dtype=float)
        pontos = [((de + ate) / 2, 1.0)] if ate - de < 1.0 else [(de + x * (ate - de), w) for x, w in _GAUSS]
        f = np.zeros(12)
        for onde, peso in pontos:
            f += peso * _nas_pontas(onde, el.comprimento) @ local
        saida: np.ndarray = el.solta.T @ f
        return saida

    def dentro(self, qual: int, x: float, u: np.ndarray) -> np.ndarray:
        """Quanto anda (3 globais × casos) o ponto da barra a ``x`` mm da ponta a. Fica de fora só a flecha que a carga
        do próprio trecho dá entre as pontas dele: com a barra dividida em trechos, é desprezível."""
        el = self.elementos[qual]
        anda: np.ndarray = el.eixos.T @ _nas_pontas(x, el.comprimento).T @ el.solta @ el.t @ u[el.graus]
        return anda

    def somar(self, saida: np.ndarray, qual: int, nas_pontas: np.ndarray) -> None:
        """Soma em ``saida`` (6 por nó) a carga da barra já levada às pontas dela."""
        el = self.elementos[qual]
        saida[el.graus] += el.t.T @ nas_pontas

    def esforcos(self, u: np.ndarray, nas_pontas: np.ndarray | None = None) -> np.ndarray:
        """(barras × 12) forças que os nós fazem nas pontas de cada barra, nos eixos dela, para um caso.

        ``nas_pontas`` (barras × 12) é a soma das cargas aplicadas nas barras (:meth:`na_barra`)."""
        f = np.array([el.k_local @ (el.t @ u[el.graus]) for el in self.elementos])
        return f if nas_pontas is None else f - nas_pontas

    def reacoes(self, u: np.ndarray, forcas: np.ndarray) -> dict[int, np.ndarray]:
        r = self.k @ u - forcas
        return {no: r[6 * no:6 * no + 6] * np.asarray(graus, dtype=float) for no, graus in self.modelo.apoios.items()}

    def massa(self) -> sparse.csr_matrix:
        m = self._montar("m_local")
        if self.modelo.massas:
            diagonal = np.zeros(self.n)
            for no, kg in self.modelo.massas.items():
                diagonal[6 * no:6 * no + 3] += kg
            m = m + sparse.diags(diagonal).tocsr()
        return m

    def modos(self, quantos: int) -> list[Modo]:
        """As primeiras frequências naturais, da menor para a maior."""
        massa = self.massa()
        m = massa[self.livres][:, self.livres].tocsc()
        k = self.k[self.livres][:, self.livres].tocsc()
        total = [float(d @ (massa @ d)) for d in self._rigidos()]
        if total[0] <= 0:
            raise ValueError("Sem massa não há vibração: informe o peso das barras ou uma massa.")
        n = len(self.livres)
        quantos = min(quantos, n)
        if n <= 600 or quantos >= n - 1:
            valores, vetores = _densos(k.toarray(), m.toarray(), quantos)
        else:
            valores, vetores = esparsa.eigsh(k, k=quantos, M=m, sigma=0.0, which="LM", v0=np.ones(n))
            ordem = np.argsort(valores)
            valores, vetores = valores[ordem], vetores[:, ordem]
        saida = []
        for valor, vetor in zip(valores, vetores.T, strict=True):
            if not math.isfinite(valor) or valor <= 0:
                continue
            u = np.zeros(self.n)
            u[self.livres] = vetor
            generalizada = float(u @ (massa @ u))
            participa = [float(d @ (massa @ u)) ** 2 / generalizada / t for d, t in zip(self._rigidos(), total, strict=True)]
            forma = u.reshape(-1, 6)
            andar = np.linalg.norm(forma[:, :3], axis=1)
            maior = int(np.argmax(andar))
            eixo = int(np.argmax(np.abs(forma[maior, :3])))
            norma = float(andar[maior]) * (1.0 if forma[maior, eixo] >= 0 else -1.0)
            saida.append(Modo(math.sqrt(1000.0 * valor) / (2 * math.pi), forma / norma if norma else forma,
                              (participa[0], participa[1], participa[2])))
        return saida

    def _rigidos(self) -> list[np.ndarray]:
        """Os três movimentos de corpo rígido (translação em X, Y e Z)."""
        saida = []
        for eixo in range(3):
            d = np.zeros(self.n)
            d[eixo::6] = 1.0
            saida.append(d)
        return saida


def _fatorar(a: sparse.csc_matrix) -> esparsa.SuperLU:
    return esparsa.splu(a, permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0.0, options={"SymmetricMode": True})


def _densos(k: np.ndarray, m: np.ndarray, quantos: int) -> tuple[np.ndarray, np.ndarray]:
    """K x = λ M x com M que pode ter linhas sem massa: resolve em 1/λ, onde K é a métrica (sempre positiva)."""
    escala = 1.0 / np.sqrt(np.diag(k))
    ke, me = k * escala[:, None] * escala, m * escala[:, None] * escala
    n = len(k)
    inversos, vetores = linalg.eigh((me + me.T) / 2, (ke + ke.T) / 2, subset_by_index=[n - quantos, n - 1])
    inversos, vetores = inversos[::-1], vetores[:, ::-1]
    validos = inversos > 1e-14 * max(float(inversos[0]), 1e-300)
    return 1.0 / inversos[validos], (vetores * escala[:, None])[:, validos]
