from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue

from app.schemas.maquinas import GraficoMaquina, MetricaMaquina, TabelaMaquina
from app.schemas.projetos import ResumoDeDocumento

FerramentaAnalise = Literal["analise_estatica", "circulo_mohr", "analise_fadiga", "analise_sensibilidade"]
TIPOS: dict[FerramentaAnalise, str] = {
    "analise_estatica": "static_check", "circulo_mohr": "mohr_check",
    "analise_fadiga": "fatigue_check", "analise_sensibilidade": "sensitivity_check",
}
NOMES = {
    "static_check": "Análise estática", "mohr_check": "Círculo de Mohr",
    "fatigue_check": "Análise de fadiga", "sensitivity_check": "Análise de sensibilidade",
}
Tensao = Annotated[float, Field(ge=-1e9, le=1e9)]
Resistencia = Annotated[float, Field(gt=0, le=1e9)]


class EntradaAnalise(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")


class TensoesPlanas(EntradaAnalise):
    sigma_x_MPa: Tensao = 80
    sigma_y_MPa: Tensao = 20
    tau_xy_MPa: Tensao = 30


class Estatica(TensoesPlanas):
    Sy_MPa: Resistencia = 250
    Sut_MPa: Resistencia = 400
    material: str = Field(default="", max_length=160)


class Mohr(TensoesPlanas):
    estado: Literal["plano", "espacial"] = "plano"
    sigma_z_MPa: Tensao = 0
    tau_xz_MPa: Tensao = 0
    tau_yz_MPa: Tensao = 0
    theta: float = Field(default=0, ge=-180, le=180)
    normal: tuple[float, float, float] = (1, 0, 0)
    Sy_MPa: Resistencia | None = None
    Sut_MPa: Resistencia | None = None
    Suc_MPa: Resistencia | None = None


class Fadiga(EntradaAnalise):
    modelo: Literal["norton", "shigley"] = "norton"
    material: Literal["aco", "ferro", "aluminio", "cobre"] = "aco"
    nome_material: str = Field(default="", max_length=160)
    Sut_MPa: Resistencia = 550
    Sy_MPa: Resistencia | None = 350
    carga: Literal["flexao", "axial", "torcao", "torcao_von_mises"] = "flexao"
    geometria: Literal["diametro", "rotativo", "nao_rotativo", "retangulo", "perfil_i", "canal", "area"] = "diametro"
    diametro_mm: Resistencia = 25
    altura_mm: Resistencia = 50
    largura_mm: Resistencia = 25
    aba_mm: Resistencia = 8
    x_mm: float = Field(default=12, ge=0, le=1e9)
    area_mm2: Resistencia = 100
    eixo: Literal["x", "y"] = "x"
    acabamento: Literal["retificado", "usinado_ou_estirado_a_frio", "laminado_a_quente", "forjado"] = "usinado_ou_estirado_a_frio"
    superficie_informada: float | None = Field(default=None, gt=0, le=1)
    temperatura: float = Field(default=20, ge=-500, le=2000)
    unidade_temperatura: Literal["c", "f"] = "c"
    confiabilidade: float = Field(default=99, gt=0, le=100)
    entalhe: Literal["sem", "manual", "neuber"] = "sem"
    Kt: float = Field(default=1.5, ge=1, le=100)
    q: float = Field(default=.8, ge=0, le=1)
    a_neuber_in: float = Field(default=.01, ge=0, le=1000)
    raio_in: float = Field(default=.04, gt=0, le=1e5)
    sigma_a_nominal_MPa: float = Field(default=100, ge=0, le=1e9)
    sigma_m_MPa: Tensao = 50
    fator_minimo: float = Field(default=1.5, gt=0, le=100)
    vida_requerida: float = Field(default=0, ge=0, le=1e15)
    projeto: str = Field(default="", max_length=160)
    responsavel: str = Field(default="", max_length=160)


class IncertezaAnalise(EntradaAnalise):
    incerteza_percentual: float = Field(default=10, ge=0, le=90)
    distribuicao: Literal["Uniforme", "Normal", "Triangular"] = "Uniforme"


class CriterioAnalise(EntradaAnalise):
    ativo: bool = True
    operador: Literal["<=", ">="] = ">="
    limite: float = 1.5


class Sensibilidade(EntradaAnalise):
    modelo_id: str = Field(default="seguranca_vm", max_length=80)
    nominais: dict[str, float] = Field(default_factory=dict, max_length=20)
    incertezas: dict[str, IncertezaAnalise] = Field(default_factory=dict, max_length=20)
    variacao: float = Field(default=10, ge=.1, le=90)
    amostras: int = Field(default=3000, ge=200, le=50_000)
    semente: int = Field(default=42, ge=0, le=2_147_483_647)
    criterio: CriterioAnalise | None = None


class PedidoAnalise(BaseModel):
    entrada: dict[str, JsonValue] = Field(default_factory=dict, max_length=80)
    origem: str | None = Field(default=None, max_length=80)


class GuardarAnalise(PedidoAnalise):
    versao: int = Field(default=0, ge=0)
    nome: str = Field(min_length=1, max_length=180, pattern=r"\S")


class AnaliseGravada(BaseModel):
    documento: ResumoDeDocumento
    pedido: PedidoAnalise


class CirculoAnalise(BaseModel):
    nome: str
    centro: float
    raio: float


class MarcadorTensao(BaseModel):
    nome: str
    normal: float
    cisalhamento: float


class ResultadoAnalise(BaseModel):
    titulo: str
    resumo: str
    status: str
    metricas: list[MetricaMaquina] = []
    tabelas: list[TabelaMaquina] = []
    graficos: list[GraficoMaquina] = []
    figuras: list[tuple[str, str, str]] = []
    alertas: list[str] = []
    hipoteses: list[str] = []
    referencias: list[str] = []
    dados: dict[str, Any] = {}
    circulos: list[CirculoAnalise] = []
    marcadores: list[MarcadorTensao] = []


class VariavelSensibilidade(BaseModel):
    chave: str
    rotulo: str
    unidade: str
    padrao: float
    minimo: float | None
    maximo: float | None


class ModeloSensibilidade(BaseModel):
    id: str
    titulo: str
    descricao: str
    equacao: str
    saida: str
    unidade_saida: str
    melhor_quando: str
    entradas: list[VariavelSensibilidade]


class OrigemSensibilidade(BaseModel):
    id: str
    titulo: str
    modelo_id: str
    nominais: dict[str, float]
