"""Contratos das ferramentas de levantamento e combinação de ações."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.cenas import CenaParaVisualizar
from app.schemas.projetos import ResumoDeDocumento

Ferramenta = Literal["cargas_esqueleto", "vento_estrutura_aberta", "vento_nbr6123", "plano_cargas", "casos_carga"]

TIPOS = {
    "cargas_esqueleto": "frame_loads",
    "vento_estrutura_aberta": "open_wind",
    "vento_nbr6123": "building_wind",
    "plano_cargas": "load_plan",
    "casos_carga": "load_cases",
}
NOMES = {
    "frame_loads": "Cargas do esqueleto",
    "open_wind": "Vento em estruturas abertas",
    "building_wind": "Vento em edificações",
    "load_plan": "Plano de cargas",
    "load_cases": "Casos e combinações de carga",
}


class Entrada(BaseModel):
    dados: dict[str, Any]
    opcao: str = Field(default="", max_length=100)


class Gravacao(Entrada):
    versao: int = Field(ge=0)
    base_versao: int | None = Field(default=None, ge=0)
    usar_base: bool = False


class EnvioAoPlano(BaseModel):
    versao: int = Field(ge=1)
    versao_plano: int = Field(ge=0)
    forma: str = Field(default="", max_length=100)


class Tabela(BaseModel):
    titulo: str
    colunas: list[str]
    linhas: list[list[Any]]
    chave: str = ""


class Resultado(BaseModel):
    valores: dict[str, float | str] = Field(default_factory=dict)
    tabelas: list[Tabela] = Field(default_factory=list)
    avisos: list[str] = Field(default_factory=list)
    memoria: list[str] = Field(default_factory=list)
    vistas: list[str] = Field(default_factory=list)
    cena: CenaParaVisualizar | None = None
    imagens_2d: dict[str, str] = Field(default_factory=dict)
    acoes: list[str] = Field(default_factory=list)
    exportacoes: list[str] = Field(default_factory=list)
    edicao: dict[str, Any] = Field(default_factory=dict)


class Catalogo(BaseModel):
    padrao: dict[str, Any]
    opcoes: dict[str, list[str]]
    linhas: dict[str, dict[str, Any]]


class DocumentoDeCargas(BaseModel):
    documento: ResumoDeDocumento | None = None
    dados: dict[str, Any]
    resultado: Resultado | None = None
    base_versao: int
    usar_base: bool = False
    versao_plano: int
    base_disponivel: bool
    base_desatualizada: bool = False
    #: Os campos que trazem o esqueleto atual do projeto, quando o documento foi feito com outro (ou nenhum).
    esqueleto: dict[str, Any] | None = None


class ArquivoSolidWorks(BaseModel):
    ligacoes: list[dict[str, Any]]
    avisos: list[str]
    conteudo: str
