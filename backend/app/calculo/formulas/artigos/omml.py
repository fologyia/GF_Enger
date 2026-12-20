"""A fórmula como equação do Word (OMML), na ordem de quem escreveu."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from xml.sax.saxutils import escape, quoteattr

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
)

_SINAL = {"<=": "≤", ">=": "≥"}
_FUNCAO = {
    "asen": "arcsen", "acos": "arccos", "atg": "arctg", "min": "mín", "max": "máx",
}


def trecho(texto: str, reto: bool = False) -> str:
    estilo = '<m:rPr><m:sty m:val="p"/></m:rPr>' if reto else ""
    return f'<m:r>{estilo}<m:t xml:space="preserve">{escape(texto)}</m:t></m:r>'


def cercado(dentro: str, abre: str = "(", fecha: str = ")") -> str:
    marcas = f"<m:begChr m:val={quoteattr(abre)}/><m:endChr m:val={quoteattr(fecha)}/>"
    return f"<m:d><m:dPr>{marcas}</m:dPr><m:e>{dentro}</m:e></m:d>"


def funcao(nome: str, argumentos: Sequence[str]) -> str:
    return trecho(nome, reto=True) + cercado(trecho("; ").join(argumentos))


def faixa(casos: Sequence[tuple[str, str | None]]) -> str:
    """Uma linha por caso: a conta e quando ela vale."""
    linhas = "".join(
        f"<m:mr><m:e>{conta}</m:e><m:e>"
        + (trecho("nos outros casos", reto=True) if quando is None else trecho("se ", reto=True) + quando)
        + "</m:e></m:mr>"
        for conta, quando in casos
    )
    colunas = (
        '<m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="2"/><m:mcJc m:val="left"/></m:mcPr></m:mc>'
        "</m:mcs></m:mPr>"
    )
    return cercado(f"<m:m>{colunas}{linhas}</m:m>", "{", "")


def nome_da_letra_em_omml(nome: str) -> str:
    base, *indices = nome.split("_")
    if not indices:
        return trecho(base)
    return f"<m:sSub><m:e>{trecho(base)}</m:e><m:sub>{trecho(','.join(indices))}</m:sub></m:sSub>"


def _numero(valor: str) -> str:
    corpo, _, expoente = valor.lower().partition("e")
    corpo = corpo.replace(".", ",")
    return trecho(corpo) if not expoente else trecho(f"{corpo}·") + _potencia(
        trecho("10"), trecho(expoente.lstrip("+").replace("-", "−"))
    )


def _potencia(base: str, expoente: str) -> str:
    return f"<m:sSup><m:e>{base}</m:e><m:sup>{expoente}</m:sup></m:sSup>"


def omml(no: No, letras: Mapping[str, str] | None = None) -> str:
    """``letras`` troca cada letra pelo valor dela, já escrito (``45 kN·m``)."""
    trocadas = letras or {}

    def com_grupo(x: No, tipos: tuple[type, ...], primeiro: bool = False) -> str:
        negativo = isinstance(x, Letra) and trocadas.get(x.nome, "").startswith(("-", "−"))
        return cercado(andar(x)) if isinstance(x, tipos) or (negativo and not primeiro) else andar(x)

    def andar(x: No) -> str:
        match x:
            case Numero(valor):
                return _numero(valor)
            case Letra(nome):
                return trecho(trocadas[nome], reto=True) if nome in trocadas else nome_da_letra_em_omml(nome)
            case Constante(nome):
                return trecho("π" if nome == "pi" else "e")
            case Soma(partes):
                saida = ""
                for i, (sinal, parcela) in enumerate(partes):
                    antes = ("−" if sinal == "-" else "") if i == 0 else (" − " if sinal == "-" else " + ")
                    corpo = com_grupo(parcela, (Soma, Comparacao), primeiro=not antes)
                    saida += (trecho(antes) if antes else "") + corpo
                return saida
            case Produto(fatores):
                return trecho("·").join(
                    com_grupo(f, (Soma, Comparacao), primeiro=i == 0) for i, f in enumerate(fatores)
                )
            case Fracao(cima, baixo):
                return f"<m:f><m:num>{andar(cima)}</m:num><m:den>{andar(baixo)}</m:den></m:f>"
            case Potencia(base, expoente):
                simples = isinstance(base, (Numero, Constante)) or (
                    isinstance(base, Letra) and base.nome not in trocadas
                )
                return _potencia(andar(base) if simples else cercado(andar(base)), andar(expoente))
            case Funcao("raiz", (valor,)):
                return (
                    '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>'
                    f"<m:e>{andar(valor)}</m:e></m:rad>"
                )
            case Funcao("raiz", (valor, ordem)):
                return f"<m:rad><m:deg>{andar(ordem)}</m:deg><m:e>{andar(valor)}</m:e></m:rad>"
            case Funcao("abs", (valor,)):
                return cercado(andar(valor), "|", "|")
            case Funcao("log10", (valor,)):
                base_10 = f"<m:sSub><m:e>{trecho('log', True)}</m:e><m:sub>{trecho('10')}</m:sub></m:sSub>"
                return base_10 + cercado(andar(valor))
            case Funcao(nome, argumentos):
                return funcao(_FUNCAO.get(nome, nome), [andar(a) for a in argumentos])
            case Comparacao(partes, sinais):
                saida = andar(partes[0])
                for sinal, parte in zip(sinais, partes[1:], strict=True):
                    saida += trecho(f" {_SINAL.get(sinal, sinal)} ") + andar(parte)
                return saida
            case Faixa(casos):
                return faixa([
                    (andar(valor), None if quando is None else andar(quando)) for valor, quando in casos
                ])

    return andar(no)


def omml_da_formula(formula: Formula, letras: Mapping[str, str] | None = None) -> str:
    direita = omml(formula.direita, letras)
    if formula.esquerda is None:
        return direita
    esquerda = omml(formula.esquerda, None if formula.nome else letras)
    return esquerda + trecho(f" {_SINAL.get(formula.sinal, formula.sinal)} ") + direita
