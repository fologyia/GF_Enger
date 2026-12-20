"""Do resultado para as incógnitas: quanto cada uma pode valer para o resultado cair na faixa pedida.

A busca varre a incógnita e refina as bordas, em vez de isolar a letra: ângulo costuma ter duas
soluções, e fórmula por faixa tem saltos. Cada incógnita é testada sozinha, com as outras no valor da
folha; o par testa duas juntas.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
import sympy as sp

from app.calculo.formulas.artigos import folha, unidades
from app.calculo.formulas.artigos.arvore import latex_do_nome
from app.calculo.formulas.artigos.painel import Painel
from core import montador_grandezas as g
from core.montador_funcoes import FUNCOES

Vetor = np.ndarray[Any, np.dtype[np.float64]]
Funcao = Callable[[Vetor], Vetor]

#: Sem limites ditos, a busca vai de um bilionésimo a mil trilhões, na unidade da tela.
_LARGA = np.geomspace(1e-9, 1e15, 2881)
_PONTOS = 2001
_PONTOS_DA_CURVA = 161
_NIVEIS = 9
_COLUNAS_DO_PAR = 41
_MAXIMO_DE_TRECHOS = 12
#: Folga de um resultado exato, em relação ao tamanho dele.
_FOLGA = 1e-9


@dataclass(frozen=True)
class Pedida:
    """Uma incógnita e os limites da busca, com a unidade em que foram escritos."""

    nome: str
    de: tuple[float, str] | None = None
    ate: tuple[float, str] | None = None


@dataclass(frozen=True)
class Trecho:
    de: float
    ate: float
    #: A borda é o fim da busca, e não o resultado saindo da faixa.
    aberto_de: bool = False
    aberto_ate: bool = False

    def em_dados(self) -> dict[str, Any]:
        return {
            "de": self.de, "ate": self.ate, "aberto_de": self.aberto_de, "aberto_ate": self.aberto_ate,
        }


# ---------------------------------------------------------------------------
# A busca
# ---------------------------------------------------------------------------


def _com_extremos(f: Funcao, grade: Vetor) -> tuple[Vetor, Vetor]:
    """A grade com os máximos e mínimos locais refinados: é neles que uma faixa estreita se esconde."""
    y = f(grade)
    meio, antes, depois = y[1:-1], y[:-2], y[2:]
    for sinal in (1.0, -1.0):
        with np.errstate(invalid="ignore"):
            onde = np.flatnonzero((sinal * meio > sinal * antes) & (sinal * meio >= sinal * depois))
        if not onde.size:
            continue
        a, b = grade[onde].copy(), grade[onde + 2].copy()
        for _ in range(80):
            c, d = a + (b - a) / 3.0, b - (b - a) / 3.0
            with np.errstate(invalid="ignore"):
                sobe = sinal * f(c) < sinal * f(d)
            a, b = np.where(sobe, c, a), np.where(sobe, b, d)
        grade = np.union1d(grade, (a + b) / 2.0)
        y = f(grade)
        meio, antes, depois = y[1:-1], y[:-2], y[2:]
    return grade, y


def _trechos(f: Funcao, grade: Vetor, y: Vetor, minimo: float, maximo: float) -> list[Trecho]:
    """Onde ``minimo ≤ f(x) ≤ maximo``."""
    testes: tuple[Callable[[Vetor], Any], ...] = (
        lambda v: v >= minimo, lambda v: v <= maximo, np.isfinite,
    )
    bordas = [np.array([grade[0], grade[-1]])]
    with np.errstate(invalid="ignore"):
        for teste in testes:
            passa = teste(y)
            onde = np.flatnonzero(passa[:-1] != passa[1:])
            if not onde.size:
                continue
            a, b, lado = grade[onde].copy(), grade[onde + 1].copy(), passa[onde]
            for _ in range(100):
                m = (a + b) / 2.0
                igual = teste(f(m)) == lado
                a, b = np.where(igual, m, a), np.where(igual, b, m)
            bordas.append((a + b) / 2.0)
    cortes = np.unique(np.concatenate(bordas))
    if cortes.size < 2:
        return []
    with np.errstate(invalid="ignore"):
        no_meio = f((cortes[:-1] + cortes[1:]) / 2.0)
        dentro = (no_meio >= minimo) & (no_meio <= maximo)
    inicio, fim = float(grade[0]), float(grade[-1])
    saida: list[Trecho] = []
    for i in np.flatnonzero(dentro):
        de, ate = float(cortes[i]), float(cortes[i + 1])
        if saida and saida[-1].ate == de:
            de = saida.pop().de
        saida.append(Trecho(de, ate, de == inicio, ate == fim))
    return saida


def _solucoes(
    f: Funcao, grade: Vetor, y: Vetor, minimo: float | None, maximo: float | None
) -> list[Trecho]:
    if minimo is None or maximo is None or minimo != maximo:
        return _trechos(
            f, grade, y, -np.inf if minimo is None else minimo, np.inf if maximo is None else maximo,
        )
    finitos = np.abs(y[np.isfinite(y)])
    if not finitos.size:
        return []
    tamanho = abs(minimo) or float(np.median(finitos)) or 1.0
    folga = _FOLGA * tamanho
    achados = []
    for x in _trechos(f, grade, y, minimo - folga, maximo + folga):
        dentro = f(np.linspace(x.de, x.ate, 9))
        if np.ptp(dentro) <= 1e-13 * tamanho:
            achados.append(x)  # a conta é mesmo constante aqui
        elif x.aberto_de or x.aberto_ate:
            # No fim da busca só vale se o resultado sai ali, e não se apenas se aproxima dele.
            ponta, valor = (x.de, dentro[0]) if x.aberto_de else (x.ate, dentro[-1])
            if abs(valor - minimo) <= 1e-13 * tamanho:
                achados.append(Trecho(ponta, ponta))
        else:
            meio = (x.de + x.ate) / 2.0
            achados.append(Trecho(meio, meio))
    return achados


# ---------------------------------------------------------------------------
# A folha
# ---------------------------------------------------------------------------


class _Conta:
    """O resultado escolhido em função das letras, com tudo na unidade da tela."""

    def __init__(self, p: Painel, no_id: str, sistema: str) -> None:
        self.p, self.sistema = p, sistema
        no = next((n for n in p.grafo["nos"] if str(n["id"]) == no_id), None)
        if no is None or (no_id not in folha.formulas(p.grafo) and no_id not in folha.comparacoes(p.grafo)):
            raise folha.ErroDaFolha("Escolha um resultado desta folha.")
        self.campos = folha.campos(p.estado)
        self.nome = folha.nome_da_saida(no)
        saidas = p.base.saidas.get(no_id, {})
        self.fator, self.desloca = 0.01, 0.0  # o uso da verificação, em %
        if self.nome:
            expressao = saidas.get("saida")
            dimensao = folha.dimensao_da_saida(no)
            self.fator, self.desloca = p.u.fator(dimensao), p.u.deslocamento(dimensao)
            self.unidade, self.latex = p.u.rotulo(dimensao), latex_do_nome(self.nome)
        else:
            condicao = next(iter(saidas.get("condicao") or ()), None)
            expressao = None if condicao is None else condicao.esquerda / condicao.direita
            self.unidade, self.latex = "%", ""
        if expressao is None:
            raise folha.ErroDaFolha(p.erros.get(no_id) or "Essa fórmula ainda não dá resultado.")
        self.expressao = sp.sympify(expressao)
        self.usadas = {s.name for s in self.expressao.free_symbols}

    def na_tela(self, dimensao: str, valor: tuple[float, str]) -> float:
        fator, desloca = unidades.conversao(valor[1], dimensao, self.sistema)
        return float(self.p.u.da_base(dimensao, valor[0] * fator + desloca))

    def do_resultado(self, valor: tuple[float, str] | None) -> float | None:
        if valor is None:
            return None
        if self.unidade == "%" and not self.nome:
            return valor[0]
        # A unidade escrita é da mesma grandeza; a tela pode ter trocado desde então.
        no = next(n for n in self.p.grafo["nos"] if folha.nome_da_saida(n) == self.nome)
        return self.na_tela(folha.dimensao_da_saida(no), valor)

    def faltam(self, livres: Sequence[str]) -> list[str]:
        chaves = {self.p.chaves[n] for n in livres}
        com_valor = {s.name for s in self.p.numeros}
        return [
            nome for nome, chave in self.p.chaves.items()
            if chave in self.usadas and chave not in chaves and chave not in com_valor
        ]

    def funcao(self, livres: Sequence[str]) -> Callable[..., Vetor]:
        """``f(x, y...)``, com as outras letras no valor da folha."""
        chaves = [self.p.chaves[n] for n in livres]
        presas = {s: v for s, v in self.p.numeros.items() if s.name not in chaves}
        simbolos = [g.simbolo_de(c) for c in chaves]
        conta = sp.lambdify(simbolos, self.expressao.subs(presas), [FUNCOES, "numpy"])
        medidas = [
            (self.p.u.fator(self.campos[c]), self.p.u.deslocamento(self.campos[c])) for c in chaves
        ]

        def f(*xs: Vetor) -> Vetor:
            xs = np.broadcast_arrays(*(np.asarray(x, dtype=float) for x in xs))
            na_base = [x * fator + desloca for x, (fator, desloca) in zip(xs, medidas, strict=True)]
            with np.errstate(all="ignore"):
                bruto = np.asarray(conta(*na_base))
                if np.iscomplexobj(bruto):
                    bruto = np.where(np.abs(bruto.imag) <= 1e-12 * np.abs(bruto), bruto.real, np.nan)
                valor = (bruto.astype(float) - self.desloca) / self.fator
            return np.array(np.broadcast_to(valor, xs[0].shape), dtype=float)

        return f

    def agora(self, nome: str) -> float | None:
        chave = self.p.chaves[nome]
        valor = self.p.valor_da_variavel(chave)
        return None if valor is None else float(self.p.u.da_base(self.campos[chave], valor))

    def grade(self, pedida: Pedida) -> tuple[Vetor, bool]:
        """Os pontos da busca, e se os limites foram ditos (ou são os naturais, no ângulo)."""
        chave = self.p.chaves[pedida.nome]
        dimensao = self.campos[chave]
        de = None if pedida.de is None else self.na_tela(dimensao, pedida.de)
        ate = None if pedida.ate is None else self.na_tela(dimensao, pedida.ate)
        if dimensao == g.ANGULO:
            de = 0.0 if de is None else de
            ate = self.na_tela(dimensao, (90.0, "°")) if ate is None else ate
        if de is not None and ate is not None:
            if de >= ate:
                raise folha.ErroDaFolha(f"Em {pedida.nome}, o começo da busca precisa ser menor que o fim.")
            return np.linspace(de, ate, _PONTOS), True
        pontos = _LARGA if g.simbolo_de(chave).is_positive else np.concatenate([-_LARGA[::-1], [0.0], _LARGA])
        if de is not None:
            pontos = np.concatenate([[de], pontos[pontos > de]])
        if ate is not None:
            pontos = np.concatenate([pontos[pontos < ate], [ate]])
        if pontos.size < 3:
            raise folha.ErroDaFolha(f"Em {pedida.nome}, os limites da busca não deixam o que testar.")
        return pontos, False


def _janela(grade: Vetor, limitada: bool, achados: Sequence[Trecho], agora: float | None) -> tuple[float, float]:
    """O pedaço da busca que vale a pena desenhar."""
    inicio, fim = float(grade[0]), float(grade[-1])
    if limitada:
        return inicio, fim
    bordas = [
        x for t in achados for x, aberta in ((t.de, t.aberto_de), (t.ate, t.aberto_ate)) if not aberta
    ]
    marcos = [*bordas, *([] if agora is None else [agora])]
    if not marcos:
        return (0.0 if inicio >= 0 else -10.0), 10.0
    menor, maior = min(marcos), max(marcos)
    folga = max(maior - menor, 0.5 * max(abs(menor), abs(maior)), 1e-9) * 0.5
    menor = menor - folga if menor < 0 or menor - folga > 0 else menor / 2.0
    return max(menor, inicio), min(maior + folga, fim)


def _curva(f: Funcao, janela: tuple[float, float]) -> list[list[float | None]]:
    x = np.linspace(*janela, _PONTOS_DA_CURVA)
    return [[float(a), float(b) if np.isfinite(b) else None] for a, b in zip(x, f(x), strict=True)]


def _incognita(
    c: _Conta, pedida: Pedida, minimo: float | None, maximo: float | None, niveis: Vetor | None
) -> tuple[dict[str, Any], list[list[float]]]:
    chave = c.p.chaves[pedida.nome]
    dados: dict[str, Any] = {
        "nome": pedida.nome, "latex": latex_do_nome(pedida.nome),
        "unidade": c.p.u.rotulo(c.campos[chave]), "agora": c.agora(pedida.nome),
        "faltam": c.faltam([pedida.nome]), "muda": chave in c.usadas,
        "trechos": [], "mais": False, "alcance": None, "curva": [],
    }
    vazio: list[list[float]] = [[] for _ in (niveis if niveis is not None else ())]
    if dados["faltam"] or not dados["muda"]:
        return dados, vazio
    f = c.funcao([pedida.nome])
    grade, limitada = c.grade(pedida)
    grade, y = _com_extremos(f, grade)
    achados = _solucoes(f, grade, y, minimo, maximo)
    finitos = y[np.isfinite(y)]
    dados.update(
        trechos=[t.em_dados() for t in achados[:_MAXIMO_DE_TRECHOS]],
        mais=len(achados) > _MAXIMO_DE_TRECHOS,
        alcance=[float(finitos.min()), float(finitos.max())] if finitos.size else None,
        curva=_curva(f, _janela(grade, limitada, achados[:_MAXIMO_DE_TRECHOS], dados["agora"])),
    )
    if niveis is None:
        return dados, vazio
    return dados, [
        [t.de for t in _solucoes(f, grade, y, float(n), float(n))[:4] if t.de == t.ate] for n in niveis
    ]


def _par(
    c: _Conta, x: Pedida, y: Pedida, minimo: float | None, maximo: float | None
) -> dict[str, Any]:
    """Para cada valor de ``x``, quanto ``y`` pode valer."""
    dados: dict[str, Any] = {
        "x": x.nome, "y": y.nome, "faltam": c.faltam([x.nome, y.nome]), "colunas": [], "aviso": "",
    }
    if dados["faltam"]:
        return dados
    pontos, limitada = c.grade(x)
    agora = c.agora(x.nome)
    if limitada:
        de, ate = float(pontos[0]), float(pontos[-1])
    elif agora:
        de, ate = sorted((agora / 2.0, agora * 2.0))
        de, ate = max(de, float(pontos[0])), min(ate, float(pontos[-1]))
    else:
        dados["aviso"] = f"Diga de quanto a quanto testar {x.nome}."
        return dados
    f = c.funcao([x.nome, y.nome])
    grade, _ = c.grade(y)
    for valor in np.linspace(de, ate, _COLUNAS_DO_PAR):
        def so_y(v: Vetor, fixo: float = float(valor)) -> Vetor:
            return f(np.full_like(np.asarray(v, dtype=float), fixo), v)

        fina, resultado = _com_extremos(so_y, grade)
        achados = _solucoes(so_y, fina, resultado, minimo, maximo)
        dados["colunas"].append({"x": float(valor), "trechos": [t.em_dados() for t in achados[:4]]})
    return dados


def testar(
    p: Painel, sistema: str, no_id: str, minimo: tuple[float, str] | None,
    maximo: tuple[float, str] | None, pedidas: Sequence[Pedida], par: tuple[str, str] | None,
) -> dict[str, Any]:
    c = _Conta(p, no_id, sistema)
    menor, maior = c.do_resultado(minimo), c.do_resultado(maximo)
    if menor is None and maior is None:
        raise folha.ErroDaFolha("Diga o resultado que você quer.")
    if menor is not None and maior is not None and menor > maior:
        raise folha.ErroDaFolha("O menor resultado da faixa precisa vir antes do maior.")
    de_saida = folha.saidas(p.grafo)
    for pedida in pedidas:
        if pedida.nome not in p.chaves or pedida.nome in de_saida:
            raise folha.ErroDaFolha(f"{pedida.nome} não é uma entrada desta folha.")
    niveis = (
        np.linspace(menor, maior, _NIVEIS)
        if menor is not None and maior is not None and menor < maior else None
    )
    feitas = [_incognita(c, x, menor, maior, niveis) for x in pedidas]
    por_nome: Mapping[str, Pedida] = {x.nome: x for x in pedidas}
    if par is not None and (par[0] == par[1] or not set(par) <= set(por_nome)):
        raise folha.ErroDaFolha("Escolha duas incógnitas diferentes para testar juntas.")
    return {
        "resultado": c.nome, "latex": c.latex, "unidade": c.unidade, "minimo": menor, "maximo": maior,
        "incognitas": [dados for dados, _ in feitas],
        "niveis": [] if niveis is None else [
            {"resultado": float(n), "valores": [valores[i] for _, valores in feitas]}
            for i, n in enumerate(niveis)
        ],
        "par": None if par is None else _par(c, por_nome[par[0]], por_nome[par[1]], menor, maior),
    }


__all__ = ["Pedida", "testar"]
