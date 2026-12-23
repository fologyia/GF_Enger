"""Verificações de cada peça além da tensão e da flecha: cisalhamento, flambagem e normal com momento.

U = S/R, como a tensão (σ/Sy) e a flecha (δ/adm) que a tela já mostra: 1 é o limite, e as resistências entram
sem coeficiente (os coeficientes vêm das combinações).

* **Cisalhamento**: τ = V·Q/(I·t), ou V/Av quando a seção não traz Q (a mesma regra do núcleo,
  ``section_stress.tensao_cisalhamento``), contra Sy/√3 (von Mises).
* **Flambagem**: Euler para a coluna longa e Johnson para a intermediária (``elementos_barras.carga_critica``,
  a conta da coluna na Análise sobre desenho). No plano, o comprimento efetivo sai da flambagem elástica do
  pórtico inteiro com as normais do caso (K + λ·K_g singular): isso já conta o pórtico que balança e o
  engaste parcial das peças vizinhas, que o K de tabela não vê. Cada peça fica com o primeiro modo em que
  ela trabalha. Fora do plano o desenho não diz o que trava a peça: ela vai travada nas pontas (K = 1) ou,
  com uma ponta solta, em balanço (K = 2).
* **Normal com momento**: N/N_R + M/M_R, com N_R a menor carga crítica dos dois planos, M_R = W·Sy (peça
  travada lateralmente) e M o momento de segunda ordem: o pórtico resolvido de novo com a rigidez geométrica
  das normais do caso, que soma o P-Δ (o conjunto que balança) e o P-δ (a peça que enverga).
"""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass

import numpy as np
from scipy import linalg, sparse
from scipy.sparse.linalg import splu

from app.calculo.conjuntos import portico as fr
from app.schemas import portico as p
from core.beam_sections import MaterialViga, SecaoViga
from core.elementos_barras import carga_critica

#: Modos calculados. A peça que não trabalha em nenhum deles fica com o último (a favor da segurança).
MODOS = 40
#: A peça trabalha no modo quando a parte dela no trabalho da compressão passa disto da que mais trabalha.
PARTE_MINIMA = 0.1
#: Compressão menor que isto de A·Sy não pede flambagem.
COMPRESSAO_MINIMA = 1e-6
#: Cortante ou momento menor que isto da resistência não vira linha (é resto de conta).
DESPREZIVEL = 1e-6
#: O apoio distribuído chega à ponta da peça quando para a menos disto dela (mm).
TOL_DA_PONTA = 0.5


def divisoes_da_flambagem(pecas: int) -> int:
    """Trechos por peça no modelo da flambagem: com quatro, a carga crítica de uma barra fica a menos de
    0,1 % da exata; com dois, a 0,8 %. Os pórticos grandes vão com menos, para a conta não pesar."""
    return 4 if pecas <= 30 else 3 if pecas <= 60 else 2


@dataclass(frozen=True)
class SecaoVerificada:
    """O que as verificações pedem da seção e do material (mm, MPa)."""

    area: float
    inercia: float
    w: float | None
    e: float
    sy: float | None
    #: Do outro eixo (fora do plano); 0 = não se sabe.
    inercia_fora: float = 0.0
    #: Momento estático na linha neutra e a espessura que a corta (V·Q/(I·t)); sem eles, a área Av (V/Av).
    q: float = 0.0
    t: float = 0.0
    av: float = 0.0

    @property
    def tau_por_v(self) -> float:
        """τ máx. por newton de cortante."""
        if self.q > 0 and self.t > 0:
            return self.q / (self.inercia * self.t)
        return 1.0 / self.av if self.av > 0 else 0.0


def do_nucleo(secao: SecaoViga, material: MaterialViga) -> SecaoVerificada:
    c = max(secao.c_superior_mm, secao.c_inferior_mm)
    return SecaoVerificada(
        area=secao.area_mm2, inercia=secao.inercia_mm4, w=secao.inercia_mm4 / c if c > 0 else None,
        e=material.modulo_elasticidade_MPa, sy=material.escoamento_MPa or None,
        inercia_fora=secao.inercia_transversal_mm4, q=secao.momento_estatico_mm3,
        t=secao.espessura_cisalhamento_mm, av=secao.area_cisalhamento_mm2,
    )


def simples(secao: p.SecaoDaPeca, e: float, sy: float | None) -> SecaoVerificada:
    """Seção dada só por A, I e W (sem a forma): sem cisalhamento e sem o outro eixo."""
    return SecaoVerificada(area=secao.area_mm2, inercia=secao.inercia_mm4, w=secao.modulo_resistente_mm3, e=e, sy=sy)


# ----------------------------------------------------------------------------- pontas


def _em_t(portico: p.Portico, no: str, alem: str) -> bool:
    """O nó cai no meio de outra peça (ligação em T)."""
    nos = {n.id: n for n in portico.nos}
    n = nos.get(no)
    if n is None:
        return False
    for pc in portico.pecas:
        if pc.id == alem or no in (pc.no_i, pc.no_j):
            continue
        a, b = nos.get(pc.no_i), nos.get(pc.no_j)
        if a is None or b is None:
            continue
        comp = math.hypot(b.x - a.x, b.y - a.y)
        if comp < 1e-9:
            continue
        t = ((n.x - a.x) * (b.x - a.x) + (n.y - a.y) * (b.y - a.y)) / comp**2
        d = abs((n.x - a.x) * (b.y - a.y) - (n.y - a.y) * (b.x - a.x)) / comp
        if 1e-6 < t < 1 - 1e-6 and d < 0.5:
            return True
    return False


def pontas_soltas(portico: p.Portico, peca: p.Peca) -> tuple[bool, bool]:
    """As pontas que não chegam a nada (sem apoio, sem outra peça): o balanço. A mesma regra da tela.
    A ponta em cima de um apoio distribuído não está solta."""
    presos = {a.no for a in portico.apoios}
    bases = [ad for ad in portico.apoios_distribuidos if ad.peca == peca.id and ad.k_N_mm2 > 0]
    if bases:
        comp = fr._distancia(portico, peca)
        for ad in bases:
            a, b = fr._trecho(ad, comp)
            presos |= ({peca.no_i} if a <= TOL_DA_PONTA else set()) | ({peca.no_j} if b >= comp - TOL_DA_PONTA else set())
    usos = Counter(n for pc in portico.pecas for n in (pc.no_i, pc.no_j))

    def solta(no: str) -> bool:
        return no not in presos and usos[no] <= 1 and not _em_t(portico, no, peca.id)

    return solta(peca.no_i), solta(peca.no_j)


def k_fora_do_plano(portico: p.Portico, peca: p.Peca) -> float:
    i, j = pontas_soltas(portico, peca)
    return 2.0 if i != j else 1.0


# ----------------------------------------------------------------------------- os trechos em lote


class _Trechos:
    """Os trechos de um modelo em arrays: transformação, rigidez local, comprimento e graus globais."""

    def __init__(self, m: fr._Modelo) -> None:
        segs = m.segmentos
        n_desl = 2 * m.n_nos
        self.pecas = np.array([s.peca for s in segs], dtype=object)
        self.s0 = np.array([s.s0 for s in segs])
        self.s1 = np.array([s.s1 for s in segs])
        self.l = self.s1 - self.s0
        self.t = np.array([s.transformacao() for s in segs]).reshape(-1, 6, 6)
        self.k = np.array([s.rigidez_local() for s in segs]).reshape(-1, 6, 6)
        self.graus = np.array([fr._graus_globais(s, n_desl) for s in segs], dtype=int).reshape(-1, 6)
        grupos: dict[str, list[int]] = {}
        for i, s in enumerate(segs):
            grupos.setdefault(s.peca, []).append(i)
        self.por_peca = {k: np.array(v, dtype=int) for k, v in grupos.items()}

    def normais(self, caso: p.ResultadoDoCaso) -> np.ndarray:
        """A normal média de cada trecho (positiva na tração), pela integral da normal dos pontos da peça."""
        saida = np.zeros(len(self.l))
        for r in caso.pecas:
            idx = self.por_peca.get(r.peca)
            if idx is None or len(r.pontos) < 2:
                continue
            s = np.array([pt.s for pt in r.pontos])
            n = np.array([pt.N for pt in r.pontos])
            integral = np.concatenate([[0.0], np.cumsum((n[1:] + n[:-1]) / 2 * np.diff(s))])
            de, ate = np.interp(self.s0[idx], s, integral), np.interp(self.s1[idx], s, integral)
            com_comprimento = self.l[idx] > 1e-9
            saida[idx] = np.where(com_comprimento, (ate - de) / np.where(com_comprimento, self.l[idx], 1.0),
                                  np.interp(self.s0[idx], s, n))
        return saida

    def geometricas(self, normais: np.ndarray) -> np.ndarray:
        """A rigidez geométrica consistente de cada trecho (local, 6×6)."""
        l = self.l
        f = normais / (30.0 * l)
        kg = np.zeros((len(l), 6, 6))
        bloco = np.array([[36.0, 3.0, -36.0, 3.0], [3.0, 4.0, -3.0, -1.0], [-36.0, -3.0, 36.0, -3.0], [3.0, -1.0, -3.0, 4.0]])
        potencias = np.array([[0, 1, 0, 1], [1, 2, 1, 2], [0, 1, 0, 1], [1, 2, 1, 2]])
        idx = (1, 2, 4, 5)
        for a, ia in enumerate(idx):
            for b, ib in enumerate(idx):
                kg[:, ia, ib] = f * bloco[a, b] * l ** potencias[a, b]
        return kg

    def globais(self, locais: np.ndarray) -> np.ndarray:
        saida: np.ndarray = np.einsum("nji,njk,nkl->nil", self.t, locais, self.t)
        return saida

    def montar(self, globais: np.ndarray, total: int, quais: np.ndarray | None = None) -> sparse.csr_matrix:
        graus, valores = (self.graus, globais) if quais is None else (self.graus[quais], globais[quais])
        linhas = np.repeat(graus, 6, axis=1).ravel()
        colunas = np.tile(graus, (1, 6)).ravel()
        return sparse.coo_matrix((valores.ravel(), (linhas, colunas)), shape=(total, total)).tocsr()


def _base_livre(linhas: list[tuple[str, np.ndarray, str]], n: int) -> sparse.csr_matrix:
    """Z com C·Z = 0: os deslocamentos que os apoios deixam. Cada apoio só toca os graus de um nó, então
    a base se monta grupo a grupo (o rolete inclinado deixa a direção do trilho)."""
    tocam = [(np.flatnonzero(np.abs(v) > 0), v) for _, v, _ in linhas]
    pai = list(range(n))

    def raiz(i: int) -> int:
        while pai[i] != i:
            pai[i] = pai[pai[i]]
            i = pai[i]
        return i

    for idx, _ in tocam:
        for g in idx[1:]:
            pai[raiz(int(g))] = raiz(int(idx[0]))
    grupos: dict[int, set[int]] = {}
    restricoes: dict[int, list[np.ndarray]] = {}
    for idx, v in tocam:
        if not len(idx):
            continue
        chave = raiz(int(idx[0]))
        grupos.setdefault(chave, set()).update(int(g) for g in idx)
        restricoes.setdefault(chave, []).append(v)
    presos = {g for grupo in grupos.values() for g in grupo}
    lin = [g for g in range(n) if g not in presos]
    col = list(range(len(lin)))
    val = [1.0] * len(lin)
    coluna = len(lin)
    for chave, grupo in grupos.items():
        graus = sorted(grupo)
        livre = linalg.null_space(np.array([v[graus] for v in restricoes[chave]]))
        for k in range(livre.shape[1]):
            for a, g in enumerate(graus):
                if abs(livre[a, k]) > 1e-14:
                    lin.append(g)
                    col.append(coluna)
                    val.append(float(livre[a, k]))
            coluna += 1
    return sparse.csr_matrix((val, (lin, col)), shape=(n, coluna))


# ----------------------------------------------------------------------------- flambagem do conjunto


class Flambagem:
    """O pórtico enxuto (poucos trechos por peça) para a flambagem elástica no plano, caso a caso."""

    def __init__(self, portico: p.Portico) -> None:
        m, _, _ = fr._montar(portico, divisoes=divisoes_da_flambagem(len(portico.pecas)), pontos_de_carga=False)
        k, linhas = fr._sistema(portico, m)
        self.n = k.shape[0]
        self.z = _base_livre(linhas, self.n) if linhas else sparse.identity(self.n, format="csr")
        kr = (self.z.T @ k.tocsr() @ self.z).toarray()
        diagonal = np.abs(np.diag(kr))
        self.d = 1.0 / np.sqrt(np.where(diagonal > 0, diagonal, 1.0))
        self.kr = kr * self.d[:, None] * self.d[None, :]
        self.trechos = _Trechos(m)

    def fatores(self, caso: p.ResultadoDoCaso) -> dict[str, float]:
        """O λ de cada peça comprimida: quantas vezes as normais do caso cabem até o primeiro modo de
        flambagem em que ela trabalha."""
        tr = self.trechos
        normais = tr.normais(caso)
        comprimidas = {str(x) for x in tr.pecas[normais < 0]}
        if not comprimidas:
            return {}
        globais = tr.globais(tr.geometricas(normais))
        kg = tr.montar(globais, self.n)
        gr = -(self.z.T @ kg @ self.z).toarray() * self.d[:, None] * self.d[None, :]
        gr = 0.5 * (gr + gr.T)
        total = gr.shape[0]
        if total == 0:
            return {}
        quantos = min(MODOS, total)
        try:
            # (−K_g)·φ = μ·K·φ, com μ = 1/λ: os maiores μ são os primeiros modos de flambagem.
            mu, phi = linalg.eigh(gr, self.kr, subset_by_index=[total - quantos, total - 1])
        except (linalg.LinAlgError, ValueError):
            return {}
        limiar = 1e-12 * max(1.0, float(np.abs(mu).max()))
        fatores: dict[str, float] = {}
        ultimo: float | None = None
        for j in range(len(mu) - 1, -1, -1):
            if mu[j] <= limiar:
                break
            lam = 1.0 / float(mu[j])
            ultimo = lam
            u = self.z @ (self.d * phi[:, j])
            ue = u[tr.graus]
            # trabalho da compressão de cada trecho no modo: −uᵀ·K_g·u (positivo onde comprime)
            por_trecho = -np.einsum("ni,nij,nj->n", ue, globais, ue)
            trabalho = {peca: float(por_trecho[idx].sum()) for peca, idx in tr.por_peca.items()}
            maior = max(trabalho.values(), default=0.0)
            if maior <= 0:
                continue
            for peca, w in trabalho.items():
                if peca in comprimidas and peca not in fatores and w >= PARTE_MINIMA * maior:
                    fatores[peca] = lam
            if comprimidas <= fatores.keys():
                break
        if ultimo is not None:
            for peca in comprimidas - fatores.keys():
                fatores[peca] = ultimo
        return fatores


# ----------------------------------------------------------------------------- segunda ordem


class SegundaOrdem:
    """O pórtico de cálculo com a rigidez geométrica das normais de cada caso: os momentos com o P-Δ e o
    P-δ, para a verificação de normal com momento."""

    def __init__(self, portico: p.Portico) -> None:
        m, comprimentos, _ = fr._montar(portico)
        k, self.linhas = fr._sistema(portico, m)
        self.k = k.tocsr()
        self.n = self.k.shape[0]
        self.c = sparse.csr_matrix(np.array([v for _, v, _ in self.linhas]).reshape(len(self.linhas), self.n))
        self.trechos = _Trechos(m)
        self.cargas: dict[str, tuple[np.ndarray, np.ndarray]] = {}
        for caso in portico.casos or ["C1"]:
            f = fr._carregar(portico, m, caso, comprimentos)
            nos_trechos = np.array([(s.pxi, s.pxj, s.pyi, s.pyj) for s in m.segmentos]).reshape(-1, 4)
            self.cargas[caso] = (f, nos_trechos)

    def _engastamento(self, w: np.ndarray) -> np.ndarray:
        """As forças nodais equivalentes (locais) das cargas dos trechos, em lote."""
        l = self.trechos.l
        pxi, pxj, wi, wj = w[:, 0], w[:, 1], w[:, 2], w[:, 3]
        return np.stack([
            l * (2 * pxi + pxj) / 6, l * (7 * wi + 3 * wj) / 20, l * l * (3 * wi + 2 * wj) / 60,
            l * (pxi + 2 * pxj) / 6, l * (3 * wi + 7 * wj) / 20, -l * l * (2 * wi + 3 * wj) / 60,
        ], axis=1)

    def momentos(self, caso: p.ResultadoDoCaso, fatores: Mapping[str, float]) -> dict[str, tuple[float, float]] | None:
        """O maior |M| de cada peça em segunda ordem e onde (s), ou None se o sistema não resolve."""
        usados = [(f, self.cargas[c]) for c, f in fatores.items() if c in self.cargas and f]
        if not usados:
            return None
        forcas = sum(f * carga[0] for f, carga in usados)
        nos_trechos = sum(f * carga[1] for f, carga in usados)
        tr = self.trechos
        kg_local = tr.geometricas(tr.normais(caso))
        a = (self.k + tr.montar(tr.globais(kg_local), self.n)).tocsr()
        linhas = len(self.linhas)
        aumentada = sparse.bmat([[a, self.c.T], [self.c, None]], format="csc") if linhas else a.tocsc()
        d = np.ones(aumentada.shape[0])
        diagonal = np.abs(a.diagonal())
        d[: self.n] = 1.0 / np.sqrt(np.where(diagonal > 0, diagonal, 1.0))
        if linhas:
            d[self.n:] = 1.0 / np.maximum(abs(self.c @ sparse.diags(d[: self.n])).max(axis=1).toarray().ravel(), 1e-300)
        escala = sparse.diags(d)
        try:
            fator = splu((escala @ aumentada @ escala).tocsc())
        except RuntimeError:
            return None
        lado = np.concatenate([np.asarray(forcas, dtype=float), np.zeros(linhas)])
        u = (fator.solve(lado * d) * d)[: self.n]
        if not np.all(np.isfinite(u)):
            return None
        ul = np.einsum("nij,nj->ni", tr.t, u[tr.graus])
        fl = np.einsum("nij,nj->ni", tr.k + kg_local, ul) - self._engastamento(np.asarray(nos_trechos, dtype=float))
        inicio, fim = np.abs(fl[:, 2]), np.abs(fl[:, 5])  # o momento nas duas pontas de cada trecho
        saida: dict[str, tuple[float, float]] = {}
        for peca, idx in tr.por_peca.items():
            j = int(np.argmax(np.maximum(inicio[idx], fim[idx])))
            k = idx[j]
            saida[peca] = (float(inicio[k]), float(tr.s0[k])) if inicio[k] >= fim[k] else (float(fim[k]), float(tr.s1[k]))
        return saida


# ----------------------------------------------------------------------------- verificações da peça


def compressao(r: p.ResultadoDaPeca) -> tuple[float, float]:
    """A maior compressão da peça (positiva, N) e onde."""
    ponto = min(r.pontos, key=lambda x: x.N)
    return max(0.0, -ponto.N), ponto.s


def comprimento_no_plano(sec: SecaoVerificada, fator: float | None, n: float, comprimento: float, k_fora: float) -> float:
    """KL no plano: o da flambagem do conjunto (N_e = λ·N) ou, sem modo, o K das pontas."""
    if fator and n > 0:
        return math.pi * math.sqrt(sec.e * sec.inercia / (fator * n))
    return k_fora * comprimento


def verificar(
    r: p.ResultadoDaPeca, sec: SecaoVerificada, k_fora: float, fator: float | None = None,
    segunda_ordem: tuple[float, float] | None = None, kl_plano: float | None = None,
) -> list[p.VerificacaoDaPeca]:
    """Cisalhamento, flambagem e normal com momento de uma peça num caso.

    ``segunda_ordem``: o maior |M| em segunda ordem e onde; sem ele, não há normal com momento (o conjunto
    já passou da flambagem). ``kl_plano`` fixa o comprimento efetivo no plano (a estimativa da sugestão);
    sem ele, sai do ``fator`` do conjunto."""
    if not sec.sy or not r.pontos:
        return []
    sy = sec.sy
    saida: list[p.VerificacaoDaPeca] = []
    if sec.tau_por_v > 0:
        ponto = max(r.pontos, key=lambda x: abs(x.V))
        tau, tau_r = abs(ponto.V) * sec.tau_por_v, sy / math.sqrt(3.0)
        if tau > DESPREZIVEL * tau_r:
            saida.append(p.VerificacaoDaPeca(tipo="cisalhamento", u=tau / tau_r, s=ponto.s, solicitante=tau, resistente=tau_r))
    n, s_n = compressao(r)
    if n <= COMPRESSAO_MINIMA * sec.area * sy:
        return saida
    if kl_plano is None:
        kl_plano = comprimento_no_plano(sec, fator, n, r.comprimento, k_fora)
    no_plano = carga_critica(sec.area, math.sqrt(sec.inercia / sec.area), kl_plano, sy, sec.e)
    kl_fora = k_fora * r.comprimento
    fora = (
        carga_critica(sec.area, math.sqrt(sec.inercia_fora / sec.area), kl_fora, sy, sec.e)
        if sec.inercia_fora > 0 else None
    )
    governa_fora = fora is not None and fora < no_plano
    resistente = fora if governa_fora and fora is not None else no_plano
    saida.append(p.VerificacaoDaPeca(
        tipo="flambagem", u=n / resistente, s=s_n, solicitante=n, resistente=resistente,
        plano="fora_do_plano" if governa_fora else "no_plano",
        comprimento_efetivo_mm=kl_fora if governa_fora else kl_plano, fator_do_conjunto=fator,
    ))
    if sec.w and segunda_ordem is not None and segunda_ordem[0] > DESPREZIVEL * sec.w * sy:
        momento, s_m = segunda_ordem
        primeira = max(abs(x.M) for x in r.pontos)
        normal = n / resistente
        parcela = momento / (sec.w * sy)
        saida.append(p.VerificacaoDaPeca(
            tipo="normal_e_momento", u=normal + parcela, s=s_m, solicitante=momento, resistente=sec.w * sy,
            parcela_normal=normal, parcela_momento=parcela,
            amplificacao=momento / primeira if primeira > 0 else None,
        ))
    return saida


def aplicar(
    portico: p.Portico, resultado: p.ResultadoDoPortico, secoes: dict[str, SecaoVerificada],
    fatores_das_combinacoes: Iterable[Mapping[str, float]],
) -> None:
    """Põe as verificações em cada peça de cada caso e de cada combinação (no próprio resultado).
    ``fatores_das_combinacoes``: o fator de cada caso em cada combinação, na ordem de ``resultado.combinacoes``."""
    alvos = {pid: s for pid, s in secoes.items() if s.sy}
    if not alvos:
        return
    pecas = {pc.id: pc for pc in portico.pecas}
    k_fora = {pid: k_fora_do_plano(portico, pecas[pid]) for pid in alvos if pid in pecas}
    pares: list[tuple[p.ResultadoDoCaso, Mapping[str, float]]] = [(c, {c.caso: 1.0}) for c in resultado.casos]
    pares += list(zip(resultado.combinacoes, fatores_das_combinacoes, strict=False))
    flambagem: Flambagem | None = None
    segunda: SegundaOrdem | None = None
    for caso, fatores in pares:
        comprimidas = [
            r.peca for r in caso.pecas
            if r.peca in k_fora and not r.secao_padrao and r.pontos
            and compressao(r)[0] > COMPRESSAO_MINIMA * alvos[r.peca].area * (alvos[r.peca].sy or 0.0)
        ]
        lambdas: dict[str, float] = {}
        momentos: dict[str, tuple[float, float]] | None = None
        if comprimidas:
            try:
                flambagem = flambagem or Flambagem(portico)
                lambdas = flambagem.fatores(caso)
                if lambdas and min(lambdas.values()) > 1.0:
                    segunda = segunda or SegundaOrdem(portico)
                    momentos = segunda.momentos(caso, fatores)
            except (ValueError, np.linalg.LinAlgError):
                pass
        for r in caso.pecas:
            sec = alvos.get(r.peca)
            if sec is None or r.secao_padrao or r.peca not in k_fora:
                continue
            r.verificacoes = verificar(
                r, sec, k_fora[r.peca], lambdas.get(r.peca), momentos.get(r.peca) if momentos else None,
            )
