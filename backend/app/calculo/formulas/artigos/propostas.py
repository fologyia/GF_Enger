"""O que cada letra costuma ser, para a pessoa confirmar em vez de preencher do zero.

Três fontes, nesta ordem: as letras do programa, um costume de escrita (``f_y`` é tensão, ``W`` pode
ser módulo resistente), e a própria fórmula: em ``σ = M/W``, com σ tensão e M momento, só um volume no
lugar de W fecha a unidade. O que sai daqui é proposta: a tela mostra, e quem escolhe é a pessoa.
"""

from __future__ import annotations

from collections.abc import Mapping
from fractions import Fraction
from functools import lru_cache

from app.calculo.formulas.artigos import conta, unidades
from app.calculo.formulas.artigos.arvore import Formula, Funcao, Letra, No, chave_da_letra, filhos
from core import montador_formula as mf
from core import montador_grandezas as g

#: Começo do nome → grandeza, nos sólidos. Vale para a letra com índice: f_yd, M_Rd, σ_max.
_PELO_COMECO = {
    "f": g.TENSAO, "S": g.TENSAO, "σ": g.TENSAO, "τ": g.TENSAO, "M": g.MOMENTO, "T": g.MOMENTO,
    "N": g.FORCA, "V": g.FORCA, "F": g.FORCA, "P": g.FORCA, "Q": g.FORCA, "R": g.FORCA,
    "A": g.AREA, "I": g.INERCIA, "J": g.INERCIA, "W": g.VOLUME, "Z": g.VOLUME,
    "E": g.MODULO, "G": g.MODULO, "L": g.COMPRIMENTO, "d": g.MEDIDA, "D": g.MEDIDA,
    "b": g.MEDIDA, "h": g.MEDIDA, "t": g.MEDIDA, "e": g.MEDIDA, "r": g.MEDIDA, "q": g.DISTRIBUIDA,
    "ω": g.ROTACAO, "θ": g.ANGULO,
}
#: Sem índice, só as que quase não mudam de sentido.
_SOZINHAS = {
    "σ": g.TENSAO, "τ": g.TENSAO, "ω": g.ROTACAO, "R": g.MEDIDA, "Z": g.VOLUME, "W": g.VOLUME,
    "S": g.TENSAO, "H": g.FORCA,
    "ε": g.PURO, "λ": g.PURO, "ν": g.PURO, "χ": g.PURO, "μ": g.PURO,
}
#: As que são número puro por definição: se a conta der unidade, há algo a conferir.
PURAS = frozenset("ελνχ")
_ANGULOS = frozenset("αβγθφψ")
_DE_ANGULO = ("sen", "cos", "tg")


@lru_cache(maxsize=2048)
def usual(nome: str, sistema: str) -> str | None:
    """O que a letra costuma ser nesta parte do programa. Nada quer dizer que ela não tem costume."""
    if nome.startswith("Δ") and len(nome) > 1 and nome[1] != "_":
        if nome[1] == "T":
            return (
                str(g.DIF_TEMPERATURA) if g.DIF_TEMPERATURA in g.dimensoes_do_sistema(sistema)
                else unidades.grandeza_da_unidade("°C")
            )
        return usual(nome[1:], sistema)
    conhecida = g.letras_conhecidas(sistema).get(chave_da_letra(nome))
    if conhecida is not None:
        return str(conhecida.dimensao)
    base, _, indice = nome.partition("_")
    if sistema == g.SISTEMA_SOLIDOS.chave:
        costume = (_PELO_COMECO if indice else _SOZINHAS).get(base)
        if costume:
            return str(costume)
    sugerida = mf.dimensao_sugerida(chave_da_letra(nome), sistema)
    if sugerida == g.PURO and indice:
        return usual(base, sistema)
    return str(sugerida) if sugerida != g.PURO else None


def _em_angulo(no: No, dentro: bool = False) -> set[str]:
    """As letras que são o ângulo de um seno, cosseno ou tangente."""
    if isinstance(no, Letra):
        return {no.nome} if dentro else set()
    achadas: set[str] = set()
    for filho in filhos(no):
        e_o_argumento = isinstance(no, Funcao) and no.nome in _DE_ANGULO
        if e_o_argumento and isinstance(filho, Letra):
            achadas.add(filho.nome)
        else:
            achadas |= {
                n for n in _em_angulo(filho, dentro or e_o_argumento)
                if not (dentro or e_o_argumento) or n[0] in _ANGULOS
            }
    return achadas


def propor(
    formula: Formula, sistema: str, ditas: Mapping[str, str], fixa: bool = False
) -> dict[str, str]:
    """A grandeza de cada letra de entrada. ``ditas`` são as que já estão escolhidas.

    Na fórmula de unidade fixa as unidades não precisam fechar: vale só o costume da letra.
    """
    angulos: set[str] = set()
    if g.ANGULO in g.dimensoes_do_sistema(sistema):
        angulos = _em_angulo(formula.direita)
        if formula.esquerda is not None:
            angulos |= _em_angulo(formula.esquerda)
    dimensoes = {
        nome: ditas.get(nome)
        or (g.ANGULO if nome in angulos else usual(nome, sistema))
        or g.PURO
        for nome in formula.letras
    }
    if fixa:
        return dimensoes
    livres = [nome for nome in formula.letras if nome not in ditas and nome not in angulos]
    alvo = ditas.get(formula.nome) or usual(formula.nome, sistema) if formula.nome else None
    if not livres or (formula.nome and alvo is None) or not formula.sinal:
        return dimensoes
    if _fecha(formula, dimensoes, alvo, sistema):
        return dimensoes
    trocas = [
        (nome, nova)
        for nome in livres
        for nova in _que_fecham(formula, dimensoes, nome, alvo, sistema)
    ]
    sem_costume = [x for x in trocas if dimensoes[x[0]] == g.PURO]
    do_programa = [x for x in trocas if not x[1].startswith(unidades.PREFIXO) and x[1] != g.PURO]
    for grupo in ([x for x in sem_costume if x in do_programa], sem_costume, do_programa):
        if len(grupo) == 1:
            dimensoes[grupo[0][0]] = grupo[0][1]
        if grupo:  # mais de uma letra serviria: quem sabe é a pessoa
            break
    return dimensoes


def _que_fecham(
    formula: Formula, dimensoes: Mapping[str, str], nome: str, alvo: str | None, sistema: str
) -> list[str]:
    """As grandezas que, só nesta letra, fazem a unidade da fórmula fechar."""
    if alvo is not None:
        # Num produto, a potência da letra sai de duas medidas, e a unidade que falta é conta direta.
        medidas = {n: unidades.expoentes_da(d) for n, d in dimensoes.items()}
        pura, _ = conta.problemas(formula, {**medidas, nome: unidades.SEM_UNIDADE}, sistema)
        comprida, _ = conta.problemas(
            formula, {**medidas, nome: unidades.expoentes_da(g.COMPRIMENTO)}, sistema
        )
        if pura is not None and comprida is not None and comprida[1] != pura[1]:
            falta = unidades.somar(
                unidades.expoentes_da(alvo), unidades.elevar(pura, Fraction(-1))
            )
            falta = unidades.elevar(falta, 1 / (comprida[1] - pura[1]))
            iguais = unidades.dimensoes_com(falta, sistema)
            nova = iguais[0] if iguais else unidades.grandeza_da_unidade(
                unidades.unidade_das_potencias(falta)
            )
            return [nova] if _fecha(formula, {**dimensoes, nome: nova}, alvo, sistema) else []
    return [
        candidata for candidata in _candidatas(sistema)
        if _fecha(formula, {**dimensoes, nome: candidata}, alvo, sistema)
    ]


@lru_cache(maxsize=8)
def _candidatas(sistema: str) -> tuple[str, ...]:
    """Uma grandeza para cada unidade diferente, na ordem em que a parte as mostra."""
    vistas: dict[unidades.Expoentes, str] = {}
    for d in g.dimensoes_do_sistema(sistema):
        vistas.setdefault(unidades.expoentes_da(d), d)
    return tuple(vistas.values())


def _fecha(formula: Formula, dimensoes: Mapping[str, str], alvo: str | None, sistema: str) -> bool:
    medidas = {n: unidades.expoentes_da(d) for n, d in dimensoes.items()}
    expoentes, problemas = conta.problemas(formula, medidas, sistema)
    return not problemas and (alvo is None or expoentes == unidades.expoentes_da(alvo))
