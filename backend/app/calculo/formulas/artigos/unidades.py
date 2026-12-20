"""As unidades que aparecem em artigos: ``kgf/cm²``, ``MPa·m^0,5``, ``W/(m·K)``.

O Montador conhece uma lista fechada de grandezas. Fórmula de artigo sai dela com facilidade: o fator
de intensidade de tensão é em MPa·√m. Aqui a unidade escrita vira potências e fator, e a grandeza que
o Montador não tem entra nele com o nome ``u:`` mais a própria unidade, para a conta, a tela e os
relatórios mostrarem a unidade certa, e não "número puro".
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from fractions import Fraction
from functools import lru_cache
from typing import Any, cast

from app.calculo.formulas.artigos import geral
from app.calculo.formulas.artigos.arvore import (
    ErroDeLeitura,
    Fracao,
    Funcao,
    Letra,
    No,
    Numero,
    Potencia,
    Produto,
    Soma,
)
from app.calculo.formulas.artigos.leitor import ler_com_duvidas
from core import montador_grandezas as g

Expoentes = tuple[Fraction, Fraction, Fraction, Fraction]
SEM_UNIDADE: Expoentes = (Fraction(0), Fraction(0), Fraction(0), Fraction(0))
PREFIXO = "u:"
_LIBRA = 4.4482216152605
_KGF = 9.80665


@dataclass(frozen=True)
class Unidade:
    texto: str
    expoentes: Expoentes  # força, comprimento, tempo e temperatura
    si: float  # multiplica o número nesta unidade para chegar no SI
    deslocamento: float = 0.0  # somado depois: °C → K


def _e(f: int = 0, l: int = 0, t: int = 0, c: int = 0) -> Expoentes:  # noqa: E741
    return Fraction(f), Fraction(l), Fraction(t), Fraction(c)


_FORCA, _COMPRIMENTO, _TENSAO = _e(1), _e(0, 1), _e(1, -2)
_MASSA, _TEMPO, _ENERGIA, _POTENCIA = _e(1, -1, 2), _e(0, 0, 1), _e(1, 1), _e(1, 1, -1)
_TABELA: dict[str, tuple[Expoentes, float]] = {
    "N": (_FORCA, 1.0), "kN": (_FORCA, 1e3), "MN": (_FORCA, 1e6), "daN": (_FORCA, 10.0),
    "kgf": (_FORCA, _KGF), "tf": (_FORCA, _KGF * 1e3),
    "lbf": (_FORCA, _LIBRA), "kip": (_FORCA, _LIBRA * 1e3), "kips": (_FORCA, _LIBRA * 1e3),
    "m": (_COMPRIMENTO, 1.0), "dm": (_COMPRIMENTO, 0.1), "cm": (_COMPRIMENTO, 1e-2),
    "mm": (_COMPRIMENTO, 1e-3), "μm": (_COMPRIMENTO, 1e-6), "um": (_COMPRIMENTO, 1e-6),
    "km": (_COMPRIMENTO, 1e3), "in": (_COMPRIMENTO, 0.0254), "pol": (_COMPRIMENTO, 0.0254),
    "ft": (_COMPRIMENTO, 0.3048),
    "Pa": (_TENSAO, 1.0), "kPa": (_TENSAO, 1e3), "MPa": (_TENSAO, 1e6), "GPa": (_TENSAO, 1e9),
    "bar": (_TENSAO, 1e5), "mbar": (_TENSAO, 1e2), "atm": (_TENSAO, 101325.0),
    "mca": (_TENSAO, 9806.65), "psi": (_TENSAO, 6894.757293168),
    "ksi": (_TENSAO, 6894757.293168),
    "kg": (_MASSA, 1.0), "g": (_MASSA, 1e-3), "t": (_MASSA, 1e3), "lb": (_MASSA, 0.45359237),
    "s": (_TEMPO, 1.0), "ms": (_TEMPO, 1e-3), "min": (_TEMPO, 60.0), "h": (_TEMPO, 3600.0),
    "J": (_ENERGIA, 1.0), "kJ": (_ENERGIA, 1e3), "MJ": (_ENERGIA, 1e6),
    "kcal": (_ENERGIA, 4186.8), "Btu": (_ENERGIA, 1055.05585262),
    "W": (_POTENCIA, 1.0), "kW": (_POTENCIA, 1e3), "MW": (_POTENCIA, 1e6),
    "cv": (_POTENCIA, 735.49875), "hp": (_POTENCIA, 745.69987158),
    "K": (_e(0, 0, 0, 1), 1.0),
    "rad": (SEM_UNIDADE, 1.0), "rpm": (_e(0, 0, -1), 2.0 * math.pi / 60.0),
    "L": (_e(0, 3), 1e-3), "mL": (_e(0, 3), 1e-6),
    "cP": (_e(1, -2, 1), 1e-3), "cSt": (_e(0, 2, -1), 1e-6),
}
#: As que só valem sozinhas: o grau não se multiplica por nada, e a temperatura tem deslocamento.
_SOZINHAS = {
    "°C": Unidade("°C", _e(0, 0, 0, 1), 1.0, 273.15),
    "°F": Unidade("°F", _e(0, 0, 0, 1), 5.0 / 9.0, 273.15 - 32.0 * 5.0 / 9.0),
    "°": Unidade("°", SEM_UNIDADE, math.pi / 180.0),
    "%": Unidade("%", SEM_UNIDADE, 0.01),
    "": Unidade("", SEM_UNIDADE, 1.0),
    "-": Unidade("", SEM_UNIDADE, 1.0),
}


@lru_cache(maxsize=512)
def ler_unidade(texto: str) -> Unidade:
    """Do texto para potências e fator. Levanta ``ErroDeLeitura`` com o que não conhece."""
    texto = texto.strip().replace("º", "°")
    if texto in _SOZINHAS:
        return _SOZINHAS[texto]
    if len(texto) > 40:
        raise ErroDeLeitura("Essa unidade está grande demais.")
    # Dentro de uma unidade composta, °C é diferença de temperatura: vale o mesmo que K. N/mm2 é
    # N/mm², e o ponto entre letras é vezes: kN.m.
    escrita = re.sub(r"([A-Za-zμµ])(\d)", r"\1^\2", texto.replace("°C", "K"))
    formula, _ = ler_com_duvidas(re.sub(r"\.(?=[A-Za-zμµ])", "·", escrita))
    if formula.sinal:
        raise ErroDeLeitura(f"Não entendi a unidade {texto}.")
    expoentes, fator = _medir(formula.direita, texto)
    return Unidade(bonita(texto), expoentes, fator)


def _medir(no: No, texto: str) -> tuple[Expoentes, float]:
    match no:
        case Letra(nome):
            achada = _TABELA.get(nome)
            if achada is None:
                raise ErroDeLeitura(f"Não conheço a unidade {nome.replace('_', '')}.")
            return achada
        case Numero("1"):
            return SEM_UNIDADE, 1.0
        case Produto(fatores):
            total, fator = SEM_UNIDADE, 1.0
            for parte in fatores:
                e, f = _medir(parte, texto)
                total, fator = somar(total, e), fator * f
            return total, fator
        case Fracao(cima, baixo):
            (a, fa), (b, fb) = _medir(cima, texto), _medir(baixo, texto)
            return somar(a, _vezes(b, Fraction(-1))), fa / fb
        case Potencia(base, expoente):
            e, f = _medir(base, texto)
            n_ = _expoente(expoente, texto)
            return _vezes(e, n_), f ** float(n_)
        case Funcao("raiz", (dentro,)):
            e, f = _medir(dentro, texto)
            return _vezes(e, Fraction(1, 2)), math.sqrt(f)
    raise ErroDeLeitura(f"Não entendi a unidade {texto}. Escreva como kN/m² ou MPa·√m.")


def _expoente(no: No, texto: str) -> Fraction:
    match no:
        case Numero(valor):
            return Fraction(valor)
        case Soma((("-", Numero(valor)),)):
            return -Fraction(valor)
        case Fracao(Numero(a), Numero(b)) if Fraction(b) != 0:
            return Fraction(a) / Fraction(b)
    raise ErroDeLeitura(f"O expoente da unidade {texto} precisa ser um número.")


def somar(a: Expoentes, b: Expoentes) -> Expoentes:
    return cast(Expoentes, tuple(x + y for x, y in zip(a, b, strict=True)))


def _vezes(a: Expoentes, n: Fraction) -> Expoentes:
    return cast(Expoentes, tuple(x * n for x in a))


elevar = _vezes
_SOBRESCRITO = str.maketrans("0123456789-", "⁰¹²³⁴⁵⁶⁷⁸⁹⁻")


def bonita(texto: str) -> str:
    """``kgf/cm^2`` → ``kgf/cm²``."""
    texto = re.sub(r"([A-Za-zμµ])(\d)", r"\1^\2", texto)
    texto = re.sub(r"\.(?=[A-Za-zμµ])", "·", texto)
    saida, i = "", 0
    while i < len(texto):
        if texto[i] == "^" and i + 1 < len(texto) and texto[i + 1].isdigit():
            fim = i + 1
            while fim < len(texto) and texto[fim].isdigit():
                fim += 1
            if texto[fim : fim + 1] not in (",", ".", "/"):
                saida += texto[i + 1 : fim].translate(_SOBRESCRITO)
                i = fim
                continue
        saida += "·" if texto[i] == "*" else texto[i]
        i += 1
    return saida


def unidade_das_potencias(e: Expoentes) -> str:
    """Um nome legível para uma grandeza que o Montador não tem: ``1/K``, ``MPa·√m``."""

    def potencia(letra: str, n: Fraction) -> str:
        if n == 1:
            return letra
        if n == Fraction(1, 2):
            return f"√{letra}"
        if n.denominator == 1:
            return letra + str(n.numerator).translate(_SOBRESCRITO)
        return f"{letra}^{round(float(n), 4)}".replace(".", ",")

    f, l_, t, c = e
    # Tensão vezes uma potência do comprimento: é como a mecânica da fratura escreve.
    if f == 1 and l_.denominator != 1 and t == 0 and c == 0:
        potencias = [("MPa", Fraction(1)), ("m", l_ + 2)]
    else:
        potencias = list(zip("NmsK", e, strict=True))
    cima = [potencia(x, n) for x, n in potencias if n > 0]
    baixo = [potencia(x, -n) for x, n in potencias if n < 0]
    escrito = "·".join(cima) or ("1" if baixo else "")
    if not baixo:
        return escrito
    return f"{escrito}/{baixo[0]}" if len(baixo) == 1 else f"{escrito}/({'·'.join(baixo)})"


# ---------------------------------------------------------------------------
# As grandezas do Montador
# ---------------------------------------------------------------------------

_SISTEMAS = (g.SISTEMA_SOLIDOS, g.SISTEMA_FLUIDOS, g.SISTEMA_TERMICO, g.SISTEMA_PROCESSOS)


def _fator_das_potencias(sistema: g.Sistema, e: Expoentes) -> float:
    valor = 1.0
    for base, potencia in zip(sistema.base_si, e, strict=True):
        valor *= base ** float(potencia)
    return valor


def grandeza_da_unidade(texto: str) -> str:
    """Acrescenta ao Montador a grandeza medida nesta unidade, e devolve a chave dela."""
    unidade = ler_unidade(texto)
    chave = PREFIXO + unidade.texto
    if chave not in g.EXPOENTES:
        cast(dict[str, Any], g.EXPOENTES)[chave] = unidade.expoentes
        g.ROTULOS_DAS_DIMENSOES[chave] = unidade.texto
    for sistema in _SISTEMAS:
        fixas = cast(dict[str, tuple[str, float]], sistema.fixas)
        if chave not in fixas:
            fixas[chave] = (
                unidade.texto, unidade.si / _fator_das_potencias(sistema, unidade.expoentes),
            )
    return chave


def expoentes_da(dimensao: str) -> Expoentes:
    return cast(Expoentes, tuple(Fraction(x) for x in g.EXPOENTES.get(dimensao, (0, 0, 0, 0))))


def dimensao_lida(dimensao: object, sistema: str) -> str | None:
    """A grandeza guardada num arquivo, se ela ainda vale nesta parte."""
    if not isinstance(dimensao, str):
        return None
    if dimensao.startswith(PREFIXO):
        try:
            return grandeza_da_unidade(dimensao.removeprefix(PREFIXO))
        except ErroDeLeitura:
            return None
    return dimensao if dimensao in g.dimensoes_do_sistema(sistema) else None


def dimensao_da_unidade(texto: str, sistema: str, preferida: str | None = None) -> str:
    """A grandeza do Montador medida nesta unidade; se não houver nenhuma, cria a da unidade."""
    if sistema == geral.GERAL:
        return str(g.PURO)
    unidade = ler_unidade(texto)
    iguais = dimensoes_com(unidade.expoentes, sistema)
    if preferida in iguais:
        return str(preferida)
    if unidade.texto == "°" and g.ANGULO in iguais:
        return str(g.ANGULO)
    return iguais[0] if iguais else grandeza_da_unidade(unidade.texto)


def dimensoes_com(e: Expoentes, sistema: str) -> list[str]:
    return [d for d in g.dimensoes_do_sistema(sistema) if expoentes_da(d) == e]


def coerente(dimensao: str, sistema: str) -> float:
    """Da base do programa para a unidade coerente da conta.

    Só difere de 1 na rotação: o programa guarda rpm, e em ``P = T·ω`` a conta precisa de rad/s.
    """
    s = g.sistema(sistema) or g.SISTEMA_SOLIDOS
    return float(s.fator_si(dimensao)) / _fator_das_potencias(s, expoentes_da(dimensao))


def conversao(texto: str, dimensao: str, sistema: str) -> tuple[float, float]:
    """``(fator, deslocamento)`` que levam um número nesta unidade para a base do programa."""
    if sistema == geral.GERAL:  # rótulo, não unidade
        return 1.0, 0.0
    unidade = ler_unidade(texto)
    if unidade.expoentes != expoentes_da(dimensao):
        rotulo = g.ROTULOS_DAS_DIMENSOES.get(dimensao, "").lower() or unidade_das_potencias(
            expoentes_da(dimensao)
        )
        raise ErroDeLeitura(f"{unidade.texto or 'Sem unidade'} não é unidade de {rotulo}.")
    s = g.sistema(sistema) or g.SISTEMA_SOLIDOS
    return unidade.si / s.fator_si(dimensao), (
        unidade.deslocamento if dimensao == g.TEMPERATURA else 0.0
    )


#: A unidade que a tela propõe para uma fórmula de unidade fixa, por grandeza.
_PROPOSTAS: dict[str, tuple[str, ...]] = {
    g.PURO: ("",),
    g.MEDIDA: ("mm", "cm", "m", "in"), g.COMPRIMENTO: ("mm", "cm", "m", "in", "ft"),
    g.DIAMETRO: ("mm", "cm", "m", "in"), g.ALTURA: ("m", "mm", "cm", "ft"),
    g.RUGOSIDADE: ("mm", "μm", "m"), g.MICRO: ("μm", "mm"),
    g.FORCA: ("N", "kN", "kgf", "tf", "lbf", "kip"),
    g.MOMENTO: ("N·mm", "N·m", "kN·m", "kN·cm", "kgf·m", "kgf·cm", "lbf·in"),
    g.DISTRIBUIDA: ("N/mm", "kN/m", "kN/cm", "kgf/m", "lbf/in"),
    g.TENSAO: ("MPa", "kPa", "GPa", "kgf/cm²", "kgf/mm²", "psi", "ksi"),
    g.MODULO: ("MPa", "GPa", "kgf/cm²", "psi", "ksi"),
    g.PRESSAO: ("kPa", "Pa", "MPa", "bar", "mca", "kgf/cm²", "psi"),
    g.POTENCIA: ("kW", "W", "cv", "hp"), g.ROTACAO: ("rpm", "rad/s"), g.ANGULO: ("°", "rad"),
    g.AREA: ("mm²", "cm²", "m²", "in²"), g.VOLUME: ("mm³", "cm³", "m³", "L"),
    g.INERCIA: ("mm⁴", "cm⁴", "m⁴"), g.MASSA: ("kg", "g", "t", "lb"),
    g.TEMPO: ("s", "min", "h"), g.MASSA_ESPECIFICA: ("kg/m³", "g/cm³"),
    g.VELOCIDADE: ("m/s", "km/h", "ft/s"), g.VAZAO: ("m³/h", "m³/s", "L/s", "L/min"),
    g.VAZAO_MASSICA: ("kg/s", "kg/h", "t/h"), g.VISCOSIDADE: ("Pa·s", "cP"),
    g.ACELERACAO: ("m/s²",), g.TEMPERATURA: ("°C", "K", "°F"), g.DIF_TEMPERATURA: ("K",),
    g.ENERGIA_ESPECIFICA: ("kJ/kg", "J/kg"), g.ENTROPIA_ESPECIFICA: ("kJ/(kg·K)", "J/(kg·K)"),
    g.CALOR_ESPECIFICO: ("kJ/(kg·K)", "J/(kg·K)"), g.CONDUTIVIDADE: ("W/(m·K)",),
    g.COEF_PELICULA: ("W/(m²·K)",), g.CONDUTANCIA: ("W/K", "kW/K"),
}


def rotulo(texto: str, sistema: str) -> str:
    """Como a unidade fica escrita: na parte Geral, o rótulo do jeito que veio."""
    if sistema == geral.GERAL:
        return " ".join(texto.split())[:20]
    return ler_unidade(texto).texto


def propostas(dimensao: str, sistema: str = "") -> tuple[str, ...]:
    """As unidades que a lista mostra primeiro. Quem precisar de outra escreve."""
    if sistema == geral.GERAL:
        return geral.ROTULOS
    if dimensao.startswith(PREFIXO):
        return (dimensao.removeprefix(PREFIXO),)
    return _PROPOSTAS.get(dimensao) or (unidade_das_potencias(expoentes_da(dimensao)),)
