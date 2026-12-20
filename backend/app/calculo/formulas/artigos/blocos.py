"""Os dois blocos da prancheta de fórmulas: **Fórmula de artigo** e **Comparar**.

Entram no mesmo motor do Montador (``mb.registrar``), com as bolinhas nascendo das letras da fórmula
(``mb.PORTAS_VARIAVEIS``). O que a pessoa disse sobre as letras fica nas opções do bloco, em texto,
porque é assim que o grafo as guarda:

- ``texto``: a fórmula, no formato do leitor;
- ``letras``: JSON ``{nome: {dim, nome, sinal, uni}}``, só com o que foi escolhido;
- ``fixa``: ``"1"`` na fórmula que só vale com cada letra numa unidade certa. Ali a conta é feita nas
  unidades do artigo, e o bloco converte na entrada e na saída.
"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from fractions import Fraction
from functools import lru_cache
from typing import Any

import sympy as sp

from app.calculo.formulas.artigos import conta, geral, unidades
from app.calculo.formulas.artigos.arvore import (
    ErroDeLeitura,
    Formula,
    chave_da_letra,
    nome_da_letra,
)
from app.calculo.formulas.artigos.escrita import latex_da_formula, texto_da_formula
from app.calculo.formulas.artigos.leitor import Duvida, ler_com_duvidas
from app.calculo.formulas.artigos.propostas import PURAS, propor, usual
from core import montador_blocos as mb
from core import montador_grandezas as g
from core.montador_blocos import CONDICAO, VALOR, Bloco, Condicao, Contexto, Opcao, Porta
from core.montador_grandezas import Grandeza

FORMULA_DE_ARTIGO = "formula_artigo"
COMPARAR = "comparar_artigo"
#: Dentro da fórmula salva: uma porta só para a letra que várias fórmulas usam.
PASSAGEM = "passagem_artigo"
TIPOS = (FORMULA_DE_ARTIGO, COMPARAR)

MENOR, MAIOR = "Menor valor", "Maior valor"
MEDIA, ESCOLHIDO = "Média", "Um deles"
MODOS = (MENOR, MAIOR, MEDIA, ESCOLHIDO)
#: O que cada critério passa adiante, dito na frase do bloco.
NOME_DO_COMPARAR = "x_ad"


@dataclass(frozen=True)
class Atributos:
    """O que a pessoa disse de uma letra. Vazio: o programa propõe."""

    dimensao: str | None = None
    nome: str = ""
    sinal: bool | None = None
    unidade: str | None = None  # só na fórmula de unidade fixa
    #: A grandeza é proposta do programa, e não escolha: pode mudar quando entra outra fórmula.
    proposta: bool = False


@dataclass(frozen=True)
class Leitura:
    """A fórmula lida, com a grandeza e a unidade de cada letra já decididas."""

    formula: Formula
    duvidas: tuple[Duvida, ...]
    sistema: str
    fixa: bool
    atributos: Mapping[str, Atributos] = field(default_factory=dict)
    dimensoes: Mapping[str, str] = field(default_factory=dict)
    problemas: tuple[str, ...] = ()
    avisos: tuple[str, ...] = ()

    @property
    def resultado(self) -> str:
        return self.formula.nome

    def unidade(self, nome: str) -> str:
        """A unidade em que a fórmula usa a letra, quando ela é de unidade fixa."""
        escolhida = self.atributos.get(nome, Atributos()).unidade
        return unidades.propostas(self.dimensoes[nome])[0] if escolhida is None else escolhida

    def grandeza(self, nome: str) -> Grandeza:
        return grandeza(
            nome, self.dimensoes[nome], self.sistema, self.atributos.get(nome, Atributos()),
            resultado=nome == self.formula.nome,
        )


def ler_atributos(texto: object) -> dict[str, Atributos]:
    """Dado ruim vira nada, sem quebrar a tela."""
    try:
        dados = json.loads(str(texto or "{}"))
    except ValueError:
        return {}
    if not isinstance(dados, Mapping):
        return {}
    lidos = {}
    for nome, item in dados.items():
        if isinstance(item, Mapping):
            lidos[str(nome)] = Atributos(
                str(item["dim"]) if item.get("dim") else None,
                str(item.get("nome") or "")[:120],
                item["sinal"] if isinstance(item.get("sinal"), bool) else None,
                str(item["uni"]) if isinstance(item.get("uni"), str) else None,
                item.get("prop") is True,
            )
    return lidos


def gravar_atributos(atributos: Mapping[str, Atributos]) -> str:
    dados = {}
    for nome, a in sorted(atributos.items()):
        item = {
            "dim": a.dimensao, "nome": a.nome or None, "sinal": a.sinal, "uni": a.unidade,
            "prop": True if a.proposta and a.dimensao else None,
        }
        item = {k: v for k, v in item.items() if v is not None}
        if item:
            dados[nome] = item
    return json.dumps(dados, ensure_ascii=False, sort_keys=True)


def _conhecida(nome: str, sistema: str) -> Grandeza | None:
    return g.letras_conhecidas(sistema).get(chave_da_letra(nome))


def grandeza(
    nome: str, dimensao: str, sistema: str, atributos: Atributos, *, resultado: bool = False
) -> Grandeza:
    """A letra no motor. O resultado pode ser negativo: quem diz o sinal é a conta."""
    sinal = resultado if atributos.sinal is None else atributos.sinal
    igual_ao_costume = dimensao == (usual(nome, sistema) or g.PURO)
    marca = "" if igual_ao_costume else dimensao.removeprefix(unidades.PREFIXO)
    chave = chave_da_letra(nome, marca=marca)
    if sinal and g.simbolo_de(chave).is_positive:
        chave = chave_da_letra(nome, True, marca)
    conhecida = _conhecida(nome, sistema)
    if atributos.nome:
        descricao = atributos.nome
    elif conhecida is not None and conhecida.dimensao == dimensao:
        descricao = conhecida.nome
    else:
        descricao = nome
    return Grandeza(
        chave, nome, descricao, dimensao,
        "Letra da sua fórmula. Diga o que ela é no painel de variáveis.",
        zero_ok=True, sinal_livre=sinal,
    )


@lru_cache(maxsize=512)
def ler(texto: str, letras: str, fixa: str, sistema: str) -> Leitura:
    """A fórmula com as grandezas decididas. Levanta ``ErroDeLeitura``."""
    formula, duvidas = ler_com_duvidas(texto)
    atributos = ler_atributos(letras)
    e_fixa = fixa == "1" or sistema == geral.GERAL  # na Geral, a unidade é sempre rótulo da letra
    ditas = {
        nome: d for nome, a in atributos.items()
        if (d := unidades.dimensao_lida(a.dimensao, sistema)) is not None
    }
    dimensoes = propor(formula, sistema, ditas, e_fixa)
    medidas = {n: unidades.expoentes_da(d) for n, d in dimensoes.items()}
    expoentes, problemas = (None, []) if e_fixa else conta.problemas(formula, medidas, sistema)
    avisos: list[str] = []
    if formula.nome:
        dita = ditas.get(formula.nome)
        costume = usual(formula.nome, sistema)
        if expoentes is None:  # unidade fixa, ou conta que não fecha: vale o que a pessoa disse
            dimensoes[formula.nome] = dita or costume or g.PURO
        else:
            iguais = unidades.dimensoes_com(expoentes, sistema)
            dimensoes[formula.nome] = next(
                (d for d in (dita, costume) if d and unidades.expoentes_da(d) == expoentes),
                iguais[0] if iguais
                else unidades.grandeza_da_unidade(unidades.unidade_das_potencias(expoentes)),
            )
            if any(x.denominator > 2 for x in expoentes):
                avisos.append(
                    "A unidade desta conta não fecha em nada conhecido: parece fórmula empírica. "
                    "Marque que ela só vale nas unidades do artigo e diga a unidade de cada letra."
                )
            elif (
                costume
                and (costume != g.PURO or formula.nome in PURAS)
                and unidades.expoentes_da(costume) != expoentes
            ):
                avisos.append(
                    f"{formula.nome} costuma ser {g.ROTULOS_DAS_DIMENSOES[costume].lower()}, e esta "
                    f"conta dá {conta.nome_da_unidade(expoentes, sistema)}. Confira a fórmula ou a "
                    "grandeza das letras."
                )
    if not e_fixa and any(d == g.ROTACAO for d in dimensoes.values()):
        avisos.append(
            "Nesta fórmula a rotação entra na conta em rad/s. Se a do artigo é em rpm, marque que "
            "ela só vale nas unidades do artigo."
        )
    return Leitura(
        formula, tuple(duvidas), sistema, e_fixa, atributos, dimensoes, tuple(problemas),
        tuple(avisos),
    )


def leitura_das_opcoes(opcoes: Mapping[str, Any]) -> Leitura:
    return ler(
        str(opcoes.get("texto", "")), str(opcoes.get("letras", "")), str(opcoes.get("fixa", "")),
        str(opcoes.get("sistema", g.SISTEMA_SOLIDOS.chave)),
    )


# ---------------------------------------------------------------------------
# Fórmula de artigo
# ---------------------------------------------------------------------------


def _portas_da_formula(
    opcoes: Mapping[str, Any],
) -> tuple[tuple[Porta, ...], tuple[Porta, ...]]:
    try:
        lida = leitura_das_opcoes(opcoes)
    except ErroDeLeitura:
        return (), ()
    entradas = tuple(
        Porta(nome, nome, VALOR, lida.dimensoes[nome]) for nome in lida.formula.letras
    )
    saidas: list[Porta] = []
    if lida.formula.tem_valor:
        dimensao = lida.dimensoes.get(lida.resultado, g.PURO)
        saidas.append(Porta("saida", lida.resultado or "Valor", VALOR, dimensao))
    if lida.formula.sinal:
        saidas.append(Porta("condicao", "Condição", CONDICAO))
    return entradas, tuple(saidas)


def valor_na_formula(lida: Leitura, nome: str, valor: sp.Expr) -> sp.Expr:
    """Da base do programa para o número que a fórmula espera."""
    if not lida.fixa:
        fator = unidades.coerente(lida.dimensoes[nome], lida.sistema)
        return valor if fator == 1.0 else valor * _exato(fator)
    fator, deslocamento = unidades.conversao(
        lida.unidade(nome), lida.dimensoes[nome], lida.sistema
    )
    return (valor - _exato(deslocamento)) / _exato(fator)


def valor_no_programa(lida: Leitura, nome: str, valor: sp.Expr) -> sp.Expr:
    if not lida.fixa:
        fator = unidades.coerente(lida.dimensoes[nome], lida.sistema)
        return valor if fator == 1.0 else valor / _exato(fator)
    fator, deslocamento = unidades.conversao(
        lida.unidade(nome), lida.dimensoes[nome], lida.sistema
    )
    return valor * _exato(fator) + _exato(deslocamento)


@lru_cache(maxsize=256)
def _exato(numero: float) -> sp.Expr:
    """A fração, quando ela é o número: 1/1000 e π/30 não levam ruído para a fórmula geral."""
    if numero == 0.0:
        return sp.S.Zero
    for vezes, simbolo in ((1.0, sp.S.One), (math.pi, sp.pi)):
        valor = numero / vezes
        for fracao in (Fraction(valor).limit_denominator(10**5), Fraction(f"{valor:.9g}")):
            if fracao and abs(float(fracao) / valor - 1.0) < 1e-14:
                return sp.Rational(fracao.numerator, fracao.denominator) * simbolo
    return sp.Float(numero)


def nome_curto(texto: str, limite: int = 60) -> str:
    return texto if len(texto) <= limite else f"{texto[: limite - 1]}…"


def _calcular_formula(c: Contexto) -> dict[str, Any]:
    lida = leitura_das_opcoes(c.opcoes)
    formula = lida.formula
    c.alertas.extend(f"{nome_curto(texto_da_formula(formula))}: {x}" for x in lida.problemas)
    letras = {
        nome: valor_na_formula(lida, nome, c.letra(lida.grandeza(nome), nome))
        for nome in formula.letras
    }
    direita = conta.em_sympy(formula.direita, letras)
    nome = str(c.opcoes.get("titulo") or "") or nome_curto(texto_da_formula(formula))
    saida: dict[str, Any] = {}
    if formula.nome:
        direita = valor_no_programa(lida, formula.nome, direita)
        esquerda, limite = direita, c.letra(lida.grandeza(formula.nome))
    elif formula.esquerda is not None:
        esquerda, limite = conta.em_sympy(formula.esquerda, letras), direita
        if formula.sinal == ">=":
            esquerda, limite = limite, esquerda
    else:
        return {"saida": direita}
    if formula.tem_valor:
        saida["saida"] = direita
    saida["condicao"] = [
        Condicao(
            nome, "Fórmula de artigo", esquerda, limite, latex_da_formula(formula),
            igualdade=formula.sinal == "=",
        )
    ]
    return saida


def _face(opcoes: Mapping[str, str]) -> str:
    return str(opcoes.get("texto", ""))


# ---------------------------------------------------------------------------
# Comparar
# ---------------------------------------------------------------------------


def nome_do_comparar(opcoes: Mapping[str, Any]) -> str:
    try:
        return nome_da_letra(str(opcoes.get("nome") or NOME_DO_COMPARAR))
    except ErroDeLeitura:
        return NOME_DO_COMPARAR


def _dimensao_do_comparar(opcoes: Mapping[str, Any]) -> str:
    sistema = str(opcoes.get("sistema", g.SISTEMA_SOLIDOS.chave))
    return unidades.dimensao_lida(opcoes.get("dimensao"), sistema) or g.PURO


def _portas_do_comparar(
    opcoes: Mapping[str, Any],
) -> tuple[tuple[Porta, ...], tuple[Porta, ...]]:
    dimensao = _dimensao_do_comparar(opcoes)
    return (
        (Porta("valores", "Valores", VALOR, dimensao, varias=True),),
        (
            Porta("saida", nome_do_comparar(opcoes), VALOR, dimensao),
            Porta("condicao", "Condição", CONDICAO),
        ),
    )


def indice_do_escolhido(opcoes: Mapping[str, Any], quantos: int) -> int:
    texto = str(opcoes.get("indice") or "0")
    indice = int(texto) if texto.isdigit() else 0
    return min(indice, max(quantos - 1, 0))


def valor_do_comparar(opcoes: Mapping[str, Any], valores: Sequence[sp.Expr]) -> sp.Expr:
    modo = opcoes.get("modo", MENOR)
    if modo == MAIOR:
        return sp.Max(*valores)
    if modo == MEDIA:
        return sp.Add(*valores) / len(valores)
    if modo == ESCOLHIDO:
        return valores[indice_do_escolhido(opcoes, len(valores))]
    return sp.Min(*valores)


def _calcular_comparar(c: Contexto) -> dict[str, Any]:
    valores = list(c.ligados.get("valores") or ())
    if len(valores) < 2:
        raise mb.ErroDeBloco("Ligue aqui o resultado de duas fórmulas ou mais.")
    modo = c.opcoes.get("modo", MENOR)
    valor = valor_do_comparar(c.opcoes, valores)
    nome = nome_do_comparar(c.opcoes)
    sistema = str(c.opcoes.get("sistema", g.SISTEMA_SOLIDOS.chave))
    letra = c.letra(
        grandeza(nome, _dimensao_do_comparar(c.opcoes), sistema, Atributos(nome=_DO_MODO[modo]),
                 resultado=True)
    )
    return {
        "saida": valor,
        "condicao": [
            Condicao(f"{nome}: {modo.lower()} entre {len(valores)} fórmulas", "Comparar", valor,
                     letra, sp.latex(letra), igualdade=True)
        ],
    }


def _da_passagem(opcoes: Mapping[str, Any]) -> Grandeza:
    nome = nome_da_letra(str(opcoes.get("nome") or NOME_DO_COMPARAR))
    sistema = str(opcoes.get("sistema", g.SISTEMA_SOLIDOS.chave))
    dimensao = unidades.dimensao_lida(opcoes.get("dimensao"), sistema) or g.PURO
    atributos = ler_atributos(opcoes.get("letras")).get(nome, Atributos())
    return grandeza(nome, dimensao, sistema, atributos)


def _portas_da_passagem(
    opcoes: Mapping[str, Any],
) -> tuple[tuple[Porta, ...], tuple[Porta, ...]]:
    try:
        letra = _da_passagem(opcoes)
    except ErroDeLeitura:
        return (), ()
    return (
        (Porta("valor", letra.texto, VALOR, letra.dimensao),),
        (Porta("saida", letra.texto, VALOR, letra.dimensao),),
    )


def _calcular_passagem(c: Contexto) -> dict[str, Any]:
    return {"saida": c.letra(_da_passagem(c.opcoes), "valor")}


_DO_MODO = {
    MENOR: "Menor valor entre as fórmulas", MAIOR: "Maior valor entre as fórmulas",
    MEDIA: "Média das fórmulas", ESCOLHIDO: "Valor da fórmula escolhida",
}

BLOCOS: tuple[Bloco, ...] = (
    Bloco(
        FORMULA_DE_ARTIGO, "Fórmula de artigo", mb.GRUPO_OUTROS,
        "Uma fórmula digitada ou colada, com faixa, mínimo e máximo e unidade fixa.",
        "y = f(x)", (), (), _calcular_formula, face=_face, dominio="artigos",
    ),
    Bloco(
        COMPARAR, "Comparar", mb.GRUPO_OUTROS,
        "Recebe o mesmo resultado de duas fórmulas ou mais e passa adiante o que você escolher.",
        "menor, maior, média ou um deles",
        (Porta("valores", "Valores", VALOR, None, varias=True),),
        (Porta("saida", "Valor", VALOR),),
        _calcular_comparar,
        opcoes=(
            Opcao("modo", "O que passa adiante", "O valor que segue para as próximas fórmulas.",
                  MODOS, MENOR),
        ),
        dominio="artigos",
    ),
    Bloco(
        PASSAGEM, "Entrada da fórmula", mb.GRUPO_OUTROS,
        "Leva uma letra às fórmulas que a usam.", "", (), (), _calcular_passagem,
        dominio="artigos",
    ),
)


def registrar() -> None:
    """Acrescenta os blocos ao motor. O domínio próprio os deixa fora da biblioteca do Montador:
    lá as fórmulas chegam salvas e identificadas."""
    mb.registrar(BLOCOS)
    mb.PORTAS_VARIAVEIS[FORMULA_DE_ARTIGO] = _portas_da_formula
    mb.PORTAS_VARIAVEIS[COMPARAR] = _portas_do_comparar
    mb.PORTAS_VARIAVEIS[PASSAGEM] = _portas_da_passagem
