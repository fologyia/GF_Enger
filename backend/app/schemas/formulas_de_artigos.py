"""Contrato da colagem e da biblioteca de fórmulas de artigos."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, FiniteFloat

ParteDoMontador = Literal["solidos", "fluidos", "termico", "processos", "geral"]


class PedidoDeLeitura(BaseModel):
    #: O que foi digitado, ou colado como texto, LaTeX, MathML ou equação do Word.
    colado: str = Field(max_length=200_000)


class DuvidaDaLeitura(BaseModel):
    tipo: str
    texto: str
    letra: str = ""
    sugestao: str = ""


class FormulaLida(BaseModel):
    #: No formato do leitor, pronta para entrar na folha.
    texto: str
    latex: str = ""
    nome: str = ""
    letras: list[str] = []
    duvidas: list[DuvidaDaLeitura] = []
    erro: str = ""


class LeituraDeFormulas(BaseModel):
    formato: Literal["texto", "latex", "word", "mathml"]
    formulas: list[FormulaLida]


class ValorDoCaso(BaseModel):
    valor: FiniteFloat
    unidade: str = Field("", max_length=40)


class PedidoDeCasos(BaseModel):
    parte: ParteDoMontador = "solidos"
    estado: dict[str, Any]
    #: Em cada caso, só as letras que mudam; as outras ficam com o valor da folha.
    casos: list[dict[str, ValorDoCaso]] = Field(min_length=1, max_length=200)


class PedidoDeRepetidas(BaseModel):
    parte: ParteDoMontador = "solidos"
    estado: dict[str, Any]
    no: str = Field(max_length=200)


class ColunaDeCasos(BaseModel):
    nome: str
    latex: str
    unidade: str


class ResultadoDeCasos(BaseModel):
    #: O que a folha procura; num Comparar, também cada fórmula comparada.
    colunas: list[ColunaDeCasos]
    linhas: list[list[float | None]]
    rotulo: str


class IncognitaPedida(BaseModel):
    nome: str = Field(max_length=40)
    #: Limites da busca; sem eles, o programa procura em toda parte (no ângulo, de 0 a 90°).
    de: ValorDoCaso | None = None
    ate: ValorDoCaso | None = None


class PedidoDeFaixaDoResultado(BaseModel):
    parte: ParteDoMontador = "solidos"
    estado: dict[str, Any]
    #: O bloco do resultado; numa verificação, o resultado é o uso, em %.
    no: str = Field(max_length=200)
    #: Iguais: um valor exato. Um só: daí para cima ou para baixo.
    minimo: ValorDoCaso | None = None
    maximo: ValorDoCaso | None = None
    incognitas: list[IncognitaPedida] = Field(min_length=1, max_length=8)
    par: tuple[str, str] | None = None


class TrechoDaFaixa(BaseModel):
    de: float
    ate: float
    aberto_de: bool
    aberto_ate: bool


class IncognitaTestada(BaseModel):
    nome: str
    latex: str
    unidade: str
    agora: float | None
    #: Outras letras sem valor, que impedem o teste.
    faltam: list[str]
    muda: bool
    trechos: list[TrechoDaFaixa]
    mais: bool
    #: Até onde o resultado vai, variando só esta letra.
    alcance: tuple[float, float] | None
    curva: list[tuple[float, float | None]]


class NivelDaFaixa(BaseModel):
    resultado: float
    #: Para cada incógnita, os valores que dão este resultado.
    valores: list[list[float]]


class ColunaDoPar(BaseModel):
    x: float
    trechos: list[TrechoDaFaixa]


class ParTestado(BaseModel):
    x: str
    y: str
    faltam: list[str]
    aviso: str
    colunas: list[ColunaDoPar]


class FaixaTestada(BaseModel):
    resultado: str
    latex: str
    unidade: str
    minimo: float | None
    maximo: float | None
    incognitas: list[IncognitaTestada]
    niveis: list[NivelDaFaixa]
    par: ParTestado | None


class Identificacao(BaseModel):
    """O que a fórmula verifica. Sem isso ela não vai para a biblioteca nem para o Montador."""

    assunto: str = Field(max_length=80)
    subtitulo: str = Field(max_length=120)
    fonte: str = Field("", max_length=300)
    limites: str = Field("", max_length=500)


class PedidoDeSalvamento(Identificacao):
    parte: ParteDoMontador = "solidos"
    estado: dict[str, Any]
    #: Para onde a fórmula vai: o Montador, módulos (fluidos, maquinas...) ou áreas escritas à mão.
    #: Vazio: as da parte.
    areas: list[Annotated[str, Field(max_length=40)]] = Field(default_factory=list, max_length=12)


class AreaDeDestino(BaseModel):
    """Um lugar que recebe fórmulas. A de módulo diz qual; a escrita à mão fica nas Fórmulas."""

    id: str
    titulo_pt_br: str
    titulo_en: str
    modulo: str | None
    quantas: int


class FormulaEscrita(BaseModel):
    texto: str
    latex: str


class FormulaSalva(Identificacao):
    id: str
    parte: ParteDoMontador
    versao: int
    autor: str
    salva_em: datetime
    formulas: list[FormulaEscrita]
    areas: list[str]
    #: Só quem salvou, ou um administrador, muda ou apaga.
    pode_alterar: bool


class FormulaSalvaCompleta(FormulaSalva):
    grafo: dict[str, Any]
    unidades: list[str]
