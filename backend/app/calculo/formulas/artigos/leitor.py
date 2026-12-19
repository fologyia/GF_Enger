"""O texto digitado vira a árvore da fórmula.

Como o leitor do núcleo (``core/montador_formula.py``), só conhece números, letras, operadores e uma
lista curta de funções: nada passa por ``eval`` nem por ``sympify``, porque o texto fica guardado em
arquivos que circulam. A mais que o do núcleo, aceita:

- faixa: ``se(λ <= 1,5; 0,658^(λ^2); 0,877/λ^2)``, com quantas condições precisar;
- ``min(a; b)`` e ``max(a; b)``, raiz de qualquer ordem, módulo entre barras;
- ``L²``, ``√(x)``, ``2q`` e ``a < x <= b``.

O que tem mais de uma leitura possível é lido de um jeito e vira **dúvida**: quem digitou confirma.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from app.calculo.formulas.artigos.arvore import (
    FUNCOES,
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
    montar,
    nome_da_letra,
)

MAXIMO_DE_CARACTERES = 2000
_MAXIMO_DE_FICHAS = 800
_PROFUNDIDADE = 40

MENOR_IGUAL, MAIOR_IGUAL, MENOR, MAIOR, IGUAL = "<=", ">=", "<", ">", "="
_COMPARACOES = (MENOR_IGUAL, MAIOR_IGUAL, MENOR, MAIOR)

_SOBRESCRITOS = dict(zip("⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ", "0123456789+-n", strict=True))
_SUBSCRITOS = dict(zip("₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢₖₗₘₙₒₚᵣₛₜᵤᵥₓ", "0123456789aehiklmnoprstuvx", strict=True))
_TROCAS = {
    "×": "*", "·": "*", "∙": "*", "⋅": "*", "∗": "*", "÷": "/", "∕": "/", "⁄": "/",
    "−": "-", "–": "-", "—": "-", "‐": "-", "‑": "-", "≤": "<=", "≦": "<=", "⩽": "<=", "≥": ">=",
    "≧": ">=", "⩾": ">=", "[": "(", "]": ")", "{": "(", "}": ")", "∣": "|",
}
_SINAIS_DUPLOS = {"<=": MENOR_IGUAL, "=<": MENOR_IGUAL, ">=": MAIOR_IGUAL, "=>": MAIOR_IGUAL, "**": "^"}
#: Outros jeitos de escrever as funções.
APELIDOS = {
    "sqrt": "raiz", "root": "raiz", "sin": "sen", "tan": "tg", "asin": "asen", "arcsen": "asen",
    "arcsin": "asen", "arccos": "acos", "atan": "atg", "arctg": "atg", "arctan": "atg",
    "sinh": "senh", "tanh": "tgh", "mín": "min", "máx": "max", "lg": "log10",
}
_SE = {"se", "if", "faixa"}
#: Nomes de mais de uma letra que são mesmo um nome só, e não um produto.
_NOMES_CONHECIDOS = frozenset(
    "Re Nu Pr Gr Ra Fr We Bi Ma Sc Sh St FS CS SF Sy Su Se Sn Sut Kt Kf Kc Ki Kts Kfs fck fcd fct "
    "fctm fyk fyd fyw fy fu fc fw Fy Fu Fe Fcr Cb Cw Cd Cf Cv Cp Rz dT DT dP DP HB HRC HV".split()
)


_NUMERO = re.compile(r"(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?")


@dataclass(frozen=True)
class Duvida:
    """Uma leitura que pode não ser a certa. ``letra`` é o que dá para separar em produto."""

    tipo: str  # "nome_composto", "multiplicacao", "divisao", "euler", "logaritmo"
    texto: str
    letra: str = ""
    sugestao: str = ""


@dataclass(frozen=True)
class Ficha:
    tipo: str  # "numero", "nome", "sinal" ou "fim"
    valor: str
    posicao: int
    colada: bool = False  # sem espaço antes


@dataclass
class _Estado:
    duvidas: list[Duvida] = field(default_factory=list)

    def duvidar(self, duvida: Duvida) -> None:
        if duvida not in self.duvidas:
            self.duvidas.append(duvida)


def _achatar(texto: str) -> str:
    """Sobrescrito vira potência, subscrito vira índice, e cada sinal fica com uma grafia só."""
    saida: list[str] = []
    i = 0
    while i < len(texto):
        c = texto[i]
        for tabela, abre, fecha in ((_SOBRESCRITOS, "^(", ")"), (_SUBSCRITOS, "_", "")):
            if c in tabela:
                fim = i
                while fim < len(texto) and texto[fim] in tabela:
                    fim += 1
                corpo = "".join(tabela[x] for x in texto[i:fim])
                saida.append(f"^{corpo}" if abre == "^(" and corpo.isalnum() else abre + corpo + fecha)
                i = fim
                break
        else:
            c = _TROCAS.get(c, c)
            if len(c) == 1 and not c.isascii() and unicodedata.category(c) != "Mn":
                c = unicodedata.normalize("NFKC", c)  # 𝑀 → M, espaço fino → espaço
            saida.append(_TROCAS.get(c, c))
            i += 1
    return "".join(saida)


def _numero(texto: str, i: int) -> tuple[str, int]:
    """``2,5`` é decimal; em ``max(2, 5)`` o espaço separa dois números."""
    achado = _NUMERO.match(texto, i)
    assert achado is not None
    return achado[0].replace(",", "."), achado.end()


def fichas(texto: str) -> list[Ficha]:
    texto = _achatar(texto)
    achadas: list[Ficha] = []
    i = 0
    colada = False
    while i < len(texto):
        c = texto[i]
        inicio = i
        if c.isspace():
            i += 1
            colada = False
            continue
        if c.isdigit() or (c in ".," and i + 1 < len(texto) and texto[i + 1].isdigit()):
            valor, i = _numero(texto, i)
            achadas.append(Ficha("numero", valor, inicio, colada))
        elif c.isalpha():
            i += 1
            while i < len(texto) and (
                texto[i].isalnum() or texto[i] in "_'’′" or unicodedata.combining(texto[i])
            ):
                i += 1
            achadas.append(Ficha("nome", texto[inicio:i].rstrip("_"), inicio, colada))
        elif texto[i : i + 2] in _SINAIS_DUPLOS:
            achadas.append(Ficha("sinal", _SINAIS_DUPLOS[texto[i : i + 2]], inicio, colada))
            i += 2
        elif c in "+-*/^()<>=;,|√∛°":
            achadas.append(Ficha("sinal", c, inicio, colada))
            i += 1
        elif c in "∑∫∏∂∇∞":
            raise ErroDeLeitura(f"Ainda não sei calcular com {c}: somatório e integral vêm depois.")
        else:
            raise ErroDeLeitura(f"Não sei ler o sinal {c}.")
        colada = True
    if len(achadas) > _MAXIMO_DE_FICHAS:
        raise ErroDeLeitura("A fórmula está grande demais: quebre em duas.")
    achadas.append(Ficha("fim", "", len(texto)))
    return achadas


class _Leitor:
    def __init__(self, texto: str) -> None:
        self.fichas = fichas(texto)
        self.i = 0
        self.nivel = 0
        self.no_modulo = 0  # dentro de |…|, a barra fecha em vez de abrir
        self.estado = _Estado()

    @property
    def atual(self) -> Ficha:
        return self.fichas[self.i]

    def andar(self) -> Ficha:
        ficha = self.atual
        self.i = min(self.i + 1, len(self.fichas) - 1)
        return ficha

    def e_sinal(self, *sinais: str) -> bool:
        return self.atual.tipo == "sinal" and self.atual.valor in sinais

    def fechar(self, o_que: str) -> None:
        if not self.e_sinal(")"):
            raise ErroDeLeitura(f"Falta fechar o parêntese {o_que}.")
        self.andar()

    # ---- de cima para baixo

    def comparacao(self) -> No:
        primeira = self.soma()
        partes, sinais = [primeira], []
        while self.e_sinal(*_COMPARACOES):
            sinais.append(self.andar().valor)
            partes.append(self.soma())
        if not sinais:
            return primeira
        if len(sinais) > 2 or (len(sinais) == 2 and sinais[0][0] != sinais[1][0]):
            raise ErroDeLeitura("Escreva a faixa como a < x <= b.")
        return Comparacao(tuple(partes), tuple(sinais))

    def soma(self) -> No:
        self.nivel += 1
        if self.nivel > _PROFUNDIDADE:
            raise ErroDeLeitura("Parênteses demais, um dentro do outro.")
        partes: list[tuple[str, No]] = []
        sinal = "+"
        if self.e_sinal("+", "-"):
            sinal = self.andar().valor
        partes.append((sinal, self.termo()))
        while self.e_sinal("+", "-"):
            sinal = self.andar().valor
            partes.append((sinal, self.termo()))
        self.nivel -= 1
        return partes[0][1] if len(partes) == 1 and partes[0][0] == "+" else Soma(tuple(partes))

    def _comeca_fator(self) -> bool:
        ficha = self.atual
        if ficha.tipo in ("numero", "nome"):
            return True
        return self.e_sinal("(", "√", "∛") or (self.e_sinal("|") and not self.no_modulo)

    def termo(self) -> No:
        valor = self.unario()
        dividiu = False
        while True:
            if self.e_sinal("*"):
                self.andar()
                direita = self.unario()
            elif self.e_sinal("/"):
                self.andar()
                valor, dividiu = Fracao(valor, self.unario()), True
                continue
            elif self._comeca_fator():
                ficha = self.atual
                if dividiu:
                    self.estado.duvidar(Duvida(
                        "divisao",
                        f"Depois da barra, li {ficha.valor} multiplicando por fora da divisão. Se ele "
                        "está embaixo, ponha parênteses.",
                    ))
                elif ficha.tipo == "nome" and not ficha.colada:
                    self.estado.duvidar(Duvida(
                        "multiplicacao", f"Li o espaço antes de {ficha.valor} como multiplicação.",
                    ))
                direita = self.potencia()
            else:
                return valor
            fatores = valor.fatores if isinstance(valor, Produto) else (valor,)
            valor = Produto((*fatores, direita))

    def unario(self) -> No:
        if self.e_sinal("-"):
            self.andar()
            return Soma((("-", self.unario()),))
        if self.e_sinal("+"):
            self.andar()
            return self.unario()
        return self.potencia()

    def potencia(self) -> No:
        base = self.atomo()
        if self.e_sinal("°"):
            self.andar()
            return Produto((base, Fracao(Constante("pi"), Numero("180"))))
        if not self.e_sinal("^"):
            return base
        self.andar()
        expoente = self.unario()
        if base == Letra("e") and not isinstance(expoente, Numero):
            self.estado.duvidar(Duvida(
                "euler", "e é uma variável, ou o número de Euler (2,718…)?", "e", "exp",
            ))
        return Potencia(base, expoente)

    def atomo(self) -> No:
        ficha = self.andar()
        if ficha.tipo == "numero":
            return Numero(ficha.valor)
        if ficha.tipo == "nome":
            return self.nome(ficha)
        if ficha.valor == "(" and ficha.tipo == "sinal":
            dentro = self.soma()
            self.fechar("que abriu")
            return dentro
        if ficha.valor == "|" and ficha.tipo == "sinal":
            self.no_modulo += 1
            dentro = self.soma()
            self.no_modulo -= 1
            if not self.e_sinal("|"):
                raise ErroDeLeitura("Falta fechar o módulo com |.")
            self.andar()
            return Funcao("abs", (dentro,))
        if ficha.valor in "√∛" and ficha.tipo == "sinal":
            dentro = self.atomo()
            return Funcao("raiz", (dentro,) if ficha.valor == "√" else (dentro, Numero("3")))
        if ficha.tipo == "fim":
            raise ErroDeLeitura("A fórmula terminou antes da hora.")
        raise ErroDeLeitura(f"Não esperava {ficha.valor} aqui.")

    def argumentos(self, nome: str) -> tuple[No, ...]:
        self.andar()  # o parêntese que abre
        achados = [self.soma()]
        while self.e_sinal(";", ","):
            self.andar()
            achados.append(self.soma())
        self.fechar(f"de {nome}")
        minimo, maximo = FUNCOES[nome]
        if not minimo <= len(achados) <= maximo:
            if nome in ("min", "max"):
                raise ErroDeLeitura(
                    f"{nome} compara dois ou mais valores: escreva {nome}(a; b), com ponto e vírgula."
                )
            raise ErroDeLeitura(f"{nome} não aceita {len(achados)} valores dentro do parêntese.")
        return tuple(achados)

    def se(self) -> No:
        """``se(condição; conta; condição; conta; conta nos outros casos)``."""
        self.andar()
        partes: list[No] = [self.comparacao()]
        while self.e_sinal(";", ","):
            self.andar()
            partes.append(self.comparacao())
        self.fechar("de se")
        casos: list[tuple[No, Comparacao | None]] = []
        while partes:
            if len(partes) == 1:
                if isinstance(partes[0], Comparacao):
                    raise ErroDeLeitura("Falta a conta depois da última condição de se.")
                casos.append((partes.pop(), None))
                break
            condicao, valor = partes.pop(0), partes.pop(0)
            if not isinstance(condicao, Comparacao) or isinstance(valor, Comparacao):
                raise ErroDeLeitura(
                    "Escreva a faixa como se(x <= 1,5; conta; outra conta), com ponto e vírgula."
                )
            casos.append((valor, condicao))
        if casos[0][1] is None:
            raise ErroDeLeitura("A faixa precisa de uma condição: se(x <= 1,5; conta; outra conta).")
        return Faixa(tuple(casos))

    def nome(self, ficha: Ficha) -> No:
        minusculo = ficha.valor.lower()
        abre = self.e_sinal("(")
        if minusculo in _SE and abre:
            return self.se()
        funcao = APELIDOS.get(minusculo, minusculo)
        if minusculo in ("log", "log_10") and (abre or self.e_sinal("^")):
            if minusculo == "log":
                raise ErroDeLeitura("Use ln para o logaritmo natural, ou log10 para a base 10.")
            funcao = "log10"
        if funcao in FUNCOES and (abre or self.e_sinal("^")):
            if abre:
                return Funcao(funcao, self.argumentos(funcao))
            if funcao not in ("min", "max", "raiz", "abs"):  # sen^2(x)
                self.andar()
                expoente = self.atomo()
                if not self.e_sinal("("):
                    raise ErroDeLeitura(f"Depois de {ficha.valor} vem o valor entre parênteses.")
                return Potencia(Funcao(funcao, self.argumentos(funcao)), expoente)
        if ficha.valor in ("pi", "π", "Pi", "PI"):
            return Constante("pi")
        letra = nome_da_letra(ficha.valor)
        if funcao in FUNCOES and len(ficha.valor) > 2 and funcao not in ("min", "max"):
            raise ErroDeLeitura(f"Depois de {ficha.valor} vem o valor entre parênteses.")
        if abre:
            self.estado.duvidar(Duvida("multiplicacao", f"Li {letra}(…) como {letra} vezes o parêntese."))
        self._desconfiar(letra)
        return Letra(letra)

    def _desconfiar(self, letra: str) -> None:
        """``qL`` pode ser q·L ou uma variável só."""
        base = letra.split("_")[0].rstrip("'")
        if "_" in letra or len(base) < 2 or len(base) > 4 or base in _NOMES_CONHECIDOS:
            return
        if not base.isalpha() or base[0] in "Δδd∆":  # Δσ, dT: variação, e não produto
            return
        produto = "*".join(base)
        self.estado.duvidar(Duvida(
            "nome_composto", f"{letra} é uma variável só, ou {'·'.join(base)}?", letra, produto,
        ))


def ler_com_duvidas(texto: str) -> tuple[Formula, list[Duvida]]:
    """Do texto para a fórmula, com o que ficou para confirmar."""
    if not texto.strip():
        raise ErroDeLeitura("Digite a fórmula.")
    if len(texto) > MAXIMO_DE_CARACTERES:
        raise ErroDeLeitura(f"A fórmula passa de {MAXIMO_DE_CARACTERES} letras: quebre em duas.")
    leitor = _Leitor(texto)
    lados = [leitor.soma()]
    sinais = []
    while leitor.e_sinal(IGUAL, *_COMPARACOES):
        sinais.append(leitor.andar().valor)
        lados.append(leitor.soma())
    if leitor.atual.tipo != "fim":
        raise ErroDeLeitura(f"Não esperava {leitor.atual.valor} aqui.")
    return juntar(lados, sinais), leitor.estado.duvidas


def juntar(lados: list[No], sinais: list[str]) -> Formula:
    """Os lados de ``σ = M·c/I <= S_y/n`` viram a fórmula."""
    if not sinais:
        return montar(None, "", lados[0])
    if len(sinais) > 1:
        raise ErroDeLeitura(
            "Só cabe um sinal de igual ou de comparação em cada fórmula. Escreva uma por linha."
        )
    # Na conta, "menor" e "menor ou igual" dão o mesmo limite.
    sinal = {MENOR: MENOR_IGUAL, MAIOR: MAIOR_IGUAL}.get(sinais[0], sinais[0])
    return montar(lados[0], sinal, lados[1])
