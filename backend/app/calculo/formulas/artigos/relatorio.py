"""O memorial da folha de fórmulas em Word e a planilha dela, com as fórmulas vivas."""

from __future__ import annotations

import io
from collections.abc import Mapping
from typing import Any

import sympy as sp
from docx.oxml import parse_xml
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.workbook.defined_name import DefinedName

from app.calculo.formulas import sessao
from app.calculo.formulas.artigos import (
    blocos,
    conta,
    folha,
    geral,
    relatorio_da_faixa,
    relatorio_do_motor,
)
from app.calculo.formulas.artigos.arvore import Formula
from app.calculo.formulas.artigos.escrita import texto_da_formula
from app.calculo.formulas.artigos.omml import nome_da_letra_em_omml, omml, omml_da_formula, trecho
from app.calculo.formulas.artigos.painel import Painel
from core import montador as mt
from core import montador_planilha as mp
from core import montador_registro as rg
from core import montador_word as mw
from core.montador_grandezas import Unidades
from core.technical_records import criar_registro_tecnico
from core.word_documento import DocumentoWord

_M = "http://schemas.openxmlformats.org/officeDocument/2006/math"
_SINAL = {"≥": " ≥ ", "≤": " ≤ "}


def _origem(p: Painel, v: Mapping[str, Any]) -> str:
    if v["papel"] == "ligada":
        return "Vem de outra fórmula"
    if v["chave"] == p.alvo:
        return "Resposta da folha"
    if v["papel"] == "resultado":
        return "Calculado pela fórmula"
    return str(p.estado["origens"].get(v["chave"]) or "")


def _o_que_e(v: Mapping[str, Any]) -> str:
    return str(v["descricao"] or v["sugestao"] or v["rotulo_da_dimensao"] or "—")


def _para_ler(formula: Formula) -> str:
    """O texto da fórmula com ≤ e ≥ no lugar do que se digita."""
    return texto_da_formula(formula).replace("<=", "≤").replace(">=", "≥")


def _titulo(quem: Mapping[str, str]) -> str:
    return f"{quem['assunto']}: {quem.get('subtitulo', '')}" if quem.get("assunto") else "Fórmulas de artigos"


def _unidades_do_artigo(lida: blocos.Leitura) -> str:
    return "; ".join(f"{n} em {lida.unidade(n) or 'número puro'}" for n in lida.dimensoes)


# ---------------------------------------------------------------------------
# Word
# ---------------------------------------------------------------------------


def _equacao(documento: DocumentoWord, partes: str) -> None:
    documento.doc.add_paragraph()._p.append(
        parse_xml(f'<m:oMath xmlns:m="{_M}">{partes}</m:oMath>')
    )


def _formula_no_word(documento: DocumentoWord, p: Painel, no: Mapping[str, Any], numero: int) -> None:
    dados, lida = p.formula(no), folha.leitura(no)
    documento.paragrafo(f"{numero}. {dados['titulo'] or dados['nome'] or 'Verificação'}", negrito=True)
    _equacao(documento, omml_da_formula(lida.formula))
    if lida.sistema == geral.GERAL:
        if rotulos := "; ".join(f"{n} em {lida.unidade(n)}" for n in lida.dimensoes if lida.unidade(n)):
            documento.paragrafo(f"Rótulos das letras: {rotulos}.")
    elif lida.fixa:
        documento.paragrafo(f"Vale nas unidades do artigo: {_unidades_do_artigo(lida)}.")
    if dados["com_numeros"]:
        _equacao(documento, omml_da_formula(lida.formula, p.valores_escritos(no)))
    if dados["valor"]:
        _equacao(documento, nome_da_letra_em_omml(dados["nome"]) + trecho(" = ") + trecho(dados["valor"], reto=True))
    if dados["faltam"]:
        documento.paragrafo(f"Falta preencher: {', '.join(dados['faltam'])}.")
    if (uso := dados.get("uso")) is not None:
        documento.paragrafo(_situacao(uso, lida.formula.sinal))
    for aviso in filter(None, [dados["erro"], *dados["avisos"]]):
        documento.paragrafo(f"Atenção: {aviso}")


def _situacao(uso: float, sinal: str) -> str:
    if sinal == "=":
        return "Os dois lados fecham." if abs(uso - 1.0) <= 1e-3 else "Os dois lados não fecham."
    passa = "Atende" if uso <= 1.0 + 1e-9 else "Não atende"
    return f"{passa}: usa {sessao.numero(uso * 100.0)} % do limite."


def _comparacao_no_word(documento: DocumentoWord, p: Painel, no: Mapping[str, Any], numero: int) -> None:
    dados = p.comparacao(no)
    documento.paragrafo(f"{numero}. Comparação: {dados['nome']}", negrito=True)
    documento.tabela(
        ("Fórmula", "Valor", "Diferença (%)"),
        [
            [
                f"{x['nome']} ({x['titulo']})" if x["titulo"] else x["nome"], x["valor"],
                "" if x["diferenca"] is None else sessao.numero(x["diferenca"]),
            ]
            for x in dados["linhas"]
        ],
        (90.0, 50.0, 40.0),
    )
    documento.paragrafo(f"Passa adiante: {dados['criterio'].lower()}, {dados['nome']} = {dados['valor']}.")


def gerar_word(
    estado: Mapping[str, Any], base: mt.Montagem, resposta: mt.Resposta | None,
    u: Unidades, quem: Mapping[str, str], sistema: str, guardada: Mapping[str, Any] | None = None,
) -> bytes:
    """As fórmulas como estão no artigo, com a fonte, os limites, os valores e cada conta."""
    p = Painel(estado, base, resposta, u)
    documento = DocumentoWord()
    documento.titulo(_titulo(quem), 1)

    documento.titulo("Origem das fórmulas", 2)
    documento.paragrafo(f"Fonte: {quem['fonte']}." if quem.get("fonte") else "Fonte não informada.")
    documento.paragrafo(
        f"Limites de uso: {quem['limites']}" if quem.get("limites") else "Limites de uso não informados."
    )

    resultado = p.resultado()
    documento.titulo("Resultado", 2)
    if resultado is not None:
        documento.paragrafo(
            f"{resultado['nome']} {resultado['sentido']} {resultado['valor']}", negrito=True
        )
    for no in folha.formulas(p.grafo).values():
        uso = p.formula(no).get("uso")
        if uso is not None:
            formula = folha.leitura(no).formula
            documento.paragrafo(f"{_para_ler(formula)}: {_situacao(uso, formula.sinal)}")

    variaveis = p.variaveis()
    documento.titulo("Valores", 2)
    documento.tabela(
        ("Letra", "O que é", "Valor", "De onde veio"),
        [[v["nome"], _o_que_e(v), v["valor"], _origem(p, v)] for v in variaveis],
        (30.0, 70.0, 50.0, 60.0),
    )
    supostas = [v["nome"] for v in variaveis if v["proposta"]]
    if supostas:
        documento.paragrafo(
            f"Grandeza suposta pelo programa, sem confirmação: {', '.join(supostas)}."
        )

    documento.titulo("Passo a passo", 2)
    for numero, no in enumerate(folha.em_ordem(p.grafo), 1):
        escrever = _formula_no_word if no["tipo"] == blocos.FORMULA_DE_ARTIGO else _comparacao_no_word
        escrever(documento, p, no, numero)

    geral = _formula_geral(p)
    if geral:
        documento.titulo("Fórmula geral", 2)
        _equacao(documento, geral)
    if dados := relatorio_da_faixa.testada(p, sistema, guardada):
        relatorio_da_faixa.no_word(documento, dados)
    return bytes(documento.bytes())


def _formula_geral(p: Painel) -> str:
    achada = p.expressao_geral()
    if achada is None:
        return ""
    nome, sinal, direita = achada
    corpo = str(mw.em_omml(direita)) if isinstance(direita, sp.Basic) else omml(direita)
    return nome_da_letra_em_omml(nome) + trecho(_SINAL.get(sinal, " = ")) + corpo


# ---------------------------------------------------------------------------
# Excel
# ---------------------------------------------------------------------------

_ABA = "Calculo"
_CABECALHO = PatternFill("solid", fgColor="24577A")
_ENTRADA = PatternFill("solid", fgColor="FFF3C4")


class _Planilha:
    def __init__(self, p: Painel, u: Unidades) -> None:
        self.p, self.u = p, u
        self.livro = Workbook()
        self.aba = self.livro.active
        self.aba.title = _ABA
        self.linha = 1
        #: O que está em cada letra ou bloco: o nome da célula com o valor na base.
        self.simbolos: dict[str, sp.Symbol] = {}

    def texto(self, coluna: int, valor: str, **estilo: Any) -> None:
        """Texto é texto, mesmo começando por ``=``."""
        celula = self.aba.cell(self.linha, coluna)
        celula.value = valor
        if valor:
            celula.data_type = "s"
        for nome, x in estilo.items():
            setattr(celula, nome, x)

    def titulos(self, *titulos: str) -> None:
        for coluna, titulo in enumerate(titulos, 1):
            self.texto(coluna, titulo, fill=_CABECALHO, font=Font(bold=True, color="FFFFFF"))
        self.linha += 1

    def secao(self, titulo: str) -> None:
        self.linha += 1
        self.texto(1, titulo, font=Font(bold=True))
        self.linha += 1

    def batizar(self, quem: str, chave: str, coluna: str) -> None:
        """Dá nome à célula: as fórmulas das outras linhas a chamam por ele."""
        self.simbolos[quem] = sp.Symbol(chave, real=True)
        nome = mp.nome_da_celula(chave)
        self.livro.defined_names[nome] = DefinedName(
            nome, attr_text=f"'{_ABA}'!${coluna}${self.linha}"
        )

    # ---- as partes

    def entradas(self, variaveis: list[dict[str, Any]]) -> None:
        self.secao("Valores")
        self.titulos("Letra", "O que é", "Valor", "Unidade", "Na base", "De onde veio")
        for v in variaveis:
            if v["papel"] != "entrada":
                continue
            fator, desloca = self.u.fator(v["dimensao"]), self.u.deslocamento(v["dimensao"])
            valor = self.p.valor_da_variavel(v["chave"])
            self.texto(1, v["nome"])
            self.texto(2, _o_que_e(v))
            celula = self.aba.cell(self.linha, 3)
            celula.value = None if valor is None else float(self.u.da_base(v["dimensao"], valor))
            celula.fill = _ENTRADA
            self.texto(4, v["unidade"])
            mais = f"+{desloca!r}" if desloca else ""
            self.aba.cell(self.linha, 5, f'=IF(C{self.linha}="","",C{self.linha}*{fator!r}{mais})')
            self.texto(6, _origem(self.p, v))
            self.batizar(f"letra {v['nome']}", v["chave"], "E")
            self.linha += 1

    def letras(self, no: Mapping[str, Any], lida: blocos.Leitura) -> dict[str, sp.Expr]:
        """Cada letra da fórmula pela célula dela, na unidade em que a fórmula a usa."""
        id_ = str(no["id"])
        return {
            nome: blocos.valor_na_formula(
                lida, nome,
                self.simbolos[f"bloco {f}" if (f := self.p.fontes.get((id_, nome))) else f"letra {nome}"],
            )
            for nome in lida.formula.letras
        }

    def formula(self, expressao: sp.Expr) -> str:
        """Sem algum valor, a célula fica vazia em vez de fazer a conta com zero."""
        nomes = sorted(mp.nome_da_celula(s.name) for s in expressao.free_symbols)
        corpo = mp.em_excel(expressao)
        return f'=IF(COUNT({",".join(nomes)})<{len(nomes)},"",{corpo})' if nomes else f"={corpo}"

    def resultado(self, no: Mapping[str, Any], escrita: str, expressao: sp.Expr, dimensao: str) -> None:
        nome = folha.nome_da_saida(no)
        self.texto(1, nome or "Valor")
        self.texto(2, escrita, alignment=Alignment(wrap_text=True))
        fator, desloca = self.u.fator(dimensao), self.u.deslocamento(dimensao)
        menos = f"-{desloca!r}" if desloca else ""
        self.aba.cell(self.linha, 3, f'=IF(E{self.linha}="","",(E{self.linha}{menos})/{fator!r})')
        self.texto(4, self.u.rotulo(dimensao))
        self.aba.cell(self.linha, 5, self.formula(expressao))
        self.texto(6, str(no["opcoes"].get("titulo") or ""))
        self.batizar(f"bloco {no['id']}", self.p.chaves.get(nome, f"valor_{no['id']}"), "E")
        self.linha += 1

    def resultados(self) -> list[Mapping[str, Any]]:
        """As fórmulas na ordem da conta. Devolve as que só verificam."""
        self.secao("Fórmulas")
        self.titulos("Letra", "Fórmula", "Valor", "Unidade", "Na base", "Nome")
        verificacoes: list[Mapping[str, Any]] = []
        for no in folha.em_ordem(self.p.grafo):
            dimensao = folha.dimensao_da_saida(no)
            if no["tipo"] == blocos.COMPARAR:
                fontes = [
                    self.simbolos[f"bloco {f}"]
                    for f in folha.fontes_do_comparar(self.p.grafo, str(no["id"]))
                ]
                if len(fontes) > 1:
                    criterio = str(no["opcoes"].get("modo") or blocos.MENOR)
                    self.resultado(no, criterio, blocos.valor_do_comparar(no["opcoes"], fontes), dimensao)
                continue
            lida = folha.leitura(no)
            if not lida.formula.tem_valor:
                verificacoes.append(no)
                continue
            conta_dela = conta.em_sympy(lida.formula.direita, self.letras(no, lida))
            if lida.formula.nome:
                conta_dela = blocos.valor_no_programa(lida, lida.formula.nome, conta_dela)
            self.resultado(no, texto_da_formula(lida.formula), conta_dela, dimensao)
        return verificacoes

    def verificacoes(self, nos: list[Mapping[str, Any]]) -> None:
        if not nos:
            return
        self.secao("Verificações")
        self.titulos("Verificação", "Nome", "Valor", "Limite", "Uso", "Situação")
        for no in nos:
            lida = folha.leitura(no)
            letras, formula = self.letras(no, lida), lida.formula
            assert formula.esquerda is not None
            lados = [conta.em_sympy(x, letras) for x in (formula.esquerda, formula.direita)]
            if formula.sinal in (">=", ">"):
                lados.reverse()
            n = self.linha
            self.texto(1, texto_da_formula(formula))
            self.texto(2, str(no["opcoes"].get("titulo") or ""))
            self.aba.cell(n, 3, self.formula(lados[0]))
            self.aba.cell(n, 4, self.formula(lados[1]))
            self.aba.cell(n, 5, f'=IF(COUNT(C{n},D{n})<2,"",C{n}/D{n})').number_format = "0.0%"
            passa = (
                f'IF(ABS(E{n}-1)<=0.001,"Fecha","Não fecha")' if formula.sinal == "="
                else f'IF(E{n}<=1,"Atende","Não atende")'
            )
            self.aba.cell(n, 6, f'=IF(E{n}="","",{passa})')
            self.linha += 1


def gerar_planilha(
    estado: Mapping[str, Any], base: mt.Montagem, resposta: mt.Resposta | None,
    u: Unidades, quem: Mapping[str, str], sistema: str, guardada: Mapping[str, Any] | None = None,
) -> bytes:
    """Mudar um valor refaz todas as fórmulas, com faixa, mínimo e máximo."""
    relatorio_do_motor.nova_planilha()
    p = Painel(estado, base, resposta, u)
    x = _Planilha(p, u)
    x.texto(1, _titulo(quem), font=Font(bold=True, size=13))
    for rotulo, campo in (("Assunto", "assunto"), ("O que atende", "subtitulo"), ("Fonte", "fonte"),
                          ("Limites de uso", "limites")):
        if quem.get(campo):
            x.linha += 1
            x.texto(1, rotulo, font=Font(bold=True))
            x.texto(2, quem[campo])
    x.linha += 1
    x.texto(1, "Mude as células amarelas, na unidade da coluna D, e a conta acompanha. A coluna E traz "
               "o valor na base que as fórmulas usam.")
    x.linha += 1
    x.entradas(p.variaveis())
    x.verificacoes(x.resultados())
    for coluna, largura in zip("ABCDEF", (26, 44, 18, 16, 18, 30), strict=True):
        x.aba.column_dimensions[coluna].width = largura
    if dados := relatorio_da_faixa.testada(p, sistema, guardada):
        relatorio_da_faixa.no_excel(x.livro, dados)
    saida = io.BytesIO()
    x.livro.save(saida)
    return saida.getvalue()


# ---------------------------------------------------------------------------
# Registro do projeto
# ---------------------------------------------------------------------------


def registro_tecnico(
    estado: Mapping[str, Any], base: mt.Montagem, resposta: mt.Resposta | None, u: Unidades,
    quem: Mapping[str, str], dominio: str, modulo_id: str, titulo: str,
) -> dict[str, Any]:
    """O que o memorial do projeto mostra. A referência é a fonte da folha, e não a do Montador."""
    p = Painel(estado, base, resposta, u)
    entradas: dict[str, Any] = {}
    resultados: dict[str, Any] = {}
    for v in (variaveis := p.variaveis()):
        rotulo = f"{v['nome']} ({v['unidade']})" if v["unidade"] else v["nome"]
        if v["papel"] == "entrada" and v["chave"] != p.alvo:
            numero = p.valor_da_variavel(v["chave"])
            destino = entradas
        else:
            dona = p.saidas.get(v["nome"])
            numero = p.valor_do_bloco(dona) if dona else p.valor_da_variavel(v["chave"])
            destino = resultados
        if numero is not None and v["papel"] != "ligada":
            destino[rotulo] = float(u.da_base(v["dimensao"], numero))
    criterios, usos, alertas = [], [], []
    for no in folha.formulas(p.grafo).values():
        dados, formula = p.formula(no), folha.leitura(no).formula
        alertas += [f"{_para_ler(formula)}: {x}" for x in (dados["erro"], *dados["avisos"]) if x]
        if dados["faltam"]:
            alertas.append(f"{_para_ler(formula)}: falta preencher {', '.join(dados['faltam'])}.")
        if (uso := dados.get("uso")) is not None:
            criterios.append(f"{_para_ler(formula)}: {_situacao(uso, formula.sinal)}")
            if formula.sinal != "=":
                usos.append(uso)
    if usos:
        resultados["utilizacao"] = max(usos)
    supostas = [v["nome"] for v in variaveis if v["proposta"]]
    if supostas:
        alertas.append(f"Grandeza suposta pelo programa, sem confirmação: {', '.join(supostas)}.")
    if not quem.get("fonte"):
        alertas.append("Fonte das fórmulas não informada.")
    achado = p.resultado()
    frases = [f"{achado['nome']} {achado['sentido']} {achado['valor']}."] if achado and achado["valor"] else []
    conclusao = " ".join([*frases, *criterios])
    registro = dict(criar_registro_tecnico(
        modulo="Fórmulas de artigos", modulo_id=modulo_id, titulo=titulo, status="Calculado",
        resumo=conclusao, entradas=entradas, resultados=resultados,
        premissas=[f"Limites de uso: {quem['limites']}"] if quem.get("limites") else [],
        metodo=f"{_titulo(quem)}. Fórmulas como estão na fonte, calculadas na ordem em que se ligam.",
        equacoes=[
            _para_ler(folha.leitura(n).formula) for n in folha.em_ordem(p.grafo)
            if n["tipo"] == blocos.FORMULA_DE_ARTIGO
        ],
        criterios=criterios, alertas=alertas,
        referencias=[quem["fonte"]] if quem.get("fonte") else [], conclusao=conclusao,
    ))
    registro["montagem"] = dict(rg.documento(
        dominio, estado["grafo"], estado["valores"], estado["origens"], p.alvo, None,
        estado["unidades"],
    ))
    return registro
