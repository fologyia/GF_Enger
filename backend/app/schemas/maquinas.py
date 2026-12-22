from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, JsonValue

from app.schemas.projetos import ResumoDeDocumento

FerramentaMaquina = Literal["assistente_cargas", "ajustes_e_tolerancias"]
TIPOS: dict[FerramentaMaquina, str] = {
    "assistente_cargas": "machine_part",
    "ajustes_e_tolerancias": "machine_fit",
}
NOMES = {"machine_part": "Cálculo de peças", "machine_fit": "Ajustes e tolerâncias"}


class ColunaMaquina(BaseModel):
    chave: str
    rotulo: str
    ajuda: str
    padrao: JsonValue
    unidade: str = ""
    minimo: float | None = None
    maximo: float | None = None
    opcoes: list[str] = []
    opcional: bool = False


class CampoMaquina(ColunaMaquina):
    passo: float | None = None
    secao: str = ""
    quando: tuple[str, list[JsonValue]] | None = None
    colunas: list[ColunaMaquina] = []


class CasoMaquina(BaseModel):
    id: str
    titulo: str
    grupo: str
    resumo: str
    busca: str


class CatalogoMaquinas(BaseModel):
    casos: list[CasoMaquina]
    painel: dict[str, dict[str, list[str]]]
    mais_usados: list[str]
    furo: list[str]
    eixo: list[str]
    graus: list[int]
    recomendados: dict[str, str]
    aperto: list[CampoMaquina]
    cadeia: list[dict[str, JsonValue]]
    sentidos: list[str]


class ModeloMaquina(BaseModel):
    titulo: str
    descricao: str
    formula: str
    campos: list[CampoMaquina]


class CotaMaquina(BaseModel):
    nome: str
    campo: str
    linha: int | None = None
    coluna: str | None = None
    valor: float
    unidade: str
    passo: float | None
    minimo: float | None
    maximo: float | None
    comerciais: list[float]
    inteiro: bool


class GeometriaDoCroqui(BaseModel):
    """O que o desenho não sabe sozinho, em mm: os furos do grupo e a seção, com o y para cima."""

    furos: list[tuple[float, float]] = []
    cheios: list[list[tuple[float, float]]] = []
    vazados: list[list[tuple[float, float]]] = []
    aneis: list[tuple[float, float]] = Field(default=[], description="Raio de fora e de dentro, centrados na origem.")
    tensoes: tuple[float, float] | None = Field(default=None, description="σ na fibra de cima e na de baixo, em MPa.")


class CroquiMaquina(BaseModel):
    cotas: list[CotaMaquina]
    geometria: GeometriaDoCroqui | None = None


class PedidoMaquina(BaseModel):
    modo: str = Field(min_length=1, max_length=80)
    entrada: dict[str, JsonValue] = Field(default_factory=dict, max_length=150)


class GuardarMaquina(PedidoMaquina):
    versao: int = Field(ge=0)
    nome: str = Field(min_length=1, max_length=180, pattern=r"\S")


class MaquinaGravada(BaseModel):
    documento: ResumoDeDocumento
    pedido: PedidoMaquina


class PedidoEstudoMaquina(PedidoMaquina):
    campo: str = Field(max_length=120)
    linha: int | None = Field(default=None, ge=0, le=499)
    coluna: str | None = Field(default=None, max_length=120)


class OpcaoEstudoMaquina(BaseModel):
    rotulo: str
    valor: float
    texto: str


class EstudoMaquina(BaseModel):
    texto: str
    opcoes: list[OpcaoEstudoMaquina]


class PedidoAjuste(BaseModel):
    diametro: Annotated[float, Field(gt=0, le=500, allow_inf_nan=False)] = 50
    furo: str = Field(default="H7", max_length=6)
    eixo: str = Field(default="g6", max_length=6)
    aperto: dict[str, JsonValue] = Field(default_factory=dict, max_length=40)
    avaliar_aperto: bool = False


class EloMaquina(BaseModel):
    nome: str = Field(default="", max_length=180)
    sentido: str = Field(max_length=50)
    nominal: float | None = Field(default=None, allow_inf_nan=False, ge=-1e12, le=1e12)
    classe: str = Field(default="", max_length=6)
    superior: float | None = Field(default=None, allow_inf_nan=False, ge=-1e12, le=1e12)
    inferior: float | None = Field(default=None, allow_inf_nan=False, ge=-1e12, le=1e12)


class PedidoCadeia(BaseModel):
    elos: list[EloMaquina] = Field(max_length=40)
    minima: float | None = Field(default=None, allow_inf_nan=False)
    maxima: float | None = Field(default=None, allow_inf_nan=False)


class MetricaMaquina(BaseModel):
    rotulo: str
    valor: float | str | None
    unidade: str = ""
    casas: int = 2


class TabelaMaquina(BaseModel):
    titulo: str
    linhas: list[dict[str, JsonValue]]
    legenda: str = ""


class GraficoMaquina(BaseModel):
    titulo: str
    rotulo_x: str
    rotulo_y: str
    pontos: list[tuple[float, float, str]]
    area: bool = False
    escala_x: Literal["linear", "log"] = "linear"
    cor: str = ""
    destaques: list[tuple[float, float, str]] = []


class EnvioMaquina(BaseModel):
    destino: str
    rotulo: str
    valores: dict[str, JsonValue]


class ZonaMaquina(BaseModel):
    classe: str
    inferior: float
    superior: float


class ResultadoMaquina(BaseModel):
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
    envios: list[EnvioMaquina] = []
    zonas: list[ZonaMaquina] = []
    dados: dict[str, Any] = {}
