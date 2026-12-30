"""Contratos de projetos e documentos."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.registros import RegistroNoPacote
from app.schemas.tempo import Instante

TipoDeDocumento = Literal[
    "formula", "drawing", "section", "assembly", "beam", "variables",
    "project_data", "design_basis", "external_calc", "document_links", "linked_check", "project_materials",
    "frame_loads", "open_wind", "building_wind", "load_plan", "load_cases",
    "structural_model", "model_forces", "model_reactions", "model_columns", "model_sensors",
    "model_view", "model_bom",
    "steel_connection", "steel_bolts", "steel_splice", "steel_moment_joint", "steel_tubular_joint",
    "steel_brace_joint", "steel_base_plate",
    "steel_fatigue", "steel_fire", "machine_part", "machine_fit", "bolted_joint",
    "static_check", "mohr_check", "fatigue_check", "sensitivity_check", "fea_study", "fea_file", "fea_template",
    "gbcad_part", "gbcad_file",
    "steel_frame_bracing",
    "steel_grating_stair",
    "steel_fixed_ladder",
    "steel_member",
    "steel_web_forces",
    "steel_monorail",
    "steel_composite",
    "steel_web_openings",
    "steel_purlins",
    "floor_beam", "column_check", "lateral_restraint",
    "pipe_network", "closed_circuit", "transient_heat", "tanks_and_lines",
]


class ProjetoNovo(BaseModel):
    nome: str = Field(min_length=1, max_length=200)
    descricao: str = ""
    responsavel: str = ""


class ProjetoAlterado(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=200)
    descricao: str | None = None
    responsavel: str | None = None
    revisao: str | None = None


class ResumoDeDocumento(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    projeto_id: str
    tipo: TipoDeDocumento
    nome: str
    versao: int
    criado_em: Instante
    atualizado_em: Instante


class DocumentoRecente(ResumoDeDocumento):
    """Um documento em "Continuar": onde ele abre e, se o cálculo julga alguma coisa, se atende."""

    projeto: str
    modulo: str
    ferramenta: str
    atende: bool | None = None
    #: O maior aproveitamento, em fração (0,96 = 96 %).
    uso: float | None = None


class Projeto(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    dono_id: str
    nome: str
    descricao: str
    responsavel: str
    revisao: str
    criado_em: Instante
    atualizado_em: Instante
    documentos: list[ResumoDeDocumento] = []


class DocumentoNovo(BaseModel):
    tipo: TipoDeDocumento
    nome: str = Field(min_length=1, max_length=200)
    conteudo: dict[str, Any] = {}


class DocumentoGravado(BaseModel):
    """Gravação com controle de concorrência: ``versao`` é a que o editor leu."""

    versao: int
    nome: str | None = Field(default=None, min_length=1, max_length=200)
    conteudo: dict[str, Any]
    #: Preenchido: além de gravar, registra uma revisão com este motivo.
    revisao: str | None = None


class DocumentoRenomeado(BaseModel):
    """Só o nome: não é mudança técnica, então a versão do documento não muda."""

    nome: str = Field(min_length=1, max_length=200)


class Documento(ResumoDeDocumento):
    conteudo: dict[str, Any]


class UsoDeVariavel(BaseModel):
    """Um campo de um documento que recebe o valor de variáveis do projeto ("=F_pino")."""

    documento: str
    nome_do_documento: str
    tipo: TipoDeDocumento
    chave: str
    rotulo: str
    expressao: str
    variaveis: list[str]
    valor: float | None = None
    unidade: str = ""
    situacao: Literal["em dia", "desatualizado", "quebrado"]


class Revisao(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    numero: int
    motivo: str
    criado_em: Instante


# --- cópia do projeto em arquivo (backup e restauração) ------------------------------------------

FORMATO_DO_PACOTE: Literal["gbenger-studio/projeto/v1"] = "gbenger-studio/projeto/v1"


class RevisaoNoPacote(BaseModel):
    numero: int
    motivo: str = ""
    conteudo: dict[str, Any] = {}
    criado_em: Instante | None = None


class DocumentoNoPacote(BaseModel):
    id: str
    tipo: TipoDeDocumento
    nome: str = Field(min_length=1, max_length=200)
    versao: int = Field(default=1, ge=1)
    conteudo: dict[str, Any] = {}
    revisoes: list[RevisaoNoPacote] = []


class SecaoNoPacote(BaseModel):
    """Seção salva do catálogo que algum documento cita pelo nome (o esboço como o catálogo guarda)."""

    nome: str
    esboco: dict[str, Any]


class PacoteDeProjeto(BaseModel):
    """O projeto inteiro num arquivo: dados, documentos com versão e revisões, e as seções salvas que usam."""

    formato: Literal["gbenger-studio/projeto/v1"] = FORMATO_DO_PACOTE
    exportado_em: datetime | None = None
    motor: dict[str, Any] = {}
    projeto: ProjetoNovo
    revisao: str = "0"
    documentos: list[DocumentoNoPacote] = []
    secoes: list[SecaoNoPacote] = []
    registros: list[RegistroNoPacote] = []


class ProjetoImportado(BaseModel):
    projeto: Projeto
    avisos: list[str] = []
