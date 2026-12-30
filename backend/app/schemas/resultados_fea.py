"""Contratos dos resultados do SolidWorks Simulation: arquivos lidos, estudo e resultado da análise.

Unidades internas: mm, MPa e deformação adimensional. A carga fica na unidade que o usuário informar,
porque só entra em razões (carga aplicada/verificação, reação/carga).
"""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.projetos import ResumoDeDocumento

FEA_STUDY = "fea_study"
FEA_FILE = "fea_file"
FEA_TEMPLATE = "fea_template"
NOMES = {FEA_STUDY: "Resultados do SolidWorks"}
NOMES_DE_ARQUIVO = {FEA_FILE: "Arquivo de resultados do SolidWorks"}
NOMES_DE_MODELO = {FEA_TEMPLATE: "Modelo de escopo de resultados do SolidWorks"}

Positivo = Annotated[float, Field(gt=0, allow_inf_nan=False)]
NaoNegativo = Annotated[float, Field(ge=0, allow_inf_nan=False)]
Finito = Annotated[float, Field(allow_inf_nan=False)]
Sha = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]

Grandeza = Literal[
    "tensao_vm", "tensao_p1", "tensao_p2", "tensao_p3", "tensao_int", "tensao_tri",
    "tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_tyz", "tensao_txz",
    "pressao_contato", "erro_energia",
    "deformacao_total", "deformacao_plastica", "deformacao_elastica",
    "deformacao_ex", "deformacao_ey", "deformacao_ez", "deformacao_gxy", "deformacao_gxz", "deformacao_gyz",
    "fos", "ux", "uy", "uz", "ures", "outra",
    # Do estudo de fadiga do SolidWorks. Não têm etapa.
    "fadiga_vida", "fadiga_dano", "fadiga_fator", "fadiga_biaxialidade",
    # Calculadas dos ciclos, e não lidas de arquivo.
    "deformacao_volta", "deformacao_somada", "regime",
]
TipoDeArquivo = Literal["campo", "stl", "superficie", "forcas", "estudo"]
Analise = Literal["linear", "nao_linear"]
Status = Literal["PASS", "FAIL", "NOT_APPLICABLE", "NOT_EVALUATED"]
Conclusao = Literal["APROVADO", "REPROVADO", "INCOMPLETO", "BLOQUEADO"]
Ponto = tuple[float, float, float]


class _Modelo(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)


# --------------------------------------------------------------------------- arquivos


class ColunaLida(_Modelo):
    grandeza: Grandeza
    rotulo: str = ""
    unidade: str = ""
    minimo: float
    maximo: float
    #: Como veio no arquivo: vazio quando a coluna não trazia unidade e ela foi assumida.
    unidade_original: str = ""
    #: Multiplica o valor do arquivo para chegar à unidade usada (MPa, mm ou deformação adimensional).
    fator: float = 1.0


class ArquivoFea(_Modelo):
    """O que o programa entendeu de um arquivo enviado. O conteúdo fica guardado pelo sha256."""

    sha256: Sha
    nome: str
    tamanho: int
    tipo: TipoDeArquivo
    modelo: str = ""
    estudo: str = ""
    configuracao: str = ""
    analise: Analise | None = None
    plotagem: str = ""
    data: str = ""
    etapa: int | None = None
    tempo_s: float | None = None
    local: Literal["no", "elemento"] | None = None
    colunas: list[ColunaLida] = []
    n: int = 0
    componentes: list[str] = []
    criterio_fos: str = ""
    fos_minimo_informado: float | None = None
    #: Unidade das coordenadas X, Y e Z como veio no arquivo; vazia quando foi assumido mm.
    unidade_das_coordenadas: str = ""
    #: Veio de um estudo de fadiga: entra na rodada do estudo estático ou não linear que ele usa.
    fadiga: bool = False
    #: Estudos que os eventos de fadiga usam, quando o arquivo diz.
    estudos_da_fadiga: list[str] = []
    avisos: list[str] = []


class ArquivoRecusado(_Modelo):
    nome: str
    motivo: str


# --------------------------------------------------------------------------- estudo (entrada)


class ArquivoDoEstudo(_Modelo):
    """Arquivo usado pelo estudo, com o que o usuário corrigiu na tela."""

    sha256: Sha
    nome: str = Field(default="", max_length=260)
    grandeza: Grandeza | None = None
    etapa: int | None = None
    tempo_s: float | None = None


class Etapa(_Modelo):
    """Etapa exportada e a carga que ela representa."""

    etapa: int | None = None
    tempo_s: float | None = None
    carga: Finito | None = None
    fase: Literal["carga", "alivio"] = "carga"
    reacao: Finito | None = None


class Material(_Modelo):
    nome: str = Field(default="", max_length=160)
    E_MPa: Positivo = 205000
    nu: Annotated[float, Field(ge=0, lt=0.5)] = 0.29
    fy_MPa: Positivo | None = None
    fu_MPa: Positivo | None = None
    Et_MPa: NaoNegativo | None = None
    origem: str = Field(default="", max_length=300)


class PecaDaRodada(_Modelo):
    """Peça da montagem, com o material dela. A que não é verificada continua no 3D e nos gráficos."""

    nome: str = Field(min_length=1, max_length=200)
    material: Material = Material()
    #: Modelo de material linear no estudo não linear: a tensão passa do fy sem a peça escoar.
    elastica: bool = False
    verificar: bool = True
    #: Por que a peça fica fora da verificação e qual o papel dela no caminho da carga. Sem isso, o parecer fica INCOMPLETO.
    justificativa: str = Field(default="", max_length=600)


class VinculoDeclarado(_Modelo):
    """O que o engenheiro diz de um vínculo com deslocamento imposto: montagem e operação valem com justificativa; erro bloqueia."""

    nome: str = Field(min_length=1, max_length=200)
    intencao: Literal["montagem", "operacao", "erro"] = "erro"
    justificativa: str = Field(default="", max_length=600)


class Rodada(_Modelo):
    """Uma rodada do Simulation: um modelo e um estudo, em uma ou mais etapas."""

    chave: str = Field(min_length=1, max_length=40)
    #: Quem calculou: muda o que o parecer e o memorial dizem da origem dos números.
    programa: Literal["solidworks", "gbcad"] = "solidworks"
    nome: str = Field(default="", max_length=200)
    modelo: str = Field(default="", max_length=260)
    estudo: str = Field(default="", max_length=260)
    analise: Analise = "nao_linear"
    arquivos: list[ArquivoDoEstudo] = Field(default_factory=list, max_length=400)
    etapas: list[Etapa] = Field(default_factory=list, max_length=200)
    stl: Sha | None = None
    stl_nome: str = Field(default="", max_length=260)
    stl_unidade: Literal["mm", "cm", "m", "in"] = "mm"
    descricao_da_carga: str = Field(default="", max_length=600)
    unidade_da_carga: str = Field(default="kN·m", max_length=20)
    carga_nominal: Positivo | None = None
    carga_de_verificacao: Positivo | None = None
    vinculos: str = Field(default="", max_length=1200)
    contato: str = Field(default="", max_length=1200)
    malha: str = Field(default="", max_length=1200)
    tamanho_do_elemento_mm: Positivo | None = None
    pecas: list[PecaDaRodada] = Field(default_factory=list, max_length=60)
    vinculos_declarados: list[VinculoDeclarado] = Field(default_factory=list, max_length=40)


ModoDeFalha = Literal["elastico", "plastico", "local", "fadiga", "deslocamento"]
Natureza = Literal["normativo", "projeto", "analogia", "exploratorio", "controle"]


class FadigaLigada(_Modelo):
    """Resultado de uma Análise de fadiga gravada, feita com o ponto crítico deste estudo."""

    documento_id: str = Field(min_length=1, max_length=40)
    versao: int = Field(ge=1)
    nome: str = Field(default="", max_length=180)
    rodada: str = Field(default="", max_length=80)
    peca: str = Field(default="", max_length=200)
    #: Atende, Não atende ou Inconclusivo, como a Análise de fadiga deu.
    status: str = Field(max_length=40)
    sigma_a_MPa: float
    sigma_m_MPa: float
    fator: float | None = None
    vida: str = Field(default="", max_length=200)


class EscopoDoEstudo(_Modelo):
    """O que o engenheiro define antes do parecer: a peça, o uso, as cargas e os modos de falha que precisam ser verificados.
    Sem peça, uso e ao menos um modo de falha, o parecer fica INCOMPLETO."""

    peca: str = Field(default="", max_length=200)
    uso: str = Field(default="", max_length=600)
    combinacoes: str = Field(default="", max_length=600)
    modos: list[ModoDeFalha] = Field(default_factory=list, max_length=5)
    responsavel: str = Field(default="", max_length=120)
    #: O limite de deformação plástica é analogia: só decide com a justificativa técnica de quem o adota.
    justificativa_plastica: str = Field(default="", max_length=600)
    #: A vida estimada pelos ciclos não encerra a fadiga: o resultado da verificação de fadiga é registrado aqui.
    fadiga: Literal["pendente", "atende", "nao_atende"] = "pendente"
    evidencia_da_fadiga: str = Field(default="", max_length=600)
    #: Com ela, o parecer usa o resultado da Análise de fadiga e confere se o ponto crítico ainda é o mesmo.
    fadiga_ligada: FadigaLigada | None = None
    #: Por que a vida do estudo de fadiga do SolidWorks vale apesar das ressalvas (escoamento, tensão média, Kf).
    justificativa_da_fadiga: str = Field(default="", max_length=600)
    #: Exige três malhas e o GCI dentro da tolerância entre malhas.
    convergencia: bool = False


class RegiaoDeMalha(_Modelo):
    """Esfera em volta de um ponto onde a convergência de malha é medida. Sem ponto: o pico da rodada principal."""

    nome: str = Field(default="", max_length=80)
    ponto: Ponto | None = None
    raio_mm: Positivo = 5


class Criterios(_Modelo):
    fs_requerido: Positivo = 1.5
    limite_plastico_pct: Positivo = 5
    limite_deslocamento_mm: Positivo | None = None
    tolerancia_material_pct: Positivo = 2
    tolerancia_equilibrio_pct: Positivo = 5
    tolerancia_entre_malhas_pct: Positivo = 5
    raio_do_pico_mm: Positivo = 5
    #: Ciclos de carga e alívio que a peça precisa aguentar. Sem ele, a vida estimada é só informativa.
    ciclos_exigidos: Positivo | None = None
    #: Parte da vida que os ciclos exigidos podem consumir no estudo de fadiga do SolidWorks. 50 % pede o dobro da vida.
    limite_de_dano_pct: Positivo = 100
    #: Menor fator de carga (fator de segurança à fadiga) aceito. Vazio: só a vida e o dano decidem.
    fator_de_fadiga_requerido: Positivo | None = None


class ParDeNos(_Modelo):
    """Dois nós frente a frente na boca. A abertura é quanto a distância entre eles muda com a carga. Zero: ainda não escolhido."""

    nome: str = Field(default="", max_length=80)
    e: Annotated[int, Field(ge=0)] = 0
    d: Annotated[int, Field(ge=0)] = 0


class CriteriosDoProjeto(_Modelo):
    """C1 a C7: os critérios propostos no memorial da ferramenta (Rev. C). Os valores padrão são os de lá;
    a aprovação dos limites é do responsável técnico."""

    usar: bool = False
    #: A peça e a revisão a que estes limites pertencem. Em outra peça, eles só informam.
    peca: str = Field(default="Chave de contra-aperto", max_length=200)
    revisao: str = Field(default="Rev. C", max_length=40)
    #: Pares de nós da boca (ponta e raiz, em cada lado). Cada critério usa o pior par.
    pares: list[ParDeNos] = Field(default_factory=list, max_length=8)
    #: C1: |Δa(alívio 2) − Δa(alívio 1)| ≤ este valor, entre alívios da carga nominal.
    acomodacao_mm: Positivo = 0.05
    #: C2: Δa no último alívio da carga nominal ≤ este valor.
    abertura_residual_mm: Positivo = 3.0
    #: C3: carga que a curva carga × abertura precisa passar sem cruzar a reta TES. Vazio: a de verificação.
    sobrecarga: Positivo | None = None
    #: C4: pino maciço dos conectores de pino.
    pino_diametro_mm: Positivo | None = None
    pino_fy_MPa: Positivo | None = None
    gama_q: Positivo = 1.5
    gama_a1: Positivo = 1.1
    #: C5: (entre cantos − boca inicial) / abertura sob a nominal ≥ mínimo.
    entre_cantos_mm: Positivo | None = None
    boca_inicial_mm: Positivo | None = None
    engajamento_minimo: Positivo = 5
    #: C6: ensaio do protótipo, registrado à mão. Fica fora da conclusão da simulação.
    prototipo: Literal["pendente", "atende", "nao_atende"] = "pendente"
    evidencia_do_prototipo: str = Field(default="", max_length=600)
    #: C7: |carga − reação| / carga nos picos ≤ este valor.
    equilibrio_pct: Positivo = 5


class LinhaNaEspessura(_Modelo):
    """Linha de classificação: de um nó a outro, atravessando a espessura. Zero: ainda não escolhido."""

    nome: str = Field(default="", max_length=80)
    inicio: Annotated[int, Field(ge=0)] = 0
    fim: Annotated[int, Field(ge=0)] = 0
    #: Etapa em que a tensão é linearizada. Vazio: a etapa avaliada.
    etapa: Annotated[int, Field(ge=0)] | None = None


class Identificacao(_Modelo):
    equipamento: str = Field(default="", max_length=200)
    componente: str = Field(default="", max_length=200)
    desenho: str = Field(default="", max_length=120)
    revisao: str = Field(default="", max_length=20)
    elaborado_por: str = Field(default="", max_length=120)
    verificado_por: str = Field(default="", max_length=120)
    observacoes: str = Field(default="", max_length=4000)


class ModeloDeEscopo(_Modelo):
    """O escopo, os critérios e os limites de uma peça, com a revisão a que pertencem: aplicados a um estudo novo com um clique.
    Os pares de nós ficam de fora, porque a numeração dos nós muda com a malha."""

    nome: str = Field(min_length=1, max_length=120, pattern=r"\S")
    revisao: str = Field(default="", max_length=40)
    descricao: str = Field(default="", max_length=600)
    escopo: EscopoDoEstudo = EscopoDoEstudo()
    criterios: Criterios = Criterios()
    projeto: CriteriosDoProjeto = CriteriosDoProjeto()


class ModeloAplicado(ModeloDeEscopo):
    """O modelo como estava ao ser aplicado: o estudo fica legível sem ele e mostra o que mudou depois."""

    id: str = Field(default="", max_length=80)


class EstudoFea(_Modelo):
    nome: str = Field(default="", max_length=180)
    identificacao: Identificacao = Identificacao()
    material: Material = Material()
    criterios: Criterios = Criterios()
    projeto: CriteriosDoProjeto = CriteriosDoProjeto()
    escopo: EscopoDoEstudo = EscopoDoEstudo()
    linhas: list[LinhaNaEspessura] = Field(default_factory=list, max_length=6)
    regioes_de_malha: list[RegiaoDeMalha] = Field(default_factory=list, max_length=6)
    rodadas: list[Rodada] = Field(default_factory=list, max_length=12)
    principal: str = Field(default="", max_length=40)
    nomes_das_faces: dict[str, Annotated[str, Field(max_length=80)]] = Field(default_factory=dict, max_length=400)
    modelo: ModeloAplicado | None = None


# --------------------------------------------------------------------------- forças (arquivo de dados do estudo)


class CargaDoEstudo(_Modelo):
    """Carga lida do estudo: valor cheio, em N, N·m ou Pa, e a curva de tempo que o multiplica."""

    nome: str
    tipo: Literal["torque", "forca", "forca normal", "pressao", "gravidade"]
    valor: float = 0
    direcao: Ponto | None = None
    ponto: Ponto | None = None
    pecas: str = ""
    curva: list[tuple[float, float]] = []


class VinculoDoEstudo(_Modelo):
    nome: str
    tipo: str
    #: Deslocamento imposto nas três direções, em mm; ``None`` = livre ou sem essa informação.
    imposto_mm: list[float | None] = []
    direcoes: list[str] = []
    pecas: str = ""
    curva: list[tuple[float, float]] = []


class InteracaoDoEstudo(_Modelo):
    nome: str
    do_modelo_todo: bool = False
    tipo: str
    atrito: float | None = None


class QualidadeDaMalha(_Modelo):
    """Razão de aspecto e jacobiano dos elementos."""

    ate_3_pct: float
    acima_de_10_pct: float
    pior_razao: float
    pior_elemento: int | None = None
    pior_ponto: Ponto | None = None
    pior_jacobiano: float | None = None


class OpcoesDoEstudoFea(_Modelo):
    grandes_deslocamentos: bool | None = None
    grandes_deformacoes: bool | None = None
    tempo_inicial_s: float | None = None
    tempo_final_s: float | None = None
    etapas: int | None = None


class ReacaoDoEstudo(_Modelo):
    """Reação do modelo inteiro numa etapa, em N e N·m."""

    etapa: int | None
    tempo_s: float | None = None
    forca_N: Ponto
    forca_total_N: float
    momento_Nm: Ponto = (0, 0, 0)
    momento_total_Nm: float = 0
    #: Reação na direção da carga: a força, em N, ou o momento em torno do eixo do torque, em N·m.
    na_carga: float | None = None


class ApoioDoEstudo(_Modelo):
    """Nós com reação que se tocam: a parte da reação que passa por ali."""

    etapa: int | None
    n: int
    centro: Ponto
    forca_N: Ponto
    forca_total_N: float
    parte_pct: float


class ConectorDoEstudo(_Modelo):
    """Esforços resultantes num pino, parafuso ou outro conector."""

    etapa: int | None
    nome: str
    cortante_N: float
    axial_N: float
    fletor_Nm: float
    torque_Nm: float


class ContatoDoEstudo(_Modelo):
    """Força normal de contato numa face e a resultante do atrito."""

    etapa: int | None
    nome: str
    forca_N: Ponto
    normal_N: float
    atrito_N: float | None = None
    parte_pct: float = 0


class DadosDoSolver(_Modelo):
    """O que veio no arquivo de dados do estudo, pela macro ou preenchido à mão."""

    reacoes: list[ReacaoDoEstudo] = []
    apoios: list[ApoioDoEstudo] = []
    conectores: list[ConectorDoEstudo] = []
    contatos: list[ContatoDoEstudo] = []
    cargas: list[CargaDoEstudo] = []
    vinculos: list[VinculoDoEstudo] = []
    interacoes: list[InteracaoDoEstudo] = []
    qualidade: QualidadeDaMalha | None = None
    opcoes: OpcoesDoEstudoFea | None = None


# --------------------------------------------------------------------------- estudo de fadiga do SolidWorks

TipoDeEvento = Literal["alternado", "repetido", "razao", "picos", "variavel"]


class EstudoDoEvento(_Modelo):
    """Estudo estático ou não linear que o evento de fadiga repete."""

    estudo: str
    escala: float | None = None
    etapa: int | None = None


class EventoDeFadiga(_Modelo):
    nome: str
    tipo: TipoDeEvento | None = None
    #: Razão entre a menor e a maior carga do ciclo.
    R: float | None = None
    #: Razão digitada no evento que o tipo de carga dele não usa.
    R_sem_uso: float | None = None
    ciclos: float | None = None
    #: Só na amplitude variável: quantas vezes o histórico se repete.
    repeticoes: float | None = None
    estudos: list[EstudoDoEvento] = []


class OpcoesDaFadiga(_Modelo):
    """Como o Simulation calculou a fadiga."""

    tensao: Literal["intensidade", "von_mises", "principal"] | None = None
    media: Literal["nenhuma", "goodman", "gerber", "soderberg"] | None = None
    #: Fator de redução da resistência à fadiga: o Simulation divide a tensão alternada por ele.
    kf: float | None = None
    interacao: Literal["aleatoria", "nenhuma"] | None = None
    #: Vida atribuída aos pontos abaixo do fim da curva, quando a opção está ligada.
    vida_infinita: float | None = None


class CurvaSN(_Modelo):
    material: str
    origem: Literal["usuario", "asme_inox", "asme_carbono", "equacao"] | None = None
    R: float | None = None
    ciclos: list[float] = []
    tensao_MPa: list[float] = []


class ExtremoDaFadiga(_Modelo):
    """O pior ponto de uma grandeza da fadiga. Sem posição quando o nó não está em nenhum arquivo enviado."""

    valor: float
    no: int
    ponto: Ponto | None = None
    componente: str = ""


class RessalvaDaFadiga(_Modelo):
    """O que impede de aceitar uma vida que atende, até ser resolvido ou justificado."""

    codigo: Literal["escoa", "media", "kf", "metodo", "conferencia", "estudo"]
    texto: str


class CicloDaFadiga(_Modelo):
    """Tensão alternada e média do evento no ponto de menor vida, antes da correção da média e do Kf."""

    evento: str
    sigma_a_MPa: float
    sigma_m_MPa: float


class ConferenciaDaFadiga(_Modelo):
    """A tensão do ponto crítico no estudo associado, levada à curva S-N, contra a vida que o Simulation deu."""

    evento: str
    sigma_a_MPa: float
    sigma_m_MPa: float
    #: Depois da correção da tensão média e do Kf: é com ela que se entra na curva.
    sigma_eq_MPa: float
    #: Tensão que a curva pede para a vida lida.
    sigma_da_curva_MPa: float
    vida_pela_curva: float
    confere: bool


class FadigaDoSolid(_Modelo):
    """Um estudo de fadiga do SolidWorks: o que ele calculou, como, e se cobre a vida exigida."""

    estudo: str
    arquivos: list[str] = []
    eventos: list[EventoDeFadiga] = []
    opcoes: OpcoesDaFadiga | None = None
    curvas: list[CurvaSN] = []
    #: ciclos, ou blocos quando a amplitude é variável.
    unidade_da_vida: Literal["ciclos", "blocos"] = "ciclos"
    vida: ExtremoDaFadiga | None = None
    #: A curva acaba aí: a vida real é maior ou igual a este valor.
    vida_no_teto: bool = False
    #: Em %, nos ciclos definidos no estudo.
    dano: ExtremoDaFadiga | None = None
    #: De onde veio a unidade do dano: do arquivo, da conta ciclos/vida ou da ajuda do SolidWorks.
    unidade_do_dano: Literal["", "arquivo", "vida", "ajuda"] = ""
    fator: ExtremoDaFadiga | None = None
    vida_exigida: float | None = None
    origem_da_exigida: Literal["", "criterio", "evento"] = ""
    #: Parte da vida que a exigência consome, em %. É ela que decide.
    dano_exigido_pct: float | None = None
    status: Status = "NOT_EVALUATED"
    texto: str = ""
    substituicao: str = ""
    proxima_acao: str = ""
    ressalvas: list[RessalvaDaFadiga] = []
    #: Existe mesmo sem os pontos da curva S-N (as ASME não saem do SolidWorks).
    ciclo: CicloDaFadiga | None = None
    conferencia: ConferenciaDaFadiga | None = None
    sem_conferencia: str = ""
    avisos: list[str] = []


# --------------------------------------------------------------------------- resultado


class PontoParaFadiga(_Modelo):
    """O ponto que governa a fadiga numa peça. σa e σm em von Mises; no método evento, na tensão que o estudo de fadiga usa."""

    peca: str
    no: int
    ponto: Ponto
    #: ciclo: pico e alívio exportados; pulsante: só o pico, e a carga vai de zero a ele (R = 0).
    #: evento: o ponto e o ciclo do estudo de fadiga do SolidWorks, para as duas contas serem do mesmo caso.
    metodo: Literal["ciclo", "pulsante", "evento"]
    evento: str = ""
    pico: int | None
    alivio: int | None = None
    sigma_a_MPa: float
    sigma_m_MPa: float
    sigma_max_MPa: float
    material: str = ""
    Sut_MPa: float | None = None
    Sy_MPa: float | None = None
    #: O ponto passa do fy: a tensão-vida não vale e a fadiga é de baixo ciclo.
    escoa: bool = False


class ConectorParaJunta(_Modelo):
    """Um parafuso do estudo e os esforços dele nas etapas que vão para as Juntas aparafusadas."""

    nome: str
    diametro_mm: float | None = None
    casos: list[ConectorDoEstudo]


class AberturaEntreFaces(_Modelo):
    """Variação da distância entre duas faces planas paralelas, etapa a etapa."""

    nome: str
    distancia_mm: float
    etapas: list[int | None]
    variacao_mm: list[float]


class AberturaDoPar(_Modelo):
    """Abertura entre os dois nós do par em cada etapa: Δa = ‖(r_D + u_D) − (r_E + u_E)‖ − ‖r_D − r_E‖."""

    nome: str
    e: int
    d: int
    distancia_mm: float
    etapas: list[int | None]
    abertura_mm: list[float]


class CurvaTes(_Modelo):
    """Carga × abertura na primeira subida e a reta com metade da rigidez inicial (método TES)."""

    par: str
    carga: list[float]
    abertura_mm: list[float]
    #: Rigidez inicial, em unidade de carga por mm, e a abertura onde a reta dela corta a carga zero.
    rigidez: float
    origem_mm: float
    #: Carga onde a curva cruza a reta T = ½·k₀·(Δa − Δa₀). Vazio: não cruza até o fim da subida.
    carga_tes: float | None = None
    abertura_tes_mm: float | None = None


class PinoNaEtapa(_Modelo):
    """Esforços de cálculo de um conector de pino num pico e as taxas da triagem do C4."""

    nome: str
    etapa: int
    carga: float | None = None
    fator: float
    cortante_kN: float
    axial_kN: float
    fletor_kNm: float
    flexao: float
    cisalhamento: float
    combinada: float


class Linearizacao(_Modelo):
    """Tensão ao longo da linha e as parcelas de membrana, flexão e pico, em von Mises (MPa)."""

    nome: str
    inicio: int
    fim: int
    etapa: int | None
    espessura_mm: float
    #: Parte da linha com nó a menos de um elemento de distância.
    cobertura_pct: float
    nos: int
    avaliada: bool
    motivo: str = ""
    s_mm: list[float] = []
    total_MPa: list[float] = []
    linear_MPa: list[float] = []
    membrana_MPa: float | None = None
    flexao_MPa: float | None = None
    membrana_flexao_MPa: float | None = None
    pico_MPa: float | None = None
    total_max_MPa: float | None = None


class EstadoNoPonto(_Modelo):
    """Estado de tensão no ponto crítico: tensor, principais e círculos."""

    no: int
    ponto: Ponto
    sx: float | None = None
    sy: float | None = None
    sz: float | None = None
    txy: float | None = None
    tyz: float | None = None
    txz: float | None = None
    p1: float
    p2: float
    p3: float
    von_mises: float
    von_mises_do_arquivo: float
    cisalhamento_maximo: float
    triaxialidade: float | None = None
    estado: Literal["tracao", "compressao", "misto"]


class Estatistica(_Modelo):
    n: int
    media: float
    mediana: float
    p95: float
    p99: float
    minimo: float
    maximo: float


class PontoMedido(_Modelo):
    id: int
    valor: float
    ponto: Ponto
    componente: str = ""
    face: str = ""
    origem: str = ""


class Faixa(_Modelo):
    """Fração acumulada e contagem por faixa de valor."""

    de: float
    ate: float
    n: int
    acumulado_pct: float


class Curva(_Modelo):
    rotulo: str
    x: list[float]
    y: list[float]


class FaceLida(_Modelo):
    id: str
    nome: str
    tipo: Literal["plana", "curva"]
    normal: Ponto | None = None
    posicao_mm: float | None = None
    centro: Ponto
    caixa_mm: Ponto
    area_mm2: float | None = None
    estatistica: Estatistica
    acima_fy_pct: float | None = None
    acima_fy_n: int = 0
    pico: PontoMedido
    sem_carga: bool = False


class Zona(_Modelo):
    """Região ligada com valor acima do limite."""

    n: int
    centro: Ponto
    caixa_mm: Ponto
    maximo: float
    pico: PontoMedido


class Simetria(_Modelo):
    eixo: Literal["X", "Y", "Z"]
    plano_mm: float
    pares: int
    diferenca_mediana_pct: float
    diferenca_p90_pct: float


class Medida(_Modelo):
    """Distância entre duas faces planas paralelas ou envoltória num eixo."""

    nome: str
    tipo: Literal["planos", "envoltoria"]
    eixo: str
    de_mm: float
    ate_mm: float
    valor_mm: float


class RaioDoPico(_Modelo):
    raio_mm: float
    n: int
    media: float
    minimo: float


class LeiDoMaterial(_Modelo):
    """Tensão contra deformação nos pontos comuns e as curvas de comparação."""

    fonte: str
    razao_teorica_MPa: float
    razao_elastica_MPa: float | None = None
    razao_acima_fy_MPa: float | None = None
    n_acima_fy: int = 0
    E_aparente_MPa: float | None = None
    comportamento: Literal["elastico", "elastoplastico", "abaixo_do_escoamento", "indefinido"]
    deformacao: list[float] = []
    tensao: list[float] = []
    curva_elastica: Curva | None = None
    curva_bilinear: Curva | None = None


class CampoLido(_Modelo):
    """Um campo (grandeza numa etapa), resumido."""

    grandeza: Grandeza
    rotulo: str
    unidade: str
    etapa: int | None = None
    tempo_s: float | None = None
    local: Literal["no", "elemento"]
    arquivo: str
    sha256: Sha
    estatistica: Estatistica
    maximo: PontoMedido
    minimo: PontoMedido
    histograma: list[Faixa] = []
    piores: list[PontoMedido] = []


#: Os grupos do painel de dados onde uma ação se resolve. "arquivos": exportar no SolidWorks e enviar de novo.
Destino = Literal["escopo", "identificacao", "material", "criterios", "projeto", "rodada", "linhas", "regioes", "arquivos"]


class VerificacaoFea(_Modelo):
    codigo: str
    titulo: str
    status: Status
    obrigatoria: bool = True
    demanda: float | None = None
    capacidade: float | None = None
    unidade: str = ""
    utilizacao: float | None = None
    equacao: str = ""
    substituicao: str = ""
    referencia: str = ""
    texto: str = ""
    #: O contrato entre o cálculo, a tela e o Word: de que regra, em que revisão, onde, e o que fazer.
    regra: str = ""
    natureza: Natureza = "controle"
    revisao: str = ""
    peca: str = ""
    etapa: int | None = None
    evidencia: str = ""
    proxima_acao: str = ""
    #: Onde, na tela, a próxima ação se resolve.
    destino: Destino | None = None
    campo: str = ""


class PendenciaFea(_Modelo):
    codigo: str
    texto: str
    como: str = ""
    destino: Destino | None = None
    campo: str = ""


class PassoDoRoteiro(_Modelo):
    """Um passo para fechar o estudo: o que falta, como fazer e onde. Bloqueios primeiro, depois o que o escopo exige."""

    codigo: str
    origem: Literal["verificacao", "pendencia"]
    prioridade: Literal["bloqueia", "obrigatoria", "complementa"]
    titulo: str
    acao: str = ""
    destino: Destino = "arquivos"
    campo: str = ""
    #: O mesmo destino em palavras, para o Word.
    onde: str = ""


class PontoDaEvolucao(_Modelo):
    etapa: int | None
    tempo_s: float | None
    carga: float | None
    reacao: float | None = None
    fase: str
    valores: dict[str, float]


class PecaLida(_Modelo):
    """Resultado de uma peça: o pior valor de cada etapa e o que se tira da subida e dos ciclos."""

    nome: str
    material: str
    fy_MPa: float | None
    elastica: bool
    verificada: bool
    n: int
    etapas: list[int | None]
    tensao_MPa: list[float | None]
    deformacao_pct: list[float | None]
    deslocamento_mm: list[float | None]
    #: Deformação plástica de cada etapa: lida do CSV da Plástica ou os limites calculados.
    plastica_min_pct: list[float | None]
    plastica_max_pct: list[float | None]
    plastica_lida: bool = False
    carga_do_escoamento: float | None = None
    #: A peça já escoou na primeira etapa exportada: a carga do escoamento é menor que o valor.
    escoou_antes: bool = False


class CicloDoEstudo(_Modelo):
    """Um pico e o alívio depois dele, com as medidas da peça que mais deforma."""

    pico: int
    alivio: int | None
    carga_do_pico: float
    carga_do_alivio: float | None
    tensao_residual_MPa: float | None = None
    deformacao_no_pico_pct: float | None = None
    deformacao_residual_pct: float | None = None
    deslocamento_no_pico_mm: float | None = None
    deslocamento_residual_mm: float | None = None
    faixa_de_tensao_MPa: float | None = None
    faixa_de_deformacao_pct: float | None = None
    vida_em_ciclos: float | None = None
    #: O ponto mais deformado no pico: quanto ele tinha, quanto voltou no alívio e quanto ficou.
    ponto: int | None = None
    ponto_no_pico_pct: float | None = None
    ponto_voltou_pct: float | None = None
    ponto_ficou_pct: float | None = None


class RegimeDaPeca(_Modelo):
    """Parte dos elementos da peça em cada regime, em %, e o maior acréscimo de deformação ao repetir a carga."""

    nome: str
    n: int
    elastico_pct: float
    acomodou_pct: float
    alterna_pct: float
    acumula_pct: float
    somada_max_pct: float


class RegimeDosCiclos(_Modelo):
    """Dois picos seguidos de mesma carga, comparados ponto a ponto."""

    picos: tuple[int, int]
    alivios: tuple[int, int]
    carga: float
    pecas: list[RegimeDaPeca] = []


class LinhaDoInventario(_Modelo):
    """Um arquivo da rodada: o que ele traz, de onde vem cada unidade e quanto da peça ele cobre."""

    arquivo: str
    sha256: Sha
    tipo: TipoDeArquivo
    grandezas: list[Grandeza] = []
    etapa: int | None = None
    local: Literal["no", "elemento"] | None = None
    n: int = 0
    #: "N/m^2 → MPa (× 1e-06)" por coluna, na ordem das grandezas; "assumida" quando o arquivo não dizia.
    unidades: list[str] = []
    coordenadas: str = ""
    pecas: list[str] = []
    #: O usuário trocou a grandeza ou a etapa lidas do arquivo.
    corrigido: bool = False
    avisos: list[str] = []


class CoberturaDaRodada(_Modelo):
    """O que a rodada tem: pontos por grandeza e etapa, peças sem dado e quanto da superfície o CSV de tensão cobre."""

    grandezas: list[Grandeza] = []
    etapas: list[int | None] = []
    #: Pontos de cada grandeza (linha) em cada etapa (coluna); 0 é falta.
    pontos: list[list[int]] = []
    pecas_sem_tensao: list[str] = []
    superficie_coberta_pct: float | None = None
    avisos: list[str] = []


class ResultadoDaRodada(_Modelo):
    chave: str
    nome: str
    analise: Analise
    etapa_avaliada: int | None = None
    campos: list[CampoLido] = []
    faces: list[FaceLida] = []
    zonas: list[Zona] = []
    zonas_limite: float | None = None
    zonas_grandeza: Grandeza | None = None
    zonas_total: int = 0
    zonas_n: int = 0
    simetria: list[Simetria] = []
    medidas: list[Medida] = []
    decaimento: list[RaioDoPico] = []
    lei: LeiDoMaterial | None = None
    fy_deduzido_MPa: float | None = None
    fy_deduzido_n: int = 0
    nos_saturados: int = 0
    nos_so_no_fos: int = 0
    tensao_maxima_MPa: float | None = None
    tensao_maxima_origem: Literal["campo", "fos"] | None = None
    pico: PontoMedido | None = None
    verificacoes: list[VerificacaoFea] = []
    evolucao: list[PontoDaEvolucao] = []
    solver: DadosDoSolver = DadosDoSolver()
    pecas: list[PecaLida] = []
    peca_dos_ciclos: str = ""
    regime: RegimeDosCiclos | None = None
    ciclos: list[CicloDoEstudo] = []
    aberturas: list[AberturaEntreFaces] = []
    #: Critérios do projeto (C1 a C7): a abertura de cada par de nós, a curva do C3 e os pinos do C4.
    aberturas_da_boca: list[AberturaDoPar] = []
    tes: CurvaTes | None = None
    pinos: list[PinoNaEtapa] = []
    linearizacoes: list[Linearizacao] = []
    mohr: EstadoNoPonto | None = None
    para_fadiga: list[PontoParaFadiga] = []
    para_juntas: list[ConectorParaJunta] = []
    #: Os estudos de fadiga do SolidWorks ligados a esta rodada, do pior para o melhor.
    fadigas: list[FadigaDoSolid] = []
    conclusao: Conclusao = "INCOMPLETO"
    #: A verificação obrigatória que governa um REPROVADO (a de maior uso entre as que falham).
    governa: str = ""
    resumo: str = ""
    bloqueios: list[str] = []
    avisos: list[str] = []
    pendencias: list[PendenciaFea] = []
    roteiro: list[PassoDoRoteiro] = []
    inventario: list[LinhaDoInventario] = []
    cobertura: CoberturaDaRodada | None = None


class MalhaComparada(_Modelo):
    chave: str
    nome: str
    h_mm: float
    n: int = 0


class ResultadoDaConvergencia(_Modelo):
    """O máximo ou a média de uma região em cada malha, da mais fina para a mais grossa, e o que Richardson diz deles."""

    regiao: str = ""
    grandeza: Literal["maximo", "media"] = "maximo"
    ponto: Ponto | None = None
    raio_mm: float = 0
    h_mm: list[float] = []
    valores: list[float] = []
    nos: list[int] = []
    razoes: list[float] = []
    comportamento: Literal["monotona", "oscilante", "diverge", "insuficiente"] = "insuficiente"
    ordem_p: float | None = None
    extrapolado: float | None = None
    gci_fino_pct: float | None = None
    #: GCI₃₂ / (r₂₁ᵖ · GCI₂₁): perto de 1, as malhas estão na faixa assintótica.
    assintotico: float | None = None
    atende: bool = False
    texto: str = ""
    avisos: list[str] = []


class ConvergenciaDaMalha(_Modelo):
    malhas: list[MalhaComparada] = []
    resultados: list[ResultadoDaConvergencia] = []
    avisos: list[str] = []


class ItemDeReferencia(_Modelo):
    """Um número de um caso de referência: o que a fórmula dá e o que o programa leu e calculou."""

    o_que: str
    conta: str = ""
    esperado: str
    obtido: str
    desvio_pct: float | None = None
    tolerancia: str = ""
    atende: bool


class CasoDeReferencia(_Modelo):
    pasta: str
    nome: str
    origem: Literal["sintetico", "solidworks"] = "sintetico"
    descricao: str = ""
    referencia: str = ""
    itens: list[ItemDeReferencia] = []
    atende: bool = False
    erro: str = ""


class VerificacaoDoPrograma(_Modelo):
    """Casos com resposta conhecida, rodados pela versão que está no ar."""

    revisao_das_regras: str
    versao: str = ""
    casos: list[CasoDeReferencia] = []
    atende: bool = False


class LinhaDeComparacao(_Modelo):
    chave: str
    nome: str
    etapa: int | None
    carga: float | None
    unidade_da_carga: str
    n: int
    media: float | None
    p95: float | None
    tensao_maxima_MPa: float | None
    deformacao_maxima: float | None
    fos_minimo: float | None
    tamanho_do_elemento_mm: float | None = None
    diferenca_pct: float | None = None
    comparavel: bool = False
    motivo: str = ""


class ResultadoFea(_Modelo):
    conclusao: Conclusao
    resumo: str
    principal: str
    rodadas: list[ResultadoDaRodada]
    comparacao: list[LinhaDeComparacao] = []
    interpretacao: list[str] = []
    hipoteses: list[str] = []
    referencias: list[str] = []
    motor: dict[str, str] = {}
    hash_entrada: str = ""
    revisao_das_regras: str = ""
    convergencia: ConvergenciaDaMalha | None = None
    #: O que o estudo mudou em relação ao modelo de escopo aplicado: item, no modelo, no estudo.
    mudancas_do_modelo: list[tuple[str, str, str]] = []
    #: O maior aproveitamento entre as verificações obrigatórias da rodada principal, em fração.
    utilizacao: float | None = None


# --------------------------------------------------------------------------- API


class ArquivosEnviados(_Modelo):
    """Resposta do envio: o estudo já com os arquivos no lugar, o que foi lido e o que foi recusado."""

    estudo: EstudoFea
    arquivos: list[ArquivoFea]
    recusados: list[ArquivoRecusado] = []
    avisos: list[str] = []


class PedidoFea(_Modelo):
    estudo: EstudoFea


class PreviaFea(_Modelo):
    resultado: ResultadoFea
    arquivos: list[ArquivoFea]


class GuardarFea(PedidoFea):
    versao: Annotated[int, Field(ge=0)]
    nome: str = Field(min_length=1, max_length=180, pattern=r"\S")


class PedidoDeAceite(_Modelo):
    versao: Annotated[int, Field(ge=1)]
    nome: str = Field(min_length=1, max_length=120, pattern=r"\S")
    funcao: str = Field(default="", max_length=120)
    registro: str = Field(default="", max_length=60)
    observacao: str = Field(default="", max_length=600)


class Aceite(_Modelo):
    """Quem aceitou o estudo, quando e o que aceitou. Depois do aceite, o estudo fica travado e o memorial emitido é guardado."""

    nome: str
    funcao: str = ""
    registro: str = ""
    observacao: str = ""
    conta: str
    em: datetime
    conclusao: Conclusao
    resumo: str = ""
    revisao_das_regras: str
    versao_do_motor: str
    hash_entrada: str
    #: O Word emitido no aceite, guardado no projeto como arquivo imutável.
    memorial_sha256: Sha
    memorial_nome: str = ""


class RevisaoAnterior(_Modelo):
    """Uma revisão anterior do mesmo estudo, para o histórico do memorial."""

    revisao: int
    documento: str
    conclusao: str = ""
    aceite: Aceite | None = None


class PedidoDeRevisao(_Modelo):
    versao: Annotated[int, Field(ge=1)]


class FeaGravado(_Modelo):
    documento: ResumoDeDocumento
    estudo: EstudoFea
    conclusao: str = ""
    resumo: str = ""
    desatualizado: bool = False
    #: 0 na primeira; cada revisão nova soma 1 e aponta para a de origem.
    revisao: int = 0
    origem: str = ""
    aceite: Aceite | None = None
    #: Já existe uma revisão mais nova deste estudo.
    substituido: bool = False


class EstudoNaLista(_Modelo):
    """Um estudo gravado, na lista da área: onde está, o que concluiu e se ainda vale."""

    documento: ResumoDeDocumento
    projeto: str
    #: A peça ou a montagem do SolidWorks e o material dela.
    modelo: str = ""
    material: str = ""
    conclusao: str = ""
    resumo: str = ""
    utilizacao: float | None = None
    revisao: int = 0
    aceito: bool = False
    desatualizado: bool = False
    substituido: bool = False
    #: Tem figura da peça para mostrar na lista.
    figura: bool = False


class FadigaDoEstudo(_Modelo):
    """Análise de fadiga gravada que partiu deste estudo."""

    documento_id: str
    versao: int
    nome: str
    #: Versão do estudo de onde saiu o ponto.
    versao_do_estudo: int
    status: str
    sigma_a_MPa: float
    sigma_m_MPa: float
    fator: float | None = None
    vida: str = ""


class JuntaDoEstudo(_Modelo):
    """Junta aparafusada gravada com cargas vindas deste estudo."""

    documento_id: str
    versao: int
    nome: str
    conclusao: str
    versao_do_estudo: int | None
    conectores: list[str]


class LigacoesDoEstudo(_Modelo):
    fadiga: list[FadigaDoEstudo] = []
    juntas: list[JuntaDoEstudo] = []


class ModeloGravado(_Modelo):
    id: str
    origem: Literal["programa", "projeto"]
    projeto: str = ""
    projeto_id: str = ""
    versao: int = 0
    modelo: ModeloDeEscopo


class ReferenciaDeCampo(_Modelo):
    rodada: str
    etapa: int | None = None


class PedidoDeCampo(_Modelo):
    """Campo para o 3D: uma grandeza de uma rodada, numa etapa."""

    estudo: EstudoFea
    rodada: str
    grandeza: Grandeza
    etapa: int | None = None
    #: Na tensão de von Mises, usa fy/FOS nos nós que só vieram no CSV do fator de segurança.
    completar_pelo_fos: bool = False
    #: Mostra a diferença para esta outra rodada ou etapa, nó a nó, na posição de cada um.
    comparar: ReferenciaDeCampo | None = None
    #: Peças a mostrar; vazio mostra todas.
    pecas: list[str] = Field(default_factory=list, max_length=60)
    #: Sem a deformada na tela, os deslocamentos de cada vértice não vão (só o máximo).
    com_deslocamento: bool = True
    #: Formas que a tela já tem (``CampoNaPeca.geometria``): a que for igual não vai de novo.
    geometrias: list[str] = Field(default_factory=list, max_length=8)


class FaceDoPonto(_Modelo):
    id: str
    nome: str


class CampoNaPeca(_Modelo):
    """Superfície e pontos em base64 (float32/uint32 little-endian), na ordem do three.js."""

    grandeza: Grandeza
    rotulo: str
    unidade: str
    etapa: int | None = None
    local: Literal["no", "elemento"]
    minimo: float
    maximo: float
    limite: float | None = None
    espacamento_mm: float
    #: ``malha`` = cor exata por nó; ``stl`` = interpolada na superfície; ``pontos`` = só os nós.
    superficie: Literal["malha", "stl", "pontos"]
    vertices: str = ""
    triangulos: str = ""
    valores: str = ""
    faces: str = ""
    nomes_das_faces: list[str] = []
    contorno: str = ""
    pontos: str
    pontos_valor: str
    pontos_id: str
    #: Face de cada ponto, como posição em ``faces_dos_pontos``. Só nos campos por nó.
    pontos_face: str = ""
    faces_dos_pontos: list[FaceDoPonto] = []
    #: Deslocamento UX, UY, UZ de cada vértice e de cada ponto, quando a etapa tem os três.
    deslocamento: str = ""
    pontos_deslocamento: str = ""
    contorno_deslocamento: str = ""
    deslocamento_maximo_mm: float | None = None
    apoios: list[ApoioDoEstudo] = []
    #: Nome da rodada e etapa descontadas, quando o campo é uma diferença.
    diferenca_de: str = ""
    sem_par: int = 0
    #: Os valores são o log10 da grandeza: a escala de cor é por décadas e a tela mostra 10^valor.
    logaritmica: bool = False
    caixa_min: Ponto
    caixa_max: Ponto
    pico: PontoMedido
    zonas: list[Zona] = []
    aviso: Literal["", "sem_stl", "stl_fora_de_posicao", "superficie_com_rasgos"] = ""
    #: Peças do arquivo, para escolher quais mostrar.
    pecas: list[str] = []
    #: Resumo de vértices, triângulos, faces, contorno e nomes das faces. Com ``geometria_repetida``, eles
    #: vêm vazios: a tela já tem essa forma guardada por este resumo.
    geometria: str = ""
    geometria_repetida: bool = False


ResultadoJson = dict[str, Any]
