"""A Cena nativa em JSON e seus contornos para desenho interativo."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat

Ponto3D = tuple[FiniteFloat, FiniteFloat, FiniteFloat]
Ponto2D = tuple[FiniteFloat, FiniteFloat]
Secao3D = tuple[str, FiniteFloat, FiniteFloat, FiniteFloat, FiniteFloat]
Barra3D = tuple[str, Ponto3D, Ponto3D, Secao3D | None, Ponto3D | None, str, str, bool, str]
Painel3D = tuple[str, list[Ponto3D], str, FiniteFloat, str, bool]
PainelLegado = tuple[str, list[Ponto3D], str, FiniteFloat, str]
Seta3D = tuple[Ponto3D, Ponto3D, str, str, bool, str, bool, FiniteFloat | None]
Distribuida3D = tuple[Ponto3D, Ponto3D, Ponto3D, str, str, str]
Apoio3D = tuple[Ponto3D, str, str, str]
Texto3D = tuple[Ponto3D, str, str]
Escala3D = tuple[FiniteFloat, FiniteFloat, str, str, list[str]]


class CenaEmJson(BaseModel):
    """O mesmo formato que o núcleo guarda em registros técnicos."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True, extra="forbid")

    barras: list[Barra3D] = Field(default_factory=list)
    paineis: list[Painel3D | PainelLegado] = Field(default_factory=list)
    setas: list[Seta3D] = Field(default_factory=list)
    distribuidas: list[Distribuida3D] = Field(default_factory=list)
    apoios: list[Apoio3D] = Field(default_factory=list)
    textos: list[Texto3D] = Field(default_factory=list)
    titulo: str = ""
    subtitulo: str = ""
    legenda: list[tuple[str, str]] = Field(default_factory=list)
    escala: Escala3D | None = None
    eixo_vertical: str = "Y"


class Varredura(BaseModel):
    perfil: int
    mesa: Ponto3D
    alma: Ponto3D


class CenaParaVisualizar(BaseModel):
    cena: CenaEmJson
    perfis: list[list[Ponto2D]]
    varreduras: list[Varredura | None]
    normais_dos_paineis: list[Ponto3D | None]
    eixos: list[tuple[str, Ponto3D]]
    vistas: list[tuple[str, FiniteFloat, FiniteFloat]]
    avisos: list[str]


class PedidoDeFigura3D(BaseModel):
    cena: CenaEmJson
    azimute: FiniteFloat | None = None
    elevacao: Annotated[FiniteFloat, Field(ge=-90, le=90)] | None = None
