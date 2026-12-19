"""A fórmula como árvore: o que todos os formatos de entrada produzem.

O sympy reordena a conta assim que a recebe (``q*L^2/8`` vira ``L²·q/8``), e a fórmula desenhada
deixaria de parecer com a do artigo. A árvore guarda a ordem e o desenho de quem escreveu; dela saem o
texto, o LaTeX, a conta e a conferência de unidades.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from functools import lru_cache

import sympy as sp


class ErroDeLeitura(ValueError):
    """O que impede de ler a fórmula, em palavras de quem digitou."""


@dataclass(frozen=True)
class Numero:
    texto: str  # com ponto decimal: "0.5", "1e-3"


@dataclass(frozen=True)
class Letra:
    nome: str


@dataclass(frozen=True)
class Constante:
    nome: str  # "pi" ou "e"


@dataclass(frozen=True)
class Soma:
    partes: tuple[tuple[str, No], ...]  # ("+" ou "-", parcela)


@dataclass(frozen=True)
class Produto:
    fatores: tuple[No, ...]


@dataclass(frozen=True)
class Fracao:
    cima: No
    baixo: No


@dataclass(frozen=True)
class Potencia:
    base: No
    expoente: No


@dataclass(frozen=True)
class Funcao:
    nome: str
    argumentos: tuple[No, ...]


@dataclass(frozen=True)
class Comparacao:
    """``a <= b`` ou a faixa ``a < x <= b``."""

    partes: tuple[No, ...]
    sinais: tuple[str, ...]


@dataclass(frozen=True)
class Faixa:
    """Uma conta para cada condição; a última, sem condição, vale nos outros casos."""

    casos: tuple[tuple[No, Comparacao | None], ...]


No = Numero | Letra | Constante | Soma | Produto | Fracao | Potencia | Funcao | Comparacao | Faixa

#: As funções que a conta conhece, com quantos argumentos cada uma aceita (mínimo e máximo).
FUNCOES: dict[str, tuple[int, int]] = {
    "raiz": (1, 2),  # raiz(x) ou raiz(x; n)
    "sen": (1, 1),
    "cos": (1, 1),
    "tg": (1, 1),
    "asen": (1, 1),
    "acos": (1, 1),
    "atg": (1, 1),
    "senh": (1, 1),
    "cosh": (1, 1),
    "tgh": (1, 1),
    "exp": (1, 1),
    "ln": (1, 1),
    "log10": (1, 1),
    "abs": (1, 1),
    "min": (2, 20),
    "max": (2, 20),
}


@dataclass(frozen=True)
class Formula:
    """``nome = direita``, ``esquerda <= direita``, uma equação, ou só um valor."""

    direita: No
    esquerda: No | None = None
    sinal: str = ""  # "", "=", "<=" ou ">="
    nome: str = ""  # em M = q·L²/8, a letra do resultado
    letras: tuple[str, ...] = ()  # na ordem de quem escreveu, sem o nome do resultado

    @property
    def tem_valor(self) -> bool:
        return not self.sinal or bool(self.nome)


def filhos(no: No) -> Iterator[No]:
    match no:
        case Soma(partes):
            yield from (p for _, p in partes)
        case Produto(fatores):
            yield from fatores
        case Fracao(a, b) | Potencia(a, b):
            yield a
            yield b
        case Funcao(_, argumentos):
            yield from argumentos
        case Comparacao(partes):
            yield from partes
        case Faixa(casos):
            for valor, condicao in casos:
                yield valor
                if condicao is not None:
                    yield condicao


def letras_de(*nos: No | None) -> tuple[str, ...]:
    """As letras, sem repetir, na ordem em que aparecem."""
    achadas: dict[str, None] = {}

    def andar(no: No) -> None:
        if isinstance(no, Letra):
            achadas.setdefault(no.nome)
        for filho in filhos(no):
            andar(filho)

    for no in nos:
        if no is not None:
            andar(no)
    return tuple(achadas)


def trocar(no: No, troca: Callable[[str], No | None]) -> No:
    """A mesma conta com letras trocadas por outra conta (ou por outra letra)."""

    def andar(x: No) -> No:
        match x:
            case Letra(nome):
                return troca(nome) or x
            case Soma(partes):
                return Soma(tuple((s, andar(p)) for s, p in partes))
            case Produto(fatores):
                return Produto(tuple(andar(f) for f in fatores))
            case Fracao(a, b):
                return Fracao(andar(a), andar(b))
            case Potencia(a, b):
                return Potencia(andar(a), andar(b))
            case Funcao(nome, argumentos):
                return Funcao(nome, tuple(andar(a) for a in argumentos))
            case Comparacao(partes, sinais):
                return Comparacao(tuple(andar(p) for p in partes), sinais)
            case Faixa(casos):
                return Faixa(tuple(
                    (andar(v), None if c is None else _comparacao(andar(c))) for v, c in casos
                ))
            case _:
                return x

    return andar(no)


def _comparacao(no: No) -> Comparacao:
    assert isinstance(no, Comparacao)
    return no


def montar(esquerda: No | None, sinal: str, direita: No) -> Formula:
    """Junta os dois lados e descobre o nome do resultado."""
    if esquerda is None:
        return Formula(direita, letras=letras_de(direita))
    if sinal == "=" and isinstance(esquerda, Letra) and esquerda.nome not in letras_de(direita):
        return Formula(direita, esquerda, sinal, esquerda.nome, letras_de(direita))
    if sinal == "=" and isinstance(direita, Letra) and direita.nome not in letras_de(esquerda):
        # "q·L²/8 = M": é a mesma fórmula, com o resultado escrito do outro lado.
        return Formula(esquerda, direita, sinal, direita.nome, letras_de(esquerda))
    return Formula(direita, esquerda, sinal, letras=letras_de(esquerda, direita))


def renomear(formula: Formula, de: str, para: str) -> Formula:
    """Troca uma letra pela outra nos dois lados e no nome do resultado."""

    def troca(nome: str) -> No | None:
        return Letra(para) if nome == de else None

    return replace(
        formula,
        direita=trocar(formula.direita, troca),
        esquerda=None if formula.esquerda is None else trocar(formula.esquerda, troca),
        nome=para if formula.nome == de else formula.nome,
        letras=tuple(para if x == de else x for x in formula.letras),
    )


# ---------------------------------------------------------------------------
# O nome das letras
# ---------------------------------------------------------------------------

#: A letra grega e o nome dela no sympy (que é também o do LaTeX).
GREGAS = {
    "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "varepsilon", "ζ": "zeta",
    "η": "eta", "θ": "theta", "ι": "iota", "κ": "kappa", "λ": "lambda", "μ": "mu", "ν": "nu",
    "ξ": "xi", "ρ": "rho", "σ": "sigma", "τ": "tau", "υ": "upsilon", "φ": "phi", "χ": "chi",
    "ψ": "psi", "ω": "omega", "Γ": "Gamma", "Δ": "Delta", "Θ": "Theta", "Λ": "Lambda", "Ξ": "Xi",
    "Π": "Pi", "Σ": "Sigma", "Υ": "Upsilon", "Φ": "Phi", "Ψ": "Psi", "Ω": "Omega",
}
GREGA_DO_NOME = {nome: letra for letra, nome in GREGAS.items()} | {"epsilon": "ε"}
#: Desenhos diferentes da mesma letra.
_MESMA_LETRA = {"ϵ": "ε", "ϕ": "φ", "ϑ": "θ", "ϱ": "ρ", "ς": "σ", "ϖ": "ω", "µ": "μ", "∆": "Δ"}
#: O acento em cima da letra (x̄, ṁ), com o comando do LaTeX.
ACENTOS = {"\u0304": "bar", "\u0307": "dot", "\u0308": "ddot", "\u0302": "hat", "\u0303": "tilde"}
ACENTO_DO_COMANDO = {
    "bar": "\u0304", "overline": "\u0304", "dot": "\u0307", "ddot": "\u0308",
    "hat": "\u0302", "widehat": "\u0302", "tilde": "\u0303", "widetilde": "\u0303",
}
MAXIMO_DO_NOME = 40


def nome_da_letra(texto: str) -> str:
    """O nome como aparece na tela: ``sigma_max`` e ``σ_max`` são a mesma letra."""
    texto = "".join(_MESMA_LETRA.get(c, c) for c in unicodedata.normalize("NFC", texto))
    texto = texto.replace("’", "'").replace("′", "'")
    base, *indices = texto.split("_")
    base = GREGA_DO_NOME.get(base, base)
    simples = re.fullmatch(r"([^\W\d_])(\d+)", base)
    if simples:  # d1 é d_1
        base, indices = simples[1], [simples[2], *indices]
    nome = "_".join([base, *(GREGA_DO_NOME.get(i, i) for i in indices if i)])
    if len(nome) > MAXIMO_DO_NOME:
        raise ErroDeLeitura(f"O nome {nome[:20]}… é grande demais para uma letra.")
    return nome


def _latex_da_base(base: str) -> str:
    corpo = base.rstrip("'")
    pedacos: list[str] = []
    for c in unicodedata.normalize("NFD", corpo):
        if c in ACENTOS and pedacos:
            pedacos[-1] = f"\\{ACENTOS[c]}{{{pedacos[-1]}}}"
        elif unicodedata.combining(c) and pedacos:  # o acento da língua: á continua á
            pedacos[-1] = unicodedata.normalize("NFC", pedacos[-1] + c)
        else:
            pedacos.append(f"\\{GREGAS[c]}" if c in GREGAS else c)
    saida = ""
    for pedaco in pedacos:
        # \Delta seguido de letra precisa do espaço; \Delta\sigma, não.
        espaco = re.search(r"\\[A-Za-z]+$", saida) and pedaco[0].isalpha()
        saida += (" " if espaco else "") + pedaco
    return saida + "'" * (len(base) - len(corpo))


def latex_do_nome(nome: str) -> str:
    """``σ_max`` → ``\\sigma_{max}``."""
    base, *indices = nome.split("_")
    if not indices:
        return _latex_da_base(base)
    return f"{_latex_da_base(base)}_{{{','.join(_latex_da_base(i) for i in indices)}}}"


#: O nome na tela de cada chave já usada: os relatórios recebem só a chave.
NOME_DA_CHAVE: dict[str, str] = {}


@lru_cache(maxsize=4096)
def chave_da_letra(nome: str, com_sinal: bool = False, marca: str = "") -> str:
    """O nome do símbolo no motor.

    Letra simples usa a mesma chave das letras do Montador (``S_y``, ``sigma``): é assim que a mesma
    letra vale nos dois. Duas situações pedem chave própria, com o LaTeX entre chaves, que o sympy
    desenha como está: a letra que pode ser negativa, porque no motor o sinal é da chave, e a que
    mede outra coisa (``marca``), porque lá a grandeza também é da chave.
    """
    latex = latex_do_nome(nome)
    if not com_sinal and not marca:
        ascii_ = "_".join(GREGAS.get(p, p) for p in nome.split("_"))
        if re.fullmatch(r"[A-Za-z][A-Za-z0-9]*(_[A-Za-z0-9]+)*", ascii_) and not re.fullmatch(
            r"lc_\d+|[^_]+_lc\d+", ascii_  # nome que o motor usa para cortar laços
        ):
            desenho = str(sp.latex(sp.Symbol(ascii_)))
            if _sem_enfeite(desenho) == _sem_enfeite(latex):
                return NOME_DA_CHAVE.setdefault(ascii_, nome) and ascii_
    # Nada do que distingue as chaves aparece no desenho: ocupa zero e não tem tinta.
    distincao = (rf"\rlap{{\phantom{{\text{{{marca}}}}}}}" if marca else "") + "{}" * com_sinal
    chave = f"{{{latex}{distincao}}}"
    NOME_DA_CHAVE.setdefault(chave, nome)
    return chave


def _sem_enfeite(latex: str) -> str:
    return re.sub(r"[\s,{}]", "", latex)


def nome_livre(nome: str, ocupados: set[str]) -> str:
    """``M`` → ``M_2``; ``M_2`` ocupado → ``M_3``; ``σ_b`` → ``σ_b_2``."""
    base, n = nome, 2
    achado = re.fullmatch(r"(.+)_(\d+)", nome)
    if achado:
        base, n = achado[1], int(achado[2]) + 1
    while f"{base}_{n}" in ocupados:
        n += 1
    return f"{base}_{n}"
