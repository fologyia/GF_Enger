"""Fora do plano: o que trava cada peça e a flambagem lateral com torção (FLT).

O desenho é plano e não diz o que segura as peças fora dele. A regra é a mesma para a flambagem por compressão e
para a FLT: a peça é segura nas pontas em que há um apoio ou outra peça chegando de outra direção. Um nó em que só
continua a mesma reta não segura nada, então a coluna desenhada em dois pedaços flamba no comprimento inteiro. A
pessoa pode dizer que a peça é travada a cada tantos milímetros ou no comprimento todo (``travada_a_cada_mm``).

* **Momento crítico elástico** do trecho destravado, com as pontas sem torcer (NBR 8800:2008, Anexo G; a forma geral,
  com a assimetria da seção, é a de Timoshenko e Galambos):
  M_cr = C_b·P·[β/2 + √((β/2)² + C_w/I_y + G·J/P)], com P = π²·E·I_y/L_b².
* **Momento resistente**: M_pl até L_p; reta de M_pl a M_r entre L_p e L_r; M_cr acima de L_r. M_r = 0,7·S_y·W, pela
  tensão residual, e S_y·W na barra maciça. L_p = 1,76·r_y·√(E/S_y) e, no retângulo e no caixão,
  0,13·r_y·E·√(J·A)/M_pl. A página trabalha no regime elástico, então o momento resistente não passa de S_y·W.
* **C_b** = 12,5·M_máx/(2,5·M_máx + 3·M_A + 4·M_B + 3·M_C) ≤ 3,0 (5.4.2.3), nas seções com dois eixos de simetria;
  1,0 no balanço, no U e nas seções com um eixo só.

Não há FLT na seção fletida em torno do eixo de menor inércia nem na circular. As cargas entram no centro de
cisalhamento: carga pendurada acima dele, numa mesa solta, pede um L_b maior.
"""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np

from app.calculo.conjuntos import portico as fr
from app.schemas import portico as p

#: O apoio distribuído chega à ponta da peça quando para a menos disto dela (mm).
TOL_DA_PONTA = 0.5
#: Desvio de direção (seno do ângulo) até o qual duas peças são a mesma reta.
TOL_DA_RETA = 1e-3
CB_MAXIMO = 3.0
DOIS_EIXOS = ("I", "retangular", "caixao")


# ----------------------------------------------------------------------------- o que trava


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


def _nos_na_base(portico: p.Portico, peca: p.Peca) -> set[str]:
    """As pontas da peça em cima de um apoio distribuído."""
    bases = [ad for ad in portico.apoios_distribuidos if ad.peca == peca.id and (ad.rigido or ad.k_N_mm2 > 0)]
    if not bases:
        return set()
    comp = fr._distancia(portico, peca)
    saida: set[str] = set()
    for ad in bases:
        a, b = fr._trecho(ad, comp)
        saida |= ({peca.no_i} if a <= TOL_DA_PONTA else set()) | ({peca.no_j} if b >= comp - TOL_DA_PONTA else set())
    return saida


def pontas_soltas(portico: p.Portico, peca: p.Peca) -> tuple[bool, bool]:
    """As pontas que não chegam a nada (sem apoio, sem outra peça): o balanço. A mesma regra da tela.
    A ponta em cima de um apoio distribuído não está solta."""
    presos = {a.no for a in portico.apoios} | _nos_na_base(portico, peca)
    usos = Counter(n for pc in portico.pecas for n in (pc.no_i, pc.no_j))

    def solta(no: str) -> bool:
        return no not in presos and usos[no] <= 1 and not _em_t(portico, no, peca.id)

    return solta(peca.no_i), solta(peca.no_j)


@dataclass(frozen=True)
class Linha:
    """As peças em linha reta que, fora do plano, são uma barra só: entre uma e outra nada segura."""

    #: (peça, invertida, onde começa), na ordem da reta.
    pecas: tuple[tuple[str, bool, float], ...]
    comprimento: float
    solta_no_comeco: bool
    solta_no_fim: bool

    @property
    def k(self) -> float:
        return 2.0 if self.solta_no_comeco != self.solta_no_fim else 1.0


def linhas(portico: p.Portico) -> dict[str, Linha]:
    """A linha de cada peça."""
    nos = {n.id: n for n in portico.nos}
    pecas = {pc.id: pc for pc in portico.pecas if pc.no_i in nos and pc.no_j in nos and fr._distancia(portico, pc) > 1e-9}
    usos: dict[str, list[p.Peca]] = {}
    for pc in pecas.values():
        for no in (pc.no_i, pc.no_j):
            usos.setdefault(no, []).append(pc)
    presos = {a.no for a in portico.apoios}
    for pc in pecas.values():
        presos |= _nos_na_base(portico, pc)

    def direcao(pc: p.Peca, no: str) -> tuple[float, float]:
        """A direção da peça saindo do nó."""
        a, b_ = (nos[pc.no_i], nos[pc.no_j]) if pc.no_i == no else (nos[pc.no_j], nos[pc.no_i])
        comp = math.hypot(b_.x - a.x, b_.y - a.y)
        return (b_.x - a.x) / comp, (b_.y - a.y) / comp

    def continua(pc: p.Peca, no: str) -> p.Peca | None:
        if no in presos or len(usos[no]) != 2:
            return None
        outra = next((x for x in usos[no] if x.id != pc.id), None)
        if outra is None or pc.travada_a_cada_mm is not None or outra.travada_a_cada_mm is not None:
            return None
        (ax, ay), (bx, by) = direcao(pc, no), direcao(outra, no)
        reta = ax * bx + ay * by < 0 and abs(ax * by - ay * bx) <= TOL_DA_RETA
        return outra if reta and not _em_t(portico, no, pc.id) else None

    saida: dict[str, Linha] = {}
    for pc in pecas.values():
        if pc.id in saida:
            continue
        # anda até o começo da reta e volta juntando as peças
        atual, no, vistas = pc, pc.no_i, {pc.id}
        while (antes := continua(atual, no)) is not None and antes.id not in vistas:
            vistas.add(antes.id)
            atual, no = antes, antes.no_j if antes.no_i == no else antes.no_i
        comeco = no
        ordem: list[tuple[str, bool, float]] = []
        x = 0.0
        while True:
            invertida = atual.no_j == no
            ordem.append((atual.id, invertida, x))
            x += fr._distancia(portico, atual)
            no = atual.no_i if invertida else atual.no_j
            seguinte = continua(atual, no)
            if seguinte is None or any(seguinte.id == k for k, _, _ in ordem):
                break
            atual = seguinte
        primeira, ultima = pecas[ordem[0][0]], pecas[ordem[-1][0]]
        soltas_i, soltas_f = pontas_soltas(portico, primeira), pontas_soltas(portico, ultima)
        linha = Linha(
            tuple(ordem), x, soltas_i[0] if primeira.no_i == comeco else soltas_i[1],
            soltas_f[1] if ultima.no_j == no else soltas_f[0],
        )
        for id_, _, _ in ordem:
            saida[id_] = linha
    return saida


# ----------------------------------------------------------------------------- os trechos destravados


@dataclass(frozen=True)
class Trecho:
    """Um trecho da peça sem nada que segure a mesa comprimida, num caso de carga."""

    lb: float
    #: Pelo diagrama do trecho; a seção decide se pode usá-lo.
    cb: float
    #: O maior |M| do trecho e onde ele cai na peça.
    m: float
    s: float
    #: A face de cima da seção é a comprimida; ``None`` quando o desenho não diz (peça vertical).
    em_cima: bool | None


@dataclass(frozen=True)
class ForaDoPlano:
    """O que a peça tem fora do plano: o K das pontas, o comprimento de flambagem e os trechos."""

    k: float
    #: Comprimento de flambagem por compressão (K·L); 0 = travada no comprimento todo.
    kl: float
    linha: Linha


def fora_do_plano(portico: p.Portico, peca: p.Peca, todas: Mapping[str, Linha] | None = None) -> ForaDoPlano:
    linha = (todas or linhas(portico))[peca.id]
    soltas = pontas_soltas(portico, peca)
    k = 2.0 if soltas[0] != soltas[1] else 1.0
    passo = peca.travada_a_cada_mm
    if passo is None:
        return ForaDoPlano(k, linha.k * linha.comprimento, linha)
    if passo <= 0:
        return ForaDoPlano(k, 0.0, linha)
    kl = 0.0
    for a, b_, livre in _divisoes(linha.comprimento, passo, soltas):
        kl = max(kl, (2.0 if livre else 1.0) * (b_ - a))
    return ForaDoPlano(k, kl, linha)


def _divisoes(comprimento: float, passo: float, soltas: tuple[bool, bool]) -> list[tuple[float, float, bool]]:
    """Os trechos entre travamentos, a partir do início; ``True`` no que tem uma ponta solta."""
    cortes = [0.0]
    while cortes[-1] + passo < comprimento - TOL_DA_PONTA:
        cortes.append(cortes[-1] + passo)
    # o travamento que cai na ponta solta a segura
    segura_o_fim = abs(cortes[-1] + passo - comprimento) <= TOL_DA_PONTA
    cortes.append(comprimento)
    ultimo = len(cortes) - 2
    return [
        (a, b_, (soltas[0] and k == 0) or (soltas[1] and k == ultimo and not segura_o_fim))
        for k, (a, b_) in enumerate(zip(cortes, cortes[1:], strict=False))
    ]


def _diagrama(portico: p.Portico, linha: Linha, resultados: Mapping[str, p.ResultadoDaPeca]) -> tuple[np.ndarray, np.ndarray, bool] | None:
    """x ao longo da linha e M, positivo onde comprime a face de cima da seção; falso se a peça é vertical."""
    nos = {n.id: n for n in portico.nos}
    pecas = {pc.id: pc for pc in portico.pecas}
    xs: list[float] = []
    ms: list[float] = []
    deitada = True
    for id_, invertida, inicio in linha.pecas:
        r = resultados.get(id_)
        if r is None or not r.pontos:
            return None
        pc = pecas[id_]
        dx = (nos[pc.no_j].x - nos[pc.no_i].x) / r.comprimento
        deitada = deitada and abs(dx) > 1e-3
        sinal = 1.0 if dx >= 0 else -1.0
        pontos = reversed(r.pontos) if invertida else r.pontos
        for q in pontos:
            xs.append(inicio + (r.comprimento - q.s if invertida else q.s))
            ms.append(sinal * q.M)
    return np.array(xs), np.array(ms), deitada


def _trecho(xs: np.ndarray, ms: np.ndarray, a: float, b_: float, livre: bool, deitada: bool, na_peca: tuple[float, float, bool]) -> Trecho:
    dentro = (xs >= a - 1e-6) & (xs <= b_ + 1e-6)
    x, m = xs[dentro], ms[dentro]
    if not len(x):
        return Trecho(b_ - a, 1.0, 0.0, 0.0, None)
    maior = int(np.argmax(np.abs(m)))
    pico = float(abs(m[maior]))
    ma, mb, mc = (abs(float(v)) for v in np.interp([a + q * (b_ - a) for q in (0.25, 0.5, 0.75)], x, m))
    soma = 2.5 * pico + 3 * ma + 4 * mb + 3 * mc
    cb = 1.0 if livre or soma <= 0 else min(CB_MAXIMO, 12.5 * pico / soma)
    inicio, comprimento, invertida = na_peca
    s = min(max(float(x[maior]) - inicio, 0.0), comprimento)
    return Trecho(b_ - a, cb, pico, comprimento - s if invertida else s, bool(m[maior] > 0) if deitada else None)


def trechos(portico: p.Portico, peca: p.Peca, fora: ForaDoPlano, resultados: Mapping[str, p.ResultadoDaPeca]) -> list[Trecho]:
    """Os trechos destravados da peça com o momento do caso. Vazio se ela é travada no comprimento todo."""
    if fora.kl <= 0:
        return []
    lido = _diagrama(portico, fora.linha, resultados)
    if lido is None:
        return []
    xs, ms, deitada = lido
    id_, invertida, inicio = next(x for x in fora.linha.pecas if x[0] == peca.id)
    na_peca = (inicio, resultados[id_].comprimento, invertida)
    if peca.travada_a_cada_mm:
        # travada por distância, a peça é a linha inteira: x é o próprio s
        partes = _divisoes(fora.linha.comprimento, peca.travada_a_cada_mm, pontas_soltas(portico, peca))
        return [_trecho(xs, ms, a, b_, livre, deitada, na_peca) for a, b_, livre in partes]
    livre = fora.linha.solta_no_comeco or fora.linha.solta_no_fim
    return [_trecho(xs, ms, 0.0, fora.linha.comprimento, livre, deitada, na_peca)]


# ----------------------------------------------------------------------------- o momento resistente


@dataclass(frozen=True)
class Propriedades:
    """O que a FLT pede da seção e do material (mm, MPa)."""

    area: float
    inercia_fora: float
    w: float
    e: float
    g: float
    sy: float
    j: float
    cw: float
    #: Módulo plástico; sem ele, o patamar é o do escoamento da fibra de fora.
    z: float
    assimetria: float
    tipo: str


@dataclass(frozen=True)
class Resistencia:
    """O momento resistente de um trecho, com o caminho da conta."""

    m_r: float
    m_cr: float
    cb: float
    lp: float
    lr: float
    m_pl: float
    #: O momento em que o trecho deixa de ser elástico, com a tensão residual.
    m_elastico: float
    beta: float
    regime: str

    @property
    def reduz(self) -> bool:
        return self.regime != "plastico"


def _beta(q: Propriedades, em_cima: bool | None) -> float:
    """A assimetria com o sinal da face comprimida: positiva quando a mesa maior é a comprimida."""
    if not q.assimetria:
        return 0.0
    if em_cima is None:
        return -abs(q.assimetria)  # sem saber a face, a pior
    return -q.assimetria if em_cima else q.assimetria


def momento_critico(q: Propriedades, lb: float, cb: float = 1.0, beta: float = 0.0) -> float:
    ny = math.pi**2 * q.e * q.inercia_fora / lb**2
    return cb * ny * (beta / 2 + math.sqrt(beta**2 / 4 + q.cw / q.inercia_fora + q.g * q.j / ny))


def _lr(q: Propriedades, m_r: float, beta: float) -> float:
    """O comprimento em que M_cr = M_r com C_b = 1."""
    gj = beta * m_r + q.g * q.j
    x = (gj + math.sqrt(gj**2 + 4 * m_r**2 * q.cw / q.inercia_fora)) / (2 * m_r**2)
    return math.pi * math.sqrt(max(q.e * q.inercia_fora * x, 0.0))


def resistir(q: Propriedades, trecho: Trecho) -> Resistencia:
    """O momento resistente do trecho, sem coeficiente e sem passar de S_y·W."""
    elastico = q.sy * q.w
    m_pl = max(q.sy * q.z, elastico) if q.z > 0 else elastico
    m_pl = min(m_pl, 1.5 * elastico)
    m_r = elastico if q.tipo == "retangular" else 0.7 * elastico
    beta = _beta(q, trecho.em_cima)
    cb = trecho.cb if q.tipo in DOIS_EIXOS else 1.0
    r_y = math.sqrt(q.inercia_fora / q.area)
    if q.tipo in ("retangular", "caixao"):
        lp = 0.13 * r_y * q.e * math.sqrt(q.j * q.area) / m_pl
    else:
        lp = 1.76 * r_y * math.sqrt(q.e / q.sy)
    lr = _lr(q, m_r, beta)
    m_cr = momento_critico(q, trecho.lb, cb, beta)
    if lp >= lr:  # muito assimétrica, com a mesa menor comprimida: sem a reta do meio
        m, regime = min(m_pl, m_cr), "elastico"
    elif trecho.lb <= lp:
        m, regime = m_pl, "plastico"
    elif trecho.lb <= lr:
        m, regime = cb * (m_pl - (m_pl - m_r) * (trecho.lb - lp) / (lr - lp)), "inelastico"
    else:
        m, regime = m_cr, "elastico"
    if m >= elastico * (1 - 1e-9):
        m, regime = elastico, "plastico"  # acima do escoamento da fibra de fora a FLT não reduz nada
    return Resistencia(m, m_cr, cb, lp, lr, m_pl, m_r, beta, regime)
