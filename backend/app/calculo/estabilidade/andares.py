"""Segunda ordem global por andar e direção (NBR 8800:2008, 4.9.4 e D.2.3; na edição de 2025, 4.10.4).

    B₂ = 1 / [1 − (1/R_s)·(Δh/h)·(ΣN_Sd/ΣH_Sd)]

A rigidez lateral de cada andar sai do pórtico espacial do esqueleto (:mod:`.esqueleto`): em cada carga vertical do
plano atua, na horizontal, 0,3 % dela (a força nocional, 4.9.7.1.1), e mede-se quanto o andar anda. ``ΣH·h/Δh`` é a
carga vertical que o andar aguenta antes de perder a estabilidade sozinho; o B₂ compara com ela a carga de cálculo.

* **Andar**: entre dois níveis com vigas. Um patamar de escada (menos de um terço das vigas do nível maior) não é
  andar: a carga dele vai aos níveis vizinhos pela alavanca.
* **Δh/h**: o maior entre os pilares do andar (D.2.3, a favor da segurança), cada um com a altura dele.
* **R_s**: 0,85 se nenhuma diagonal trava a direção; 1,0 com contraventamento. Mão francesa não conta: a diagonal tem de
  vencer pelo menos 40 % da altura do andar.
* **Deslocabilidade**: pequena até 1,10; média até 1,40, com o B₂ refeito com 80 % da rigidez (4.9.7.1.2); acima,
  grande: o B₂ não serve e a análise tem de ser rigorosa (4.9.7.2).
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from app.calculo import barras3d as b3
from app.calculo.estabilidade import esqueleto as eq
from core import cena_do_modelo as cm
from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import plano_de_cargas as pc
from core import vento_por_barras as vpb
from core import vento_por_nivel as vpn

Vetor = tuple[float, float, float]

GRAVIDADE = 9.80665
FATOR_NOCIONAL = 0.003
RIGIDEZ_REDUZIDA = 0.8
RS_PORTICO, RS_TRAVADO = 0.85, 1.0
LIMITE_PEQUENA, LIMITE_MEDIA = 1.10, 1.40
PEQUENA, MEDIA, GRANDE = "pequena", "média", "grande"
#: Nível com menos vigas que isto do maior é patamar, não andar.
PATAMAR = 1 / 3
FOLGA_DO_NIVEL_MM = 350.0
DIAGONAL_DO_ANDAR = 0.40
DIRECOES = ("X", "Y")


@dataclass(frozen=True)
class Carga:
    """Uma carga do plano no lugar dela, em N, na planta (z para cima)."""

    acao: str
    forca: Vetor
    ponto: Vetor  # onde a resultante atua
    peca: str = ""  # vazio: fora das barras (chapa ou bloco), no nó mais perto
    trecho: tuple[float, float] = (0.0, 0.0)  # mm na peça


@dataclass(frozen=True)
class Nivel:
    z: float  # mm
    vigas_mm: float


@dataclass(frozen=True)
class AndarNaDirecao:
    andar: int  # 1 = o de baixo
    direcao: str
    altura_mm: float  # do pilar que mais se inclina
    cota_mm: float  # do nível de cima, a partir do pé
    n_sd_kN: float
    combinacao: str
    h_kN: float
    delta_mm: float
    rs: float
    #: ΣN que leva o andar à instabilidade, já com R_s.
    n_critico_kN: float
    b2: float  # com a rigidez inteira: o que classifica
    b2_de_calculo: float  # com 80 % da rigidez na média deslocabilidade
    classe: str


@dataclass(frozen=True)
class SegundaOrdem:
    andares: tuple[AndarNaDirecao, ...]
    estrutura: eq.Estrutura
    #: Carga vertical característica de cada ação em cada nível (kN, para baixo), de baixo para cima.
    por_nivel: Mapping[str, tuple[float, ...]]
    niveis: tuple[Nivel, ...]
    base_mm: float
    avisos: tuple[str, ...] = ()

    @property
    def b2(self) -> float:
        return max((a.b2_de_calculo for a in self.andares), default=1.0)

    @property
    def classe(self) -> str:
        ordem = (PEQUENA, MEDIA, GRANDE)
        return max((a.classe for a in self.andares), key=ordem.index, default=PEQUENA)


# --------------------------------------------------------------------------------------------- níveis


def niveis_principais(g: ld.GeometriaDoModelo, eixo: str) -> tuple[Nivel, ...]:
    """Os níveis que são andar, de baixo para cima."""
    barras = [vpb.BarraAoVento(c.nome, vpb.para_a_planta(c.inicio, eixo), vpb.para_a_planta(c.fim, eixo), 0.1, 0.1)
              for c in g.corpos if c.forma != ld.FORMA_CHAPA and c.comprimento_m > 0]
    terreno = vpb.terreno_dos_pilares(barras)
    if terreno is None:
        return ()
    todos = vpn.niveis_da_estrutura(barras, terreno)
    maior = max((n.comprimento_de_vigas_m for n in todos), default=0.0)
    return tuple(Nivel(1000 * n.z_m, 1000 * n.comprimento_de_vigas_m) for n in todos
                 if n.comprimento_de_vigas_m >= PATAMAR * maior)


def estrutura_do_modelo(g: ld.GeometriaDoModelo, eixo: str, dados: em.EsforcosDoModelo | None = None, *,
                        base_engastada: bool = True, vigas_articuladas: bool = False, divisoes: int = 1,
                        ) -> tuple[eq.Estrutura, tuple[Nivel, ...]]:
    niveis = niveis_principais(g, eixo)
    lista, pesos, avisos = eq.pecas(g, eixo, dados, vigas_articuladas)
    estrutura = eq.montar(lista, base_engastada=base_engastada, cotas=[n.z for n in niveis], divisoes=divisoes,
                          pesos=pesos, avisos=avisos)
    if not niveis:
        topo = max(p.b[2] if p.b[2] > p.a[2] else p.a[2] for p in estrutura.pecas)
        niveis = (Nivel(topo, 0.0),)
    return estrutura, niveis


def pe_da_estrutura(estrutura: eq.Estrutura) -> float:
    return min(estrutura.modelo.nos[k][2] for k in estrutura.apoios)


# --------------------------------------------------------------------------------------------- cargas


def cargas_do_plano(plano: pc.PlanoDeCargas, g: ld.GeometriaDoModelo, dados: em.EsforcosDoModelo | None,
                    estrutura: eq.Estrutura, topo: Nivel) -> tuple[list[Carga], list[str]]:
    """Cada carga do plano na barra dela. A vertical que o plano não diz onde fica vai para as vigas do nível mais
    alto; a que não tem nem lugar nem total fica de fora, com aviso."""
    pecas = {p.nome: p for p in estrutura.pecas}
    corpos = cm._corpos(g)
    nomes = cm.Nomes.do_projeto(g, dados)
    cargas: list[Carga] = []
    sem_lugar: dict[str, float] = {}
    sem_total: list[str] = []
    if plano.acao("PP") is not None:
        peso = GRAVIDADE * plano.fator_peso_proprio
        cargas += [Carga("PP", (0.0, 0.0, -p.massa * peso), p.ponto(p.comprimento / 2), p.nome, (0.0, p.comprimento))
                   for p in estrutura.pecas]
        cargas += [Carga("PP", (0.0, 0.0, -kg * peso), onde) for _, kg, onde in estrutura.pesos]
    for acao in plano.acoes:
        for linha in acao.cargas:
            por_unidade = cm._vetor_da_carga(linha)
            if por_unidade is None or linha.unidade not in ("kN", "kN/m", "kN/m²"):
                continue
            nome = nomes.corpo_do_elemento(linha.elemento, corpos)
            peca = pecas.get(nome)
            if peca is None or linha.unidade == "kN/m²":
                total = linha.resultante
                if total is None:
                    sem_total.append(f"{acao.codigo} ({linha.elemento})")
                elif por_unidade[2]:
                    sem_lugar[acao.codigo] = sem_lugar.get(acao.codigo, 0.0) + total
                continue
            if linha.unidade == "kN/m":
                de = 1000 * max(linha.inicio_m, 0.0)
                parte = 1000 * linha.comprimento_m
                if not 0 < parte < peca.comprimento - 1:
                    de, parte = 0.0, peca.comprimento
                de = min(de, peca.comprimento - parte)
                fator = parte * linha.quantidade  # kN/m = N/mm
                trecho = (de, de + parte)
            else:
                fator = 1000.0 * linha.quantidade
                trecho = (peca.comprimento / 2, peca.comprimento / 2)
            forca = (por_unidade[0] * fator, por_unidade[1] * fator, por_unidade[2] * fator)
            cargas.append(Carga(acao.codigo, forca, peca.ponto(sum(trecho) / 2), peca.nome, trecho))
    avisos = []
    if sem_lugar:
        no_topo = [p for p in estrutura.pecas if p.tipo != ld.TIPO_PILAR
                   and max(abs(p.a[2] - topo.z), abs(p.b[2] - topo.z)) <= FOLGA_DO_NIVEL_MM] or [
                       max(estrutura.pecas, key=lambda p: max(p.a[2], p.b[2]))]
        comprimento = sum(p.comprimento for p in no_topo)
        cargas += [Carga(codigo, (0.0, 0.0, -1000 * v * p.comprimento / comprimento), p.ponto(p.comprimento / 2),
                         p.nome, (0.0, p.comprimento)) for codigo, v in sem_lugar.items() for p in no_topo]
        lista = ", ".join(f"{c} {v:.1f} kN".replace(".", ",") for c, v in sem_lugar.items())
        avisos.append(f"O plano não diz em que barra atuam: {lista}. Foram postas no nível mais alto, a favor da "
                      "segurança.")
    if sem_total:
        avisos.append(f"Carga por área ainda não distribuída nas vigas: {ld._lista(sem_total)}. Não entrou na conta: "
                      "use Cargas do esqueleto para levá-la às vigas.")
    return cargas, avisos


class Forcas:
    """Leva as cargas às barras do pórtico."""

    def __init__(self, estrutura: eq.Estrutura, sistema: b3.Sistema):
        self.sistema = sistema
        self.nos = np.asarray(estrutura.modelo.nos, dtype=float)
        self.trechos: dict[str, list[tuple[float, float, int]]] = {}
        pecas = {p.nome: p for p in estrutura.pecas}
        for i, barra in enumerate(estrutura.modelo.barras):
            assert barra.ponta_a is not None and barra.ponta_b is not None
            a = pecas[barra.nome].a
            self.trechos.setdefault(barra.nome, []).append((math.dist(a, barra.ponta_a), math.dist(a, barra.ponta_b), i))

    def por(self, saida: np.ndarray, carga: Carga, forca: Vetor | None = None,
            nas_pontas: np.ndarray | None = None) -> None:
        """Soma em ``saida`` (6 graus por nó) a carga, ou ``forca`` no lugar dela; em ``nas_pontas`` (barras × 12), a
        mesma carga nos eixos de cada barra, para os esforços."""
        f = np.asarray(carga.forca if forca is None else forca, dtype=float)
        if carga.peca not in self.trechos:
            no = int(np.argmin(np.linalg.norm(self.nos - np.asarray(carga.ponto), axis=1)))
            saida[6 * no:6 * no + 3] += f
            return
        trechos = self.trechos[carga.peca]
        s0, s1 = carga.trecho
        partes: list[tuple[int, float, float, float]] = []  # barra, de, até e a fração da carga
        if s1 - s0 >= 1.0:
            for t0, t1, qual in trechos:
                de, ate = max(s0, t0), min(s1, t1)
                if ate > de:
                    partes.append((qual, de - t0, ate - t0, (ate - de) / (s1 - s0)))
        # A concentrada; e o que cai no trecho rígido entre dois nós que são um só, na barra mais perto.
        resto = 1.0 - sum(p[3] for p in partes)
        if resto > 1e-6:
            meio = (s0 + s1) / 2
            t0, t1, qual = min(trechos, key=lambda t: max(t[0] - meio, meio - t[1], 0.0))
            onde = min(max(meio, t0), t1) - t0
            partes.append((qual, onde, onde, resto))
        for qual, de, ate, fracao in partes:
            local = self.sistema.na_barra(qual, f * fracao, de, ate)
            self.sistema.somar(saida, qual, local)
            if nas_pontas is not None:
                nas_pontas[qual] += local


def por_nivel(cargas: Sequence[Carga], niveis: Sequence[Nivel], base: float) -> dict[str, np.ndarray]:
    """A carga vertical (kN, para baixo) que cada ação põe em cada nível, pela alavanca; o que fica entre o pé e o
    primeiro nível vai em parte direto à fundação."""
    cotas = [base, *(n.z for n in niveis)]
    saida: dict[str, np.ndarray] = {}
    for c in cargas:
        if not c.forca[2]:
            continue
        linha = saida.setdefault(c.acao, np.zeros(len(niveis)))
        n = -c.forca[2] / 1000
        z = min(max(c.ponto[2], base), cotas[-1])
        k = min(int(np.searchsorted(cotas, z, side="left")), len(niveis))
        if k == 0:
            continue
        t = (z - cotas[k - 1]) / (cotas[k] - cotas[k - 1])
        linha[k - 1] += n * t
        if k > 1:
            linha[k - 2] += n * (1 - t)
    return saida


# --------------------------------------------------------------------------------------------- deslocamento


class Prumadas:
    """Os pilares de baixo a cima: o nó de cada um em cada nível (no primeiro, o apoio dele, esteja onde estiver)."""

    def __init__(self, estrutura: eq.Estrutura, cotas: Sequence[float]):
        em_pe = [p for p in estrutura.pecas
                 if abs(p.b[2] - p.a[2]) >= math.cos(math.radians(15.0)) * p.comprimento]
        pai: dict[int, int] = {}

        def raiz(k: int) -> int:
            while pai.setdefault(k, k) != k:
                k = pai[k]
            return k

        pontos: dict[int, float] = {}
        for p in em_pe:
            nos = estrutura.estacoes[p.nome]
            for s, no in nos:
                pontos[no] = p.ponto(s)[2]
                pai[raiz(no)] = raiz(nos[0][1])
        grupos: dict[int, list[tuple[float, int]]] = {}
        for no, z in pontos.items():
            grupos.setdefault(raiz(no), []).append((z, no))
        apoios = set(estrutura.apoios)
        self.nos: list[list[tuple[float, int] | None]] = []  # prumada → nível → (z, nó)
        for grupo in grupos.values():
            linha: list[tuple[float, int] | None] = []
            for cota in cotas:
                perto = min(grupo, key=lambda item: abs(item[0] - cota))
                linha.append(perto if abs(perto[0] - cota) <= FOLGA_DO_NIVEL_MM else None)
            no_chao = [item for item in grupo if item[1] in apoios]
            if no_chao:
                pe = min(no_chao)
                # O pilar que nasce mais alto (num bloco) começa no primeiro nível acima do pé dele.
                antes = max(k for k, cota in enumerate(cotas) if k == 0 or cota <= pe[0] + FOLGA_DO_NIVEL_MM)
                linha[:antes + 1] = [None] * antes + [pe]
            if sum(item is not None for item in linha) > 1:
                self.nos.append(linha)

    def inclinou(self, u: np.ndarray, nivel: int, eixo: int) -> tuple[float, float] | None:
        """(deslocamento, altura) em mm do pilar que mais se inclina entre o nível de baixo e este; ``None`` se nenhum
        passa pelos dois."""
        candidatos = [
            (abs(float(u[6 * cima[1] + eixo] - u[6 * baixo[1] + eixo])), cima[0] - baixo[0])
            for linha in self.nos if (cima := linha[nivel]) is not None and (baixo := linha[nivel - 1]) is not None
            and cima[0] - baixo[0] > 1.0]
        return max(candidatos, key=lambda c: c[0] / c[1], default=None)


def _travada(estrutura: eq.Estrutura, z0: float, z1: float, eixo: int) -> bool:
    """Alguma diagonal em pé no andar trava esta direção?"""
    for p in estrutura.pecas:
        if p.tipo != ld.TIPO_CONTRAVENTAMENTO:
            continue
        em_planta = [abs(p.b[k] - p.a[k]) / p.comprimento for k in range(2)]
        vence = min(max(p.a[2], p.b[2]), z1) - max(min(p.a[2], p.b[2]), z0)
        if em_planta[eixo] > 0.35 and vence >= DIAGONAL_DO_ANDAR * (z1 - z0):
            return True
    return False


def _b2(n: float, critico: float) -> float:
    return math.inf if n >= critico else 1.0 / (1.0 - n / critico)


# --------------------------------------------------------------------------------------------- a conta


def segunda_ordem(g: ld.GeometriaDoModelo, plano: pc.PlanoDeCargas, eixo: str,
                  dados: em.EsforcosDoModelo | None = None, *, base_engastada: bool = True,
                  vigas_articuladas: bool = False) -> SegundaOrdem:
    """O B₂ de cada andar em X e em Y, com a combinação última de maior carga vertical nele."""
    if not plano.acoes:
        raise eq.SemEsqueleto("Monte o plano de cargas: é dele que sai a carga vertical de cada andar.")
    estrutura, niveis = estrutura_do_modelo(g, eixo, dados, base_engastada=base_engastada,
                                            vigas_articuladas=vigas_articuladas)
    base = pe_da_estrutura(estrutura)
    cargas, avisos = cargas_do_plano(plano, g, dados, estrutura, niveis[-1])
    no_nivel = por_nivel(cargas, niveis, base)
    vertical = {c for c, linha in no_nivel.items() if np.abs(linha).max() > 1e-9}
    if not vertical:
        raise eq.SemEsqueleto("O plano não tem carga vertical nas barras do esqueleto.")
    combinacoes = pc.combinacoes(plano, [comb.ELU_NORMAL])
    acumulado = {c: np.cumsum(no_nivel[c][::-1])[::-1] for c in vertical}  # do topo até o andar
    totais = np.array([sum((c.fatores.get(a, 0.0) * acumulado[a] for a in vertical), np.zeros(len(niveis)))
                       for c in combinacoes])
    governa = np.argmax(totais, axis=0)
    # As forças horizontais: 0,3 % de cada carga vertical da combinação mais pesada, no lugar dela.
    pesada = combinacoes[int(np.argmax(totais[:, 0]))].fatores
    sistema = b3.Sistema(estrutura.modelo)
    forcas = Forcas(estrutura, sistema)
    direita = np.zeros((sistema.n, 2))
    for c in cargas:
        f = -FATOR_NOCIONAL * pesada.get(c.acao, 0.0) * c.forca[2]
        if f:
            forcas.por(direita[:, 0], c, (f, 0.0, 0.0))
            forcas.por(direita[:, 1], c, (0.0, f, 0.0))
    u = sistema.resolver(direita)
    no_andar = FATOR_NOCIONAL * sum((pesada.get(a, 0.0) * acumulado[a] for a in vertical), np.zeros(len(niveis)))
    cotas = [base, *(n.z for n in niveis)]
    prumadas = Prumadas(estrutura, cotas)
    linhas = []
    sem_pilar = [k for k in range(1, len(cotas)) if prumadas.inclinou(u[:, 0], k, 0) is None]
    if len(sem_pilar) == len(niveis):
        raise eq.SemEsqueleto("Nenhum pilar passa de um nível ao outro: não há como medir a rigidez dos andares.")
    if sem_pilar:
        avisos.append(f"Nenhum pilar passa pelo(s) andar(es) {', '.join(map(str, sem_pilar))}: ficaram sem B₂.")
    for eixo_h, direcao in enumerate(DIRECOES):
        for k in range(1, len(cotas)):
            medida = prumadas.inclinou(u[:, eixo_h], k, eixo_h)
            if medida is None:
                continue
            delta, altura = medida
            h = float(no_andar[k - 1])
            rs = RS_TRAVADO if _travada(estrutura, cotas[k - 1], cotas[k], eixo_h) else RS_PORTICO
            critico = rs * h * altura / max(delta, 1e-12)
            qual = int(governa[k - 1])
            n_sd = float(totais[qual][k - 1])
            b2 = _b2(n_sd, critico)
            classe = PEQUENA if b2 <= LIMITE_PEQUENA else MEDIA if b2 <= LIMITE_MEDIA else GRANDE
            linhas.append(AndarNaDirecao(
                k, direcao, altura, cotas[k] - base, n_sd, combinacoes[qual].expressao, h, delta, rs, critico, b2,
                b2 if classe == PEQUENA else _b2(n_sd, RIGIDEZ_REDUZIDA * critico), classe))
    return SegundaOrdem(tuple(linhas), estrutura, {a: tuple(float(v) for v in linha) for a, linha in no_nivel.items()},
                        niveis, base, (*estrutura.avisos, *avisos))
