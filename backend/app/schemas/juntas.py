"""Contratos das juntas aparafusadas (Shigley, cap. 8): o snapshot da junta e o resultado da análise.

Unidades internas: N, mm, MPa, N·mm. A conversão (kN, kN·m, kip, in) fica nas bordas.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue

from app.schemas.projetos import ResumoDeDocumento

BOLTED_JOINT = "bolted_joint"
NOMES = {BOLTED_JOINT: "Junta aparafusada"}

Positivo = Annotated[float, Field(gt=0, allow_inf_nan=False)]
Finito = Annotated[float, Field(allow_inf_nan=False)]
NaoNegativo = Annotated[float, Field(ge=0, allow_inf_nan=False)]

Status = Literal["PASS", "FAIL", "NOT_APPLICABLE", "NOT_EVALUATED", "OUT_OF_DOMAIN"]
Conclusao = Literal["APROVADO", "REPROVADO", "INCOMPLETO", "BLOQUEADO"]
Familia = Literal["iso_grossa", "iso_fina", "unc", "unf", "personalizada"]


class _Modelo(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)


class OrigemDaCarga(_Modelo):
    """De onde veio o esforço: sem isso a carga importada não é rastreável."""

    modulo: str = Field(default="", max_length=80)
    documento_id: str = Field(default="", max_length=80)
    versao: int | None = None
    elemento: str = Field(default="", max_length=120)
    combinacao: str = Field(default="", max_length=120)
    sistema_de_eixos: str = Field(default="", max_length=120)
    sinal: str = Field(default="", max_length=120)
    ponto_de_referencia: str = Field(default="", max_length=120)


class CasoDeCarga(_Modelo):
    """Esforços sobre a junta no sistema local: Z normal ao plano das chapas (tração positiva)."""

    nome: str = Field(default="Caso 1", min_length=1, max_length=80)
    Fx_N: Finito = 0
    Fy_N: Finito = 0
    Fz_N: Finito = 0
    Mx_Nmm: Finito = 0
    My_Nmm: Finito = 0
    Mz_Nmm: Finito = 0
    ponto_x_mm: Finito = 0
    ponto_y_mm: Finito = 0
    ponto_z_mm: Finito = 0
    origem: OrigemDaCarga | None = None


class Rosca(_Modelo):
    familia: Familia = "iso_grossa"
    designacao: str = Field(default="M16x2", max_length=40)
    d_mm: Positivo | None = None
    p_mm: Positivo | None = None


class Fixador(_Modelo):
    rosca: Rosca = Rosca()
    classe: str = Field(default="ISO 8.8", max_length=60)
    Sp_MPa: Positivo | None = None
    Sy_MPa: Positivo | None = None
    Sut_MPa: Positivo | None = None
    Se_MPa: Positivo | None = None
    E_MPa: Positivo = 207000
    comprimento_mm: Positivo | None = None
    comprimento_roscado_mm: NaoNegativo | None = None
    apoio_cabeca_mm: Positivo | None = None
    apoio_porca_mm: Positivo | None = None
    furo_mm: Positivo | None = None


class Membro(_Modelo):
    nome: str = Field(default="Chapa", max_length=80)
    tipo: Literal["chapa", "arruela"] = "chapa"
    espessura_mm: Positivo = 10
    E_MPa: Positivo = 207000
    Sy_MPa: Positivo | None = 250
    Sut_MPa: Positivo | None = 400
    material: str = Field(default="", max_length=120)
    largura_mm: Positivo | None = None
    borda_mm: Positivo | None = None
    n_furos_na_secao: Annotated[int, Field(ge=0, le=100)] = 1
    fracao_da_carga: Annotated[float, Field(ge=0, le=1)] = 1


class Pretensao(_Modelo):
    metodo: Literal["direta", "percentual_prova", "torque"] = "percentual_prova"
    Fi_N: NaoNegativo | None = None
    fracao_prova: Annotated[float, Field(ge=0, le=1.5)] = 0.75
    torque_Nmm: NaoNegativo | None = None
    K: Positivo = 0.2
    modelo_torque: Literal["simplificado", "detalhado"] = "simplificado"
    mu_rosca: NaoNegativo = 0.15
    mu_apoio: NaoNegativo = 0.15
    Db_mm: Positivo | None = None
    semiangulo_perfil_deg: Annotated[float, Field(gt=0, lt=89)] = 30
    dispersao_pct: Annotated[float, Field(ge=0, lt=100)] = 0
    perda_pct: Annotated[float, Field(ge=0, lt=100)] = 0
    origem_dos_dados: str = Field(default="", max_length=200)


class Rigidez(_Modelo):
    metodo: Literal["cones", "cones_dh", "empirico", "fornecido"] = "cones"
    semiangulo_deg: Annotated[float, Field(gt=0, lt=60)] = 30
    material_empirico: Literal["aco", "aluminio", "cobre", "ferro_fundido", "geral"] = "aco"
    km_fornecido_N_mm: Positivo | None = None
    kb_fornecido_N_mm: Positivo | None = None
    fonte_fornecida: str = Field(default="", max_length=200)


class ParafusoLivre(_Modelo):
    id: str = Field(min_length=1, max_length=40)
    x_mm: Finito
    y_mm: Finito


class Padrao(_Modelo):
    tipo: Literal["retangular", "circular", "linha", "livre"] = "retangular"
    nx: Annotated[int, Field(ge=1, le=30)] = 2
    ny: Annotated[int, Field(ge=1, le=30)] = 2
    sx_mm: NaoNegativo = 150
    sy_mm: NaoNegativo = 120
    n: Annotated[int, Field(ge=1, le=60)] = 6
    raio_mm: NaoNegativo = 100
    angulo_inicial_deg: Finito = 0
    passo_mm: NaoNegativo = 80
    angulo_da_linha_deg: Finito = 0
    centro_x_mm: Finito = 0
    centro_y_mm: Finito = 0
    parafusos: list[ParafusoLivre] = Field(default_factory=list, max_length=200)


class Atrito(_Modelo):
    considerar: bool = False
    mu: NaoNegativo = 0.2
    n_interfaces: Annotated[int, Field(ge=1, le=10)] = 1


class Cisalhamento(_Modelo):
    planos: Annotated[int, Field(ge=1, le=4)] = 1
    rosca_no_plano: Literal["auto", "sim", "nao"] = "auto"
    plano_apos_membro: Annotated[int, Field(ge=1, le=20)] = 1
    base_resistencia: Literal["Sp", "Sy"] = "Sp"
    fator_cisalhamento: Annotated[float, Field(gt=0, le=1)] = 0.577


class Fadiga(_Modelo):
    ativa: bool = False
    criterio: Literal["goodman", "gerber", "asme"] = "goodman"
    asme_resistencia: Literal["Sy", "Sp"] = "Sy"
    P_min_N: Finito | None = None
    P_max_N: Finito | None = None


class Contato(_Modelo):
    """Apoio entre os membros para o contato unilateral (momento fora do plano). Desligado: não se resolve."""

    ativo: bool = False
    largura_x_mm: Positivo | None = None
    altura_y_mm: Positivo | None = None
    centro_x_mm: Finito = 0
    centro_y_mm: Finito = 0


class Junta(_Modelo):
    nome: str = Field(default="Junta aparafusada", min_length=1, max_length=120)
    fixador: Fixador = Fixador()
    membros: list[Membro] = Field(
        default_factory=lambda: [Membro(nome="Chapa 1"), Membro(nome="Chapa 2")], min_length=1, max_length=20,
    )
    fixacao: Literal["passante", "furo_roscado"] = "passante"
    pretensao: Pretensao = Pretensao()
    rigidez: Rigidez = Rigidez()
    grupo: Padrao = Padrao()
    cargas: list[CasoDeCarga] = Field(default_factory=lambda: [CasoDeCarga()], min_length=1, max_length=40)
    atrito: Atrito = Atrito()
    cisalhamento: Cisalhamento = Cisalhamento()
    fadiga: Fadiga = Fadiga()
    fs_requerido: Positivo = 1.5
    membros_rigidos: bool = True
    contato: Contato = Contato()


class ParafusoNormalizado(_Modelo):
    id: str
    x_mm: float
    y_mm: float


class Verificacao(_Modelo):
    id: str
    grupo: str
    titulo: str
    status: Status
    obrigatoria: bool = True
    parafuso: str = ""
    caso: str = ""
    demanda: float | None = None
    capacidade: float | None = None
    unidade: str = ""
    utilizacao: float | None = None
    fs: float | None = None
    fs_requerido: float | None = None
    equacao: str = ""
    referencia: str = ""
    hipoteses: list[str] = []
    aviso: str = ""
    detalhes: dict[str, JsonValue] = {}


class LinhaPorParafuso(_Modelo):
    caso: str
    parafuso: str
    x_mm: float
    y_mm: float
    Vx_dir_N: float
    Vy_dir_N: float
    Vx_sec_N: float
    Vy_sec_N: float
    V_N: float
    angulo_V_deg: float
    P_N: float
    Fb_N: float
    Fclamp_N: float
    estado: Literal["fechada", "separada", "compressao"]
    utilizacao: float | None = None


class Curvas(_Modelo):
    P_N: list[float]
    Fb_N: list[float]
    Fclamp_N: list[float]
    Fi_N: float
    P_separacao_N: float | None = None
    P_prova_N: float | None = None
    P_escoamento_N: float | None = None
    P_ruptura_N: float | None = None
    P_operacional_N: float | None = None
    Fb_operacional_N: float | None = None
    Fclamp_operacional_N: float | None = None
    parafuso: str = ""
    caso: str = ""


class DiagramaDeFadiga(_Modelo):
    sigma_i_MPa: float
    sigma_a_MPa: float
    sigma_m_MPa: float
    Se_MPa: float
    Sut_MPa: float
    Sp_MPa: float
    Sy_MPa: float
    criterio: str
    curva_criterio: list[tuple[float, float]]
    reta_de_prova: list[tuple[float, float]]
    reta_de_carga: list[tuple[float, float]]
    interseccao: tuple[float, float] | None
    fs_carga: float | None
    fs_proporcional: float | None
    fs_prova: float | None
    parafuso: str = ""
    avisos: list[str] = []


class Rigidezes(_Modelo):
    metodo: str
    kb_N_mm: float | None
    km_N_mm: float | None
    C: float | None
    l_efetivo_mm: float
    Ld_mm: float
    Lt_mm: float
    segmentos: list[dict[str, JsonValue]] = []
    fonte: str = ""


class Preparo(_Modelo):
    Fi_nominal_N: float | None
    Fi_min_N: float | None
    Fi_max_N: float | None
    Fi_servico_min_N: float | None
    Fi_servico_nominal_N: float | None
    Fp_N: float
    torque_simplificado_Nmm: float | None = None
    torque_detalhado_Nmm: float | None = None
    K_equivalente: float | None = None
    sigma_i_MPa: float | None = None
    sigma_eq_montagem_MPa: float | None = None
    tau_torcao_MPa: float | None = None
    fracao_da_prova: float | None = None


class Geometria(_Modelo):
    familia: str
    designacao: str
    d_mm: float
    p_mm: float
    d2_mm: float
    d3_mm: float
    Ad_mm2: float
    At_mm2: float
    Ar_mm2: float
    Sp_MPa: float | None
    Sy_MPa: float | None
    Sut_MPa: float | None
    Se_MPa: float | None
    E_MPa: float
    classe: str
    fonte: str
    edicao: str
    L_mm: float | None
    LT_mm: float | None
    L_grip_mm: float
    furo_mm: float
    origem_das_propriedades: dict[str, str] = {}


class Grupo(_Modelo):
    n: int
    xc_mm: float
    yc_mm: float
    J_mm2: float
    Ix_mm2: float
    Iy_mm2: float
    Ixy_mm2: float
    parafusos: list[ParafusoNormalizado]


class Equilibrio(_Modelo):
    caso: str
    residuo_Fx_N: float
    residuo_Fy_N: float
    residuo_Mz_Nmm: float
    residuo_Fz_N: float
    residuo_Mx_Nmm: float
    residuo_My_Nmm: float
    tolerancia: float
    ok: bool


class Governante(_Modelo):
    verificacao_id: str
    titulo: str
    parafuso: str
    caso: str
    utilizacao: float | None
    fs: float | None


class Sensibilidade(_Modelo):
    parametro: str
    rotulo: str
    valor_base: float
    valor_baixo: float
    valor_alto: float
    util_baixo: float | None
    util_alto: float | None
    util_base: float | None
    status_baixo: str
    status_alto: str


class ResultadoDoContato(_Modelo):
    caso: str
    pre_carga: str
    convergiu: bool
    fracao_em_contato: float
    p_max_MPa: float
    p0_MPa: float
    parafusos_na_zona_aberta: int
    Fb_N: list[float]
    residuo_N: float
    residuo_Nmm: float
    motivo: str = ""


class ResultadoDaJunta(_Modelo):
    conclusao: Conclusao
    resumo: str
    bloqueios: list[str] = []
    avisos: list[str] = []
    ausentes: list[str] = []
    geometria: Geometria | None = None
    rigidez: Rigidezes | None = None
    pretensao: Preparo | None = None
    grupo: Grupo | None = None
    equilibrio: list[Equilibrio] = []
    contato: list[ResultadoDoContato] = []
    por_parafuso: list[LinhaPorParafuso] = []
    verificacoes: list[Verificacao] = []
    curvas: Curvas | None = None
    fadiga: DiagramaDeFadiga | None = None
    governante: Governante | None = None
    parafuso_critico: str = ""
    membro_critico: str = ""
    hipoteses: list[str] = []
    referencias: list[str] = []
    motor: dict[str, str] = {}
    hash_entrada: str = ""


class PedidoJunta(_Modelo):
    junta: Junta


class GuardarJunta(PedidoJunta):
    versao: Annotated[int, Field(ge=0)]
    nome: str = Field(min_length=1, max_length=180, pattern=r"\S")


class JuntaGravada(_Modelo):
    documento: ResumoDeDocumento
    junta: Junta
    conclusao: str = ""
    resumo: str = ""
    desatualizada: bool = False


class ItemDoCatalogoDeRoscas(_Modelo):
    familia: Familia
    designacao: str
    d_mm: float
    p_mm: float
    At_mm2: float
    Ar_mm2: float


class ClasseDoCatalogo(_Modelo):
    id: str
    norma: str
    faixa: str
    d_min_mm: float
    d_max_mm: float
    Sp_MPa: float
    Sy_MPa: float | None
    Sut_MPa: float
    Se_MPa: float | None
    material: str
    fonte: str


class CatalogoDeFixadores(_Modelo):
    roscas: list[ItemDoCatalogoDeRoscas]
    classes: list[ClasseDoCatalogo]
    fonte: str
    edicao: str
    aviso: str
    materiais_empiricos: dict[str, dict[str, float]]


class PedidoEsforcos(_Modelo):
    """Transforma esforços de um sistema global para o sistema local da junta (spec §11)."""

    R: Annotated[list[list[float]], Field(min_length=3, max_length=3)]
    F_global_N: Annotated[list[float], Field(min_length=3, max_length=3)]
    M_global_Nmm: Annotated[list[float], Field(min_length=3, max_length=3)]
    r_mm: Annotated[list[float], Field(min_length=3, max_length=3)] = [0.0, 0.0, 0.0]


class EsforcosLocais(_Modelo):
    F_local_N: list[float]
    M_local_Nmm: list[float]


class PedidoDimensionamento(_Modelo):
    junta: Junta
    designacoes: list[str] = Field(default_factory=list, max_length=60)
    classes: list[str] = Field(default_factory=list, max_length=20)
    quantidades: list[int] = Field(default_factory=list, max_length=20)
    pre_carga_prova: list[float] = Field(default_factory=list, max_length=6)
    custo_por_parafuso: Annotated[float, Field(ge=0, allow_inf_nan=False)] | None = None


class Alternativa(_Modelo):
    designacao: str
    classe: str
    quantidade: int
    comprimento_mm: float
    fracao_prova: float
    conclusao: Conclusao
    viavel: bool
    util_max: float | None
    fs_min: float | None
    massa_kg: float
    custo: float | None
    governante: str
    nota: str = ""


class ResultadoDoDimensionamento(_Modelo):
    alternativas: list[Alternativa]
    avaliadas: int
    aviso: str = ""


class ModoLimite(_Modelo):
    verificacao_id: str
    titulo: str
    parafuso: str
    lambda_limite: float | None
    situacao: str


class ResultadoDeCapacidade(_Modelo):
    caso: str
    modos: list[ModoLimite]
    primeiro: ModoLimite | None
    aviso: str = ""


class PedidoCapacidade(_Modelo):
    junta: Junta
    caso: int = 0


class ResultadoDeSensibilidade(_Modelo):
    linhas: list[Sensibilidade]
    variacao_pct: float


class PedidoSensibilidade(_Modelo):
    junta: Junta
    variacao_pct: Annotated[float, Field(gt=0, le=50)] = 10


ResultadoJson = dict[str, Any]
