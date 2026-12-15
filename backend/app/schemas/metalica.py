"""Contratos da Estrutura metálica: Vigas de piso (EM-001) e Flambagem de colunas (EM-002)."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.projetos import ResumoDeDocumento

VIGA_DE_PISO = "floor_beam"
COLUNA = "column_check"
#: As páginas do molde padrão (``app/calculo/metalica/padrao.py``), uma por tipo de documento.
CONTENCAO = "lateral_restraint"
NOMES = {VIGA_DE_PISO: "Viga de piso", COLUNA: "Coluna", CONTENCAO: "Contenção lateral"}

# Números sem valor finito viram texto ("∞"), como na tabela do original; o JSON não leva infinito.
Numero = float | str | None


class EntradaDaVigaDePiso(BaseModel):
    """Os campos da página Vigas de piso, como a pessoa os deixou (inclusive os escondidos).

    ``travada``, ``apoio_na_mesa`` e ``concentrada_kN`` decidem quais campos valem na conta, como
    os interruptores da página original.
    """

    model_config = ConfigDict(allow_inf_nan=False)

    perfil: str = Field(default="W 200 x 15,0", max_length=120)
    aco: str = Field(default="ASTM A572 Gr 50", max_length=60)
    tipo: str = Field(default="Viga de piso principal", max_length=60)
    vao_m: float = 4.0
    largura_influencia_m: float = 1.0
    travada: bool = False
    lb_m: float = 1.0
    pe_kN_m2: float = 0.45
    sc_kN_m2: float = 5.0
    linear_extra_kN_m: float = 0.0
    concentrada_kN: float = 0.0
    apoio_na_mesa: bool = False
    comprimento_apoio_mm: float = 100.0
    base_equipamento_mm: float = 150.0
    mesa_travada_contra_giro: bool = False
    anglo: bool = False
    norma: str = Field(default="NBR8800_2024", max_length=40)
    uso_vibracao: str = Field(default="Pessoas caminham (plataforma, passarela, escritório)", max_length=120)
    flecha_apoio_mm: float = 0.0


class LinhaDeVerificacao(BaseModel):
    nome: str
    solicitante: Numero
    resistente: Numero
    unidade: str
    referencia: str
    formula: str
    status: str
    aproveitamento: Numero
    tipo: str
    obrigatoria: bool


class PerfilMaisLeve(BaseModel):
    perfil: str
    massa_kg_m: float
    aproveitamento_maximo: float
    status: str


class ResultadoDaVigaDePiso(BaseModel):
    status: str
    aproveitamento_maximo: float
    peso_proprio_kN_m: float
    cargas_kN_m: dict[str, float]
    momento_sd_kNm: float
    momento_rd_kNm: float
    cortante_sd_kN: float
    cortante_rd_kN: float
    combinacao_momento: str
    combinacao_cortante: str
    cb: float
    lb_m: float
    flecha_mm: float
    vao_por_flecha: Numero
    flecha_sobrecarga_mm: float
    reacao_caracteristica_kN: float
    reacao_calculo_kN: float
    reacao_minima_ligacao_kN: float | None
    frequencia_Hz: Numero
    flecha_vibracao_mm: float
    frequencia_piso_Hz: Numero
    verificacoes: list[LinhaDeVerificacao]
    # As primitivas 2D do núcleo (``cena_3d.desenho_para_dicionario``): a tela as desenha em SVG e
    # o memorial, em PNG.
    desenho: dict[str, Any]
    mais_leve: PerfilMaisLeve | None


class PerfilDaLista(BaseModel):
    nome: str
    familia: str
    massa_kg_m: float


class NormaDeCalculo(BaseModel):
    valor: str
    rotulo: str


class UsoDoPiso(BaseModel):
    uso: str
    frequencia_minima_Hz: float
    flecha_maxima_mm: float | None
    item: str


class LegendaDaBase(BaseModel):
    """A base técnica do projeto, de onde vêm os valores iniciais (``legenda_da_base`` do original)."""

    versao: int
    cliente: str
    vento: str
    avisos: list[str]
    sobrecarga_kN_m2: float
    anglo: bool


class CatalogoDaVigaDePiso(BaseModel):
    perfis: list[PerfilDaLista]
    acos: list[str]
    tipos: list[str]
    normas: list[NormaDeCalculo]
    usos: list[UsoDoPiso]
    padrao: EntradaDaVigaDePiso


class ResumoDaVigaDePiso(BaseModel):
    perfil: str
    vao_m: float
    status: str
    aproveitamento_maximo: float


class VigaDePisoGravada(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDaVigaDePiso
    resumo: ResumoDaVigaDePiso
    registro_id: str | None = None


class VigasDePisoDoProjeto(BaseModel):
    vigas: list[VigaDePisoGravada]
    padrao: EntradaDaVigaDePiso
    base: LegendaDaBase | None


class GravacaoDaVigaDePiso(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDaVigaDePiso
    versao: int = Field(default=0, ge=0)


# ---------------------------------------------------------------------------------------------
# Flambagem de colunas (EM-002)
# ---------------------------------------------------------------------------------------------


class ParedeDaColuna(BaseModel):
    """Uma linha das paredes da seção genérica (tipo e grupo da Tabela 4, b, t, quantidade, k_c)."""

    model_config = ConfigDict(allow_inf_nan=False)

    tipo: str = Field(default="AL · grupo 4 — mesa de perfil laminado", max_length=80)
    b: float = 50.0
    t: float = 8.0
    n: int = 1
    kc: float = 0.5


class TravamentoDaColuna(BaseModel):
    """Uma linha da tabela de travamentos; sem altura, a linha fica de fora (como na página)."""

    model_config = ConfigDict(allow_inf_nan=False)

    altura_mm: float | None = None
    trava_x: bool = True
    trava_y: bool = True
    descricao: str = Field(default="", max_length=200)


class EntradaDaColuna(BaseModel):
    """Os campos da página Flambagem de colunas, com os nomes das chaves dela (sem o ``col_``).

    Os interruptores (tipo de seção, travamentos, modo da carga, mão-francesa…) decidem quais campos
    valem, como na página. ``None`` é o valor que a página põe sozinha: o ``f_y`` do material, os
    comprimentos destravados iguais a ``L``, o ``r_y`` igual ao ``r_x``, ``L_z`` = maior K·L, a altura
    da mão-francesa (até 800 mm), a excentricidade dela (I/W) e os perfis do topo das listas.
    """

    model_config = ConfigDict(allow_inf_nan=False)

    # 1. Norma e material
    norma: str = Field(default="NBR8800_2008", max_length=40)
    material_escolha: str = Field(default="manual", max_length=200)
    fy: float | None = None
    E: float = 200_000.0
    G: float = 77_000.0
    # 2. Seção
    tipo_secao: str = Field(default="Barra circular maciça", max_length=80)
    perfil: str | None = Field(default=None, max_length=120)
    soldado: bool = False
    circ_d: float = 50.0
    ret_b: float = 50.0
    ret_h: float = 100.0
    tc_D: float = 60.0
    tc_t: float = 4.0
    tr_B: float = 100.0
    tr_H: float = 150.0
    tr_t: float = 5.0
    I_d: float = 300.0
    I_bf: float = 150.0
    I_tf: float = 12.5
    I_tw: float = 8.0
    soldado_I: bool = False
    U_d: float = 152.4
    U_bf: float = 48.8
    U_tf: float = 8.71
    U_tw: float = 5.08
    soldado_U: bool = False
    direta_A: float = 1_000.0
    direta_rx: float = 15.0
    direta_mesmo_raio: bool = True
    direta_ry: float | None = None
    direta_cx: float = 0.0
    direta_cy: float = 0.0
    gen_nome: str = Field(default="Seção genérica", max_length=120)
    gen_A: float = 5_000.0
    gen_Ix: float = 1e8
    gen_Iy: float = 1e7
    gen_J: float = 0.0
    gen_Cw: float = 0.0
    gen_x0: float = 0.0
    gen_y0: float = 0.0
    gen_Wx: float = 0.0
    gen_Wy: float = 0.0
    gen_Zx: float = 0.0
    gen_Zy: float = 0.0
    gen_torcao: bool = True
    paredes: list[ParedeDaColuna] = Field(default_factory=list, max_length=6)
    cmp_arranjo: str = Field(default="2 cantoneiras em T (costas com costas)", max_length=80)
    cmp_s: float = 8.0
    cmp_cantoneira: str = Field(default='L 3" × 1/4"', max_length=80)
    cmp_a: float = 76.2
    cmp_b: float = 50.8
    cmp_t: float = 6.35
    cmp_u: str | None = Field(default=None, max_length=120)
    confirma: bool = False
    # 3. Comprimentos e apoio
    L: float = 2_000.0
    trav_ativar: bool = False
    travamentos: list[TravamentoDaColuna] | None = Field(default=None, max_length=50)
    mesmo_L: bool = True
    Lx: float | None = None
    Ly: float | None = None
    k_recomendado: bool = True
    apoio_x: str = Field(default="Biapoiada (pino-pino)", max_length=80)
    apoio_y: str = Field(default="Biapoiada (pino-pino)", max_length=80)
    kx_manual: float = 1.0
    ky_manual: float = 1.0
    segunda_ordem: bool = False
    kz_ativar: bool = False
    Kz: float = 1.0
    Lz: float | None = None
    # 3.1 Espaçadores da barra composta
    cmp_ligacao: str = Field(default="Parafusos com aperto normal", max_length=80)
    cmp_pontas: str = Field(default="Solda ou parafusos protendidos (Classe A ou B)", max_length=80)
    cmp_auto: bool = True
    cmp_n: int = 3
    # 4. Esforços
    modo_carga: str = Field(default="Cargas características majoradas aqui (γ_g·N_g + γ_q·N_q)", max_length=80)
    ng: float = 30.0
    cat_g: str = Field(default="Elementos industrializados com adições in loco (γ_g = 1,40)", max_length=100)
    nq: float = 20.0
    cat_q: str = Field(default="Ações variáveis em geral / sobrecarga (γ_q = 1,50)", max_length=100)
    nsd: float = 70.0
    Mx: float = 0.0
    ex: float = 0.0
    diag_x: str = Field(default="Não informado (C_m = 1,0)", max_length=80)
    razao_x: float = 0.0
    My: float = 0.0
    ey: float = 0.0
    diag_y: str = Field(default="Não informado (C_m = 1,0)", max_length=80)
    razao_y: float = 0.0
    Lb: float = 0.0
    cb_modo: str = Field(default="Informar C_b", max_length=80)
    cb: float = 1.0
    cb_Mmax: float = 10.0
    cb_MA: float = 10.0
    cb_MB: float = 10.0
    cb_MC: float = 10.0
    mrd_x_ativar: bool = False
    mrd_x: float = 100.0
    mrd_y_ativar: bool = False
    mrd_y: float = 100.0
    # 5. Mão-francesa
    mf_incluir: bool = False
    mf_forca: float = 20.0
    mf_gamma: str = Field(default="Ações variáveis em geral / sobrecarga (γ_q = 1,50)", max_length=100)
    mf_angulo: float = 45.0
    mf_altura: float | None = None
    mf_eixo: str = Field(default="x", max_length=1)
    mf_vinculo: str = Field(default="Engastada na base, topo livre (balanço)", max_length=80)
    mf_e_x: float | None = None
    mf_e_y: float | None = None
    mf_somar_v: bool = False
    # Desenhos: o giro da seção vale também no registro e no Word
    giro: float = 0.0
    # 6. Critério Anglo: outras partes ligadas à coluna
    esp_chapa: float = 0.0
    esp_cantoneira: float = 0.0
    esp_placa: float = 0.0


class OpcaoComFator(BaseModel):
    """Uma opção de lista que carrega um número (o γ da categoria, o K do apoio)."""

    rotulo: str
    valor: float


class ApoioDaColuna(BaseModel):
    rotulo: str
    k_teorico: float
    k_recomendado: float
    deslocavel: bool
    vinculo_da_mao_francesa: str | None


class ParedeDaLista(BaseModel):
    rotulo: str
    tipo: str
    grupo: int


class MaterialDaColuna(BaseModel):
    """Uma opção de “Material de referência”: o valor que a página guarda e o f_y de referência."""

    valor: str
    rotulo: str
    fy_MPa: float | None
    observacao: str | None
    nivel: str | None = None


class EspessuraDaAnglo(BaseModel):
    categoria: str
    rotulo: str
    minimo_mm: float


class TextosDaColuna(BaseModel):
    """Os textos fixos do núcleo que a página mostra (regras, escopo e valores conferidos)."""

    fora_do_escopo: list[str]
    regras_b1: list[str]
    explicacao_flt: dict[str, str]
    regras_composta: list[str]
    espessuras_anglo: list[EspessuraDaAnglo]
    conferidos_nbr8800_2008: list[str]


class CatalogoDaColuna(BaseModel):
    normas: list[NormaDeCalculo]
    gamma_a1: float
    materiais: list[MaterialDaColuna]
    tipos_de_secao: list[str]
    perfis: list[str]
    perfis_u: list[str]
    cantoneiras: list[str]
    cantoneira_informada: str
    arranjos: list[str]
    arranjos_de_cantoneira: list[str]
    ligacoes: list[str]
    pontas: list[str]
    espacadores_minimos: int
    paredes: list[ParedeDaLista]
    apoios: list[ApoioDaColuna]
    apoio_manual: str
    vinculos_da_mao_francesa: list[str]
    majoracoes_da_mao_francesa: list[OpcaoComFator]
    categorias_permanente: list[OpcaoComFator]
    categorias_variavel: list[OpcaoComFator]
    modos_de_carga: list[str]
    diagramas: list[str]
    modos_de_cb: list[str]
    textos: TextosDaColuna
    padrao: EntradaDaColuna


class SecaoDaColuna(BaseModel):
    nome: str
    tipo: str
    A: float
    rx: float
    ry: float
    J: float
    I_x: float
    I_y: float
    W_x: float | None
    W_y: float | None
    composta: bool
    r_min: float | None = None
    k_i: float | None = None
    y0: float | None = None
    # A seção genérica (e a de área e raio) pede a confirmação; o aviso é o das dimensões que faltam.
    generica: bool
    aviso: str | None = None


class TrechoDaColuna(BaseModel):
    eixo: str
    de_mm: float
    ate_mm: float
    comprimento_mm: float
    k: float
    kl_mm: float
    como: str
    governa: bool
    pela_coluna_inteira: bool


class ComprimentosDaColuna(BaseModel):
    L_mm: float
    Lx_mm: float
    Ly_mm: float
    kx: float
    ky: float
    deslocavel_x: bool
    deslocavel_y: bool
    segunda_ordem: bool
    trechos: list[TrechoDaColuna] | None
    fora: list[str]
    travamentos_aceitos: list[TravamentoDaColuna]
    Lz_mm: float | None
    kz: float | None


class EspacadoresDaColuna(BaseModel):
    """A distância entre os espaçadores que a norma aceita (``perfis_compostos.avaliar``)."""

    quantidade: int
    quantidade_minima: int
    espacamento_mm: float
    espacamento_maximo_mm: float
    espacamento_sem_reducao_mm: float | None
    esbeltez_da_peca: float
    limite_da_peca: float
    fator_de_reducao: float
    formula_da_reducao: str
    atende_o_limite: bool
    pede_pontas_rigidas: bool
    pontas_rigidas: bool


class CargaDaColuna(BaseModel):
    N_Sd_kN: float
    permanente_kN: float | None
    variavel_kN: float | None
    gamma_g: float | None
    gamma_q: float | None
    equacao: str


class MaoFrancesaDaColuna(BaseModel):
    forca_kN: float
    gamma: float
    forca_calculo_kN: float
    angulo_graus: float
    H_kN: float
    V_kN: float
    momento_kNm: float
    momento_H_kNm: float
    momento_excentricidade_kNm: float
    altura_no_mm: float
    comprimento_mm: float
    excentricidade_mm: float
    eixo: str
    vinculo: str
    vinculo_pelo_apoio: bool
    expressao: str


class AngloDaColuna(BaseModel):
    categoria: str
    rotulo: str
    espessura_mm: float
    minimo_mm: float


class PadroesDaColuna(BaseModel):
    """Os valores que a página põe sozinha nos campos deixados em ``None``."""

    fy: float
    perfil: str
    cmp_u: str
    Lx: float
    Ly: float
    direta_ry: float
    Lz: float
    mf_altura: float
    mf_e_x: float
    mf_e_y: float
    travamentos: list[TravamentoDaColuna]


class ReferenciaDoMaterial(BaseModel):
    fy_MPa: float
    observacao: str


class CompressaoDaColuna(BaseModel):
    Nc_Rd: float
    Ne: float
    chi: float
    Q: float
    modo: str


class FlexaoDaColuna(BaseModel):
    """Um eixo com momento: B₁, B₂, o momento amplificado e o M_Rd (da norma ou informado)."""

    eixo: str
    b1: Numero
    b2: Numero
    amplificado_kNm: Numero
    mrd_kNm: Numero
    da_norma: bool


class CotaNaFigura(BaseModel):
    """Onde uma cota editável está na imagem: ``x`` e ``y`` em fração dela."""

    chave: Literal["L", "x", "y"]
    texto: str
    x: float
    y: float


class FiguraDaColuna(BaseModel):
    """Um PNG do núcleo (``ImagemDiagrama``), como a página o mostra: título, legenda e a imagem."""

    titulo: str
    legenda: str
    png: str
    largura_px: int
    altura_px: int
    cotas: list[CotaNaFigura] = Field(default_factory=list)


class TabelaDaColuna(BaseModel):
    """Uma tabela do núcleo, com as colunas que a página mostra (os nomes do original)."""

    colunas: list[str]
    linhas: list[list[Numero | bool | int]]


class TravamentoExigido(BaseModel):
    eixo: str
    travamentos: int
    maior_trecho_mm: int
    forca_kN: float
    rigidez_kN_mm: float


class ContencaoDaColuna(BaseModel):
    """O que o botão "Verificar a barra de travamento" leva à Contenção lateral (as chaves ``cl_*``
    que o original deixa na sessão): o caso pilar, N_Sd e o maior trecho e o número de
    travamentos da linha que exige a maior rigidez."""

    caso: str
    N_Sd: float
    L_b: float
    n: int


class ResultadoDaColuna(BaseModel):
    secao: SecaoDaColuna
    referencia_do_material: ReferenciaDoMaterial | None
    comprimentos: ComprimentosDaColuna
    espacadores: EspacadoresDaColuna | None
    carga: CargaDaColuna
    mao_francesa: MaoFrancesaDaColuna | None
    anglo: AngloDaColuna | None
    padroes: PadroesDaColuna
    status: str
    aproveitamento_maximo: float | None
    governante: str
    N_Sd_kN: float
    lambda_x: float
    lambda_y: float
    compressao: CompressaoDaColuna | None
    espacadores_adotados: str | None
    flexao: list[FlexaoDaColuna]
    indice_interacao: Numero
    bloqueios: list[str]
    avisos: list[str]
    verificacoes: list[LinhaDeVerificacao]
    curvas: list[FiguraDaColuna]
    paredes: TabelaDaColuna | None
    opcoes_de_espacadores: TabelaDaColuna | None
    travamentos_exigidos: list[TravamentoExigido]
    contencao: ContencaoDaColuna | None = None


class DesenhosDaColuna(BaseModel):
    """A seção (girada) e a coluna em pé, que a página só desenha quando pedidos."""

    secao: FiguraDaColuna
    coluna: FiguraDaColuna


class NormaComparada(BaseModel):
    """Uma linha de “Comparar normas” (``column_buckling.comparar_normas``)."""

    norma: str
    rotulo: str
    status: str
    aproveitamento_max: float | None
    governante: str
    Nc_Rd_kN: float | None
    fator_Q: float | None
    chi: float | None
    MRd_x_kNm: float | None
    MRd_y_kNm: float | None
    indice_interacao: float | None
    erro: str


class ResumoDaColuna(BaseModel):
    secao: str
    norma: str
    status: str
    aproveitamento_maximo: float | None


class ColunaGravada(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDaColuna
    resumo: ResumoDaColuna
    registro_id: str | None = None


class ColunasDoProjeto(BaseModel):
    colunas: list[ColunaGravada]
    materiais: list[MaterialDaColuna]


class GravacaoDaColuna(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDaColuna
    versao: int = Field(default=0, ge=0)
