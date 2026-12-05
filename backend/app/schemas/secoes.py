"""Contratos de Desenhar seção. O esboço trafega no formato do núcleo (``eb.Esboco.como_dicionario``)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, FiniteFloat


class MedidaDoModelo(BaseModel):
    chave: str
    rotulo: str
    ajuda: str
    padrao: float


class ModeloDeSecao(BaseModel):
    id: str
    nome: str
    medidas: list[MedidaDoModelo]


class FontesDeSecao(BaseModel):
    modelos: list[ModeloDeSecao]
    perfis: list[str]
    salvas: list[str]
    lados: list[str]


class PedidoDePerfil(BaseModel):
    nome: str
    lado: str | None = None
    esboco: dict[str, Any] | None = None


class EsbocoComAviso(BaseModel):
    esboco: dict[str, Any]
    aviso: str = ""
    configuracoes: list[Any] = []


class PedidoDeSalvar(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    esboco: dict[str, Any]
    configuracoes: list[Any] = []


class PedidoDeModelo(BaseModel):
    id: str
    medidas: dict[str, FiniteFloat] = {}


class EsbocoDoModelo(BaseModel):
    esboco: dict[str, Any]


class PedidoDeSecao(BaseModel):
    esboco: dict[str, Any] = Field(description="O esboço como o editor o devolve.")


class Problema(BaseModel):
    mensagem: str
    onde: Any = None


class Cartao(BaseModel):
    rotulo: str
    valor: str
    unidade: str
    ajuda: str
    motor: Literal["exato", "malha"]


class Forma(BaseModel):
    nome: str
    familia: str
    reconhecida: bool


class Quadro(BaseModel):
    forma: Forma
    cartoes: list[Cartao]
    alertas: list[str]


class Motor(BaseModel):
    repositorio: str
    commit_nucleo: str
    sha_manifesto: str
    versao_app: str


class SecaoAvaliada(BaseModel):
    partes: list[dict[str, Any]]
    problemas: list[Problema]
    tabela: list[dict[str, Any]]
    falha: str
    marcas: dict[str, Any] | None
    quadro: Quadro | None
    propriedades: list[dict[str, Any]]
    legenda: str
    exatas: dict[str, float] | None = Field(
        description="Motor exato (contornos, teorema de Green): área, centroide e inércias."
    )
    pedacos: int | None
    nome_automatico: str | None = None
    motor: Motor
