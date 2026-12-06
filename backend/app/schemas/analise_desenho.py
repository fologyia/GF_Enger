"""Estado e contratos de Análise sobre desenho no Studio."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, FiniteFloat


class Marca(BaseModel):
    id: str = Field(min_length=1)
    x: FiniteFloat
    y: FiniteFloat
    nome: str = ""
    analise: str | None = None
    valores: dict[str, FiniteFloat] = Field(default_factory=dict)
    alvo: str = ""
    conferir: bool = False
    nota: str = ""
    ligacoes: dict[str, str] = Field(default_factory=dict)


type Ponto = Annotated[list[FiniteFloat], Field(min_length=2, max_length=2)]


class LinhaDeFundo(BaseModel):
    tipo: Literal["linha"]
    a: Ponto
    b: Ponto


class CirculoDeFundo(BaseModel):
    tipo: Literal["circulo"]
    c: Ponto
    r: FiniteFloat


class ArcoDeFundo(BaseModel):
    tipo: Literal["arco"]
    c: Ponto
    a: Ponto
    b: Ponto


class MedidaDoFundo(BaseModel):
    nome: str
    valor: FiniteFloat
    letra: bool


class Fundo(BaseModel):
    tipo: Literal["imagem", "dxf", "esboco"]
    nome: str
    imagem: str = Field("", pattern=r"^(?:|data:image/(?:png|jpeg);base64,[A-Za-z0-9+/=]+)$")
    largura: int = Field(0, ge=0)
    altura: int = Field(0, ge=0)
    curvas: list[
        Annotated[LinhaDeFundo | CirculoDeFundo | ArcoDeFundo, Field(discriminator="tipo")]
    ] = Field(default_factory=list)
    secao: str = ""
    medidas: list[MedidaDoFundo] = Field(default_factory=list)


class PedidoDeAnalise(BaseModel):
    fundo: Fundo | None = None
    marcas: list[Marca] = Field(default_factory=list)
    escala: Annotated[FiniteFloat, Field(gt=0)] | None = None


class CampoDaMarca(BaseModel):
    chave: str
    texto: str
    nome: str
    unidade: str
    valor: FiniteFloat | None
    fator: FiniteFloat
    deslocamento: FiniteFloat
    medivel: bool
    ligada: str | None = None


class LinhaDaMarca(BaseModel):
    nome: str
    solicitacao: float
    limite: float
    uso: float


class ResultadoDaMarca(BaseModel):
    situacao: str
    resumo: str
    texto: str
    uso: float | None
    manda: str
    linhas: list[LinhaDaMarca]
    alertas: list[str]
    hipoteses: list[str]


class MarcaAnalisada(BaseModel):
    marca: Marca
    resultado: ResultadoDaMarca
    rotulo: str
    campos: list[CampoDaMarca]


class FundoImportado(BaseModel):
    fundo: Fundo
    escala: float | None
    paginas: int = 0
    pagina: int | None = None
    #: Só no DXF: todas as camadas com geometria e as que entraram no fundo.
    camadas: list[str] = []
    usadas: list[str] = []


class CamadasDoDxf(BaseModel):
    camadas: list[str]
    maximo_de_curvas: int


class FontesDeAnalise(BaseModel):
    analises: tuple[str, ...]
    esbocos: tuple[str, ...]
    nota: str


class PedidoDeLimiteDoEsboco(BaseModel):
    marca: Marca
    secao: str
    letras: dict[str, FiniteFloat] = Field(default_factory=dict)
    letra: str


class LimiteDoEsboco(BaseModel):
    letra: str
    texto: str
    seguro: float | None


class PedidoParaOMontador(PedidoDeAnalise):
    marca: str


class MarcaNoMontador(BaseModel):
    """O que ``abrir_com_valores`` recebe: valores na base do núcleo (N, mm, MPa)."""

    modelo: str
    valores: dict[str, float]
    alvo: str
    adotado: float | None = None
