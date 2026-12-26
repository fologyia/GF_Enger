"""O esqueleto do modelo como pórtico espacial (:mod:`app.calculo.barras3d`): quem encosta em quem, onde é apoio e que
ponta é articulada.

* **Ligação**: a ponta de uma barra se liga a toda barra em que encosta (até 40 mm da face dela) e, sem encostar em
  nenhuma, à mais perto, até a distância que o programa já usa para dizer que uma ponta está ligada (0,30 m). O ponto
  da outra barra é o que fica no prolongamento desta: a diagonal com chapa de nó vai ao encontro dos eixos. Entre a
  ponta e o eixo da outra barra o trecho é rígido.
* **Cruzamento**: duas barras contínuas que se cruzam encostadas (a viga apoiada em cima de outra, o X do
  contraventamento) andam juntas naquele ponto e giram cada uma por si.
* **Apoio**: as pontas no nível do pé dos pilares e o pé de pilar que não encosta em nada. O pilar é engastado ou
  articulado; as outras barras, articuladas.
* **Ponta articulada**: a que não tem momento em caso nenhum dos resultados importados; sem resultados, as das
  diagonais e, se for o caso, as das vigas.

Comprimentos em mm, na planta do programa (z para cima).
"""

from __future__ import annotations

import functools
import math
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace

import numpy as np

from app.calculo import barras3d as b3
from app.calculo.nucleo import marca_dos_catalogos
from core import cantoneiras as ct
from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import malha_do_modelo as mm
from core import section_catalog as sc
from core import vento_por_barras as vpb

Vetor = tuple[float, float, float]

ENCOSTA_MM = 40.0  # da ponta à face da outra barra: encostada, com folga de chapa
LIGA_MM = 1000 * ld.TOLERANCIA_LIGACAO_M
PROLONGA_MM = 700.0  # até onde a diagonal com chapa de nó é prolongada para achar o encontro
CRUZA_MM = 25.0  # entre as faces de duas barras que se cruzam
JUNTA_MM = 30.0  # pontos da mesma barra mais perto que isto são um nó só
APOIO_MM = 300.0  # acima do pé do pilar mais baixo
DIVIDE_MM = 300.0  # um pedaço menor que isto não é partido
ANGULO_EM_PE = math.sin(math.radians(45.0))


class SemEsqueleto(ValueError):
    """Falta alguma coisa para montar o pórtico; a mensagem diz o quê."""


@dataclass(frozen=True)
class Peca:
    nome: str
    a: Vetor
    b: Vetor
    secao: b3.Secao
    alma: Vetor
    meia: float  # metade da maior medida da seção
    massa: float  # kg
    tipo: str  # Pilar, Viga ou Contraventamento
    soltas: tuple[bool, bool] = (False, False)
    perfil: str = ""

    @property
    def comprimento(self) -> float:
        return math.dist(self.a, self.b)

    def ponto(self, s: float) -> Vetor:
        t = s / self.comprimento
        return (self.a[0] + t * (self.b[0] - self.a[0]), self.a[1] + t * (self.b[1] - self.a[1]),
                self.a[2] + t * (self.b[2] - self.a[2]))


@dataclass(frozen=True)
class Estrutura:
    pecas: tuple[Peca, ...]  # as que entraram
    modelo: b3.Modelo
    #: Peça → os pontos dela com nó, em ordem: (mm a partir da ponta a, nó).
    estacoes: Mapping[str, tuple[tuple[float, int], ...]]
    apoios: tuple[int, ...]
    #: Peças sem caminho até um apoio: ficam fora da rigidez.
    fora: tuple[str, ...] = ()
    #: Peças de blocos e chapas: peso sem rigidez, (kg, onde).
    pesos: tuple[tuple[str, float, Vetor], ...] = ()
    avisos: tuple[str, ...] = ()


# --------------------------------------------------------------------------------------------- peças


@functools.lru_cache(maxsize=8)
def _perfis(g: ld.GeometriaDoModelo, _catalogos: tuple[object, ...]) -> Mapping[str, str]:
    """O perfil de cada corpo; a leitura percorre os catálogos corpo a corpo, então fica guardada."""
    return {nome: p for nome, (p, _) in ld.perfis_do_esqueleto(g).items()}


@functools.lru_cache(maxsize=512)
def _do_catalogo(perfil: str, _catalogos: tuple[object, ...]) -> b3.Secao | None:
    if (nome := ct.nome_do_catalogo(perfil)) is not None:
        l_ = ct.obter_cantoneira(nome)
        return b3.Secao(l_.area_mm2, l_.i_x_mm4, l_.i_x_mm4, l_.j_mm4)
    try:
        p = sc.obter_perfil(perfil)
    except (KeyError, ValueError):
        return None
    return b3.Secao(p.area_mm2, p.ix_mm4, p.iy_mm4, max(p.j_mm4, 1.0))


def _secao(perfil: str, corpo: ld.CorpoDoModelo) -> tuple[b3.Secao, bool]:
    """A seção do catálogo; sem ela, uma estimada pela área e pela caixa que a macro mediu."""
    if perfil and (secao := _do_catalogo(perfil, marca_dos_catalogos())) is not None:
        return secao, True
    maior, menor = sorted(corpo.secao_mm or (100.0, 100.0), reverse=True)
    area = corpo.area_mm2 or 0.2 * maior * menor
    return b3.Secao(area, area * (0.40 * maior) ** 2, area * (0.25 * menor) ** 2, area * (0.05 * menor) ** 2), False


def _pontas_do_corpo(barra: str, corpo: ld.CorpoDoModelo, dados: em.EsforcosDoModelo, eixo: str,
                     centros: Mapping[str, Sequence[Vetor]]) -> tuple[str, str]:
    """Como cada ponta trabalha nos resultados, na ordem início → fim do corpo.

    A lista do SolidWorks pode vir do fim para o início: a posição dos elementos na malha diz; sem ela, numa barra em
    pé, o peso próprio (a ponta de baixo é a mais comprimida)."""
    primeira, ultima = ld.classificar_pontas(dados, barra)
    if primeira == ultima:
        return primeira, ultima
    inverte = False
    lista = centros.get(barra, ())
    if len(lista) > 1:
        a, b = np.asarray(lista[0], dtype=float), np.asarray(lista[-1], dtype=float)
        inverte = float((b - a) @ (np.asarray(corpo.fim) - np.asarray(corpo.inicio))) < 0
    else:
        iv = 2 if eixo == "Z" else 1
        pontos = dados.casos["PP"].membros.get(barra, ()) if "PP" in dados.casos else ()
        if pontos and abs(corpo.fim[iv] - corpo.inicio[iv]) > 0.3 * corpo.comprimento_m:
            primeira_embaixo = pontos[0].n < pontos[-1].n
            inverte = primeira_embaixo != (corpo.inicio[iv] < corpo.fim[iv])
    return (ultima, primeira) if inverte else (primeira, ultima)


def pecas(g: ld.GeometriaDoModelo, eixo: str, dados: em.EsforcosDoModelo | None = None,
          vigas_articuladas: bool = False) -> tuple[list[Peca], list[tuple[str, float, Vetor]], list[str]]:
    """As barras do esqueleto, o peso do que não é barra (chapas e blocos) e os avisos."""
    if not any(c.e_barra for c in g.corpos):
        raise SemEsqueleto("Envie o esqueleto do modelo (macro da lista de corte): é dele que sai a geometria.")
    perfis = dict(_perfis(g, marca_dos_catalogos()))
    tipos: dict[str, str] = {}
    nas_pontas: dict[str, tuple[str, str]] = {}
    if dados is not None and dados.casos and not ld.esqueleto_de_outro_modelo(g, dados):
        centros = mm.pontos_das_vigas(g.centros_da_malha, dados)
        for barra, corpo in ld.correspondencia(g, dados.nomes_dos_membros, dados).corpos.items():
            nas_pontas[corpo.nome] = _pontas_do_corpo(barra, corpo, dados, eixo, centros)
            ficha = dados.membros.get(barra)
            if ficha is not None:
                perfis[corpo.nome] = ficha.perfil or perfis.get(corpo.nome, "")
                tipos[corpo.nome] = ficha.tipo
    lista: list[Peca] = []
    pesos: list[tuple[str, float, Vetor]] = []
    estimadas: list[str] = []
    for c in g.corpos:
        a, b = (tuple(1000 * v for v in vpb.para_a_planta(p, eixo)) for p in (c.inicio, c.fim))
        if not c.e_barra or c.comprimento_m <= 0.05:
            if c.volume_m3:
                meio = tuple((x + y) / 2 for x, y in zip(a, b, strict=True))
                pesos.append((c.nome, c.volume_m3 * 7850.0, meio))
            continue
        perfil = perfis.get(c.nome, "")
        secao, do_catalogo = _secao(perfil, c)
        if not do_catalogo:
            estimadas.append(c.nome)
        tipo = tipos.get(c.nome, "—")
        if tipo in ("—", "Outro"):
            tipo = ld.tipo_pela_geometria(c, eixo)[0]
        if tipo == "Diagonal":
            tipo = ld.TIPO_CONTRAVENTAMENTO
        padrao = tipo == ld.TIPO_CONTRAVENTAMENTO or (tipo == ld.TIPO_VIGA and vigas_articuladas)
        soltas = tuple(
            p == ld.PONTA_ARTICULADA if p in (ld.PONTA_ARTICULADA, ld.PONTA_RIGIDA) else padrao
            for p in nas_pontas.get(c.nome, ("", "")))
        alma = vpb.para_a_planta(c.direcao_secao, eixo) if c.direcao_secao else (0.0, 0.0, 1.0)
        maior = max(c.secao_mm) if c.secao_mm else 100.0
        massa = (c.volume_m3 or secao.area * 1e-6 * c.comprimento_m) * 7850.0
        lista.append(Peca(c.nome, a, b, secao, alma, maior / 2, massa, tipo, soltas, perfil))  # type: ignore[arg-type]
    avisos = []
    if estimadas:
        avisos.append(f"Sem perfil do catálogo: {ld._lista(estimadas)}. A rigidez saiu da área e das medidas do "
                      "esqueleto, por estimativa: escolha o perfil na tabela das barras.")
    return lista, pesos, avisos


# --------------------------------------------------------------------------------------------- ligações


def _reta_e_barra(p: np.ndarray, u: np.ndarray, limite: float, a: np.ndarray, v: np.ndarray, comp: float,
                  ) -> tuple[float, float, float]:
    """O ponto da barra (a, direção v, comprimento) mais perto do prolongamento da ponta ``p`` na direção ``u``:
    (posição na barra, quanto prolongou, distância entre os dois)."""
    w = p - a
    c = float(u @ v)
    d, e = float(u @ w), float(v @ w)
    denominador = 1.0 - c * c
    s = 0.0 if denominador < 1e-6 else min(max((c * e - d) / denominador, 0.0), limite)
    t = min(max(e + s * c, 0.0), comp)
    s = min(max(t * c - d, 0.0), limite)
    return t, s, float(np.linalg.norm(p + s * u - a - t * v))


class _Grupos:
    """União de pontos que são o mesmo nó."""

    def __init__(self) -> None:
        self.pai: list[int] = []

    def novo(self) -> int:
        self.pai.append(len(self.pai))
        return len(self.pai) - 1

    def raiz(self, i: int) -> int:
        while self.pai[i] != i:
            self.pai[i] = self.pai[self.pai[i]]
            i = self.pai[i]
        return i

    def unir(self, i: int, j: int) -> None:
        self.pai[self.raiz(i)] = self.raiz(j)


def montar(lista: Sequence[Peca], *, base_engastada: bool = True, cotas: Iterable[float] = (), divisoes: int = 1,
           pesos: Sequence[tuple[str, float, Vetor]] = (), avisos: Sequence[str] = ()) -> Estrutura:
    """Liga as peças, acha os apoios e devolve o pórtico. ``cotas`` (mm) ganham um nó em cada pilar; com ``divisoes``,
    cada pedaço de barra entre duas ligações é partido em pelo menos tantos trechos (para a flecha e para os modos em que
    a barra vibra entre os nós)."""
    if not lista:
        raise SemEsqueleto("Nenhuma barra no esqueleto.")
    a = np.array([p.a for p in lista])
    b = np.array([p.b for p in lista])
    comp = np.linalg.norm(b - a, axis=1)
    v = (b - a) / comp[:, None]
    meia = np.array([p.meia for p in lista])
    n = len(lista)
    grupos = _Grupos()
    estacoes: list[dict[int, float]] = []  # ponto → posição na peça
    pontas: list[tuple[int, int]] = []
    for i in range(n):
        inicio, fim = grupos.novo(), grupos.novo()
        estacoes.append({inicio: 0.0, fim: float(comp[i])})
        pontas.append((inicio, fim))

    def estacao(i: int, s: float) -> int:
        for ponto, onde in estacoes[i].items():
            if abs(onde - s) <= JUNTA_MM:
                return ponto
        ponto = grupos.novo()
        estacoes[i][ponto] = s
        return ponto

    ligada = [[False, False] for _ in range(n)]
    contatos: list[tuple[int, int, Vetor]] = []
    for i in range(n):
        for e, (p, u) in enumerate(((a[i], -v[i]), (b[i], v[i]))):
            t = np.clip(np.einsum("ij,ij->i", p - a, v), 0.0, comp)
            distancia = np.linalg.norm(p - a - t[:, None] * v, axis=1)
            folga = distancia - meia
            folga[i] = np.inf
            escolhidas = [int(j) for j in np.flatnonzero((folga <= ENCOSTA_MM) & (distancia <= LIGA_MM))]
            if not escolhidas:
                j = int(np.argmin(folga))
                if distancia[j] <= LIGA_MM:
                    escolhidas = [j]
            for j in escolhidas:
                onde, _, entre = _reta_e_barra(p, u, PROLONGA_MM, a[j], v[j], float(comp[j]))
                if entre > meia[j] + meia[i] + ENCOSTA_MM or abs(onde - t[j]) > PROLONGA_MM:
                    onde = float(t[j])
                grupos.unir(pontas[i][e], estacao(j, onde))
                ligada[i][e] = True
    # Cruzamentos: as duas barras passam uma pela outra.
    for i in range(n):
        for j in range(i + 1, n):
            c = float(v[i] @ v[j])
            if abs(c) > 0.985:
                continue
            w = a[i] - a[j]
            d, e_ = float(v[i] @ w), float(v[j] @ w)
            s = (c * e_ - d) / (1 - c * c)
            t_ = (e_ - c * d) / (1 - c * c)
            margem = 2 * ENCOSTA_MM
            if not (margem < s < comp[i] - margem and margem < t_ < comp[j] - margem):
                continue
            pi, pj = a[i] + s * v[i], a[j] + t_ * v[j]
            if float(np.linalg.norm(pi - pj)) <= meia[i] + meia[j] + CRUZA_MM:
                k, m = estacao(i, s), estacao(j, t_)
                if grupos.raiz(k) != grupos.raiz(m):
                    contatos.append((k, m, tuple(float(x) for x in (pi + pj) / 2)))  # type: ignore[arg-type]

    # Apoios: as pontas no nível do pé dos pilares e o pé de pilar que não encosta em nada.
    em_pe = [i for i in range(n) if abs(v[i][2]) >= math.cos(math.radians(15.0))]
    base = min((min(a[i][2], b[i][2]) for i in em_pe), default=float(min(a[:, 2].min(), b[:, 2].min())))
    apoiados: dict[int, None] = {}
    na_base: dict[int, list[int]] = {}
    for i in range(n):
        for e, p in enumerate((a[i], b[i])):
            pe_solto = i in em_pe and not ligada[i][e] and p[2] < (b[i][2] if e == 0 else a[i][2])
            if p[2] <= base + APOIO_MM or pe_solto:
                apoiados[pontas[i][e]] = None
                na_base.setdefault(i, []).append(e)
    nos_de_apoio = {grupos.raiz(p) for p in apoiados}

    # Nós extras: nas cotas dos andares e nas divisões.
    for i, peca in enumerate(lista):
        if peca.tipo == ld.TIPO_PILAR or i in em_pe:
            for z in cotas:
                if abs(v[i][2]) > 0.5:
                    s = (z - a[i][2]) / v[i][2]
                    if JUNTA_MM < s < comp[i] - JUNTA_MM:
                        estacao(i, float(s))
        if divisoes > 1:
            marcas = sorted(estacoes[i].values())
            for s0, s1 in zip(marcas, marcas[1:], strict=False):
                partes = divisoes if s1 - s0 > DIVIDE_MM else 1
                for k in range(1, partes):
                    estacao(i, s0 + k * (s1 - s0) / partes)

    # O nó fica no eixo da barra mais robusta que passa por ele (o pilar, de preferência).
    numero: dict[int, int] = {}
    dono: dict[int, tuple[float, Vetor]] = {}
    for i, peca in enumerate(lista):
        for ponto, s in estacoes[i].items():
            raiz = grupos.raiz(ponto)
            numero.setdefault(raiz, len(numero))
            peso = peca.meia + (1000 if peca.tipo == ld.TIPO_PILAR else 0) + (0 if ponto in pontas[i] else 1e4)
            if raiz not in dono or peso > dono[raiz][0]:
                dono[raiz] = (peso, peca.ponto(s))
    nos = [(0.0, 0.0, 0.0)] * len(numero)
    for raiz, k in numero.items():
        nos[k] = dono[raiz][1]

    # As barras, com as pontas articuladas; a que só se prende num lugar não pode soltar esse lugar.
    barras: list[tuple[int, b3.Barra]] = []
    por_peca: dict[str, tuple[tuple[float, int], ...]] = {}
    for i, peca in enumerate(lista):
        ordem = sorted(((s, numero[grupos.raiz(p)]) for p, s in estacoes[i].items()))
        por_peca[peca.nome] = tuple(ordem)
        outros = sum(1 for e in (0, 1) if ligada[i][e] or e in na_base.get(i, ()))
        no_meio = len(estacoes[i]) > 2
        pode = outros + no_meio > 1
        solta = [False, False]
        for e in (0, 1):
            if e in na_base.get(i, ()):
                solta[e] = pode and not (base_engastada and (peca.tipo == ld.TIPO_PILAR or i in em_pe))
            else:
                solta[e] = pode and peca.soltas[e]
        trechos = [(s0, k0, s1, k1) for (s0, k0), (s1, k1) in zip(ordem, ordem[1:], strict=False) if k0 != k1]
        for t_i, (s0, k0, s1, k1) in enumerate(trechos):
            barras.append((i, b3.Barra(
                peca.nome, k0, k1, peca.secao, peca.alma, solta_so_na_alma=peca.tipo == ld.TIPO_VIGA,
                solta_a=solta[0] and t_i == 0, solta_b=solta[1] and t_i == len(trechos) - 1,
                ponta_a=peca.ponto(s0), ponta_b=peca.ponto(s1), massa_por_mm=peca.massa / peca.comprimento)))

    # Só fica quem tem caminho até um apoio.
    apoios = {numero[r] for r in nos_de_apoio}
    if not apoios:
        raise SemEsqueleto("Nenhum pilar com o pé no chão: confira o eixo vertical do modelo.")
    ligados = _alcancados(apoios, [(x.a, x.b) for _, x in barras]
                          + [(numero[grupos.raiz(k)], numero[grupos.raiz(m)]) for k, m, _ in contatos])
    fica = {i for i, x in barras if x.a in ligados}
    fora = tuple(p.nome for i, p in enumerate(lista) if i not in fica)
    usados = sorted({k for i, x in barras if i in fica for k in (x.a, x.b)})
    novo = {k: i for i, k in enumerate(usados)}
    modelo = b3.Modelo(
        tuple(nos[k] for k in usados),
        tuple(replace(x, a=novo[x.a], b=novo[x.b]) for i, x in barras if i in fica),
        {novo[k]: b3.ENGASTE for k in apoios if k in novo},
        contatos=tuple(b3.Contato(novo[ka], novo[kb], onde) for k, m, onde in contatos
                       if (ka := numero[grupos.raiz(k)]) in novo and (kb := numero[grupos.raiz(m)]) in novo),
    )
    if not modelo.barras:
        raise SemEsqueleto("Nenhuma barra do esqueleto chega a um apoio.")
    todos = list(avisos)
    if fora:
        todos.append(f"Sem ligação com o resto da estrutura: {ld._lista(fora)}. Ficaram fora da rigidez; o peso delas "
                     "conta.")
    return Estrutura(
        tuple(p for i, p in enumerate(lista) if i in fica), modelo,
        {p.nome: tuple((s, novo[k]) for s, k in por_peca[p.nome]) for i, p in enumerate(lista) if i in fica},
        tuple(sorted(novo[k] for k in apoios if k in novo)), fora,
        (*pesos, *((p.nome, p.massa, p.ponto(p.comprimento / 2)) for i, p in enumerate(lista) if i not in fica)),
        tuple(todos))


def _alcancados(origem: Iterable[int], ligacoes: Sequence[tuple[int, int]]) -> set[int]:
    vizinhos: dict[int, list[int]] = {}
    for x, y in ligacoes:
        vizinhos.setdefault(x, []).append(y)
        vizinhos.setdefault(y, []).append(x)
    vistos = set(origem)
    fila = list(vistos)
    while fila:
        for y in vizinhos.get(fila.pop(), ()):
            if y not in vistos:
                vistos.add(y)
                fila.append(y)
    return vistos


def resumo(e: Estrutura) -> dict[str, int]:
    """Quantas barras de cada tipo entraram, para a tela."""
    return dict(Counter(p.tipo for p in e.pecas))
