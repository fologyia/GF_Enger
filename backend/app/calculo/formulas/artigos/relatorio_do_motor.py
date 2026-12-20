"""Ensina aos relatórios do motor o que as fórmulas de artigos trazem de novo.

O Word do Montador não conhece faixa, mínimo nem máximo, e o Excel não conhece faixa nem função
hiperbólica. Aqui os conversores são trocados em memória, como já se faz com os catálogos: o que eles
sabem continua com eles, e o arquivo do núcleo fica igual.
"""

from __future__ import annotations

from collections.abc import Callable

import sympy as sp
from sympy.core.relational import Relational

from app.calculo.formulas.artigos.arvore import NOME_DA_CHAVE
from app.calculo.formulas.artigos.omml import cercado, faixa, funcao, nome_da_letra_em_omml, trecho
from core import montador_planilha as mp
from core import montador_word as mw

_SINAIS = {sp.Le: "≤", sp.Ge: "≥", sp.StrictLessThan: "<", sp.StrictGreaterThan: ">"}
_HIPERBOLICAS = {sp.sinh: ("senh", "SINH"), sp.cosh: ("cosh", "COSH"), sp.tanh: ("tgh", "TANH")}
#: Nome da célula em minúsculas → chaves que o pediram, na planilha que está sendo feita.
_CELULAS: dict[str, list[str]] = {}
_ensinado = False


def ensinar() -> None:
    global _ensinado
    if _ensinado:
        return
    mw._simbolo = _simbolo(mw._simbolo)
    mw._funcao = _em_word(mw._funcao)
    mp._funcao = _em_excel(mp._funcao)
    mp.nome_da_celula = _nome_da_celula(mp.nome_da_celula)
    _ensinado = True


def nova_planilha() -> None:
    """Os nomes das células são de cada planilha."""
    _CELULAS.clear()


def _simbolo(original: Callable[[str], str]) -> Callable[[str], str]:
    def simbolo(nome: str) -> str:
        conhecido = NOME_DA_CHAVE.get(nome)
        # Letra comum continua com o motor; a que tem LaTeX na chave sairia como código.
        return nome_da_letra_em_omml(conhecido) if conhecido and nome.startswith("{") else original(nome)

    return simbolo


def _condicao_em_word(e: sp.Basic) -> str:
    if isinstance(e, sp.And):
        return trecho(" e ").join(_condicao_em_word(x) for x in e.args)
    if isinstance(e, sp.Or):
        return trecho(" ou ").join(_condicao_em_word(x) for x in e.args)
    if isinstance(e, Relational) and type(e) in _SINAIS:
        return str(mw.em_omml(e.lhs)) + trecho(f" {_SINAIS[type(e)]} ") + str(mw.em_omml(e.rhs))
    return trecho(str(e))


def _em_word(original: Callable[[sp.Expr], str]) -> Callable[[sp.Expr], str]:
    def traduzir(e: sp.Expr) -> str:
        if isinstance(e, sp.Piecewise):
            return faixa([
                (str(mw.em_omml(valor)), None if quando == sp.true else _condicao_em_word(quando))
                for valor, quando in e.args
            ])
        if isinstance(e, (sp.Min, sp.Max)):
            nome = "mín" if isinstance(e, sp.Min) else "máx"
            return funcao(nome, [str(mw.em_omml(x)) for x in e.args])
        for classe, (nome, _) in _HIPERBOLICAS.items():
            if isinstance(e, classe):
                return funcao(nome, [str(mw.em_omml(e.args[0]))])
        if e is sp.E:
            return trecho("e")
        return cercado(str(mw.em_omml(e.args[0])), "|", "|") if isinstance(e, sp.Abs) else original(e)

    return traduzir


def _condicao_em_excel(e: sp.Basic) -> str:
    if isinstance(e, (sp.And, sp.Or)):
        nome = "AND" if isinstance(e, sp.And) else "OR"
        return f"{nome}({','.join(_condicao_em_excel(x) for x in e.args)})"
    if isinstance(e, Relational) and type(e) in _SINAIS:
        sinal = {"≤": "<=", "≥": ">="}.get(_SINAIS[type(e)], _SINAIS[type(e)])
        return f"{mp.em_excel(e.lhs)}{sinal}{mp.em_excel(e.rhs)}"
    raise mp.SemFormula(type(e).__name__)


def _em_excel(original: Callable[[sp.Expr], str]) -> Callable[[sp.Expr], str]:
    def traduzir(e: sp.Expr) -> str:
        if isinstance(e, sp.Piecewise):
            saida = "NA()"  # nenhuma faixa vale
            for valor, quando in reversed(e.args):
                conta = str(mp.em_excel(valor))
                saida = conta if quando == sp.true else f"IF({_condicao_em_excel(quando)},{conta},{saida})"
            return saida
        for classe, (_, nome) in _HIPERBOLICAS.items():
            if isinstance(e, classe):
                return f"{nome}({mp.em_excel(e.args[0])})"
        return original(e)

    return traduzir


def _nome_da_celula(original: Callable[[str], str]) -> Callable[[str], str]:
    def nome(chave: str) -> str:
        """Para o Excel, ``v_d`` e ``v_D`` são o mesmo nome: a segunda letra ganha um número."""
        conhecido = NOME_DA_CHAVE.get(chave, chave) if chave.startswith("{") else chave
        base = original(conhecido)
        donas = _CELULAS.setdefault(base.casefold(), [])
        if chave not in donas:
            donas.append(chave)
        vez = donas.index(chave)
        return f"{base}__{vez + 1}" if vez else base

    return nome
