"""A seção, o material e as combinações de uma barra: comuns a Vigas e eixos e ao pórtico desenhado.

A seção e o material seguem a linguagem de texto do programa original (``core/beam_script.py``): o
mesmo interpretador lê e confere, e as propriedades (A, I, W, E, densidade) saem dele.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

TipoDeSecaoDaViga = Literal["retangular", "circular", "tubo", "tubo_retangular", "perfil_i", "perfil", "texto"]

__all__ = ["CombinacaoDaViga", "MaterialDaViga", "SecaoDaViga", "TipoDeSecaoDaViga"]


class SecaoDaViga(BaseModel):
    tipo: TipoDeSecaoDaViga = "retangular"
    #: Medidas em mm, na ordem do modelo em texto (retangular: b h; circular: d; tubo: De Di;
    #: tubo_retangular: B H t; perfil_i: h bf tw tf).
    medidas: list[float] = Field(default_factory=lambda: [100.0, 200.0])
    #: Nome no catálogo (perfis e seções salvas), para ``tipo = "perfil"``.
    perfil: str = ""
    eixo: Literal["x", "y"] = "x"
    #: A linha do modelo em texto como veio (``secao manual ...``), para ``tipo = "texto"``.
    linha: str = ""


class MaterialDaViga(BaseModel):
    #: pronto: os atalhos da linguagem (aco, aluminio…); catalogo: a base do programa; proprio: E, G, Sy.
    tipo: Literal["pronto", "catalogo", "proprio", "texto"] = "pronto"
    nome: str = "aco"
    E_GPa: float | None = Field(default=None, gt=0)
    G_GPa: float | None = Field(default=None, gt=0)
    Sy_MPa: float | None = Field(default=None, gt=0)
    densidade_kg_m3: float | None = Field(default=None, ge=0)
    linha: str = ""


class CombinacaoDaViga(BaseModel):
    nome: str
    #: Fator de cada caso; o caso que não aparece entra com zero.
    fatores: dict[str, float] = Field(default_factory=dict)
