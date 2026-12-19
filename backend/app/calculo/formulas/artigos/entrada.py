"""O que se cola na folha: texto, LaTeX, equação do Word (OMML) e MathML.

Word e MathML viram LaTeX, e o LaTeX vira o texto do leitor. Assim a fórmula entra sempre pela mesma
porta, e o que ela quer dizer é decidido num lugar só. Comando ou estrutura que o programa não
conhece é recusado com o nome dele: calar e seguir daria uma conta diferente da do artigo.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from html.parser import HTMLParser

from app.calculo.formulas.artigos.arvore import (
    ACENTO_DO_COMANDO,
    GREGA_DO_NOME,
    ErroDeLeitura,
)

TEXTO, LATEX, WORD, MATHML = "texto", "latex", "word", "mathml"
MAXIMO_COLADO = 200_000
MAXIMO_DE_LINHAS = 60
_PROFUNDIDADE = 60


@dataclass(frozen=True)
class Colagem:
    formato: str
    #: Cada fórmula no formato do leitor, ou o motivo de não ter dado.
    formulas: tuple[tuple[str, str], ...]


def ler_colagem(colado: str) -> Colagem:
    """Reconhece o formato e separa as fórmulas. Cada item é ``(texto, erro)``."""
    if len(colado) > MAXIMO_COLADO:
        raise ErroDeLeitura("O que foi colado é grande demais. Cole só as fórmulas.")
    formato, pedacos = _separar(colado)
    if len(pedacos) > MAXIMO_DE_LINHAS:
        raise ErroDeLeitura(f"Cole até {MAXIMO_DE_LINHAS} fórmulas de cada vez.")
    formulas = []
    for pedaco in pedacos:
        if formato == TEXTO:
            formulas.append((pedaco, ""))
            continue
        try:
            formulas.append((latex_para_texto(pedaco), ""))
        except ErroDeLeitura as erro:
            formulas.append((pedaco, str(erro)))
    return Colagem(formato, tuple(formulas))


def _separar(colado: str) -> tuple[str, list[str]]:
    if re.search(r"<(m:)?(oMath|math)\b|<img\b[^>]*\balt=", colado, re.I):
        raiz = _arvore(colado)
        equacoes = [n for n in _andar(raiz) if n.nome == "omath"]
        if equacoes:
            return WORD, _linhas_de_latex([_omml(n) for n in equacoes])
        equacoes = [n for n in _andar(raiz) if n.nome == "math"]
        if equacoes:
            return MATHML, _linhas_de_latex([_mathml(n) for n in equacoes])
        # A Wikipédia copia a equação como figura, com o LaTeX na descrição.
        figuras = [
            alt for n in _andar(raiz)
            if n.nome == "img" and "\\" in (alt := n.atributos.get("alt", ""))
        ]
        if figuras:
            return LATEX, _linhas_de_latex(figuras)
    if re.search(r"\\[A-Za-z]+|[_^]\{|\$", colado):
        return LATEX, _linhas_de_latex([colado])
    return TEXTO, [linha.strip() for linha in colado.splitlines() if linha.strip()]


# ---------------------------------------------------------------------------
# LaTeX
# ---------------------------------------------------------------------------

_RELACAO = re.compile(r"=|<|>|\\(le|ge|lt|gt|leq|geq|leqslant|geqslant|approx|cong|simeq)\b")
_AMBIENTE = re.compile(
    r"\\(begin|end)\{(equation|align|aligned|gather|gathered|eqnarray|split|displaymath|math|"
    r"multline)\*?\}"
)


def _linhas_de_latex(blocos: list[str]) -> list[str]:
    """Uma fórmula por linha. A quebra dentro de ``cases`` é da própria fórmula."""
    linhas: list[str] = []
    for bloco in blocos:
        bloco = re.sub(r"(?<!\\)%.*", "", bloco)
        bloco = re.sub(r"^\s*\{\\displaystyle\b(.*)\}\s*$", r"\1", bloco, flags=re.S)
        bloco = _AMBIENTE.sub(r" \\\\ ", bloco)
        bloco = re.sub(r"\\(label|tag|ref)\*?\{[^{}]*\}|\\(nonumber|notag)\b", " ", bloco)
        bloco = re.sub(r"\$\$?|\\\[|\\\]|\\\(|\\\)", r" \\\\ ", bloco)
        nivel, atual, i = 0, "", 0
        while i < len(bloco):
            resto = bloco[i:]
            if resto.startswith(("\\begin", "{")):
                nivel += 1
            elif resto.startswith(("\\end", "}")):
                nivel -= 1
            if nivel <= 0 and resto.startswith("\\\\"):
                linhas.append(atual)
                atual = ""
                i += 2
                continue
            if resto[0] == "\\" and len(resto) > 1 and not resto[1].isalpha():
                atual += resto[:2]
                i += 2
                continue
            if nivel <= 0 and resto[0] == "&":  # só alinha as linhas
                i += 1
                continue
            if nivel <= 0 and resto[0] == "\n" and _RELACAO.search(atual) and _RELACAO.search(
                resto[1:].split("\n")[0]
            ):
                linhas.append(atual)
                atual = ""
            else:
                atual += resto[0]
            i += 1
        linhas.append(atual)
    limpas = (re.sub(r"[\s,;.&]+$|^[\s&]+", "", linha) for linha in linhas)
    return [linha for linha in limpas if linha]


_FICHA = re.compile(
    r"\\[A-Za-z]+\*?|\\.|\d+(?:(?:[.,]|\{[.,]\})\d+)?|\s+|.", re.S
)
_NADA = {
    "\\,", "\\;", "\\:", "\\!", "\\ ", "\\quad", "\\qquad", "\\displaystyle", "\\textstyle",
    "\\scriptstyle", "\\limits", "\\nolimits", "\\thinspace", "~", "\\big", "\\Big", "\\bigg",
    "\\Bigg", "\\bigl", "\\bigr", "\\Bigl", "\\Bigr", "\\biggl", "\\biggr", "\\mathstrut",
    "\\strut", "\\left.", "\\right.", "\u2061", "\u2062", "\u200b",
}
_RELACOES = {
    "=": "=", "<": "<", ">": ">", "≤": "<=", "≥": ">=", "\\le": "<=", "\\leq": "<=",
    "\\leqslant": "<=", "\\ge": ">=", "\\geq": ">=", "\\geqslant": ">=", "\\lt": "<", "\\gt": ">",
    "\\approx": "=", "\\cong": "=", "\\simeq": "=", "\\equiv": "=", "≈": "=", "≅": "=",
}
_OPERADORES = {
    "+": "+", "-": "-", "−": "-", "–": "-", "*": "*", "·": "*", "×": "*", "⋅": "*", "∙": "*",
    "\\cdot": "*", "\\times": "*", "\\ast": "*", "/": "/", "÷": "/", "\\div": "/",
}
_FUNCOES = {
    "sin": "sen", "sen": "sen", "cos": "cos", "tan": "tg", "tg": "tg", "arcsin": "asen",
    "arcsen": "asen", "asin": "asen", "arccos": "acos", "acos": "acos", "arctan": "atg",
    "arctg": "atg", "atan": "atg", "sinh": "senh", "senh": "senh", "cosh": "cosh", "tanh": "tgh",
    "tgh": "tgh", "ln": "ln", "log": "log", "lg": "log", "exp": "exp", "min": "min", "max": "max",
    "mín": "min", "máx": "max",
}
_INVERSA = {"sen": "asen", "cos": "acos", "tg": "atg"}
_ABRE = {"(": ")", "[": "]", "\\{": "\\}", "\\lbrace": "\\rbrace", "\\lbrack": "\\rbrack"}
_FECHA = frozenset(_ABRE.values())
_BARRAS = {"|", "\\vert", "\\lvert", "\\rvert", "\\mid"}
_FONTES = {
    "\\mathrm", "\\text", "\\textrm", "\\operatorname", "\\mathit", "\\textit", "\\mathbf",
    "\\boldsymbol", "\\mathsf", "\\mathnormal", "\\mbox", "\\rm", "\\bm", "\\textbf", "\\mathcal",
}
_FRACOES = {"\\frac", "\\dfrac", "\\tfrac", "\\cfrac"}
_DESENHOS = {
    "\\varepsilon": "ε", "\\epsilon": "ε", "\\varphi": "φ", "\\vartheta": "θ", "\\varrho": "ρ",
    "\\varsigma": "σ", "\\ell": "l", "\\partial": "", "\\prime": "'",
}
_NAO_DA = {
    "\\sum": "somatório", "\\int": "integral", "\\prod": "produtório", "\\partial": "derivada",
    "\\lim": "limite", "\\infty": "infinito", "\\iint": "integral", "\\oint": "integral",
    "\\nabla": "gradiente", "∑": "somatório", "∫": "integral", "∏": "produtório",
    "∂": "derivada", "∞": "infinito", "\\pm": "mais ou menos", "±": "mais ou menos",
    "\\mp": "mais ou menos",
}
_OUTROS_CASOS = re.compile(
    r"nos?\s+outros?|caso\s+contr|demais|otherwise|else|sen[aã]o|in\s+other", re.I
)


@dataclass
class _Leitor:
    fichas: list[str]
    i: int = 0
    nivel: int = 0
    _barra_aberta: int = field(default=0)

    # ---- andar

    def ver(self) -> str:
        while self.i < len(self.fichas) and (
            self.fichas[self.i] in _NADA or self.fichas[self.i].isspace()
        ):
            self.i += 1
        if self.i < len(self.fichas) and self.fichas[self.i] in ("\\left", "\\right", "\\middle"):
            self.i += 1
            if self.i < len(self.fichas) and self.fichas[self.i] == ".":
                self.i += 1
            return self.ver()
        return self.fichas[self.i] if self.i < len(self.fichas) else ""

    def pegar(self) -> str:
        ficha = self.ver()
        self.i += 1
        return ficha

    def exigir(self, ficha: str) -> None:
        achada = self.pegar()
        if achada != ficha:
            onde = f"antes de {achada}" if achada else "no fim"
            raise ErroDeLeitura(f"Faltou {ficha.lstrip(chr(92))} {onde} da fórmula em LaTeX.")

    def cru(self) -> str:
        """O conteúdo de ``{...}`` como texto, para nomes e palavras."""
        if self.ver() != "{":
            return self.pegar()
        self.i += 1
        nivel, saida = 1, ""
        while self.i < len(self.fichas):
            ficha = self.fichas[self.i]
            self.i += 1
            nivel += (ficha == "{") - (ficha == "}")
            if nivel == 0:
                return saida
            saida += ficha
        raise ErroDeLeitura("Faltou fechar uma chave } na fórmula em LaTeX.")

    # ---- expressão

    def expressao(self, ate: frozenset[str] = frozenset()) -> str:
        """Até o fim, ou até uma das fichas em ``ate`` (que fica por ler)."""
        self.nivel += 1
        if self.nivel > _PROFUNDIDADE:
            raise ErroDeLeitura("Essa fórmula tem níveis demais.")
        saida, antes = "", ""  # antes: "valor", "sinal" ou nada
        while (ficha := self.ver()) and ficha not in ate:
            if ficha in _RELACOES or ficha in _OPERADORES:
                self.i += 1
                saida += f" {_RELACOES[ficha]} " if ficha in _RELACOES else _OPERADORES[ficha]
                antes = "sinal"
                continue
            valor = self.com_potencia(ate)
            saida += ("*" if antes == "valor" else "") + valor
            antes = "valor"
        self.nivel -= 1
        return saida.strip()

    def com_potencia(self, ate: frozenset[str]) -> str:
        base = self.atomo(ate)
        while self.ver() in ("^", "'", "!"):
            sinal = self.pegar()
            if sinal == "!":
                raise ErroDeLeitura("O programa ainda não lê fatorial.")
            if sinal == "'":
                base += "'"
                continue
            expoente = self.argumento()
            if expoente in ("'", "''", "*"):
                base += expoente.replace("*", "'")
            elif expoente == "°":
                base += "°"
            else:
                base = f"{base}^({expoente})"
        return base

    def argumento(self) -> str:
        """O que vem depois de ``^`` ou de um comando: uma chave ou uma ficha só."""
        ficha = self.ver()
        if ficha == "{":
            self.i += 1
            if self.ver() in ("\\circ", "\\prime", "'", "*", "∘"):
                inicio, marcas = self.i, ""
                while self.ver() in ("\\circ", "\\prime", "'", "*", "∘"):
                    marcas += {"\\circ": "°", "∘": "°"}.get(self.pegar(), "'")
                if self.ver() == "}":
                    self.i += 1
                    return marcas
                self.i = inicio
            dentro = self.expressao(frozenset("}"))
            self.exigir("}")
            if not dentro:
                raise ErroDeLeitura("Há uma chave vazia na fórmula em LaTeX.")
            return dentro
        if ficha in ("\\circ", "∘", "°"):
            self.i += 1
            return "°"
        if ficha in ("\\prime", "*"):
            self.i += 1
            return "'"
        if ficha[:1].isdigit():  # x^23 em LaTeX é x²·3
            self.i += 1
            if len(ficha) > 1:
                self.fichas.insert(self.i, ficha[1:].lstrip("{.,}") or "0")
            return ficha[0]
        return self.atomo(frozenset())

    def atomo(self, ate: frozenset[str]) -> str:
        ficha = self.pegar()
        if not ficha:
            raise ErroDeLeitura("A fórmula em LaTeX acabou no meio.")
        if ficha in _NAO_DA:
            raise ErroDeLeitura(f"O programa ainda não lê {_NAO_DA[ficha]}.")
        if ficha[0].isdigit():
            return ficha.replace("{", "").replace("}", "").replace(",", ".")
        if ficha == "{":
            dentro = self.expressao(frozenset("}"))
            self.exigir("}")
            if self.ver() == "_":
                return self.com_indice(dentro)
            return dentro if re.fullmatch(r"[\w.'\u0300-\u036f]+", dentro) else f"({dentro})"
        if ficha in _ABRE:
            dentro = self.expressao(frozenset({_ABRE[ficha]}))
            self.exigir(_ABRE[ficha])
            return f"({dentro})"
        if ficha in _BARRAS:
            fim = frozenset(_BARRAS)
            dentro = self.expressao(fim)
            if self.pegar() not in _BARRAS:
                raise ErroDeLeitura("Faltou fechar o módulo |…| da fórmula em LaTeX.")
            return f"abs({dentro})"
        if ficha in _FRACOES:
            cima, baixo = self.argumento(), self.argumento()
            return f"(({cima})/({baixo}))"
        if ficha == "\\sqrt":
            ordem = ""
            if self.ver() == "[":
                self.i += 1
                ordem = self.expressao(frozenset("]"))
                self.exigir("]")
            dentro = self.argumento()
            return f"raiz({dentro}; {ordem})" if ordem else f"raiz({dentro})"
        if ficha == "\\begin":
            return self.casos()
        if ficha in ACENTO_DO_COMANDO_LATEX:
            return self.com_indice(self.argumento() + ACENTO_DO_COMANDO_LATEX[ficha])
        if ficha in _FONTES:
            return self.palavra(self.cru(), ate)
        if ficha in ("\\pi", "π"):
            return "π" if self.ver() != "_" else self.com_indice("π")
        if ficha.startswith("\\"):
            nome = ficha[1:]
            if nome in _FUNCOES:
                return self.funcao(_FUNCOES[nome], ate)
            letra = _DESENHOS.get(ficha) or GREGA_DO_NOME.get(nome)
            if letra is None:
                raise ErroDeLeitura(f"Não conheço o comando {ficha} do LaTeX.")
            return self.com_indice(self.delta(letra))
        if ficha == "°":
            return "°"
        if unicodedata.category(ficha)[0] == "L":
            return self.com_indice(self.delta(ficha))
        raise ErroDeLeitura(f"Não entendi {ficha} na fórmula colada.")

    def delta(self, letra: str) -> str:
        """``\\Delta T`` é uma letra só."""
        if letra not in ("Δ", "∆"):
            return letra
        seguinte = self.ver()
        if len(seguinte) == 1 and seguinte.isalpha():
            self.i += 1
            return f"Δ{seguinte}"
        if seguinte[1:] in GREGA_DO_NOME:
            self.i += 1
            return f"Δ{GREGA_DO_NOME[seguinte[1:]]}"
        return "Δ"

    def com_indice(self, base: str) -> str:
        while self.ver() in ("_", "'"):
            if self.pegar() == "'":
                base += "'"
                continue
            indice = _nome_do_indice(self.cru())
            base += f"_{indice}" if indice else ""
        return base

    def palavra(self, texto: str, ate: frozenset[str]) -> str:
        """``\\mathrm{...}``: uma função, um nome, ou letras soltas."""
        texto = _nome_simples(texto)
        if texto.lower() in _FUNCOES:
            return self.funcao(_FUNCOES[texto.lower()], ate)
        if texto in ("e", "π"):
            return texto
        if not re.fullmatch(r"[^\W\d_][\w']*", texto):
            raise ErroDeLeitura(f"Não entendi “{texto}” no meio da fórmula colada.")
        return self.com_indice(texto)

    def funcao(self, nome: str, ate: frozenset[str]) -> str:
        potencia = ""
        if self.ver() == "_" and nome == "log":
            self.i += 1
            base = self.argumento()
            if base != "10":
                return f"(ln({self.da_funcao(ate)})/ln({base}))"
            nome = "log10"
        if self.ver() == "^":
            self.i += 1
            potencia = self.argumento()
            if potencia == "-1" and nome in _INVERSA:
                nome, potencia = _INVERSA[nome], ""
        chamada = f"{nome}({self.da_funcao(ate)})"
        return f"{chamada}^({potencia})" if potencia else chamada

    def da_funcao(self, ate: frozenset[str]) -> str:
        ficha = self.ver()
        if ficha in _ABRE or ficha == "{":
            fecha = _ABRE.get(ficha, "}")
            self.i += 1
            if ficha == "{" and self.ver() in _ABRE:  # \min{\{a, b\}}
                dentro = self.da_funcao(ate)
                self.exigir("}")
                return dentro
            partes = [self.expressao(frozenset({fecha, ",", ";"}))]
            while self.ver() in (",", ";"):
                self.i += 1
                partes.append(self.expressao(frozenset({fecha, ",", ";"})))
            self.exigir(fecha)
            return "; ".join(partes)
        # \sin 2\theta: o que vem colado, até um sinal, outra função ou o fim.
        partes = []
        while (ficha := self.ver()) and ficha not in ate | _FECHA | {"}", ")", "]", ",", ";"}:
            if ficha in _RELACOES or ficha in _OPERADORES or (
                partes and (ficha in _ABRE or ficha[1:] in _FUNCOES)
            ):
                break
            partes.append(self.com_potencia(ate))
        if not partes:
            raise ErroDeLeitura("Faltou o argumento de uma função na fórmula colada.")
        return "*".join(partes)

    def casos(self) -> str:
        ambiente = self.cru().rstrip("*")
        if ambiente not in ("cases", "dcases", "array", "matrix", "aligned", "rcases"):
            raise ErroDeLeitura(f"Não conheço o ambiente {ambiente} do LaTeX.")
        if ambiente == "array" and self.ver() == "{":
            self.cru()
        fim = frozenset({"&", "\\\\", "\\end"})
        pedacos: list[str] = []
        while self.ver() != "\\end":
            valor = self.expressao(fim | {",", ";"})
            while self.ver() in (",", ";"):
                self.i += 1
            condicao = None
            if self.ver() == "&":
                self.i += 1
                condicao = self.condicao(fim)
            if self.ver() == "\\\\":
                self.i += 1
            elif not self.ver():
                raise ErroDeLeitura("Faltou fechar a fórmula por faixa.")
            if valor:
                pedacos += [valor] if condicao is None else [condicao, valor]
        self.i += 1
        self.cru()
        if len(pedacos) < 2:
            raise ErroDeLeitura("A fórmula por faixa precisa de um valor e da condição dele.")
        return f"se({'; '.join(pedacos)})"

    def condicao(self, fim: frozenset[str]) -> str | None:
        """``\\text{se } x < 2``; “nos outros casos” não tem condição."""
        while self.ver() in _FONTES or self.ver() in (",", ";"):
            if self.ver() in (",", ";"):
                self.i += 1
                continue
            inicio = self.i
            self.i += 1
            texto = self.cru().strip()
            if _OUTROS_CASOS.search(texto):
                while self.ver() and self.ver() not in fim:
                    self.i += 1
                return None
            if re.fullmatch(r"(se|if|para|for|when|quando|p/)\s*:?", texto, re.I):
                continue
            self.i = inicio
            break
        dentro = self.expressao(fim)
        for palavra in ("s*e*", "i*f*", "f*o*r*", "p*a*r*a*"):
            dentro = dentro.removeprefix(palavra)
        return dentro or None


ACENTO_DO_COMANDO_LATEX = {f"\\{nome}": marca for nome, marca in ACENTO_DO_COMANDO.items()}


def _nome_simples(texto: str) -> str:
    """O que está escrito num índice ou num ``\\mathrm``, sem os comandos de desenho."""
    texto = re.sub(r"\\(mathrm|text|textrm|operatorname|mathit|mathbf|rm|mathsf)\b", "", texto)
    texto = re.sub(r"\\([,;:! ]|quad\b)", "", texto)
    for comando, letra in _DESENHOS.items():
        texto = re.sub(re.escape(comando) + r"(?![A-Za-z])", letra, texto)
    texto = re.sub(
        r"\\([A-Za-z]+)", lambda m: GREGA_DO_NOME.get(m[1], f"\\{m[1]}"), texto
    )
    return re.sub(r"[{}\s~]", "", texto)


def _nome_do_indice(texto: str) -> str:
    texto = _nome_simples(texto)
    desconhecido = re.search(r"\\[A-Za-z]+", texto)
    if desconhecido:
        raise ErroDeLeitura(f"Não conheço o comando {desconhecido[0]} do LaTeX.")
    # N_{b,Rd} é a letra N com dois índices; σ_{1-2}, com um índice composto.
    texto = re.sub(r"[,;./|:+()\-−–=*]+", "_", texto).strip("_")
    if not re.fullmatch(r"[\w']*", texto):
        raise ErroDeLeitura(f"Não entendi o índice “{texto}”.")
    return texto


def latex_para_texto(latex: str) -> str:
    """Uma fórmula em LaTeX no formato do leitor: ``\\frac{a}{b}`` → ``((a)/(b))``."""
    latex = unicodedata.normalize("NFKC", latex.replace("′", "'").replace("’", "'"))
    latex = re.sub(r"\\(left|right)\s*\.", " ", latex)
    leitor = _Leitor(_FICHA.findall(latex))
    texto = leitor.expressao()
    if not texto:
        raise ErroDeLeitura("Não achei nenhuma conta no que foi colado.")
    return texto


# ---------------------------------------------------------------------------
# Word e MathML
# ---------------------------------------------------------------------------


@dataclass
class _Marca:
    nome: str
    atributos: dict[str, str] = field(default_factory=dict)
    filhos: list[_Marca | str] = field(default_factory=list)

    def marcas(self, *nomes: str) -> list[_Marca]:
        return [f for f in self.filhos if isinstance(f, _Marca) and (not nomes or f.nome in nomes)]

    def um(self, nome: str) -> _Marca:
        return next(iter(self.marcas(nome)), _Marca(nome))


_SEM_FIM = {"br", "img", "meta", "link", "hr", "input", "o:p"}


class _Arvore(HTMLParser):
    """O HTML do Word não é XML certo. Este leitor não abre entidade externa nem recusa tag solta."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.raiz = _Marca("raiz")
        self.pilha = [self.raiz]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        nova = _Marca(tag.split(":")[-1], {k.split(":")[-1]: v or "" for k, v in attrs})
        self.pilha[-1].filhos.append(nova)
        if tag not in _SEM_FIM and len(self.pilha) < 400:
            self.pilha.append(nova)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.pilha[-1].filhos.append(
            _Marca(tag.split(":")[-1], {k.split(":")[-1]: v or "" for k, v in attrs})
        )

    def handle_endtag(self, tag: str) -> None:
        nome = tag.split(":")[-1]
        for i in range(len(self.pilha) - 1, 0, -1):
            if self.pilha[i].nome == nome:
                del self.pilha[i:]
                return

    def handle_data(self, data: str) -> None:
        self.pilha[-1].filhos.append(data)


def _arvore(texto: str) -> _Marca:
    if re.search(r"<!(DOCTYPE|ENTITY)[^>]*\[|<!ENTITY", texto, re.I):
        raise ErroDeLeitura("Esse conteúdo declara entidades, e o programa não lê isso.")
    # O Word esconde a equação num comentário condicional, ao lado da figura dela.
    texto = re.sub(
        r"<!--\[if[^\]]*msEquation[^\]]*\]>(.*?)<!\[endif\]-->", r"\1", texto, flags=re.S
    )
    texto = re.sub(r"<!\[if[^\]]*\]>|<!\[endif\]>", "", texto)
    leitor = _Arvore()
    leitor.feed(texto)
    leitor.close()
    return leitor.raiz


def _andar(no: _Marca) -> list[_Marca]:
    achadas: list[_Marca] = []
    pilha = [no]
    while pilha:
        atual = pilha.pop()
        achadas.append(atual)
        pilha += reversed(atual.marcas())
    return achadas


def _texto_puro(no: _Marca) -> str:
    return "".join(
        f if isinstance(f, str) else "" if f.nome in ("rpr", "ctrlpr") else _texto_puro(f)
        for f in no.filhos
    )


_DO_LATEX = {"{": "\\{", "}": "\\}", "%": "\\%", "_": "", "^": "", "\\": "", "∑": "\\sum ",
             "∫": "\\int ", "∏": "\\prod "}


def _solto(texto: str) -> str:
    """Texto de uma equação no LaTeX, com cada letra separada."""
    texto = unicodedata.normalize("NFKC", texto)
    texto = re.sub(r"(?<![^\W\d_])(arcsen|arcsin|arccos|arctan|senh|sinh|cosh|tanh|sen|sin|cos|tan|tg"
                   r"|ln|log|exp|min|max|mín|máx)(?![^\W\d_])", r"\\mathrm{\1} ", texto)
    return "".join(
        c if texto[: i + 1].endswith(f"\\{c}") or "\\mathrm" in texto else _DO_LATEX.get(c, c)
        for i, c in enumerate(texto)
    ) if "\\mathrm" not in texto else texto


def _agrupado(latex: str) -> str:
    return f"{{{latex.strip()}}}"


def _em_casos(linhas: list[str]) -> str:
    """As linhas de uma chave aberta: ``valor, se condição``."""
    prontas = []
    for linha in linhas:
        if "&" not in linha:
            achado = re.search(
                r"(,|;|\\text\{|\\mathrm\{|\bse\b|\bif\b|\bpara\b|\bfor\b)", linha
            )
            if achado is None:
                prontas.append(linha)
                continue
            corte = achado.end() if achado[0] in ",;" else achado.start()
            linha = f"{linha[: achado.start()]} & {linha[corte:]}"
        prontas.append(linha)
    return rf"\begin{{cases}} {' \\\\ '.join(prontas)} \end{{cases}}"


def _omml(no: _Marca) -> str:
    return "".join(_omml_de(f) if isinstance(f, _Marca) else "" for f in no.filhos)


def _omml_de(no: _Marca) -> str:
    def dentro(nome: str) -> str:
        return _agrupado(_omml(no.um(nome)))

    match no.nome:
        case "r":
            return _solto(_texto_puro(no).replace("\n", " "))
        case "f":
            return rf"\frac{dentro('num')}{dentro('den')}"
        case "ssup":
            return f"{_base(_omml(no.um('e')))}^{dentro('sup')}"
        case "ssub":
            return f"{_base(_omml(no.um('e')))}_{dentro('sub')}"
        case "ssubsup":
            return f"{_base(_omml(no.um('e')))}_{dentro('sub')}^{dentro('sup')}"
        case "rad":
            ordem = _omml(no.um("deg")).strip()
            return rf"\sqrt{f'[{ordem}]' if ordem else ''}{dentro('e')}"
        case "func":
            nome = re.sub(r"\\mathrm|[{}\s]", "", _omml(no.um("fname")))
            return rf"\operatorname{{{nome}}}{_da_funcao(_omml(no.um('e')))}"
        case "acc" | "bar":
            marca = no.um(f"{no.nome}pr").um("chr").atributos.get("val", "\u0302")
            marca = "\u0304" if no.nome == "bar" else marca
            return f"{_acento(marca)}{dentro('e')}"
        case "d":
            propriedades = no.um("dpr")
            abre = propriedades.um("begchr").atributos.get("val", "(")
            fecha = propriedades.um("endchr").atributos.get("val", ")")
            linhas = [x for e in no.marcas("e") for x in e.marcas("eqarr", "m")]
            if abre == "{" and linhas:
                return _em_casos(_linhas_do_word(linhas[0]))
            return _cercado(", ".join(_omml(e) for e in no.marcas("e")), abre, fecha)
        case "eqarr":
            return r" \\ ".join(_omml(e) for e in no.marcas("e"))
        case "nary":
            raise ErroDeLeitura("O programa ainda não lê somatório nem integral.")
        case "m" | "spre" | "limupp" | "groupchr":
            raise ErroDeLeitura("Há uma parte da equação do Word que o programa ainda não lê.")
        case "limlow":
            return _omml(no.um("e"))
        case nome if nome.endswith("pr"):
            return ""
        case _:  # span, i, b, box, omath…: só enfeite em volta
            return _omml(no)


def _linhas_do_word(no: _Marca) -> list[str]:
    if no.nome == "m":
        return [" & ".join(_omml(e) for e in linha.marcas("e")) for linha in no.marcas("mr")]
    return [_omml(e) for e in no.marcas("e")]


def _da_funcao(latex: str) -> str:
    latex = latex.strip()
    return latex if latex.startswith(("\\left", "(")) else _agrupado(latex)


def _base(latex: str) -> str:
    """A base de um índice ou de uma potência, sem chave à toa: ``σ_max`` é uma letra só."""
    latex = latex.strip()
    return latex if len(latex) == 1 or latex.startswith("\\left") else _agrupado(latex)


def _acento(marca: str) -> str:
    marca = {"¯": "\u0304", "‾": "\u0304", "→": "\u0304", "˙": "\u0307", "^": "\u0302",
             "~": "\u0303", "¨": "\u0308", "-": "\u0304", "_": "\u0304", "\u0305": "\u0304",
             ".": "\u0307", "ˆ": "\u0302", "˜": "\u0303"}.get(marca, marca)
    nome = next((n for n, m in ACENTO_DO_COMANDO.items() if m == marca), None)
    if nome is None:
        raise ErroDeLeitura("Há um acento na equação que o programa não conhece.")
    return f"\\{nome}"


def _cercado(dentro: str, abre: str, fecha: str) -> str:
    pares: dict[str, Callable[[str], str]] = {
        "(": lambda x: rf"\left({x}\right)", "[": lambda x: rf"\left[{x}\right]",
        "{": lambda x: rf"\left\{{{x}\right\}}", "|": lambda x: rf"\left|{x}\right|",
    }
    if abre not in pares or (fecha and fecha not in ")]}|"):
        raise ErroDeLeitura(f"Não entendi o sinal {abre or fecha} em volta de uma conta.")
    return pares[abre](dentro)


def _mathml(no: _Marca) -> str:
    for anotacao in _andar(no):
        if anotacao.nome == "annotation" and "tex" in anotacao.atributos.get("encoding", ""):
            return _texto_puro(anotacao)  # o LaTeX original veio junto
    return _ml(no)


def _ml(no: _Marca) -> str:
    filhos = no.marcas()

    def grupo(i: int) -> str:
        if i >= len(filhos):
            raise ErroDeLeitura("A equação em MathML está incompleta.")
        return _agrupado(_ml(filhos[i]))

    texto = unicodedata.normalize("NFKC", _texto_puro(no)).strip()
    match no.nome:
        case "mi":
            return _solto(texto) if len(texto) == 1 else rf"\mathrm{{{texto}}}"
        case "mn":
            return texto.replace(" ", "")
        case "mo":
            return {"{": "\\{", "}": "\\}"}.get(texto, texto)
        case "mtext":
            return rf"\text{{{texto}}}" if texto else ""
        case "mspace" | "annotation" | "annotation-xml":
            return ""
        case "mfrac":
            return rf"\frac{grupo(0)}{grupo(1)}"
        case "msup":
            return f"{_base(_ml(filhos[0]) if filhos else '')}^{grupo(1)}"
        case "msub":
            return f"{_base(_ml(filhos[0]) if filhos else '')}_{grupo(1)}"
        case "msubsup":
            return f"{_base(_ml(filhos[0]) if filhos else '')}_{grupo(1)}^{grupo(2)}"
        case "msqrt":
            return rf"\sqrt{_agrupado(''.join(_ml(f) for f in filhos))}"
        case "mroot":
            return rf"\sqrt[{_ml(filhos[1])}]{grupo(0)}" if len(filhos) > 1 else grupo(1)
        case "mover":
            return f"{_acento(_texto_puro(filhos[1]).strip())}{grupo(0)}" if len(filhos) > 1 else ""
        case "mfenced":
            abre, fecha = no.atributos.get("open", "("), no.atributos.get("close", ")")
            tabela = next((n for n in _andar(no) if n.nome == "mtable"), None)
            if abre == "{" and tabela is not None:
                return _tabela(tabela)
            return _cercado(", ".join(_ml(f) for f in filhos), abre, fecha)
        case "mtable":
            return _tabela(no)
        case "munder" | "munderover" | "menclose" | "mmultiscripts":
            raise ErroDeLeitura("Há uma parte da equação em MathML que o programa ainda não lê.")
        case _:
            if len(filhos) >= 2 and filhos[0].nome == "mo" and _texto_puro(filhos[0]).strip() == "{":
                tabela = next((n for n in _andar(no) if n.nome == "mtable"), None)
                if tabela is not None:
                    return _tabela(tabela)
            return " ".join(_ml(f) for f in filhos)


def _tabela(no: _Marca) -> str:
    linhas = [
        " & ".join(_ml(celula) for celula in linha.marcas("mtd"))
        for linha in _andar(no) if linha.nome == "mtr"
    ]
    return _em_casos(linhas)
