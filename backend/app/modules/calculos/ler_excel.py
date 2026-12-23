"""Lê um .xlsx célula a célula: o valor que o Excel mostrava, a fórmula e o formato. Não interpreta nada.

Quem acha as tabelas, dá nome às contas e confere com os valores do Excel é o navegador, que tem o motor.
"""

from datetime import date, datetime, time, timedelta
from io import BytesIO
from typing import Any
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook
from openpyxl.utils.datetime import to_excel
from openpyxl.worksheet.formula import ArrayFormula

from app.erros import FalhaDaApi
from app.schemas import cadernos as s

MAIOR_ARQUIVO = 15 * 1024 * 1024
_MAIOR_ABERTO = 300 * 1024 * 1024
_MAIS_CELULAS = 400_000
_MAIS_ABAS = 60


def _recusar() -> FalhaDaApi:
    return FalhaDaApi(422, "planilha_nao_lida", "Não consegui ler este arquivo. Salve no Excel como .xlsx, sem senha, e tente de novo.")


def _grande() -> FalhaDaApi:
    return FalhaDaApi(413, "planilha_grande", "Planilha grande demais: até 15 MB e 400 mil células.")


def _conferir(dados: bytes) -> None:
    """O .xlsx é um zip: um arquivo pequeno pode esconder gigabytes."""
    if len(dados) > MAIOR_ARQUIVO:
        raise _grande()
    try:
        with ZipFile(BytesIO(dados)) as zip_:
            if sum(i.file_size for i in zip_.infolist()) > _MAIOR_ABERTO:
                raise _grande()
            if "xl/workbook.xml" not in zip_.namelist():
                raise _recusar()
    except BadZipFile:
        raise _recusar() from None


def _valor(v: Any) -> tuple[bool | int | float | str | None, bool]:
    """O valor e se ele é data. A data vai como o número do dia, que é como as fórmulas a enxergam."""
    if isinstance(v, datetime | date):
        return float(to_excel(v)), True
    if isinstance(v, time):
        return (v.hour * 3600 + v.minute * 60 + v.second) / 86_400, False
    if isinstance(v, timedelta):
        return v.total_seconds() / 86_400, False
    if isinstance(v, bool | int | float):
        return v, False
    # Erro do Excel (#DIV/0!) fica sem valor.
    return (None if v is None or str(v).startswith("#") else str(v)[:4000]), False


def _formula(v: Any) -> str | None:
    texto = v.text if isinstance(v, ArrayFormula) else v
    return texto[1:8001] if isinstance(texto, str) and texto.startswith("=") and len(texto) > 1 else None


def ler(nome: str, dados: bytes) -> s.PlanilhaLida:
    _conferir(dados)
    try:
        com_formula = load_workbook(BytesIO(dados), read_only=True)
        com_valor = load_workbook(BytesIO(dados), read_only=True, data_only=True)
    except Exception as erro:  # arquivo de outro programa pode falhar de muitos jeitos
        raise _recusar() from erro
    abas: list[s.AbaLida] = []
    quantas = 0
    try:
        for aba in com_formula.worksheets[:_MAIS_ABAS]:
            celulas: list[s.CelulaLida] = []
            for linha, valores in zip(aba.iter_rows(), com_valor[aba.title].iter_rows(), strict=False):
                for celula, com in zip(linha, valores, strict=False):
                    if celula.value is None:
                        continue
                    quantas += 1
                    if quantas > _MAIS_CELULAS:
                        raise _grande()
                    formula = _formula(celula.value)
                    valor, data = _valor(com.value if formula else celula.value)
                    formato = celula.number_format
                    celulas.append(s.CelulaLida(l=celula.row, c=celula.column - 1, v=valor, f=formula, d=data,
                                                n=formato if formato and formato != "General" else None))
            if celulas:
                abas.append(s.AbaLida(nome=aba.title, celulas=celulas))
        nomes = [s.NomeDaPlanilha(nome=n, onde=str(d.attr_text)[:120]) for n, d in com_formula.defined_names.items()
                 if d.attr_text and n.isidentifier()]
    except FalhaDaApi:
        raise
    except Exception as erro:
        raise _recusar() from erro
    finally:
        com_formula.close()
        com_valor.close()
    return s.PlanilhaLida(nome=nome.rsplit(".", 1)[0][:120] or "Planilha", abas=abas, nomes=nomes[:3000])
