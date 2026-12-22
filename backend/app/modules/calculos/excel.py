"""O caderno em .xlsx, com as fórmulas vivas. Quem as escreve é o navegador; aqui elas viram arquivo.

O openpyxl grava a fórmula sem o valor, e a planilha apareceria vazia no celular até ser recalculada. O
valor que o navegador calculou entra depois, direto no XML de cada aba.
"""

import re
from io import BytesIO
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from openpyxl import Workbook
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.worksheet import Worksheet

from app.schemas import cadernos as s

_FINA = Side(style="thin", color="B8C4D0")
_FORMULA = re.compile(r'<c r="([A-Z]+\d+)"((?: s="\d+")?)(?: t="\w+")?><f>(.*?)</f><v\s*(?:/>|></v>)</c>', re.S)


def _estilo(aba: Worksheet, linha: int, coluna: int, estilo: str | None) -> None:
    celula = aba.cell(linha, coluna)
    if estilo == "titulo":
        celula.font = Font(bold=True, size=14)
    elif estilo == "secao":
        celula.font = Font(bold=True, size=12)
    elif estilo == "cabeca":
        celula.font = Font(bold=True)
        celula.fill = PatternFill("solid", fgColor="E3EAF2")
        celula.border = Border(bottom=_FINA)
        celula.alignment = Alignment(vertical="center")
    elif estilo == "nota":
        celula.font = Font(italic=True, color="5A6B7E")
    elif estilo == "dado":
        # O que se digita em azul e o que se calcula em preto, como na tela.
        celula.font = Font(color="1D6FCC")
    elif estilo == "total":
        celula.font = Font(bold=True)
        celula.border = Border(top=_FINA)
    elif estilo == "porCima":
        celula.font = Font(color="A97A12")
        celula.fill = PatternFill("solid", fgColor="FFF3D6")


def _aba(livro: Workbook, folha: s.FolhaDaPlanilha) -> dict[str, s.CelulaDaPlanilha]:
    """Escreve a aba e devolve as células com fórmula, pelo endereço."""
    aba = livro.create_sheet(folha.nome)
    com_formula: dict[str, s.CelulaDaPlanilha] = {}
    for c in folha.celulas:
        celula = aba.cell(c.l, c.c + 1)
        if c.f:
            celula.value = f"={c.f}"
            com_formula[celula.coordinate] = c
        elif c.v is not None:
            celula.value = c.v
            # Texto que começa com "=" continua texto.
            if isinstance(c.v, str):
                celula.data_type = "s"
        if c.n:
            celula.number_format = c.n
        if c.e:
            _estilo(aba, c.l, c.c + 1, c.e)
    for k, largura in enumerate(folha.larguras, start=1):
        aba.column_dimensions[get_column_letter(k)].width = largura
    if folha.congelar:
        aba.freeze_panes = f"A{folha.congelar + 1}"
    if folha.filtro:
        aba.auto_filter.ref = folha.filtro
    if folha.cores:
        aba.conditional_formatting.add(folha.cores, ColorScaleRule(
            start_type="min", start_color="FFFFFF", end_type="max", end_color="7FB2EA"))
    return com_formula


def _com_valores(xml: str, celulas: dict[str, s.CelulaDaPlanilha]) -> str:
    """Põe em cada fórmula o valor que ela dá: `<f>A1*2</f><v>8</v>`."""
    def trocar(m: re.Match[str]) -> str:
        endereco, estilo, formula = m.group(1), m.group(2), m.group(3)
        valor = celulas[endereco].v if endereco in celulas else None
        if valor is None:
            return m.group(0)
        if isinstance(valor, bool):
            return f'<c r="{endereco}"{estilo} t="b"><f>{formula}</f><v>{int(valor)}</v></c>'
        if isinstance(valor, str):
            return f'<c r="{endereco}"{estilo} t="str"><f>{formula}</f><v>{escape(valor)}</v></c>'
        return f'<c r="{endereco}"{estilo}><f>{formula}</f><v>{valor!r}</v></c>'
    return _FORMULA.sub(trocar, xml)


def montar(planilha: s.PlanilhaDoCaderno) -> bytes:
    livro = Workbook()
    livro.remove(livro.worksheets[0])
    das_abas = [_aba(livro, folha) for folha in planilha.folhas]
    for n in planilha.nomes:
        livro.defined_names[n.nome] = DefinedName(n.nome, attr_text=n.onde)
    # Ao abrir, o Excel confere tudo de novo.
    livro.calculation.fullCalcOnLoad = True
    cru, pronto = BytesIO(), BytesIO()
    livro.save(cru)
    with ZipFile(cru) as de, ZipFile(pronto, "w", ZIP_DEFLATED) as para:
        for item in de.infolist():
            conteudo = de.read(item.filename)
            m = re.fullmatch(r"xl/worksheets/sheet(\d+)\.xml", item.filename)
            if m:
                conteudo = _com_valores(conteudo.decode("utf-8"), das_abas[int(m.group(1)) - 1]).encode("utf-8")
            para.writestr(item, conteudo)
    return pronto.getvalue()
