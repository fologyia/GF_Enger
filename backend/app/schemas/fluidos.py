"""Contratos das ferramentas de Fluidos (frente I)."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.metalica import LinhaDeVerificacao, Numero
from app.schemas.projetos import ResumoDeDocumento

#: O tipo do documento de uma rede de tubos no projeto.
REDE = "pipe_network"
#: O tipo do documento de "Tanques e linhas no tempo" (as quatro abas no mesmo documento).
TANQUES = "tanks_and_lines"
NOMES = {REDE: "Rede de tubos", TANQUES: "Tanques e linhas no tempo"}


class Tabela(BaseModel):
    """Uma tabela do motor, com as colunas do original (os números já nas casas de lá)."""

    colunas: list[str]
    linhas: list[list[Numero | str | bool]]


# ---------------------------------------------------------------------------------------------
# Rede de tubos (FL-002)
# ---------------------------------------------------------------------------------------------


class DesenhoDaRede(BaseModel):
    """O desenho da prancheta do original (``components/prancheta_rede``): nós e tubos como ela os
    guarda. Os campos passam sem mudança; o motor lê o que precisa (``rede_do_desenho``)."""

    nos: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    trechos: list[dict[str, Any]] = Field(default_factory=list, max_length=1000)


class TanqueDoDia(BaseModel):
    """Uma linha da tabela "Tanques de nível variável" (``rede_dia_tanques``)."""

    reservatorio: str
    variavel: bool = False
    area: float | None = 100.0
    minimo: float | None = None
    maximo: float | None = None


class EntradaDaRede(BaseModel):
    desenho: DesenhoDaRede
    fluido: str = "Água a 20 °C"
    rho: float = Field(default=998.2, ge=0.01)
    mu: float = Field(default=1.0016e-3, ge=1e-7)
    p_min: float = Field(default=10.0, ge=0)
    p_max: float = Field(default=40.0, ge=0)
    v_max: float = Field(default=3.0, ge=0.1)
    v_min: float = Field(default=0.0, ge=0)
    #: Os tanques que o usuário mudou na tabela, pelo nome do reservatório; os outros ficam com o
    #: padrão da página (nível fixo, área 100 m², de NA − 4 a NA + 1 m).
    tanques: list[TanqueDoDia] = Field(default_factory=list, max_length=100)
    padrao: list[float | None] = Field(default_factory=lambda: list[float | None]([1.0] * 24), min_length=24, max_length=24)
    horas: float = Field(default=24.0, ge=1.0, le=168.0)
    passo: Literal[5, 10, 15, 30, 60] = 10


class FluidoTipico(BaseModel):
    nome: str
    rho: float
    mu: float


class CatalogoDaRede(BaseModel):
    fluidos: list[FluidoTipico]
    informar: str
    materiais: list[str]
    outro_material: str
    rugosidades: dict[str, float]
    reservatorio: str
    consumo: str
    passos: list[int]
    padrao_de_exemplo: list[float]
    padrao_plano: list[float]
    exemplo: DesenhoDaRede
    padrao: EntradaDaRede


class NoCalculado(BaseModel):
    carga_m: float
    pressao_m: float
    pressao_kPa: float


class TrechoCalculado(BaseModel):
    sentido: str
    vazao_L_s: float
    velocidade: float
    perda_m: float
    regime: str


class Ponto(BaseModel):
    nome: str
    valor: float


class ResultadoDaRede(BaseModel):
    #: Os comprimentos que a planta dá a cada tubo (id do desenho → m).
    comprimentos: dict[str, float]
    tanques: list[TanqueDoDia]
    vazia: bool
    erros: list[str]
    falha: str = ""
    status: str | None = None
    consumo_L_s: float | None = None
    menor_pressao: Ponto | None = None
    maior_velocidade: Ponto | None = None
    malhas_m: float | None = None
    avisos: list[str] = Field(default_factory=list)
    trechos: Tabela | None = None
    nos: Tabela | None = None
    verificacoes: list[LinhaDeVerificacao] = Field(default_factory=list)
    marcas: dict[str, Any] | None = None
    por_no: dict[str, NoCalculado] = Field(default_factory=dict)
    por_trecho: dict[str, TrechoCalculado] = Field(default_factory=dict)


class Instante(BaseModel):
    nome: str
    valor: float
    hora: str


class ResultadoDoDia(BaseModel):
    erros: list[str]
    falha: str = ""
    evento: str = ""
    status: str | None = None
    menor_pressao: Instante | None = None
    maior_velocidade: Instante | None = None
    #: O primeiro tanque de nível variável no fim: o nome e o nível (m).
    tanque_no_fim: Ponto | None = None
    cena: dict[str, Any] | None = None
    verificacoes: list[LinhaDeVerificacao] = Field(default_factory=list)


class ResumoDaRede(BaseModel):
    nos: int
    trechos: int
    status: str | None


class RedeGravada(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDaRede
    resumo: ResumoDaRede
    registro_ids: list[str] = Field(default_factory=list)


class RedesDoProjeto(BaseModel):
    redes: list[RedeGravada]


class GravacaoDaRede(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDaRede
    versao: int = 0
