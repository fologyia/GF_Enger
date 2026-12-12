"""Estado e contratos de Análise sobre desenho no Studio."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, FiniteFloat


class OrigemDoValor(BaseModel):
    """O valor do campo veio de uma estrutura do projeto (Estruturas): de onde, para atualizar."""

    documento: str
    caso: str
    item: str
    rotulo: str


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
    #: A peça e o jeito de trabalhar escolhidos em "O que é isto?" (``pecas_da_analise``).
    variante: str = ""
    #: Letra → vínculo com uma variável do projeto ("=F_pino"), como nos campos do Montador.
    vinculos: dict[str, dict[str, Any]] = Field(default_factory=dict)
    #: Letra → a estrutura de onde o valor veio.
    origens: dict[str, OrigemDoValor] = Field(default_factory=dict)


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
    curvas: list[Annotated[LinhaDeFundo | CirculoDeFundo | ArcoDeFundo, Field(discriminator="tipo")]] = Field(default_factory=list)
    secao: str = ""
    medidas: list[MedidaDoFundo] = Field(default_factory=list)


class PedidoDeAnalise(BaseModel):
    fundo: Fundo | None = None
    marcas: list[Marca] = Field(default_factory=list)
    escala: Annotated[FiniteFloat, Field(gt=0)] | None = None


class PedidoDeRelatorio(PedidoDeAnalise):
    """O Word da análise. ``figuras``: id da marca → a figura da peça com as cotas, em PNG (base64).
    A tela desenha as figuras e manda prontas; o servidor só as põe no relatório."""

    figuras: dict[str, str] = Field(default_factory=dict)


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
    #: O que a letra é, para puxar o valor de Estruturas: força, momento, comprimento ou outro.
    tipo: Literal["forca", "momento", "comprimento", "outro"] = "outro"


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


class AlvoDaVariante(BaseModel):
    chave: str
    texto: str


class VarianteDaPeca(BaseModel):
    id: str
    nome: str
    descricao: str
    modelo: str
    alvos: list[AlvoDaVariante]


class FamiliaDePeca(BaseModel):
    id: str
    nome: str
    descricao: str
    variantes: list[VarianteDaPeca]


class FontesDeAnalise(BaseModel):
    analises: tuple[str, ...]
    esbocos: tuple[str, ...]
    nota: str
    #: "O que é isto?": as peças, cada uma com as formas de trabalhar.
    familias: list[FamiliaDePeca] = Field(default_factory=list)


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


class PedidoDeEsforcos(BaseModel):
    """Uma estrutura de Estruturas (o pórtico salvo no documento) e o caso de carga."""

    portico: dict[str, Any]
    caso: str = ""


class EsforcoDaEstrutura(BaseModel):
    """Um número da estrutura resolvida que pode ir para um campo da marca (base: N, N·mm, mm)."""

    item: str
    grupo: str
    rotulo: str
    tipo: Literal["forca", "momento", "comprimento"]
    valor: float


class EsforcosDaEstrutura(BaseModel):
    casos: list[str]
    caso: str
    esforcos: list[EsforcoDaEstrutura]
