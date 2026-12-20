"""Contrato da colagem e da biblioteca de fórmulas de artigos."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

ParteDoMontador = Literal["solidos", "fluidos", "termico", "processos"]


class PedidoDeLeitura(BaseModel):
    #: O que foi digitado, ou colado como texto, LaTeX, MathML ou equação do Word.
    colado: str = Field(max_length=200_000)


class DuvidaDaLeitura(BaseModel):
    tipo: str
    texto: str
    letra: str = ""
    sugestao: str = ""


class FormulaLida(BaseModel):
    #: No formato do leitor, pronta para entrar na folha.
    texto: str
    latex: str = ""
    nome: str = ""
    letras: list[str] = []
    duvidas: list[DuvidaDaLeitura] = []
    erro: str = ""


class LeituraDeFormulas(BaseModel):
    formato: Literal["texto", "latex", "word", "mathml"]
    formulas: list[FormulaLida]


class Identificacao(BaseModel):
    """O que a fórmula verifica. Sem isso ela não vai para a biblioteca nem para o Montador."""

    assunto: str = Field(max_length=80)
    subtitulo: str = Field(max_length=120)
    fonte: str = Field("", max_length=300)
    limites: str = Field("", max_length=500)


class PedidoDeSalvamento(Identificacao):
    parte: ParteDoMontador = "solidos"
    estado: dict[str, Any]


class FormulaEscrita(BaseModel):
    texto: str
    latex: str


class FormulaSalva(Identificacao):
    id: str
    parte: ParteDoMontador
    versao: int
    autor: str
    salva_em: datetime
    formulas: list[FormulaEscrita]
    #: Só quem salvou, ou um administrador, muda ou apaga.
    pode_alterar: bool


class FormulaSalvaCompleta(FormulaSalva):
    grafo: dict[str, Any]
    unidades: list[str]
