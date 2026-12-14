"""Contratos das ferramentas de Térmica (frente J)."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.fluidos import Tabela
from app.schemas.metalica import LinhaDeVerificacao
from app.schemas.projetos import ResumoDeDocumento

#: O tipo do documento de um circuito fechado no projeto.
CIRCUITO = "closed_circuit"
NOMES = {CIRCUITO: "Circuito fechado"}


class DesenhoDoCircuito(BaseModel):
    """O desenho da prancheta do original (``components/prancheta_circuito``): pontos e trechos
    (tubos e peças) como ela os guarda. O motor lê o que precisa (``circuito_do_desenho``)."""

    nos: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    trechos: list[dict[str, Any]] = Field(default_factory=list, max_length=1000)


class EntradaDoCircuito(BaseModel):
    desenho: DesenhoDoCircuito
    fluido: str = "Água"
    t_ar: float = 30.0
    t_inicial: float = 25.0
    p_min: float = 0.0
    v_max: float = Field(default=3.0, ge=0.1)
    #: "Automático" da página: o bastante para estabilizar; senão, ``horas``.
    automatico: bool = True
    horas: float = Field(default=2.0, ge=0.01)
    #: "Variar o ar e a carga ao longo do dia": o ar de cada hora (vazio: o ar de projeto) e a carga.
    dia: bool = False
    perfil_ar: list[float | None] = Field(default_factory=lambda: list[float | None]([None] * 24), min_length=24, max_length=24)
    perfil_carga: list[float | None] = Field(default_factory=lambda: list[float | None]([1.0] * 24), min_length=24, max_length=24)


class CampoDoCircuito(BaseModel):
    """Um campo do painel do item selecionado (``CAMPOS`` da página): o nome no desenho, o rótulo
    do original e o formato (``%.2f``, ``liga``, ``material``, ``controle`` ou ``comprimento``)."""

    campo: str
    rotulo: str
    formato: str


class CatalogoDoCircuito(BaseModel):
    fluidos: list[str]
    materiais: list[str]
    tipos: dict[str, str]
    tubo: str
    controles: dict[str, str]
    campos: dict[str, list[CampoDoCircuito]]
    campos_do_vaso: list[CampoDoCircuito]
    #: O valor que o painel mostra quando o desenho não tem o campo (``_PADROES`` da página).
    padroes: dict[str, Any]
    exemplo: DesenhoDoCircuito
    padrao: EntradaDoCircuito


class PontoCalculado(BaseModel):
    pressao_bar: float
    temperatura: float | None = None


class ElementoCalculado(BaseModel):
    vazao_m3h: float
    entrada: float | None = None
    saida: float | None = None


class ResultadoDoCircuito(BaseModel):
    comprimentos: dict[str, float]
    erros: list[str]
    falha: str = ""
    status: str | None = None
    vazao_bomba_m3h: float | None = None
    saida_mais_quente: dict[str, Any] | None = None
    vaso_bar: float | None = None
    estabiliza: str | None = None
    tem_vaso: bool = False
    avisos: list[str] = Field(default_factory=list)
    cena: dict[str, Any] | None = None
    elementos: Tabela | None = None
    pontos: Tabela | None = None
    verificacoes: list[LinhaDeVerificacao] = Field(default_factory=list)
    premissas: list[str] = Field(default_factory=list)
    marcas: dict[str, Any] | None = None
    por_ponto: dict[str, PontoCalculado] = Field(default_factory=dict)
    por_elemento: dict[str, ElementoCalculado] = Field(default_factory=dict)


class ResumoDoCircuito(BaseModel):
    pontos: int
    trechos: int
    status: str | None


class CircuitoGravado(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDoCircuito
    resumo: ResumoDoCircuito
    registro_ids: list[str] = Field(default_factory=list)


class CircuitosDoProjeto(BaseModel):
    circuitos: list[CircuitoGravado]


class GravacaoDoCircuito(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDoCircuito
    versao: int = 0


# ---------------------------------------------------------------------------------------------
# Calor no tempo (TE-004)
# ---------------------------------------------------------------------------------------------
#: O tipo do documento de "Calor no tempo" no projeto (as duas abas no mesmo documento).
CALOR = "transient_heat"
NOMES[CALOR] = "Calor no tempo"


class FaceDoCalor(BaseModel):
    """``_face`` da página: o que encosta na face e os valores de cada tipo."""

    tipo: Literal["conveccao", "temperatura", "fluxo", "isolada"] = "conveccao"
    h: float = Field(default=10.0, ge=0.01)
    t_fluido: float = Field(default=20.0, ge=-273.0)
    t_fixa: float = Field(default=20.0, ge=-273.0)
    fluxo: float = 5000.0


class MaterialDoCalor(BaseModel):
    """``_material``: um da tabela do original ou ``Informar`` (k, ρ e c_p)."""

    nome: str = "Aço carbono comum"
    k: float = Field(default=60.5, ge=1e-4)
    rho: float = Field(default=7854.0, ge=1e-3)
    cp: float = Field(default=434.0, ge=1e-3)


class TempoDoCalor(BaseModel):
    """``_tempo``: a duração (automática ou informada) e a temperatura a alcançar."""

    automatico: bool = True
    duracao: float = Field(default=30.0, ge=0.001)
    unidade: Literal["s", "min", "h"] = "min"
    alvo: float | None = None


class EntradaDaPeca(BaseModel):
    forma: Literal["parede", "cilindro", "esfera"] = "cilindro"
    espessura_mm: float = Field(default=50.0, ge=0.01)
    diametro_mm: float = Field(default=100.0, ge=0.01)
    diametro_interno_mm: float = Field(default=0.0, ge=0.0)
    t_inicial: float = Field(default=20.0, ge=-273.0)
    material: MaterialDoCalor = Field(default_factory=MaterialDoCalor)
    #: Vazia, vale o padrão da situação (``faces_padrao`` do catálogo), como o primeiro valor do
    #: ``number_input`` da página; mudada, fica, como a chave ``cnt_fa``/``cnt_fb`` do original.
    face_a: FaceDoCalor | None = None
    face_b: FaceDoCalor | None = None
    tempo: TempoDoCalor = Field(default_factory=TempoDoCalor)
    ponto: str | None = None
    prazo: float | None = Field(default=None, ge=0.0)
    prazo_unidade: Literal["s", "min", "h"] = "min"


class EntradaDaSecaoNoTempo(BaseModel):
    #: Um modelo pronto (``secao_desenhada.MODELOS``) com as medidas, ou uma seção do projeto.
    modelo_id: str | None = "tubo_circ"
    medidas: dict[str, float] = Field(default_factory=dict)
    #: A seção desenhada: o esboço da página Desenhar seção (documento ``section`` do projeto).
    esboco: dict[str, Any] | None = None
    documento_id: str | None = None
    t_inicial: float = Field(default=20.0, ge=-273.0)
    material: MaterialDoCalor = Field(default_factory=MaterialDoCalor)
    fora: FaceDoCalor | None = None
    furos: FaceDoCalor | None = None
    tempo: TempoDoCalor = Field(default_factory=TempoDoCalor)


class EntradaDoCalor(BaseModel):
    aba: Literal["peca", "secao"] = "peca"
    peca: EntradaDaPeca = Field(default_factory=EntradaDaPeca)
    secao: EntradaDaSecaoNoTempo = Field(default_factory=EntradaDaSecaoNoTempo)


class MaterialDaTabela(BaseModel):
    nome: str
    k: float
    rho: float
    cp: float
    alfa_mm2_s: float


class MedidaDoModelo(BaseModel):
    chave: str
    rotulo: str
    ajuda: str
    padrao: float


class ModeloDeSecao(BaseModel):
    id: str
    nome: str
    medidas: list[MedidaDoModelo]


class CatalogoDoCalor(BaseModel):
    materiais: list[MaterialDaTabela]
    fonte_materiais: str
    modelos: list[ModeloDeSecao]
    faces_padrao: dict[str, FaceDoCalor]
    padrao: EntradaDoCalor


class MetricaDoCalor(BaseModel):
    """Uma métrica da página: ``rotulo`` e ``texto`` como o original mostra (pt-BR); ``chave``,
    ``nome``, ``alvo`` e ``codigo``/``valores`` para a tela montar o mesmo em outro idioma."""

    chave: str
    rotulo: str
    texto: str
    nome: str | None = None
    alvo: float | None = None
    codigo: str | None = None
    valores: dict[str, str] = Field(default_factory=dict)


class NaoChega(BaseModel):
    nome: str
    alvo: float
    ultimo: float
    final: float | None = None


class GradeDoCalor(BaseModel):
    celulas: int
    area_mm2: float
    contorno_fora_mm: float
    contorno_furos_mm: float
    tem_furo: bool


class ResultadoDoCalor(BaseModel):
    erros: list[str] = Field(default_factory=list)
    #: Os pontos que podem ser o "Ponto que precisa chegar" (só a peça).
    nomes_dos_pontos: list[str] = Field(default_factory=list)
    #: A situação das faces (``parede``, ``macica`` ou ``oca``; na seção, se tem furo).
    situacao: str | None = None
    grade: GradeDoCalor | None = None
    nome_da_secao: str | None = None
    calculado: bool = False
    metricas: list[MetricaDoCalor] = Field(default_factory=list)
    avisos: list[str] = Field(default_factory=list)
    biot: float | None = None
    uniforme: bool = False
    nao_chega: NaoChega | None = None
    cena: dict[str, Any] | None = None
    verificacoes: list[LinhaDeVerificacao] = Field(default_factory=list)
    conferencias: Tabela | None = None
    hipoteses: list[str] = Field(default_factory=list)


class ResumoDoCalor(BaseModel):
    aba: str
    descricao: str
    calculado: bool


class CalorGravado(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDoCalor
    resumo: ResumoDoCalor
    registro_ids: list[str] = Field(default_factory=list)


class CaloresDoProjeto(BaseModel):
    calores: list[CalorGravado]


class GravacaoDoCalor(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDoCalor
    versao: int = 0
