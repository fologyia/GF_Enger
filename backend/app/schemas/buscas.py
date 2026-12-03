"""Contratos da busca em faixas e no catálogo."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, FiniteFloat

MAXIMO_DE_INCOGNITAS = 3


class PedidoDeOpcoes(BaseModel):
    parte: str = "solidos"
    estado: dict[str, Any]
    letras: list[str] = Field(default_factory=list, max_length=MAXIMO_DE_INCOGNITAS)


class FaixaNaTela(BaseModel):
    chave: str
    de: FiniteFloat
    ate: FiniteFloat
    passo: FiniteFloat


class LetraDeBusca(FaixaNaTela):
    texto: str
    nome: str
    unidade: str


class FonteDeCatalogo(BaseModel):
    no: str
    rotulo: str
    familias: list[str]


class OpcoesDeBusca(BaseModel):
    alvo: str | None
    letras: list[LetraDeBusca]
    objetivos: list[str]
    fontes: list[FonteDeCatalogo]
    maximo_de_incognitas: int = MAXIMO_DE_INCOGNITAS


class PedidoDeFaixas(BaseModel):
    tipo: Literal["faixas"]
    parte: str = "solidos"
    estado: dict[str, Any]
    faixas: list[FaixaNaTela] = Field(min_length=1, max_length=MAXIMO_DE_INCOGNITAS)
    objetivo: str


class PedidoDeCatalogo(BaseModel):
    tipo: Literal["catalogo"]
    parte: str = "solidos"
    estado: dict[str, Any]
    no: str
    familias: list[str]


PedidoDeBusca = Annotated[PedidoDeFaixas | PedidoDeCatalogo, Field(discriminator="tipo")]


class CandidatoDaGrade(BaseModel):
    valores: dict[str, float]
    uso: float | None
    area: float | None
    manda: str


class RodadaDaBusca(BaseModel):
    numero: int
    meia_largura: float
    uso: float | None
    area: float | None


class MapaDaBusca(BaseModel):
    x: str
    y: str
    pontos: list[list[float]]
    convergencia: list[float]
    terceira: str | None = None


class ResultadoDeFaixas(BaseModel):
    tipo: Literal["faixas"] = "faixas"
    testadas: int
    aprovadas: int
    convergido: CandidatoDaGrade | None
    grade: list[CandidatoDaGrade]
    rodadas: list[RodadaDaBusca]
    alertas: list[str]
    mapa: MapaDaBusca | None


class LinhaDoCatalogo(BaseModel):
    nome: str
    massa: float | None
    uso: float | None
    manda: str
    passa: bool


class ResultadoDeCatalogo(BaseModel):
    tipo: Literal["catalogo"] = "catalogo"
    testadas: int
    aprovadas: int
    melhor: LinhaDoCatalogo | None
    linhas: list[LinhaDoCatalogo]
    pecas_aprovadas: list[str]
    alertas: list[str]


ResultadoDaBusca = Annotated[ResultadoDeFaixas | ResultadoDeCatalogo, Field(discriminator="tipo")]
SituacaoDaBusca = Literal["executando", "cancelando", "cancelada", "concluida", "falhou"]


class BuscaEmAndamento(BaseModel):
    id: str
    situacao: SituacaoDaBusca
    fase: str
    resultado: ResultadoDaBusca | None = None
    erro: str | None = None
