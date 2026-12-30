"""Contrato público do catálogo da plataforma."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.erros import ErroDaApi

type AreaDaPlataforma = Literal["projetos", "bibliotecas", "documentacao", "configuracoes"]
#: Os retângulos da tela de entrada. Um módulo pode estar em mais de um.
type AreaDeTrabalho = Literal["estruturas_metalicas", "maquinas", "pecas", "gbcad", "fluidos_termica", "formulas", "calculos"]
type SituacaoDaFerramenta = Literal["disponivel", "em_migracao", "planejado"]


class TituloDeModulo(BaseModel):
    model_config = ConfigDict(frozen=True)

    pt_br: str
    en: str


class FerramentaDoModulo(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    titulo: TituloDeModulo
    secao: str
    outros_nomes: tuple[str, ...]
    tipos_documento: tuple[str, ...]
    situacao: SituacaoDaFerramenta
    area: AreaDaPlataforma | None


class ManifestoDeModulo(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    titulo: TituloDeModulo
    icone: str
    ordem: int
    situacao: SituacaoDaFerramenta
    prefixo_api: str
    dados_do_projeto: tuple[str, ...]
    areas: tuple[AreaDeTrabalho, ...] = ()
    ferramentas: tuple[FerramentaDoModulo, ...]


class ModuloDoCatalogo(ManifestoDeModulo):
    liberado: bool
    motivo_bloqueio: str | None


class ErroDeLiberacao(ErroDaApi):
    detail: str
