"""A árvore como conta: sympy para o motor, e potências para conferir as unidades."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from fractions import Fraction
from functools import lru_cache

import sympy as sp

from app.calculo.formulas.artigos.arvore import (
    Comparacao,
    Constante,
    ErroDeLeitura,
    Faixa,
    Formula,
    Fracao,
    Funcao,
    Letra,
    No,
    Numero,
    Potencia,
    Produto,
    Soma,
)
from app.calculo.formulas.artigos.escrita import texto
from app.calculo.formulas.artigos.unidades import (
    SEM_UNIDADE,
    Expoentes,
    dimensoes_com,
    elevar,
    expoentes_da,
    somar,
    unidade_das_potencias,
)
from core import montador_grandezas as g

_MAXIMO_DO_EXPOENTE = 64
_MAXIMO_DO_NUMERO = sp.Integer(10) ** 30
_FUNCOES: dict[str, Callable[..., sp.Expr]] = {
    "sen": sp.sin, "cos": sp.cos, "tg": sp.tan, "asen": sp.asin, "acos": sp.acos, "atg": sp.atan,
    "senh": sp.sinh, "cosh": sp.cosh, "tgh": sp.tanh, "exp": sp.exp, "ln": sp.log,
    "log10": lambda x: sp.log(x) / sp.log(10), "abs": sp.Abs, "min": sp.Min, "max": sp.Max,
    "raiz": lambda x, n=sp.S(2): x ** (1 / n),  # noqa: B008
}
_COMPARAR = {"<=": sp.Le, ">=": sp.Ge, "<": sp.Lt, ">": sp.Gt}


class ErroDeUnidade(ValueError):
    """Duas parcelas, ou os dois lados, não têm a mesma unidade."""


def em_sympy(no: No, letras: Mapping[str, sp.Expr]) -> sp.Expr:
    """A conta do motor, com o valor de cada letra no lugar dela."""
    resultado = _converter(no, letras)
    if resultado.has(sp.zoo, sp.nan, sp.oo, -sp.oo):
        raise ErroDeLeitura("Essa conta divide por zero com os valores de agora.")
    if resultado.has(sp.I):
        raise ErroDeLeitura("Essa conta não dá um número real.")
    return resultado


def _converter(no: No, letras: Mapping[str, sp.Expr]) -> sp.Expr:
    match no:
        case Numero(valor):
            numero = sp.Rational(valor)
            if abs(numero) > _MAXIMO_DO_NUMERO:
                raise ErroDeLeitura("Esse número passa do que dá para calcular.")
            return numero
        case Letra(nome):
            return letras[nome]
        case Constante(nome):
            return sp.pi if nome == "pi" else sp.E
        case Soma(partes):
            return sp.Add(*(
                _converter(p, letras) if sinal == "+" else -_converter(p, letras)
                for sinal, p in partes
            ))
        case Produto(fatores):
            return sp.Mul(*(_converter(f, letras) for f in fatores))
        case Fracao(cima, baixo):
            return _converter(cima, letras) / _converter(baixo, letras)
        case Potencia(base, expoente):
            e = _converter(expoente, letras)
            b = _converter(base, letras)
            if e.is_number and abs(e) > _MAXIMO_DO_EXPOENTE:
                raise ErroDeLeitura(f"Expoente grande demais: o limite é {_MAXIMO_DO_EXPOENTE}.")
            if b.is_number and e.is_number and abs(b) > 10**6 and abs(e) > 6:
                raise ErroDeLeitura("Esse número passa do que dá para calcular.")
            return b**e
        case Funcao(nome, argumentos):
            return _FUNCOES[nome](*(_converter(a, letras) for a in argumentos))
        case Comparacao():
            return _condicao(no, letras)
        case Faixa(casos):
            pares = [
                (_converter(valor, letras), sp.true if cond is None else _condicao(cond, letras))
                for valor, cond in casos
            ]
            return sp.Piecewise(*pares)


def _condicao(no: Comparacao, letras: Mapping[str, sp.Expr]) -> sp.Basic:
    partes = [_converter(p, letras) for p in no.partes]
    return sp.And(*(
        _COMPARAR[sinal](a, b) for sinal, a, b in zip(no.sinais, partes, partes[1:], strict=False)
    ))


@lru_cache(maxsize=512)
def constante(no: No) -> Fraction | None:
    """O número de uma conta sem letras, para os expoentes."""
    try:
        valor = _converter(no, {})
    except (KeyError, ErroDeLeitura):
        return None
    if not valor.is_number or not valor.is_real:
        return None
    return Fraction(float(valor)).limit_denominator(10_000)


# ---------------------------------------------------------------------------
# Unidades
# ---------------------------------------------------------------------------


def nome_da_unidade(e: Expoentes, sistema: str) -> str:
    if e == expoentes_da(g.COMPRIMENTO):
        return "comprimento"  # medida da seção, altura e diâmetro são todos comprimentos
    iguais = dimensoes_com(e, sistema)
    if iguais:
        return str(g.ROTULOS_DAS_DIMENSOES[iguais[0]]).lower()
    return unidade_das_potencias(e) or "número puro"


def medir(no: No, medidas: Mapping[str, Expoentes], sistema: str) -> Expoentes:
    """As potências de força, comprimento, tempo e temperatura da conta.

    Feita na árvore, e não no sympy: a mensagem fala da parcela como ela foi escrita.
    """
    achada = _medir(no, medidas, sistema)
    return SEM_UNIDADE if achada is None else achada


def _mesma(partes: list[tuple[No, Expoentes | None]], sistema: str, o_que: str) -> Expoentes | None:
    com = [(no, e) for no, e in partes if e is not None]
    for no, e in com[1:]:
        if e != com[0][1]:
            raise ErroDeUnidade(
                f"{o_que}: {texto(com[0][0])} é {nome_da_unidade(com[0][1], sistema)}, e "
                f"{texto(no)} é {nome_da_unidade(e, sistema)}."
            )
    return com[0][1] if com else None


def _medir(no: No, medidas: Mapping[str, Expoentes], sistema: str) -> Expoentes | None:
    """Nada quer dizer zero, que serve em qualquer unidade."""

    def andar(x: No) -> Expoentes | None:
        return _medir(x, medidas, sistema)

    match no:
        case Numero(valor):
            return None if Fraction(valor) == 0 else SEM_UNIDADE
        case Constante():
            return SEM_UNIDADE
        case Letra(nome):
            return medidas.get(nome, SEM_UNIDADE)
        case Soma(partes):
            return _mesma([(p, andar(p)) for _, p in partes], sistema,
                          "Estas parcelas somadas não têm a mesma unidade")
        case Produto(fatores):
            total = SEM_UNIDADE
            for fator in fatores:
                total = somar(total, andar(fator) or SEM_UNIDADE)
            return total
        case Fracao(cima, baixo):
            return somar(
                andar(cima) or SEM_UNIDADE, elevar(andar(baixo) or SEM_UNIDADE, Fraction(-1))
            )
        case Potencia(base, expoente):
            e = andar(base) or SEM_UNIDADE
            if (andar(expoente) or SEM_UNIDADE) != SEM_UNIDADE:
                raise ErroDeUnidade(f"O expoente {texto(expoente)} precisa ser um número puro.")
            if e == SEM_UNIDADE:
                return e
            n = constante(expoente)
            if n is None:
                raise ErroDeUnidade(
                    f"{texto(base)} tem unidade, e o expoente {texto(expoente)} não é um número fixo."
                )
            return elevar(e, n)
        case Funcao("raiz", (valor, *ordem)):
            n = constante(ordem[0]) if ordem else Fraction(2)
            e = andar(valor) or SEM_UNIDADE
            if not n:
                return e
            return elevar(e, 1 / n)
        case Funcao("abs", (valor,)):
            return andar(valor)
        case Funcao("min" | "max" as nome, argumentos):
            return _mesma([(a, andar(a)) for a in argumentos], sistema,
                          f"Em {nome}, os valores não têm a mesma unidade")
        case Funcao(nome, argumentos):
            for argumento in argumentos:
                e = andar(argumento) or SEM_UNIDADE
                if e != SEM_UNIDADE:
                    raise ErroDeUnidade(
                        f"{nome} pede um número puro, e {texto(argumento)} é "
                        f"{nome_da_unidade(e, sistema)}."
                    )
            return SEM_UNIDADE
        case Comparacao(partes):
            _mesma([(p, andar(p)) for p in partes], sistema,
                   "A condição compara unidades diferentes")
            return SEM_UNIDADE
        case Faixa(casos):
            for _, condicao in casos:
                if condicao is not None:
                    andar(condicao)
            return _mesma([(v, andar(v)) for v, _ in casos], sistema,
                          "As contas da faixa não dão a mesma unidade")


def problemas(
    formula: Formula, medidas: Mapping[str, Expoentes], sistema: str
) -> tuple[Expoentes | None, list[str]]:
    """A unidade do resultado e o que não fecha."""
    try:
        direita = _medir(formula.direita, medidas, sistema)
        if formula.esquerda is None or formula.nome:
            return direita or SEM_UNIDADE, []
        _mesma(
            [(formula.esquerda, _medir(formula.esquerda, medidas, sistema)),
             (formula.direita, direita)],
            sistema, "Os dois lados não têm a mesma unidade",
        )
    except ErroDeUnidade as erro:
        return None, [str(erro)]
    return direita or SEM_UNIDADE, []
