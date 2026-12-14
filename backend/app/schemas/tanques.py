"""Contratos de "Tanques e linhas no tempo" (FL-003): as quatro abas da página original."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.metalica import LinhaDeVerificacao
from app.schemas.projetos import ResumoDeDocumento
from app.schemas.termica import MetricaDoCalor, TempoDoCalor

Unidade = Literal["s", "min", "h"]


class EntradaDoNivel(BaseModel):
    forma: Literal["vertical", "retangular", "horizontal"] = "vertical"
    altura_m: float = Field(default=3.0, ge=0.01)
    diametro_m: float = Field(default=2.0, ge=0.01)
    comprimento_m: float = Field(default=3.0, ge=0.01)
    largura_m: float = Field(default=2.0, ge=0.01)
    nivel_m: float = Field(default=2.5, ge=0.0)
    entrada_L_s: float = Field(default=0.0, ge=0.0)
    saida: Literal["orificio", "tubo", "bomba", "nenhuma", "vasos"] = "orificio"
    furo_mm: float = Field(default=50.0, ge=0.1)
    cd: float = Field(default=0.61, ge=0.01, le=1.0)
    tubo_mm: float = Field(default=50.0, ge=0.1)
    tubo_m: float = Field(default=10.0, ge=0.01)
    material: str = "Aço comercial"
    k_local: float = Field(default=0.5, ge=0.0)
    desnivel_m: float = 1.0
    fluido: str = "Água a 20 °C"
    vazao_bomba_L_s: float = Field(default=5.0, ge=0.0)
    #: O tanque 2 dos vasos comunicantes (cilíndrico vertical).
    diametro2_m: float = Field(default=1.5, ge=0.01)
    altura2_m: float = Field(default=3.0, ge=0.01)
    nivel2_m: float = Field(default=0.3, ge=0.0)
    cota2_m: float = 0.0
    tempo: TempoDoCalor = Field(default_factory=TempoDoCalor)


class EntradaTermica(BaseModel):
    volume_m3: float = Field(default=2.0, ge=0.0001)
    agua: bool = True
    rho: float = Field(default=870.0, ge=0.01)
    cp: float = Field(default=2000.0, ge=0.01)
    t_inicial: float = 20.0
    aquecimento: Literal["potencia", "serpentina", "nenhum"] = "potencia"
    potencia_kW: float = 30.0
    ua_serpentina: float = Field(default=800.0, ge=0.0)
    t_serpentina: float = 120.0
    termostato: float | None = 60.0
    ua_parede: float = Field(default=30.0, ge=0.0)
    t_ar: float = 20.0
    vazao_kg_s: float = Field(default=0.0, ge=0.0)
    t_entrada: float = 20.0
    tempo: TempoDoCalor = Field(default_factory=TempoDoCalor)


class EntradaDaPartida(BaseModel):
    comprimento_m: float = Field(default=500.0, ge=0.01)
    diametro_mm: float = Field(default=102.3, ge=0.1)
    material: str = "Aço comercial"
    k_local: float = Field(default=2.0, ge=0.0)
    desnivel_m: float = 20.0
    fluido: str = "Água a 20 °C"
    evento: Literal["valvula", "bomba"] = "valvula"
    t_manobra: float = Field(default=10.0, ge=0.0)
    k_valvula: float = Field(default=0.17, ge=0.0)
    celeridade: float = Field(default=1000.0, ge=1.0)
    #: "Bomba na linha" de cada evento (a chave da página leva o evento); vazio: ligada com a bomba.
    com_bomba: dict[str, bool] = Field(default_factory=dict)
    h0_m: float = Field(default=40.0, ge=0.0)
    qmax_L_s: float = Field(default=30.0, ge=0.0)
    tempo: TempoDoCalor = Field(default_factory=TempoDoCalor)


class EntradaDoTubo(BaseModel):
    comprimento_m: float = Field(default=30.0, ge=0.01)
    diametro_mm: float = Field(default=26.6, ge=0.1)
    parede_mm: float = Field(default=2.9, ge=0.01)
    material: str = "Aço carbono comum"
    vazao_L_s: float = Field(default=0.1, ge=0.0001)
    isolamento_mm: float = Field(default=0.0, ge=0.0)
    k_isolamento: float = Field(default=0.04, ge=0.001)
    h_externo: float = Field(default=10.0, ge=0.01)
    t_ar: float = 20.0
    t_inicial: float = 20.0
    t_entrada: float = 60.0
    tempo: TempoDoCalor = Field(default_factory=TempoDoCalor)
    prazo: float | None = Field(default=None, ge=0.0)
    prazo_unidade: Unidade = "min"


class EntradaDeTanques(BaseModel):
    aba: Literal["nivel", "termico", "partida", "tubo"] = "nivel"
    nivel: EntradaDoNivel = Field(default_factory=EntradaDoNivel)
    termico: EntradaTermica = Field(default_factory=EntradaTermica)
    partida: EntradaDaPartida = Field(default_factory=EntradaDaPartida)
    tubo: EntradaDoTubo = Field(default_factory=EntradaDoTubo)


class CatalogoDeTanques(BaseModel):
    fluidos: list[str]
    materiais_tubo: list[str]
    materiais_parede: list[str]
    padrao: EntradaDeTanques


class AguaNaTemperatura(BaseModel):
    rho: float
    cp: float
    t: float


class NaoChegaNoTubo(BaseModel):
    alvo: float
    permanente: float


class ResultadoDeTanques(BaseModel):
    erros: list[str] = Field(default_factory=list)
    calculado: bool = False
    vasos: bool = False
    metricas: list[MetricaDoCalor] = Field(default_factory=list)
    avisos: list[str] = Field(default_factory=list)
    agua: AguaNaTemperatura | None = None
    nao_chega: NaoChegaNoTubo | None = None
    cena: dict[str, Any] | None = None
    verificacoes: list[LinhaDeVerificacao] = Field(default_factory=list)
    hipoteses: list[str] = Field(default_factory=list)


class ResumoDeTanques(BaseModel):
    aba: str
    calculado: bool


class TanquesGravado(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDeTanques
    resumo: ResumoDeTanques
    registro_ids: list[str] = Field(default_factory=list)


class TanquesDoProjeto(BaseModel):
    calculos: list[TanquesGravado]


class GravacaoDeTanques(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDeTanques
    versao: int = 0
