"""Conjunto desenhado (v2): peças como barras num pórtico plano, ligações, apoios e cargas.

Unidades de base: N, mm, rad (iguais às do Montador). O frontend mostra kN e kN·m.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

FORMATO_V2: Literal["gbenger-studio/conjunto/v2"] = "gbenger-studio/conjunto/v2"

TipoDeLigacao = Literal["rigida", "pino", "parafuso", "solda"]
TipoDeApoio = Literal["engaste", "pino", "rolete", "mola"]


class Resistencia(BaseModel):
    """O que o apoio ou a ligação aguenta ("resiste a"): força resultante e momento. Vazio = não confere."""

    forca_N: float | None = Field(default=None, gt=0)
    momento_Nmm: float | None = Field(default=None, gt=0)


class No(BaseModel):
    id: str
    x: float
    y: float
    # "pino" libera a rotação de cada peça que chega ao nó; parafuso e solda contam como rígidas.
    ligacao: TipoDeLigacao = "rigida"
    #: O que a ligação neste nó aguenta; a resposta diz o uso em cada caso.
    capacidade: Resistencia | None = None


class SecaoDaPeca(BaseModel):
    nome: str = ""
    origem: Literal["catalogo", "secao", "manual", ""] = ""
    area_mm2: float = Field(gt=0)
    inercia_mm4: float = Field(gt=0)
    modulo_resistente_mm3: float | None = Field(default=None, gt=0)
    #: Vínculo com o documento de seção do projeto (origem "secao"): a versão usada nas contas.
    documento: str | None = None
    versao: int | None = Field(default=None, ge=1)


class Peca(BaseModel):
    id: str
    nome: str = ""
    no_i: str
    no_j: str
    secao: SecaoDaPeca | None = None
    modulo_elasticidade_MPa: float = Field(default=200_000.0, gt=0)
    #: A ponta gira livre só nesta peça (pino da peça): biela, escora de mão francesa. As outras
    #: peças que passam pelo nó continuam inteiras ali.
    articulada_i: bool = False
    articulada_j: bool = False


class Apoio(BaseModel):
    id: str
    no: str
    tipo: TipoDeApoio = "pino"
    # Rolete: ângulo (graus) da superfície em que rola; 0 = chão horizontal (trava só y).
    angulo_graus: float = 0.0
    kx_N_mm: float = Field(default=0.0, ge=0)
    ky_N_mm: float = Field(default=0.0, ge=0)
    kr_Nmm_rad: float = Field(default=0.0, ge=0)
    capacidade: Resistencia | None = None


class Forca(BaseModel):
    """Força concentrada em componentes globais, num nó ou ao longo de uma peça (s em mm a partir de no_i)."""

    id: str
    tipo: Literal["forca"] = "forca"
    no: str | None = None
    peca: str | None = None
    s: float = 0.0
    fx: float = 0.0
    fy: float = 0.0
    caso: str = "C1"


class Momento(BaseModel):
    id: str
    tipo: Literal["momento"] = "momento"
    no: str | None = None
    peca: str | None = None
    s: float = 0.0
    mz: float = 0.0  # anti-horário positivo, N·mm
    caso: str = "C1"


class Distribuida(BaseModel):
    """Carga linear de a até b (mm ao longo da peça). local = perpendicular à peça (+ à esquerda do sentido i→j);
    global = vertical (+ para cima), por mm de peça."""

    id: str
    tipo: Literal["distribuida"] = "distribuida"
    peca: str
    a: float = 0.0
    b: float | None = None
    wi: float = 0.0  # N/mm
    wf: float | None = None
    direcao: Literal["local", "global"] = "global"
    caso: str = "C1"


Carga = Forca | Momento | Distribuida


class Portico(BaseModel):
    formato: Literal["gbenger-studio/conjunto/v2"] = FORMATO_V2
    nos: list[No] = []
    pecas: list[Peca] = []
    apoios: list[Apoio] = []
    cargas: list[Carga] = []
    casos: list[str] = ["C1"]


# --- resultado -----------------------------------------------------------------


class PontoDoDiagrama(BaseModel):
    s: float
    N: float
    V: float
    M: float
    flecha: float  # deslocamento perpendicular à peça, mm
    ux: float
    uy: float
    sigma_max_MPa: float | None = None


class ForcaNaPeca(BaseModel):
    """O que a ligação/apoio no nó faz sobre a peça (globais)."""

    no: str
    s: float
    fx: float
    fy: float
    mz: float


class ResultadoDaPeca(BaseModel):
    peca: str
    comprimento: float
    pontos: list[PontoDoDiagrama]
    forcas_nas_ligacoes: list[ForcaNaPeca]
    residuo_forca: float
    residuo_momento: float
    N_max: float
    V_max: float
    M_max: float
    flecha_max: float
    sigma_max_MPa: float | None = None
    secao_padrao: bool = False


class ReacaoDoApoio(BaseModel):
    apoio: str
    no: str
    rx: float
    ry: float
    mz: float


class UsoDaCapacidade(BaseModel):
    """Esforço no apoio ou na ligação contra o que ele aguenta. uso = maior razão (1 = no limite)."""

    alvo: str
    tipo: Literal["apoio", "ligacao"]
    no: str
    forca_N: float
    momento_Nmm: float
    capacidade_forca_N: float | None
    capacidade_momento_Nmm: float | None
    uso: float


class ResultadoDoCaso(BaseModel):
    caso: str
    reacoes: list[ReacaoDoApoio]
    pecas: list[ResultadoDaPeca]
    deslocamentos: dict[str, list[float]]
    usos: list[UsoDaCapacidade] = []


class Pendencia(BaseModel):
    """Um item do guia 'o que falta', apontando para o objeto."""

    mensagem: str
    alvo: str | None = None
    grave: bool = True


class ResultadoDoPortico(BaseModel):
    estado: Literal["vazio", "isostatico", "hiperestatico", "mecanismo", "invalido"]
    grau: int = 0
    casos: list[ResultadoDoCaso] = []
    pendencias: list[Pendencia] = []
    modo_livre: dict[str, list[float]] | None = None
    avisos: list[str] = []


# --- levar ao Montador ---------------------------------------------------------


class PedidoDeMemorial(BaseModel):
    """O documento do conjunto, para o Word: os dois modelos, o nome e a versão gravada."""

    nome: str = "Conjunto"
    versao: int | None = None
    portico: Portico | None = None
    conjunto: dict[str, Any] | None = None  # gbenger-studio/conjunto/v1, conferido no memorial


class PedidoDeVerificacao(BaseModel):
    portico: Portico
    caso: str = "C1"
    peca: str | None = None
    no: str | None = None


class VerificacaoNoMontador(BaseModel):
    """Uma conta do Montador já preenchida com os esforços do conjunto (base: N, mm, MPa)."""

    modelo: str
    rotulo: str
    explicacao: str
    valores: dict[str, float]
    alvo: str
