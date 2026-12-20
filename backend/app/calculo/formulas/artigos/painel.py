"""O que a folha de fórmulas mostra: as variáveis, o passo a passo, a fórmula geral e a comparação.

A conta já foi feita pelo motor. Aqui ela é dita como está no artigo: cada fórmula com a ordem de quem
a escreveu, depois com os números no lugar das letras, e o resultado.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import sympy as sp
from sympy.printing.latex import LatexPrinter

from app.calculo.formulas import sessao
from app.calculo.formulas.artigos import blocos, folha, geral, unidades
from app.calculo.formulas.artigos.arvore import (
    NOME_DA_CHAVE,
    Faixa,
    Formula,
    Letra,
    No,
    filhos,
    latex_do_nome,
    trocar,
)
from app.calculo.formulas.artigos.escrita import latex, latex_da_formula, texto_da_formula
from core import montador as mt
from core import montador_grandezas as g
from core import montador_historico as mh
from core.montador_grandezas import Unidades

_SINAL_EM_LATEX = {"≥": r"\ge", "≤": r"\le"}
_FUNCOES = {"sin": "sen", "tan": "tg", "asin": "arcsen", "atan": "arctg", "log": "ln"}


class _EmPortugues(LatexPrinter):  # type: ignore[misc]
    """A fórmula que o sympy simplificou, com vírgula decimal e as condições em português."""

    def _print_Rational(self, expr: sp.Rational) -> str:
        if expr.q in (1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 16, 32, 64) and abs(expr.p) < 1000:
            return str(super()._print_Rational(expr))
        return _decimal(float(expr))

    def _print_Float(self, expr: sp.Float) -> str:
        return _decimal(float(expr))

    def _print_Symbol(self, expr: sp.Symbol, style: str = "plain") -> str:
        return latex_do_nome(NOME_DA_CHAVE[expr.name]) if expr.name in NOME_DA_CHAVE else str(
            super()._print_Symbol(expr)
        )

    def _print_Piecewise(self, expr: sp.Piecewise) -> str:
        linhas = []
        for valor, condicao in expr.args:
            quando = (
                r"\text{nos outros casos}" if condicao == sp.true
                else rf"\text{{se }} {self._print(condicao)}"
            )
            linhas.append(rf"{self._print(valor)} & {quando}")
        return r"\begin{cases} " + r" \\[4pt] ".join(linhas) + r" \end{cases}"

    def _hprint_BesselBase(self, *args: Any) -> str:  # pragma: no cover - fora do leitor
        return str(super()._hprint_BesselBase(*args))


def _decimal(valor: float) -> str:
    texto = f"{valor:.5g}"
    if "e" in texto:
        corpo, expoente = texto.split("e")
        return rf"{corpo.replace('.', '{,}')} \cdot 10^{{{int(expoente)}}}"
    return texto.replace(".", "{,}")


def _raiz_feia(e: sp.Expr) -> bool:
    """10^(1/10) é só um número; √2 se lê bem como está."""
    return bool(e.is_Pow and e.base.is_number and e.exp.is_Rational and e.exp.q > 3)


def _uma_raiz_so(expressao: sp.Expr) -> sp.Expr:
    """``√I·√σ/(√c·√q)`` se lê melhor como ``√(I·σ/(c·q))``."""
    fatores = sp.Mul.make_args(expressao)
    dentro = [f for f in fatores if f.is_Pow and f.exp.is_Rational and f.exp.q == 2]
    if len([f for f in dentro if not f.is_number]) < 2:
        return expressao
    fora = sp.Mul(*(f for f in fatores if f not in dentro))
    raiz = sp.Pow(sp.Mul(*(f**2 for f in dentro)), sp.Rational(1, 2), evaluate=False)
    return raiz if fora == 1 else sp.Mul(fora, raiz, evaluate=False)


def em_latex(expressao: sp.Expr) -> str:
    expressao = expressao.replace(_raiz_feia, lambda e: e.evalf(15))
    expressao = _uma_raiz_so(expressao)
    texto = str(_EmPortugues({"inv_trig_style": "full"}).doprint(expressao))
    for de, para in _FUNCOES.items():
        texto = texto.replace(rf"\{de}", rf"\operatorname{{{para}}}")
    return texto


def _numero_em_latex(texto: str) -> str:
    return texto.replace(",", "{,}").replace(".", "{.}")


def _tem_faixa(no: No) -> bool:
    return isinstance(no, Faixa) or any(_tem_faixa(f) for f in filhos(no))


class Painel:
    def __init__(
        self, estado: Mapping[str, Any], base: mt.Montagem, resposta: mt.Resposta | None,
        u: Unidades,
    ) -> None:
        self.estado, self.base, self.resposta, self.u = estado, base, resposta, u
        self.grafo: Mapping[str, Any] = estado["grafo"]
        self.chaves = folha.chaves(self.grafo)
        self.alvo = estado.get("alvo")
        valores = dict(estado["valores"])
        if resposta is None or resposta.valor is None:
            valores.pop(self.alvo, None)  # o número de antes não é a resposta
        self.numeros = sessao.numeros_de(valores, resposta)
        self.saidas = folha.saidas(self.grafo)
        self.erros = dict(base.erros)
        #: (bloco que recebe, letra) → bloco de onde vem.
        self.fontes = {
            (f["para"], f["entrada"]): f["de"] for f in folha.fios_de_valor(self.grafo)
            if f["entrada"] != "valores"
        }

    # ---- números

    def valor_do_bloco(self, id_: str) -> float | None:
        expressao = self.base.saidas.get(id_, {}).get("saida")
        return None if expressao is None else mt.numero_de(expressao, self.numeros)

    def valor_da_letra(self, id_: str, nome: str) -> float | None:
        """O número com que a letra entra na fórmula, na base do programa."""
        fonte = self.fontes.get((id_, nome))
        if fonte is not None:
            return self.valor_do_bloco(fonte)
        numero = self.numeros.get(g.simbolo_de(self.chaves[nome]))
        return None if numero is None else float(numero)

    def valor_da_variavel(self, chave: str) -> float | None:
        numero = self.numeros.get(g.simbolo_de(chave))
        return None if numero is None else float(numero)

    def valores_escritos(self, no: Mapping[str, Any]) -> dict[str, str]:
        """Letra → valor como se lê na conta: com a unidade, ou só o número na fórmula fixa."""
        lida = folha.leitura(no)
        escritos = {}
        for nome in lida.formula.letras:
            valor = self.valor_da_letra(str(no["id"]), nome)
            if valor is None:
                continue
            if lida.fixa:
                fator, desloca = unidades.conversao(
                    lida.unidade(nome), lida.dimensoes[nome], lida.sistema
                )
                escritos[nome] = self.numero((valor - desloca) / fator)
            else:
                escritos[nome] = self.escrito(valor, lida.dimensoes[nome])
        return escritos

    @property
    def na_geral(self) -> bool:
        return bool(self.u.sistema.chave == geral.GERAL)

    def numero(self, valor: float) -> str:
        return geral.numero(valor) if self.na_geral else sessao.numero(valor)

    def escrito(self, valor: float | None, dimensao: str) -> str:
        if valor is None:
            return ""
        numero = self.numero(self.u.da_base(dimensao, valor))
        return f"{numero} {self.u.rotulo(dimensao)}".strip()

    def escrito_em_latex(self, valor: float, dimensao: str, unidade: str | None, sistema: str) -> str:
        """Com a unidade da tela, ou só o número na unidade do artigo, quando a fórmula é fixa."""
        if unidade is not None:
            fator, deslocamento = unidades.conversao(unidade, dimensao, sistema)
            return _numero_em_latex(self.numero((valor - deslocamento) / fator))
        numero = _numero_em_latex(self.numero(self.u.da_base(dimensao, valor)))
        rotulo = self.u.rotulo(dimensao)
        return rf"{numero}\,\text{{{rotulo}}}" if rotulo else numero

    # ---- fórmulas

    def formula(self, no: Mapping[str, Any]) -> dict[str, Any]:
        id_ = str(no["id"])
        lida = folha.leitura(no)
        formula = lida.formula
        valores = {nome: self.valor_da_letra(id_, nome) for nome in formula.letras}
        completa = all(v is not None for v in valores.values())
        dados: dict[str, Any] = {
            "titulo": no["opcoes"].get("titulo") or "",
            "texto": texto_da_formula(formula),
            "latex": latex_da_formula(formula),
            "nome": formula.nome,
            "sinal": formula.sinal,
            "fixa": lida.fixa,
            "duvidas": [
                {"tipo": d.tipo, "texto": d.texto, "letra": d.letra, "sugestao": d.sugestao}
                for d in lida.duvidas
            ],
            "avisos": [*lida.problemas, *lida.avisos],
            "erro": self.erros.get(id_, ""),
            "faltam": [n for n, v in valores.items() if v is None],
            "com_numeros": "",
            "valor": "",
            "letras": [
                {
                    "nome": nome, "latex": latex_do_nome(nome),
                    "vem_de": self.fontes.get((id_, nome)),
                    "valor": self.escrito(valores.get(nome), lida.dimensoes[nome]),
                    "unidade_do_artigo": lida.unidade(nome) if lida.fixa else None,
                    "unidades": list(unidades.propostas(lida.dimensoes[nome], lida.sistema)),
                }
                for nome in lida.dimensoes
            ],
        }
        if completa and formula.letras:
            escritas = {
                nome: self.escrito_em_latex(
                    float(v), lida.dimensoes[nome], lida.unidade(nome) if lida.fixa else None,
                    lida.sistema,
                )
                for nome, v in valores.items() if v is not None
            }
            dados["com_numeros"] = latex_da_formula(formula, escritas)
        if formula.nome:
            valor = self.valor_do_bloco(id_)
            dados["valor"] = self.escrito(valor, lida.dimensoes[formula.nome])
            if completa and valor is None and not dados["erro"]:
                dados["erro"] = self._por_que_nao_saiu(formula)
        elif completa:
            dados["uso"] = self._uso(id_)
        return dados

    @staticmethod
    def _por_que_nao_saiu(formula: Formula) -> str:
        if _tem_faixa(formula.direita):
            return "Nenhuma condição da faixa vale com estes valores."
        return "Com estes valores a conta não dá um número: raiz de negativo ou divisão por zero."

    def _uso(self, id_: str) -> float | None:
        """Quanto do limite a verificação usa: até 1, passa."""
        condicoes = self.base.saidas.get(id_, {}).get("condicao") or ()
        for condicao in condicoes:
            lados = [mt.numero_de(x, self.numeros) for x in (condicao.esquerda, condicao.direita)]
            if None in lados or not lados[1] or lados[1] < 0:
                return None
            return float(lados[0]) / float(lados[1])
        return None

    # ---- comparar

    def comparacao(self, no: Mapping[str, Any]) -> dict[str, Any]:
        id_ = str(no["id"])
        opcoes = no["opcoes"]
        fontes = folha.fontes_do_comparar(self.grafo, id_)
        dimensao = folha.dimensao_da_saida(no)
        valores = [self.valor_do_bloco(f) for f in fontes]
        valor = self.valor_do_bloco(id_)
        por_id = {str(n["id"]): n for n in self.grafo["nos"]}
        escolhido = blocos.indice_do_escolhido(opcoes, len(fontes))
        nome = blocos.nome_do_comparar(opcoes)
        return {
            "nome": nome,
            "latex": latex_do_nome(nome),
            "criterio": opcoes.get("modo") or blocos.MENOR,
            "valor": self.escrito(valor, dimensao),
            "erro": self.erros.get(id_, ""),
            "linhas": [
                {
                    "no": fonte,
                    "nome": folha.nome_da_saida(por_id[fonte]),
                    "latex": latex_do_nome(folha.nome_da_saida(por_id[fonte])),
                    "titulo": por_id[fonte]["opcoes"].get("titulo") or "",
                    "valor": self.escrito(v, dimensao),
                    # Quanto esta fórmula fica acima ou abaixo do valor que passa adiante.
                    "diferenca": (
                        None if v is None or not valor else round((v / valor - 1.0) * 100.0, 2)
                    ),
                    "escolhida": opcoes.get("modo") == blocos.ESCOLHIDO and i == escolhido,
                }
                for i, (fonte, v) in enumerate(zip(fontes, valores, strict=True))
            ],
        }

    # ---- variáveis

    def variaveis(self) -> list[dict[str, Any]]:
        donas: dict[str, list[Mapping[str, Any]]] = {}
        for no in folha.em_ordem(self.grafo):
            if no["tipo"] == blocos.FORMULA_DE_ARTIGO:
                for nome in folha.leitura(no).dimensoes:
                    donas.setdefault(nome, []).append(no)
            else:
                donas.setdefault(folha.nome_da_saida(no), []).append(no)
        return [
            self._variavel(nome, nos) for nome in folha.letras_da_folha(self.grafo)
            if (nos := donas.get(nome))
        ]

    def _variavel(self, nome: str, nos: list[Mapping[str, Any]]) -> dict[str, Any]:
        chave = self.chaves[nome]
        dona = self.saidas.get(nome)
        fonte = dona or next(
            (f for (para, letra), f in self.fontes.items() if letra == nome), None
        )
        formulas = [n for n in nos if n["tipo"] == blocos.FORMULA_DE_ARTIGO]
        if formulas:
            principal = next((n for n in formulas if n["id"] == dona), formulas[0])
            lida = folha.leitura(principal)
            grandeza = lida.grandeza(nome)
            atributos = lida.atributos.get(nome, blocos.Atributos())
            dimensao, proposta = lida.dimensoes[nome], atributos.proposta
            descricao, sinal = atributos.nome, grandeza.sinal_livre
            sugestao = "" if atributos.nome or grandeza.nome == nome else grandeza.nome
        else:
            dimensao, proposta, descricao, sinal = folha.dimensao_da_saida(nos[0]), False, "", True
            sugestao = "Valor que o Comparar passa adiante"
        calculada = fonte is not None and not (
            dona is not None and self.estado["valores"].get(chave) is not None
        )
        if calculada:
            valor = self.valor_do_bloco(str(fonte))
        else:
            numero = self.numeros.get(g.simbolo_de(chave))
            valor = None if numero is None else float(numero)
        origem = self.estado["origens"].get(chave)
        return {
            "nome": nome,
            "latex": latex_do_nome(nome),
            "chave": chave,
            "papel": "resultado" if dona else "ligada" if fonte else "entrada",
            "vem_de": fonte,
            "dimensao": dimensao,
            # Na Geral toda letra é número: não há grandeza a supor nem a confirmar.
            "rotulo_da_dimensao": "" if self.na_geral else g.ROTULOS_DAS_DIMENSOES.get(dimensao, dimensao),
            "proposta": proposta and not self.na_geral,
            "descricao": descricao,
            "sugestao": sugestao,
            "sinal": sinal,
            "unidade": self.u.rotulo(dimensao),
            "valor": self.escrito(valor, dimensao),
            #: O número do campo, na unidade da tela.
            "digitado": sessao.para_o_campo(
                self.estado["valores"].get(chave), self.u.fator(dimensao),
                self.u.deslocamento(dimensao),
            ),
            "copia": mh.copiada(origem),
            "usada_em": [str(n["id"]) for n in nos if n["id"] != dona],
            "alvo": chave == self.alvo,
        }

    # ---- resposta

    def resultado(self) -> dict[str, Any] | None:
        """O que a folha procura, com o que falta para o número sair."""
        nome = next((n for n, c in self.chaves.items() if c == self.alvo), None)
        if nome is None:
            return None
        dona = self.saidas.get(nome)
        item = next(v for v in self.variaveis() if v["nome"] == nome)
        faltam = [] if self.resposta is None else [x.texto for x in self.resposta.faltam]
        sentido = sessao.sinal(self.resposta.sentido) if self.resposta is not None else "="
        alertas = [] if self.resposta is None else list(self.resposta.alertas)
        if dona is not None:  # a fórmula diz sozinha por que o número não saiu
            por_id = folha.formulas(self.grafo)
            erro = self.formula(por_id[dona])["erro"] if dona in por_id else self.erros.get(dona, "")
            alertas = [erro] if erro else []
        return {
            "nome": nome, "latex": item["latex"], "chave": self.alvo, "valor": item["valor"],
            "sentido": "=" if dona is not None or not item["valor"] else sentido,
            "faltam": faltam,
            "alertas": alertas,
        }

    # ---- passo a passo e fórmula geral

    def passos(self) -> list[dict[str, Any]]:
        return [
            {"no": str(no["id"]), "tipo": no["tipo"]} for no in folha.em_ordem(self.grafo)
        ]

    def geral(self) -> dict[str, str] | None:
        """Tudo substituído numa fórmula só, em função do que se preenche."""
        achada = self.expressao_geral()
        if achada is None:
            return None
        nome, sinal, direita = achada
        escrita = em_latex(direita) if isinstance(direita, sp.Basic) else latex(direita)
        return {
            "latex": f"{latex_do_nome(nome)} {_SINAL_EM_LATEX.get(sinal, '=')} {escrita}", "texto": "",
        }

    def expressao_geral(self) -> tuple[str, str, sp.Expr | No] | None:
        """A letra procurada, o sinal e a conta: do sympy, ou como foi escrita quando tem faixa."""
        nome = next((n for n, c in self.chaves.items() if c == self.alvo), None)
        if nome is None:
            return None
        dona = self.saidas.get(nome)
        if dona is not None:
            expressao = self.base.saidas.get(dona, {}).get("saida")
            if expressao is None:
                return None
            if expressao.has(sp.Piecewise, sp.Min, sp.Max):
                direita = self._substituida(dona)
                if direita is not None:
                    return nome, "=", direita
            return nome, "=", mt.limpar(expressao, False)
        isoladas = self.resposta.isoladas if self.resposta is not None else ()
        manda = self.resposta.manda if self.resposta is not None else None
        achada = manda or next((i for i in isoladas if i.formula is not None), None)
        if achada is None or achada.formula is None:
            return None
        return nome, str(sessao.sinal(achada.lado)), achada.formula.expressao

    def _substituida(self, id_: str, nivel: int = 0) -> No | None:
        """A fórmula escrita com as outras no lugar das letras, sem mexer no jeito de escrever."""
        no = next(n for n in self.grafo["nos"] if n["id"] == id_)
        if no["tipo"] != blocos.FORMULA_DE_ARTIGO or nivel > 12:
            return None
        lida = folha.leitura(no)
        if lida.fixa:
            return None

        def troca(letra: str) -> No | None:
            fonte = self.fontes.get((id_, letra))
            if fonte is None:
                return None
            dentro = self._substituida(fonte, nivel + 1)
            return dentro if dentro is not None else Letra(letra)

        return trocar(lida.formula.direita, troca)

    def ligacoes(self) -> list[dict[str, Any]]:
        """Uma por par de blocos: o que passa de um para o outro."""
        pares: dict[tuple[str, str], list[dict[str, str]]] = {}
        por_id = {str(n["id"]): n for n in self.grafo["nos"]}
        for fio in folha.fios_de_valor(self.grafo):
            origem = por_id[fio["de"]]
            nome = folha.nome_da_saida(origem)
            pares.setdefault((fio["de"], fio["para"]), []).append({
                "saida": nome,
                "entrada": nome if fio["entrada"] == "valores" else fio["entrada"],
                "latex": latex_do_nome(nome),
                "valor": self.escrito(
                    self.valor_do_bloco(fio["de"]), folha.dimensao_da_saida(origem)
                ),
            })
        return [{"de": de, "para": para, "letras": x} for (de, para), x in pares.items()]


def montar_painel(
    estado: Mapping[str, Any], base: mt.Montagem, resposta: mt.Resposta | None, u: Unidades,
) -> dict[str, Any]:
    p = Painel(estado, base, resposta, u)
    return {
        "formulas": {i: p.formula(n) for i, n in folha.formulas(p.grafo).items()},
        "comparacoes": {i: p.comparacao(n) for i, n in folha.comparacoes(p.grafo).items()},
        "variaveis": p.variaveis(),
        "passos": p.passos(),
        "ligacoes": p.ligacoes(),
        "geral": p.geral(),
        "resposta": p.resultado(),
    }


def tem_conta(
    estado: Mapping[str, Any], base: mt.Montagem, resposta: mt.Resposta | None, u: Unidades,
) -> bool:
    """Alguma fórmula já deu valor, ou alguma verificação já se fecha."""
    p = Painel(estado, base, resposta, u)
    return any(
        (f := p.formula(n))["valor"] or f.get("uso") is not None
        for n in folha.formulas(p.grafo).values()
    )
