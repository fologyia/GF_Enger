"""Deslocamentos em serviço da estrutura inteira, pelo pórtico espacial do esqueleto e com as cargas do plano.

* **Lateral**: quanto cada andar anda em relação ao pé do pilar e em relação ao andar de baixo, com o maior valor entre
  os pilares e entre as combinações de serviço.
* **Flecha das vigas**: perpendicular à viga, no plano vertical, medida da corda entre os apoios. Corpos seguidos,
  alinhados e ligados rígidos valem como uma viga só. **Apoio** é o pilar que passa embaixo da viga, a diagonal que a
  empurra para cima e a viga em que ela descarrega (com as cargas verticais); a que descarrega nela não é apoio. No
  balanço mede-se quanto a ponta anda em relação ao apoio, com o giro dele, e o vão do limite é o dobro do balanço
  (NBR 8800, Anexo C).
* A força nocional fica de fora: só vale nos estados-limites últimos.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from app.calculo import barras3d as b3
from app.calculo.estabilidade import andares as an
from app.calculo.estabilidade import esqueleto as eq
from app.calculo.estabilidade import nocionais
from core import criterio_anglo as ca
from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import plano_de_cargas as pc

DIVISOES = 4
#: Onde se lê a curva dentro de cada trecho entre dois nós (fração dele).
LEITURAS = (0.25, 0.5, 0.75)
ALINHADAS = math.cos(math.radians(3.0))
#: Força para cima menor que esta fração da carga da viga é resto de conta, não apoio.
FRACAO_DO_APOIO = 0.02
VAO_MINIMO_MM = 300.0
#: O pilar segura a viga se desce pelo menos isto abaixo dela; o que nasce nela descarrega nela.
PILAR_ABAIXO_MM = 200.0


@dataclass(frozen=True)
class Lateral:
    """Um andar: quanto o nível de cima anda (mm) e quanto anda em relação ao de baixo."""

    andar: int
    cota_mm: float
    altura_mm: float
    total_mm: float
    combinacao: str
    limite_mm: float
    relativo_mm: float
    combinacao_relativo: str
    limite_relativo_mm: float

    @property
    def razao(self) -> float:
        return max(self.total_mm / self.limite_mm, self.relativo_mm / self.limite_relativo_mm)


@dataclass(frozen=True)
class Flecha:
    barras: tuple[str, ...]
    perfil: str
    #: Onde o vão começa e acaba, a partir da ponta da viga (mm).
    de_mm: float
    ate_mm: float
    balanco: bool
    flecha_mm: float
    onde_mm: float
    combinacao: str
    limite_mm: float

    @property
    def vao_mm(self) -> float:
        """O do limite: o vão ou o dobro do balanço."""
        return (self.ate_mm - self.de_mm) * (2 if self.balanco else 1)

    @property
    def razao(self) -> float:
        return self.flecha_mm / self.limite_mm


@dataclass(frozen=True)
class Servico:
    laterais: tuple[Lateral, ...]
    flechas: tuple[Flecha, ...]
    estrutura: eq.Estrutura
    #: Combinação → deslocamento dos nós (n × 6), das que governam.
    formas: Mapping[str, np.ndarray]
    combinacoes: tuple[pc.LinhaDeCombinacao, ...]
    #: Quanto o maior momento de cada viga muda do pórtico para o SolidWorks (mediana), por caso.
    conferencia: Mapping[str, float]
    avisos: tuple[str, ...]


@dataclass(frozen=True)
class _Viga:
    """Corpos seguidos e alinhados, da ponta de menor para a de maior ``s``."""

    pecas: tuple[eq.Peca, ...]
    pontos: tuple[tuple[float, int, an.Vetor], ...]  # (mm na viga, nó, ponto no eixo)
    trechos: tuple[tuple[int, float, float], ...]  # (barra do pórtico, mm na viga da ponta a dela, sentido)


def _vigas(e: eq.Estrutura) -> list[_Viga]:
    """As peças do tipo Viga, com as seguidas e alinhadas numa só."""
    vigas = {p.nome: p for p in e.pecas if p.tipo == ld.TIPO_VIGA}
    soltas: dict[str, list[bool]] = {n: [False, False] for n in vigas}
    barras: dict[str, list[tuple[int, float]]] = {n: [] for n in vigas}  # (barra, mm na peça da ponta a dela)
    for i, b in enumerate(e.modelo.barras):
        if b.nome in vigas:
            assert b.ponta_a is not None
            barras[b.nome].append((i, math.dist(vigas[b.nome].a, b.ponta_a)))
            pontas = (e.estacoes[b.nome][0][1], e.estacoes[b.nome][-1][1])
            soltas[b.nome][0] |= b.solta_a and b.a == pontas[0]
            soltas[b.nome][1] |= b.solta_b and b.b == pontas[1]
    no_no: dict[int, list[tuple[str, int]]] = {}
    for nome in vigas:
        for lado, (_, no) in enumerate((e.estacoes[nome][0], e.estacoes[nome][-1])):
            no_no.setdefault(no, []).append((nome, lado))
    direcao = {n: (np.asarray(p.b) - np.asarray(p.a)) / p.comprimento for n, p in vigas.items()}

    def seguinte(nome: str, lado: int) -> tuple[str, int] | None:
        """A viga que continua esta pela ponta ``lado`` e a ponta dela que chega ali."""
        if soltas[nome][lado]:
            return None
        no = e.estacoes[nome][0 if lado == 0 else -1][1]
        for outra, dela in no_no[no]:
            if outra == nome or soltas[outra][dela]:
                continue
            cosseno = float(direcao[nome] @ direcao[outra]) * (1 if lado != dela else -1)
            if cosseno >= ALINHADAS:
                return outra, dela
        return None

    feitas: set[str] = set()
    saida = []
    for nome in vigas:
        if nome in feitas:
            continue
        # Volta até a primeira da fila e segue até a última.
        atual, entra = nome, 0
        vistas = {nome}
        while (antes := seguinte(atual, entra)) is not None and antes[0] not in vistas:
            atual, entra = antes[0], 1 - antes[1]
            vistas.add(atual)
        fila = [(atual, entra)]
        while (depois := seguinte(fila[-1][0], 1 - fila[-1][1])) is not None and depois[0] not in {n for n, _ in fila}:
            fila.append(depois)
        feitas |= {n for n, _ in fila}
        pontos: list[tuple[float, int, an.Vetor]] = []
        trechos: list[tuple[int, float, float]] = []
        s0 = 0.0
        for n, lado in fila:
            p = vigas[n]
            trechos += [(i, s0 + (s if lado == 0 else p.comprimento - s), 1.0 if lado == 0 else -1.0)
                        for i, s in barras[n]]
            estacoes = e.estacoes[n] if lado == 0 else tuple((p.comprimento - s, k) for s, k in reversed(e.estacoes[n]))
            for s, no in estacoes:
                if not pontos or no != pontos[-1][1]:
                    pontos.append((s0 + s, no, p.ponto(s if lado == 0 else p.comprimento - s)))
            s0 += p.comprimento
        saida.append(_Viga(tuple(vigas[n] for n, _ in fila), tuple(pontos), tuple(trechos)))
    return saida


def _apoios(viga: _Viga, forcas: Mapping[str, Mapping[int, float]], chegam: Mapping[int, Sequence[eq.Peca]],
            fixos: set[int]) -> list[int]:
    """Os índices dos pontos em que a estrutura segura a viga; ``forcas``: peça → nó → força do nó nela (N, para
    cima)."""
    dela = {p.nome for p in viga.pecas}
    na_viga = [sum(forcas[nome].get(no, 0.0) for nome in dela) for _, no, _ in viga.pontos]
    corte = FRACAO_DO_APOIO * max(sum(abs(f) for f in na_viga) / 2, 1e-9)

    def segura(i: int) -> bool:
        _, no, ponto = viga.pontos[i]
        if no in fixos or na_viga[i] > corte:
            return True
        for p in chegam[no]:
            if p.tipo == ld.TIPO_PILAR and min(p.a[2], p.b[2]) < ponto[2] - PILAR_ABAIXO_MM:
                return True
            if p.tipo == ld.TIPO_CONTRAVENTAMENTO and -forcas[p.nome].get(no, 0.0) > corte:
                return True
        return False

    quais = [i for i in range(len(viga.pontos)) if segura(i)]
    # Dois apoios colados (a viga sobre a mesa do pilar e a chapa ao lado) são um só.
    juntos: list[int] = []
    for i in quais:
        if juntos and viga.pontos[i][0] - viga.pontos[juntos[-1]][0] < VAO_MINIMO_MM:
            if i == len(viga.pontos) - 1 and len(juntos) > 1:
                juntos[-1] = i
            continue
        juntos.append(i)
    return juntos


def deslocamentos(g: ld.GeometriaDoModelo, plano: pc.PlanoDeCargas, eixo: str,
                  dados: em.EsforcosDoModelo | None = None, *, estado: str = comb.ELS_RARA,
                  limite_lateral: ca.LimiteDeDeslocamento = ca.DESLOCAMENTOS_HORIZONTAIS[3],
                  limite_da_viga: ca.LimiteDeDeslocamento = ca.DESLOCAMENTOS_VERTICAIS[1],
                  base_engastada: bool = True, vigas_articuladas: bool = False) -> Servico:
    if estado not in (comb.ELS_RARA, comb.ELS_FREQUENTE, comb.ELS_QUASE_PERMANENTE):
        raise ValueError("Escolha uma combinação de serviço.")
    plano = nocionais.sem_nocionais(plano)
    if not plano.acoes:
        raise eq.SemEsqueleto("Monte o plano de cargas: é dele que saem as cargas de serviço.")
    estrutura, niveis = an.estrutura_do_modelo(g, eixo, dados, base_engastada=base_engastada,
                                               vigas_articuladas=vigas_articuladas, divisoes=DIVISOES)
    cargas, avisos = an.cargas_do_plano(plano, g, dados, estrutura, niveis[-1])
    if not cargas:
        raise eq.SemEsqueleto("O plano não tem carga nas barras do esqueleto.")
    sistema = b3.Sistema(estrutura.modelo)
    forcas = an.Forcas(estrutura, sistema)
    acoes = list(dict.fromkeys(c.acao for c in cargas))
    direita = np.zeros((sistema.n, len(acoes)))
    nas_pontas = np.zeros((len(acoes), len(estrutura.modelo.barras), 12))
    for c in cargas:
        k = acoes.index(c.acao)
        forcas.por(direita[:, k], c, nas_pontas=nas_pontas[k])
    u = sistema.resolver(direita)
    combinacoes = tuple(pc.combinacoes(plano, [estado]))
    fatores = np.array([[c.fatores.get(a, 0.0) for a in acoes] for c in combinacoes])
    sem_forca = [a.codigo for a in plano.acoes if a.categoria == pc.CATEGORIA_TEMPERATURA]
    if sem_forca:
        avisos.append(f"A variação de temperatura ({', '.join(sem_forca)}) não entra nestes deslocamentos.")
    base = an.pe_da_estrutura(estrutura)
    laterais = _laterais(estrutura, [base, *(n.z for n in niveis)], u, fatores, combinacoes, limite_lateral)
    verticais = _forcas_verticais(estrutura, sistema, u, nas_pontas, cargas, acoes)
    chegam: dict[int, list[eq.Peca]] = {}
    for p in estrutura.pecas:
        for no in {k for _, k in estrutura.estacoes[p.nome]}:
            chegam.setdefault(no, []).append(p)
    fixos = set(estrutura.apoios)
    flechas: list[Flecha] = []
    sem_apoio: list[str] = []
    for v in _vigas(estrutura):
        if apoios := _apoios(v, verticais, chegam, fixos):
            flechas += _flechas(v, apoios, sistema, u, fatores, combinacoes, limite_da_viga)
        else:
            sem_apoio += [p.nome for p in v.pecas]
    if sem_apoio:
        avisos.append(f"Sem carga ou sem apoio que o programa ache: {ld._lista(sem_apoio)}. Ficaram sem flecha.")
    flechas.sort(key=lambda f: -f.razao)
    governam = {c for lat in laterais for c in (lat.combinacao, lat.combinacao_relativo)}
    governam |= {f.combinacao for f in flechas[:1]}
    formas = {c.expressao: (u @ fatores[i]).reshape(-1, 6) for i, c in enumerate(combinacoes) if c.expressao in governam}
    conferencia = _conferir(estrutura, sistema, u, nas_pontas, acoes, g, dados)
    return Servico(tuple(laterais), tuple(flechas), estrutura, formas, combinacoes, conferencia,
                   (*estrutura.avisos, *avisos))


def _laterais(e: eq.Estrutura, cotas: Sequence[float], u: np.ndarray, fatores: np.ndarray,
              combinacoes: Sequence[pc.LinhaDeCombinacao], limite: ca.LimiteDeDeslocamento) -> list[Lateral]:
    prumadas = an.Prumadas(e, cotas)
    saida = []
    for k in range(1, len(cotas)):
        do_pe: list[tuple[float, int, float]] = []  # (mm, combinação, altura)
        do_andar: list[tuple[float, int, float]] = []
        for linha in prumadas.nos:
            cima = linha[k]
            if cima is None:
                continue
            pe = next((item for item in linha if item is not None), cima)
            for referencia, lista in ((pe, do_pe), (linha[k - 1], do_andar)):
                if referencia is None or cima[0] - referencia[0] <= 1.0:
                    continue
                anda = np.hypot(*(fatores @ (u[6 * cima[1] + d] - u[6 * referencia[1] + d]) for d in (0, 1)))
                qual = int(np.argmax(anda))
                lista.append((float(anda[qual]), qual, cima[0] - referencia[0]))
        if not do_pe or not do_andar:
            continue
        total = max(do_pe, key=lambda d: d[0] / limite.limite_mm(d[2]))
        relativo = max(do_andar, key=lambda d: d[0] / d[2])
        saida.append(Lateral(k, cotas[k] - cotas[0], relativo[2], total[0], combinacoes[total[1]].expressao,
                             limite.limite_mm(total[2]), relativo[0], combinacoes[relativo[1]].expressao,
                             ca.LIMITE_ENTRE_PISOS.limite_mm(relativo[2])))
    return saida


def _forcas_verticais(e: eq.Estrutura, sistema: b3.Sistema, u: np.ndarray, nas_pontas: np.ndarray,
                      cargas: Sequence[an.Carga], acoes: Sequence[str]) -> dict[str, dict[int, float]]:
    """Peça → nó → força vertical (N, para cima) que o nó faz nela, com as cargas verticais do plano."""
    horizontais = {a: 0.0 for a in acoes}
    verticais = dict(horizontais)
    for c in cargas:
        horizontais[c.acao] += math.hypot(c.forca[0], c.forca[1])
        verticais[c.acao] -= c.forca[2]
    pesam = np.array([1.0 if verticais[a] > horizontais[a] else 0.0 for a in acoes])
    esforcos = sistema.esforcos(u @ pesam, np.tensordot(pesam, nas_pontas, axes=1))
    saida: dict[str, dict[int, float]] = {p.nome: {} for p in e.pecas}
    for b, el, f in zip(e.modelo.barras, sistema.elementos, esforcos, strict=True):
        da_peca = saida[b.nome]
        for no, forca in ((b.a, f[:3]), (b.b, f[6:9])):
            da_peca[no] = da_peca.get(no, 0.0) + float(el.eixos[:, 2] @ forca)
    return saida


def _curva(viga: _Viga, sistema: b3.Sistema, u: np.ndarray) -> tuple[np.ndarray, np.ndarray, list[int]]:
    """Os pontos da viga (mm), quanto cada um anda na normal dela em cada ação e a posição de cada nó nessa lista."""
    eixo = np.asarray(viga.pontos[-1][2]) - np.asarray(viga.pontos[0][2])
    eixo = eixo / np.linalg.norm(eixo)
    normal = np.array([0.0, 0.0, 1.0]) - eixo[2] * eixo
    normal = normal / np.linalg.norm(normal)
    onde, anda = [], []
    for s, no, ponto in viga.pontos:  # o nó anda e gira; o eixo da viga, preso a ele pelo braço rígido, vai junto
        braco = np.asarray(ponto) - sistema.nos[no]
        onde.append(s)
        anda.append(normal @ (u[6 * no:6 * no + 3] + np.cross(u[6 * no + 3:6 * no + 6].T, braco).T))
    for barra, s, sentido in viga.trechos:
        comp = sistema.elementos[barra].comprimento
        for fracao in LEITURAS:
            onde.append(s + sentido * fracao * comp)
            anda.append(normal @ sistema.dentro(barra, fracao * comp, u))
    ordem = np.argsort(onde, kind="stable")
    posicao = {int(i): k for k, i in enumerate(ordem)}
    return np.array(onde)[ordem], np.array(anda)[ordem], [posicao[i] for i in range(len(viga.pontos))]


def _flechas(viga: _Viga, seguram: Sequence[int], sistema: b3.Sistema, u: np.ndarray, fatores: np.ndarray,
             combinacoes: Sequence[pc.LinhaDeCombinacao], limite: ca.LimiteDeDeslocamento) -> list[Flecha]:
    s, w, posicao = _curva(viga, sistema, u)
    apoios = [posicao[i] for i in seguram]
    por_combinacao = w @ fatores.T  # ponto × combinação
    perfil = max(viga.pecas, key=lambda p: p.comprimento).perfil

    def uma(de: int, ate: int, relativo: np.ndarray, balanco: bool) -> Flecha:
        trecho = np.abs(relativo[min(de, ate):max(de, ate) + 1])
        onde, qual = np.unravel_index(int(np.argmax(trecho)), trecho.shape)
        s0, s1 = float(min(s[de], s[ate])), float(max(s[de], s[ate]))
        return Flecha(tuple(p.nome for p in viga.pecas), perfil, s0, s1, balanco, float(trecho[onde, qual]),
                      float(s[min(de, ate) + onde]), combinacoes[int(qual)].expressao,
                      limite.limite_mm((s1 - s0) * (2 if balanco else 1)))

    saida = []
    for i, j in zip(apoios, apoios[1:], strict=False):
        if s[j] - s[i] < VAO_MINIMO_MM:
            continue
        t = ((s - s[i]) / (s[j] - s[i]))[:, None]
        saida.append(uma(i, j, por_combinacao - (1 - t) * por_combinacao[i] - t * por_combinacao[j], False))
    for apoio, ponta in ((apoios[0], 0), (apoios[-1], len(s) - 1)):
        if abs(s[ponta] - s[apoio]) >= VAO_MINIMO_MM:
            saida.append(uma(apoio, ponta, por_combinacao - por_combinacao[apoio], True))
    return saida


def _conferir(e: eq.Estrutura, sistema: b3.Sistema, u: np.ndarray, nas_pontas: np.ndarray, acoes: Sequence[str],
              g: ld.GeometriaDoModelo, dados: em.EsforcosDoModelo | None) -> dict[str, float]:
    """Em cada caso importado, a diferença mediana entre o maior momento das vigas aqui e no SolidWorks."""
    if dados is None or not dados.casos or ld.esqueleto_de_outro_modelo(g, dados):
        return {}
    corpos = {corpo.nome: barra for barra, corpo in ld.correspondencia(g, dados.nomes_dos_membros, dados).corpos.items()}
    saida = {}
    for k, acao in enumerate(acoes):
        caso = dados.casos.get(acao)
        if caso is None:
            continue
        aqui: dict[str, float] = {}
        for b, f in zip(e.modelo.barras, sistema.esforcos(u[:, k], nas_pontas[k]), strict=True):
            maior = max(math.hypot(f[4], f[5]), math.hypot(f[10], f[11])) / 1e6
            aqui[b.nome] = max(aqui.get(b.nome, 0.0), maior)
        pares = [(aqui[p.nome], max(math.hypot(x.m1, x.m2) for x in pontos)) for p in e.pecas
                 if p.tipo == ld.TIPO_VIGA and (pontos := caso.membros.get(corpos.get(p.nome, ""), ()))]
        corte = 0.1 * max((la for _, la in pares), default=0.0)
        diferencas = [a / la - 1 for a, la in pares if la > corte > 0]
        if diferencas:
            saida[acao] = float(np.median(diferencas))
    return saida
