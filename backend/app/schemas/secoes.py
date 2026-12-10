"""Contratos de Desenhar seção. O esboço trafega no formato do núcleo (``eb.Esboco.como_dicionario``)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, FiniteFloat


class MedidaDoModelo(BaseModel):
    chave: str
    rotulo: str
    ajuda: str
    padrao: float


class ModeloDeSecao(BaseModel):
    id: str
    nome: str
    medidas: list[MedidaDoModelo]


class FontesDeSecao(BaseModel):
    modelos: list[ModeloDeSecao]
    perfis: list[str]
    salvas: list[str]
    lados: list[str]


class PedidoDePerfil(BaseModel):
    nome: str
    lado: str | None = None
    esboco: dict[str, Any] | None = None


class EsbocoComAviso(BaseModel):
    esboco: dict[str, Any]
    aviso: str = ""
    configuracoes: list[Any] = []


class PedidoDeSalvar(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    esboco: dict[str, Any]
    configuracoes: list[Any] = []


class PedidoDeModelo(BaseModel):
    id: str
    medidas: dict[str, FiniteFloat] = {}


class EsbocoDoModelo(BaseModel):
    esboco: dict[str, Any]


class PedidoDeSecao(BaseModel):
    esboco: dict[str, Any] = Field(description="O esboço como o editor o devolve.")


class Problema(BaseModel):
    mensagem: str
    onde: Any = None


class Cartao(BaseModel):
    rotulo: str
    valor: str
    unidade: str
    ajuda: str
    motor: Literal["exato", "malha"]


class Forma(BaseModel):
    nome: str
    familia: str
    reconhecida: bool


class Quadro(BaseModel):
    forma: Forma
    cartoes: list[Cartao]
    alertas: list[str]


class Motor(BaseModel):
    repositorio: str
    commit_nucleo: str
    sha_manifesto: str
    versao_app: str


class SecaoAvaliada(BaseModel):
    partes: list[dict[str, Any]]
    problemas: list[Problema]
    tabela: list[dict[str, Any]]
    falha: str
    marcas: dict[str, Any] | None
    quadro: Quadro | None
    propriedades: list[dict[str, Any]]
    legenda: str
    exatas: dict[str, float] | None = Field(
        description="Motor exato (contornos, teorema de Green): área, centroide e inércias."
    )
    pedacos: int | None
    nome_automatico: str | None = None
    motor: Motor


class Esforcos(BaseModel):
    """Os campos de ``_esforcos_da_secao``: kN, kN·m e MPa, tração positiva."""

    n: FiniteFloat = 0.0
    mx: FiniteFloat = 10.0
    my: FiniteFloat = 0.0
    t: FiniteFloat = 0.0
    vx: FiniteFloat = 0.0
    vy: FiniteFloat = 0.0
    pelo: Literal["Centro de cisalhamento", "Centro de gravidade"] = "Centro de cisalhamento"
    fy: FiniteFloat = Field(default=250.0, ge=1.0)
    fs: FiniteFloat = Field(default=1.5, ge=1.0)


class PedidoDeTensoes(BaseModel):
    esboco: dict[str, Any]
    esforcos: Esforcos = Field(default_factory=Esforcos)


class Figura(BaseModel):
    png: str
    legenda: str


class PlanoDeSigma(BaseModel):
    """σ = a + b·(x − xc) + c·(y − yc), em MPa (exato, da flexão)."""

    a: float
    b: float
    c: float
    xc: float
    yc: float


class ParteDoMapa(BaseModel):
    tipo: Literal["circulo", "poligono"]
    x: float
    y: float
    r: float
    furo: bool
    pontos: list[list[float]]


class CampoDeTensoes(BaseModel):
    """Os valores do mapa nos nós da malha, para a tela desenhar em alta resolução.

    ``tau_x``, ``tau_y`` e ``mises`` são float32 em base64, na ordem ``i·len(ys) + j`` (NaN sem nó).
    """

    caixa: list[float]
    xs: list[float]
    ys: list[float]
    tau_x: str
    tau_y: str
    mises: str
    sigma: PlanoDeSigma
    sigma_max: float
    sigma_min: float
    tau_max: float
    mises_max: float
    ponto_tau: list[float] | None
    ponto_mises: list[float] | None
    linha_neutra: list[list[float]] | None
    partes: list[ParteDoMapa]


class TensoesDaSecao(BaseModel):
    esforcos: dict[str, Any]
    figuras: dict[str, Figura]
    cartoes: list[Cartao]
    avisos: list[str]
    verificacoes: list[dict[str, Any]]
    avisos_da_norma: list[str]
    juncoes: list[dict[str, str]]
    pontos: list[dict[str, Any]]
    campo: CampoDeTensoes
    critico: dict[str, float] | None
    motor: Motor


class PedidoDeTeste(BaseModel):
    esboco: dict[str, Any]
    configuracoes: list[dict[str, Any]] = []


class PedidoDeVarredura(BaseModel):
    esboco: dict[str, Any]
    letra: str


class PedidoDeFaixa(BaseModel):
    esboco: dict[str, Any]
    letra: str
    de: FiniteFloat
    ate: FiniteFloat
    passo: FiniteFloat


class PedidoDeRegras(BaseModel):
    esboco: dict[str, Any]
    texto: str = Field(default="", max_length=4000)
