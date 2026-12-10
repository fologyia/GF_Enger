"""Vigas e eixos: a barra reta desenhada (posições em m, forças em kN) e o que a conta devolve.

Sinais do modelo: força e distribuída positivas para cima, momento positivo anti-horário, axial e
torque positivos no sentido de +x (axial positiva traciona quando está na ponta direita).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.portico import VerificacaoNoMontador

TipoDeApoioDaViga = Literal["pino", "rolete", "engaste", "deslizante", "trava_axial", "mola"]
TipoDeCargaDaViga = Literal["forca", "momento", "distribuida", "axial", "axial_distribuida", "torque"]
TipoDeSecaoDaViga = Literal["retangular", "circular", "tubo", "tubo_retangular", "perfil_i", "perfil", "texto"]


class ApoioDaViga(BaseModel):
    id: str
    tipo: TipoDeApoioDaViga = "pino"
    x_m: float
    #: Só na mola: rigidez vertical (N/mm) e à rotação (N·mm/rad).
    kv_N_mm: float | None = Field(default=None, ge=0)
    kr_Nmm_rad: float | None = Field(default=None, ge=0)


class RotulaDaViga(BaseModel):
    id: str
    x_m: float


class CargaDaViga(BaseModel):
    id: str
    tipo: TipoDeCargaDaViga
    x_m: float
    #: Fim do trecho (distribuída e axial distribuída).
    x2_m: float | None = None
    #: kN (força, axial), kN·m (momento, torque) ou kN/m (distribuídas, no início do trecho).
    valor: float
    #: Intensidade no fim do trecho; vazio = constante.
    valor2: float | None = None
    #: Caso de carga; vazio = Permanente.
    caso: str = ""
    #: Axial aplicada fora do centroide (mm, positivo acima): soma o momento −e·Fx no mesmo ponto.
    excentricidade_mm: float | None = None


class SecaoDaViga(BaseModel):
    tipo: TipoDeSecaoDaViga = "retangular"
    #: Medidas em mm, na ordem do modelo em texto (retangular: b h; circular: d; tubo: De Di;
    #: tubo_retangular: B H t; perfil_i: h bf tw tf).
    medidas: list[float] = Field(default_factory=lambda: [100.0, 200.0])
    #: Nome no catálogo (perfis e seções salvas), para ``tipo = "perfil"``.
    perfil: str = ""
    eixo: Literal["x", "y"] = "x"
    #: A linha do modelo em texto como veio (``secao manual ...``), para ``tipo = "texto"``.
    linha: str = ""


class MaterialDaViga(BaseModel):
    #: pronto: os atalhos da linguagem (aco, aluminio…); catalogo: a base do programa; proprio: E, G, Sy.
    tipo: Literal["pronto", "catalogo", "proprio", "texto"] = "pronto"
    nome: str = "aco"
    E_GPa: float | None = Field(default=None, gt=0)
    G_GPa: float | None = Field(default=None, gt=0)
    Sy_MPa: float | None = Field(default=None, gt=0)
    densidade_kg_m3: float | None = Field(default=None, ge=0)
    linha: str = ""


class CombinacaoDaViga(BaseModel):
    nome: str
    #: Fator de cada caso; o caso que não aparece entra com zero.
    fatores: dict[str, float] = Field(default_factory=dict)


class ModeloDaViga(BaseModel):
    nome: str = "Viga"
    L_m: float = Field(default=6.0, gt=0)
    secao: SecaoDaViga = Field(default_factory=SecaoDaViga)
    material: MaterialDaViga = Field(default_factory=MaterialDaViga)
    apoios: list[ApoioDaViga] = Field(default_factory=list)
    rotulas: list[RotulaDaViga] = Field(default_factory=list)
    cargas: list[CargaDaViga] = Field(default_factory=list)
    combinacoes: list[CombinacaoDaViga] = Field(default_factory=list)
    peso_proprio: bool = False
    segunda_ordem: bool = False
    #: Critério de flecha L/… (L = distância entre o primeiro e o último apoio vertical).
    limite_flecha: float = Field(default=350.0, gt=0)


class ReacaoDaViga(BaseModel):
    apoio: str
    x_m: float
    tipo: str
    fy_kN: float
    fx_kN: float
    mz_kNm: float
    mt_kNm: float


class ExtremoDaViga(BaseModel):
    grandeza: str
    rotulo: str
    valor: float
    unidade: str
    x_m: float


class DiagramasDaViga(BaseModel):
    """Uma lista por grandeza, na ordem de x; um salto tem dois pontos no mesmo x."""

    x_m: list[float]
    V_kN: list[float]
    M_kNm: list[float]
    N_kN: list[float]
    T_kNm: list[float]
    flecha_mm: list[float]
    rotacao_mrad: list[float]
    giro_graus: list[float]
    sigma_sup_MPa: list[float]
    sigma_inf_MPa: list[float]
    tau_V_MPa: list[float]
    tau_T_MPa: list[float]
    von_mises_MPa: list[float]


class PropriedadesDaSecaoDaViga(BaseModel):
    nome: str
    descricao: str = ""
    area_mm2: float
    inercia_mm4: float
    c_superior_mm: float
    c_inferior_mm: float
    W_mm3: float
    modulo_torcao_mm3: float


class MaterialUsado(BaseModel):
    nome: str
    E_GPa: float
    G_GPa: float
    Sy_MPa: float | None
    densidade_kg_m3: float
    fonte: str = ""


class VerificacaoDaFlecha(BaseModel):
    vao_m: float
    criterio: str
    flecha_mm: float
    admissivel_mm: float
    utilizacao: float
    atende: bool


class SecaoCritica(BaseModel):
    x_m: float
    ponto: str
    sigma_MPa: float
    tau_MPa: float
    von_mises_MPa: float


class GovernanteDaEnvoltoria(BaseModel):
    grandeza: str
    combinacao: str
    valor: float
    unidade: str
    x_m: float


class EnvoltoriaDaViga(BaseModel):
    combinacoes: list[CombinacaoDaViga]
    casos: list[str]
    x_m: list[float]
    V_max_kN: list[float]
    V_min_kN: list[float]
    M_max_kNm: list[float]
    M_min_kNm: list[float]
    flecha_max_mm: list[float]
    flecha_min_mm: list[float]
    governantes: list[GovernanteDaEnvoltoria]


class ResultadoDaViga(BaseModel):
    """Sem ``erro``: tudo preenchido. Com ``erro``: só a mensagem, o item culpado e o texto."""

    erro: str = ""
    #: O id do apoio, rótula ou carga a que o erro se refere (ou "secao", "material", "barra").
    item: str | None = None
    #: O que falta antes da conta (sem apoio, mola sem rigidez…), em linguagem simples.
    faltam: list[str] = Field(default_factory=list)
    #: O modelo em texto (a linguagem do programa original), para copiar e reaproveitar.
    texto: str = ""
    grau_hiperestaticidade: int = 0
    reacoes: list[ReacaoDaViga] = Field(default_factory=list)
    equilibrio: dict[str, float] = Field(default_factory=dict)
    extremos: list[ExtremoDaViga] = Field(default_factory=list)
    diagramas: DiagramasDaViga | None = None
    secao: PropriedadesDaSecaoDaViga | None = None
    material: MaterialUsado | None = None
    flecha: VerificacaoDaFlecha | None = None
    fator_seguranca: float | None = None
    critica: SecaoCritica | None = None
    fator_carga_critica: float | None = None
    fator_carga_critica_transversal: float | None = None
    segunda_ordem: bool = False
    numero_elementos: int = 0
    avisos: list[str] = Field(default_factory=list)
    #: Abscissas que valem a pena consultar (M máx, V máx, von Mises…), em m.
    notaveis: dict[str, float] = Field(default_factory=dict)
    envoltoria: EnvoltoriaDaViga | None = None


class PedidoDeSecaoNaViga(BaseModel):
    modelo: ModeloDaViga
    x_m: float
    #: Eixo girando: a flexão vira tensão alternada (fadiga); viga parada: tudo é média.
    eixo_girante: bool = False


class SecaoNaViga(BaseModel):
    """Os esforços e as tensões de uma seção (consulta em x) e o que vai para o Montador."""

    x_m: float
    N_kN: float
    V_kN: float
    M_kNm: float
    T_kNm: float
    flecha_mm: float
    sigma_MPa: float
    tau_MPa: float
    von_mises_MPa: float
    ponto: str
    sigma_alternada_MPa: float
    sigma_media_MPa: float
    tau_torcao_MPa: float
    montador: list[VerificacaoNoMontador] = Field(default_factory=list)


class ModeloDeViga(BaseModel):
    nome: str
    descricao: str
    modelo: ModeloDaViga


class PedidoDeTexto(BaseModel):
    texto: str


class OpcoesDaViga(BaseModel):
    """O que os seletores da barra oferecem."""

    materiais_prontos: dict[str, str]
    materiais_do_catalogo: list[str]
    perfis: list[str]
