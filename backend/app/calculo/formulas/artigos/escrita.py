"""A árvore de volta em texto (o que fica guardado) e em LaTeX (o que se desenha)."""

from __future__ import annotations

from collections.abc import Mapping

from app.calculo.formulas.artigos.arvore import (
    Comparacao,
    Constante,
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
    latex_do_nome,
)

# ---------------------------------------------------------------------------
# Texto: o mesmo que o leitor lê
# ---------------------------------------------------------------------------


def _com_virgula(numero: str) -> str:
    return numero.replace(".", ",")


def texto(no: No) -> str:
    match no:
        case Numero(valor):
            return _com_virgula(valor)
        case Letra(nome):
            return nome
        case Constante(nome):
            return "π" if nome == "pi" else "exp(1)"
        case Soma(partes):
            saida = ""
            for i, (sinal, parcela) in enumerate(partes):
                corpo = _cercado(parcela, (Soma, Comparacao))
                saida += (("-" if sinal == "-" else "") if i == 0 else f" {sinal} ") + corpo
            return saida
        case Produto(fatores):
            # O primeiro fator aceita divisão (a/b*c); os outros precisam do parêntese: c*(a/b).
            primeiro, *outros = fatores
            return "*".join([
                _cercado(primeiro, (Soma, Comparacao)),
                *(_cercado(f, (Soma, Comparacao, Produto, Fracao)) for f in outros),
            ])
        case Fracao(cima, baixo):
            return (
                f"{_cercado(cima, (Soma, Comparacao))}/"
                f"{_cercado(baixo, (Soma, Comparacao, Produto, Fracao))}"
            )
        case Potencia(base, expoente):
            dentro = _cercado(base, (Soma, Comparacao, Produto, Fracao, Potencia))
            return f"{dentro}^{_cercado(expoente, (Soma, Comparacao, Produto, Fracao, Potencia))}"
        case Funcao(nome, argumentos):
            return f"{nome}({'; '.join(texto(a) for a in argumentos)})"
        case Comparacao(partes, sinais):
            return _intercalado([texto(p) for p in partes], sinais)
        case Faixa(casos):
            pedacos: list[str] = []
            for conta, condicao in casos:
                pedacos += [texto(conta)] if condicao is None else [texto(condicao), texto(conta)]
            return f"se({'; '.join(pedacos)})"


def _intercalado(partes: list[str], sinais: tuple[str, ...]) -> str:
    saida = partes[0]
    for sinal, parte in zip(sinais, partes[1:], strict=True):
        saida += f" {sinal} {parte}"
    return saida


def _cercado(no: No, tipos: tuple[type, ...]) -> str:
    return f"({texto(no)})" if isinstance(no, tipos) else texto(no)


def texto_da_formula(formula: Formula) -> str:
    if formula.esquerda is None:
        return texto(formula.direita)
    return f"{texto(formula.esquerda)} {formula.sinal} {texto(formula.direita)}"


# ---------------------------------------------------------------------------
# LaTeX
# ---------------------------------------------------------------------------

_SINAL = {"<=": r"\le", ">=": r"\ge", "<": "<", ">": ">", "=": "="}
_FUNCAO = {
    "sen": r"\operatorname{sen}", "tg": r"\operatorname{tg}", "asen": r"\operatorname{arcsen}",
    "acos": r"\arccos", "atg": r"\operatorname{arctg}", "senh": r"\operatorname{senh}",
    "tgh": r"\operatorname{tgh}", "log10": r"\log_{10}", "min": r"\min", "max": r"\max",
    "cos": r"\cos", "cosh": r"\cosh", "ln": r"\ln", "exp": r"\exp",
}


def numero_em_latex(valor: str) -> str:
    """``1.5e-3`` → ``1{,}5 \\cdot 10^{-3}``."""
    corpo, _, expoente = valor.lower().partition("e")
    corpo = corpo.replace(".", "{,}")
    return f"{corpo} \\cdot 10^{{{int(expoente)}}}" if expoente else corpo


def latex(no: No, letras: Mapping[str, str] | None = None) -> str:
    """O desenho, na ordem de quem escreveu. ``letras`` troca cada letra por outro LaTeX (o número
    dela, no passo a passo)."""

    def simbolo(nome: str) -> str:
        if letras is not None and nome in letras:
            return letras[nome]
        return latex_do_nome(nome)

    def grupo(x: No) -> str:
        return rf"\left({andar(x)}\right)"

    def andar(x: No) -> str:
        match x:
            case Numero(valor):
                return numero_em_latex(valor)
            case Letra(nome):
                return simbolo(nome)
            case Constante(nome):
                return r"\pi" if nome == "pi" else r"\mathrm{e}"
            case Soma(partes):
                saida = ""
                for i, (sinal, parcela) in enumerate(partes):
                    corpo = grupo(parcela) if isinstance(parcela, (Soma, Comparacao)) else andar(parcela)
                    if corpo[0] == "-" and (i > 0 or sinal == "-"):  # número negativo no lugar
                        corpo = rf"\left({corpo}\right)"
                    saida += (("-" if sinal == "-" else "") if i == 0 else f" {sinal} ") + corpo
                return saida
            case Produto(fatores):
                saida = ""
                for i, fator in enumerate(fatores):
                    corpo = grupo(fator) if isinstance(fator, (Soma, Comparacao)) else andar(fator)
                    if corpo[0] == "-" and i > 0:
                        corpo = rf"\left({corpo}\right)"
                    ponto = letras is not None or corpo[0].isdigit() or _termina_aberto(fatores[i - 1])
                    saida += corpo if i == 0 else (r" \cdot " if ponto else r"\,") + corpo
                return saida
            case Fracao(cima, baixo):
                return rf"\frac{{{andar(cima)}}}{{{andar(baixo)}}}"
            case Potencia(base, expoente):
                if isinstance(base, Funcao) and base.nome in ("sen", "cos", "tg"):
                    return rf"{_FUNCAO[base.nome]}^{{{andar(expoente)}}}{grupo(base.argumentos[0])}"
                # Letra trocada por número com unidade precisa do parêntese: (6 m)².
                simples = isinstance(base, (Numero, Constante)) or (
                    isinstance(base, Letra) and (letras is None or base.nome not in letras)
                )
                dentro = andar(base) if simples else grupo(base)
                if isinstance(base, Letra) and simples and "'" in dentro:
                    dentro = f"{{{dentro}}}"
                return rf"{dentro}^{{{andar(expoente)}}}"
            case Funcao("raiz", (valor,)):
                return rf"\sqrt{{{andar(valor)}}}"
            case Funcao("raiz", (valor, ordem)):
                return rf"\sqrt[{andar(ordem)}]{{{andar(valor)}}}"
            case Funcao("abs", (valor,)):
                return rf"\left|{andar(valor)}\right|"
            case Funcao(nome, argumentos):
                separados = r";\, ".join(andar(a) for a in argumentos)
                return rf"{_FUNCAO[nome]}\left({separados}\right)"
            case Comparacao(partes, sinais):
                saida = andar(partes[0])
                for sinal, parte in zip(sinais, partes[1:], strict=True):
                    saida += f" {_SINAL[sinal]} {andar(parte)}"
                return saida
            case Faixa(casos):
                linhas = [
                    rf"{andar(valor)} & "
                    + (r"\text{nos outros casos}" if cond is None else rf"\text{{se }} {andar(cond)}")
                    for valor, cond in casos
                ]
                return r"\begin{cases} " + r" \\[4pt] ".join(linhas) + r" \end{cases}"

    return andar(no)


def _termina_aberto(no: No) -> bool:
    """Depois de uma faixa ou de um mínimo, o ponto separa melhor do que o espaço."""
    return isinstance(no, (Faixa, Funcao))


def latex_da_formula(formula: Formula, letras: Mapping[str, str] | None = None) -> str:
    direita = latex(formula.direita, letras)
    if formula.esquerda is None:
        return direita
    esquerda = latex(formula.esquerda, None if formula.nome else letras)
    return f"{esquerda} {_SINAL[formula.sinal]} {direita}"
