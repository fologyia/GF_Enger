"""Conjunto desenhado (v2): peças como barras num pórtico plano, ligações, apoios e cargas.

Unidades de base: N, mm, rad (iguais às do Montador). O frontend mostra kN e kN·m.

É também o modelo da barra reta (Vigas e eixos): a peça pode ter a forma da seção e o material na
linguagem do original, há axial, axial distribuída, torque, excentricidade, apoio deslizante, peso
próprio e combinações. Só plano (2D): o torque vale numa barra reta (eixo).
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.barras import (
    CombinacaoDaViga,
    MaterialDaViga,
    MaterialUsado,
    PropriedadesDaSecaoDaViga,
    SecaoDaViga,
)

FORMATO_V2: Literal["gbenger-studio/conjunto/v2"] = "gbenger-studio/conjunto/v2"

TipoDeLigacao = Literal["rigida", "pino", "parafuso", "solda"]
TipoDeApoio = Literal["engaste", "pino", "rolete", "mola", "deslizante"]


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


#: O que a seção é para a flambagem lateral; "outra" vai pela fórmula geral, com o que o desenho dá.
TipoParaFlambagemLateral = Literal["I", "U", "retangular", "caixao", "circular", "outra"]


class ComplementoDaSecao(BaseModel):
    """O que as verificações pedem da seção além de A, I e W (mm). Vem do perfil do catálogo, da forma ou do
    desenho; na seção digitada, de quem digita. O que falta fica vazio, e a página diz o que não conferiu."""

    #: Inércia do outro eixo (a menor principal, se os eixos são girados): a flambagem fora do plano.
    inercia_fora_mm4: float | None = Field(default=None, gt=0)
    #: Momento estático e largura na linha do centro de gravidade: τ = V·Q/(I·t).
    momento_estatico_mm3: float | None = Field(default=None, gt=0)
    espessura_mm: float | None = Field(default=None, gt=0)
    #: Sem Q e t, a área que leva o cortante: τ = V/Av.
    area_cisalhamento_mm2: float | None = Field(default=None, gt=0)
    #: Torção, empenamento e módulo plástico: a flambagem lateral com torção.
    constante_torcao_mm4: float | None = Field(default=None, gt=0)
    empenamento_mm6: float | None = Field(default=None, ge=0)
    modulo_plastico_mm3: float | None = Field(default=None, gt=0)
    #: Assimetria em relação ao eixo da flexão (T, I de mesas diferentes): (1/I)·∫y·(x²+y²)dA − 2·y_s, com y para cima.
    assimetria_mm: float = 0.0
    tipo: TipoParaFlambagemLateral = "outra"
    #: Os eixos principais não são os da flexão (cantoneira, Z): a flambagem lateral não sai por estas fórmulas.
    eixos_girados: bool = False


class SecaoDaPeca(BaseModel):
    nome: str = ""
    origem: Literal["catalogo", "secao", "manual", "forma", ""] = ""
    area_mm2: float = Field(gt=0)
    inercia_mm4: float = Field(gt=0)
    modulo_resistente_mm3: float | None = Field(default=None, gt=0)
    complemento: ComplementoDaSecao | None = None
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
    #: A seção pela forma (retangular, tubo, perfil do catálogo…) e o material, como em Vigas e eixos:
    #: com a forma, A, I e W saem dela (e o E e a densidade, do material) e valem mais que ``secao``.
    forma: SecaoDaViga | None = None
    material: MaterialDaViga | None = None
    #: O que segura a peça fora do plano (e a mesa comprimida): vazio = só as pontas; 0 = travada no comprimento
    #: todo; outro valor = travada a cada tantos mm, a partir do início.
    travada_a_cada_mm: float | None = Field(default=None, ge=0)


class Apoio(BaseModel):
    id: str
    no: str
    tipo: TipoDeApoio = "pino"
    # Rolete: ângulo (graus) da superfície em que rola; 0 = chão horizontal (trava só y); 90 = parede
    # (trava só x, a "trava axial" de uma viga). Deslizante: a direção do trilho; trava o giro e a
    # translação perpendicular ao trilho (90 = engaste deslizante de viga, que desce livre).
    angulo_graus: float = 0.0
    kx_N_mm: float = Field(default=0.0, ge=0)
    ky_N_mm: float = Field(default=0.0, ge=0)
    kr_Nmm_rad: float = Field(default=0.0, ge=0)
    capacidade: Resistencia | None = None


class ApoioDistribuido(BaseModel):
    """Apoio contínuo num trecho da peça (base elástica de Winkler): em cada mm do trecho, uma mola
    perpendicular à peça e outra ao longo dela. A reação sai distribuída, em N/mm, e é maior onde a peça
    mais se desloca. A base segura nos dois sentidos: não descola quando a peça levanta.

    ``rigido``: em vez das molas, o trecho não sai do lugar nem gira (as rigidezes não contam)."""

    id: str
    peca: str
    a: float = 0.0
    b: float | None = None  # vazio = até o fim da peça
    rigido: bool = False
    #: Só no rígido: a peça corre livre ao longo dela mesma.
    desliza: bool = False
    #: Rigidez perpendicular à peça, por mm de peça: N/mm por mm.
    k_N_mm2: float = Field(default=1000.0, ge=0)
    #: Rigidez ao longo da peça, por mm de peça; 0 = desliza livre.
    kt_N_mm2: float = Field(default=1000.0, ge=0)
    #: Largura de contato, só para a pressão (a reação por mm dividida pela largura).
    largura_mm: float | None = Field(default=None, gt=0)


class Forca(BaseModel):
    """Força concentrada em componentes globais, num nó ou ao longo de uma peça (s em mm a partir de no_i)."""

    id: str
    tipo: Literal["forca"] = "forca"
    no: str | None = None
    peca: str | None = None
    s: float = 0.0
    fx: float = 0.0
    fy: float = 0.0
    #: local (só numa peça): fx ao longo da peça (de i para j) e fy perpendicular (+ à esquerda).
    direcao: Literal["global", "local"] = "global"
    #: Distância da linha de ação ao eixo da peça (mm, + à esquerda de i→j): a parte axial da força
    #: soma o momento −e·N no mesmo ponto.
    excentricidade_mm: float | None = None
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
    global = vertical (+ para cima), por mm de peça; axial = ao longo da peça (+ de i para j)."""

    id: str
    tipo: Literal["distribuida"] = "distribuida"
    peca: str
    a: float = 0.0
    b: float | None = None
    wi: float = 0.0  # N/mm
    wf: float | None = None
    direcao: Literal["local", "global", "axial"] = "global"
    caso: str = "C1"


class Torque(BaseModel):
    """Torque em torno do eixo da peça (N·mm, + no sentido de i para j, mão direita). Sai do plano:
    só vale quando a estrutura é uma barra reta (eixo), que o núcleo de vigas resolve."""

    id: str
    tipo: Literal["torque"] = "torque"
    peca: str
    s: float = 0.0
    t: float = 0.0
    caso: str = "C1"


Carga = Forca | Momento | Distribuida | Torque


EixosDoEsqueleto = Literal["XZ", "YZ"]


class OrigemDoEsqueleto(BaseModel):
    documento: str
    versao: int
    programa: Literal["Robot", "SolidWorks"]
    plano: EixosDoEsqueleto
    cota_mm: float


class Portico(BaseModel):
    formato: Literal["gbenger-studio/conjunto/v2"] = FORMATO_V2
    nos: list[No] = []
    pecas: list[Peca] = []
    apoios: list[Apoio] = []
    apoios_distribuidos: list[ApoioDistribuido] = []
    cargas: list[Carga] = []
    casos: list[str] = ["C1"]
    #: Cada combinação pesa os casos (o que não aparece entra com zero); a envoltória sai delas.
    combinacoes: list[CombinacaoDaViga] = []
    #: Peso de cada peça (A · densidade · g), para baixo, no primeiro caso.
    peso_proprio: bool = False
    #: Efeito P–Δ na barra reta (núcleo de vigas).
    segunda_ordem: bool = False
    #: Flecha admissível L/n.
    limite_flecha: float = Field(default=350.0, gt=0)
    origem_esqueleto: OrigemDoEsqueleto | None = None


class PlanoDoEsqueleto(BaseModel):
    plano: EixosDoEsqueleto
    cota_mm: float
    barras: int


class EsqueletoParaPortico(BaseModel):
    remessa: str
    versao: int
    programa: Literal["Robot", "SolidWorks"]
    total_barras: int
    planos: list[PlanoDoEsqueleto]
    portico: Portico | None = None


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


TipoDeVerificacao = Literal["cisalhamento", "flambagem", "flambagem_lateral", "normal_e_momento"]


class VerificacaoDaPeca(BaseModel):
    """Uma verificação da peça além da tensão e da flecha: U = S/R, 1 é o limite.

    cisalhamento: τ e Sy/√3 (MPa). flambagem: a compressão e a carga crítica (N), com o plano que governa,
    o comprimento efetivo e o fator de flambagem do conjunto. flambagem_lateral: o momento e o momento
    resistente com a FLT (N·mm), o trecho destravado L_b (no comprimento efetivo), o C_b, o momento crítico
    elástico e o regime; só aparece onde a FLT reduz a resistência. normal_e_momento: U = N/N_R + B·M/M_R, com
    as duas parcelas e B (a amplificação do momento pela compressão)."""

    tipo: TipoDeVerificacao
    u: float
    #: Onde governa, ao longo da peça (mm, de i para j).
    s: float
    solicitante: float | None = None
    resistente: float | None = None
    plano: Literal["no_plano", "fora_do_plano"] | None = None
    comprimento_efetivo_mm: float | None = None
    #: Quantas vezes as normais do caso cabem antes de o conjunto flambar no plano, no modo da peça.
    fator_do_conjunto: float | None = None
    parcela_normal: float | None = None
    parcela_momento: float | None = None
    amplificacao: float | None = None
    cb: float | None = None
    momento_critico_Nmm: float | None = None
    regime: Literal["inelastico", "elastico"] | None = None


DadoQueFalta = Literal["sy", "w", "area_cisalhamento", "inercia_fora", "torcao", "eixo_de_simetria"]


class NaoConferida(BaseModel):
    """Uma verificação que vale para a peça e ficou de fora, com os dados que faltam para fazê-la. Enquanto
    houver uma, U ≤ 1 não quer dizer que a peça passa. ``eixo_de_simetria``: a cantoneira e o Z fletem fora dos
    eixos principais, e a conta da flambagem lateral não vale para eles."""

    tipo: Literal["resistencia", "cisalhamento", "flambagem_fora_do_plano", "flambagem_lateral"]
    faltam: list[DadoQueFalta]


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
    #: Cisalhamento, flambagem e normal com momento (a tensão e a flecha a tela tira dos pontos).
    verificacoes: list[VerificacaoDaPeca] = []
    nao_conferidas: list[NaoConferida] = []


class ReacaoDoApoio(BaseModel):
    apoio: str
    no: str
    rx: float
    ry: float
    mz: float


class PontoDaReacao(BaseModel):
    """A reação por mm de peça num ponto do apoio distribuído (N/mm = kN/m), sobre a peça."""

    s: float
    q: float  # perpendicular à peça, + à esquerda do sentido i→j
    qt: float  # ao longo da peça, + de i para j


class ReacaoConcentrada(BaseModel):
    """O que o apoio distribuído rígido faz sobre a peça num ponto: numa borda do trecho ou sob uma carga."""

    s: float
    f: float  # perpendicular à peça, + à esquerda do sentido i→j (N)
    ft: float  # ao longo da peça, + de i para j (N)
    mz: float  # anti-horário (N·mm)


class ReacaoDistribuida(BaseModel):
    """O que o apoio distribuído faz sobre a peça: a resultante (globais, N) e a curva ao longo do trecho."""

    apoio: str
    peca: str
    a: float
    b: float
    rx: float
    ry: float
    #: Momento da reação em relação ao meio do trecho (N·mm, anti-horário).
    mz: float
    #: Onde passa a resultante perpendicular (mm, do início da peça); vazio quando ela é quase nula.
    s_resultante: float | None = None
    q_max: float
    q_min: float
    pontos: list[PontoDaReacao]
    #: No rígido, ``pontos`` só tem a reação à carga distribuída sobre o trecho; o resto entra em pontos.
    rigido: bool = False
    concentradas: list[ReacaoConcentrada] = []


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
    #: Uma por apoio distribuído, na ordem do pórtico.
    distribuidas: list[ReacaoDistribuida] = []


class PropriedadesDaPeca(BaseModel):
    """O que a forma e o material da peça deram no interpretador do original."""

    peca: str
    secao: PropriedadesDaSecaoDaViga | None = None
    material: MaterialUsado | None = None


class EnvoltoriaDaPeca(BaseModel):
    """O maior e o menor de cada esforço em cada ponto da peça, entre as combinações."""

    peca: str
    s: list[float]
    N_max: list[float]
    N_min: list[float]
    V_max: list[float]
    V_min: list[float]
    M_max: list[float]
    M_min: list[float]
    flecha_max: list[float]
    flecha_min: list[float]


class GovernanteDaEstrutura(BaseModel):
    """Que combinação dá o maior |esforço| e onde."""

    grandeza: Literal["N", "V", "M", "flecha"]
    combinacao: str
    peca: str
    s: float
    valor: float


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
    #: As combinações resolvidas (soma dos casos com os fatores) e, com duas ou mais, a envoltória.
    #: Com mais de um caso e sem combinação, "Todas as cargas" (fator 1 em todos) entra sozinha.
    combinacoes: list[ResultadoDoCaso] = []
    envoltoria: list[EnvoltoriaDaPeca] = []
    governantes: list[GovernanteDaEstrutura] = []
    #: A estrutura é uma barra reta: o detalhe da barra usa o núcleo de vigas do original (torque,
    #: tensões, fadiga, flambagem, segunda ordem). Se não for, o motivo.
    reta: bool = False
    por_que_nao_reta: str = ""
    propriedades: list[PropriedadesDaPeca] = []


class GrupoDePerfis(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    pecas: list[str] = Field(min_length=1, max_length=100)
    perfis: list[str] = Field(min_length=1, max_length=12)


class PedidoDeDimensionamento(BaseModel):
    portico: Portico
    grupos: list[GrupoDePerfis] = Field(min_length=1, max_length=4)


class AlternativaDePerfis(BaseModel):
    perfis: dict[str, str]
    massa_kg: float
    atende: bool
    utilizacao: float
    alvo: str
    caso: str
    criterio: str
    deslocamento_horizontal_mm: float


class DimensionamentoDePerfis(BaseModel):
    atual: AlternativaDePerfis
    alternativas: list[AlternativaDePerfis]
    total_testadas: int
    sem_solucao: int


# --- levar ao Montador ---------------------------------------------------------


class PedidoDeMemorial(BaseModel):
    """O documento do conjunto, para o Word: os dois modelos, o nome e a versão gravada."""

    nome: str = "Conjunto"
    versao: int | None = None
    #: O documento gravado: dele saem o cadastro do projeto (a capa) e as seções desenhadas.
    documento: str | None = None
    portico: Portico | None = None
    conjunto: dict[str, Any] | None = None  # gbenger-studio/conjunto/v1, conferido no memorial


class PedidoDeDetalhe(BaseModel):
    portico: Portico
    #: Um caso, uma combinação ou None (todas as cargas, com a envoltória das combinações).
    selecao: str | None = None


class TextoDaEstrutura(BaseModel):
    """A barra reta na linguagem do original; vazio, com o motivo, quando não é barra reta."""

    texto: str
    motivo: str


class PedidoDeSecaoDaPeca(BaseModel):
    """Uma seção de uma peça: s ao longo dela (mm, de i para j), num caso ou numa combinação."""

    portico: Portico
    selecao: str = "C1"
    peca: str
    s_mm: float = 0.0
    #: Eixo girando: a flexão vira tensão alternada (fadiga); peça parada: tudo é média.
    eixo_girante: bool = False


class PedidoDeVerificacao(BaseModel):
    portico: Portico
    caso: str = "C1"
    peca: str | None = None
    no: str | None = None


# --- sugestão de seção -----------------------------------------------------------

Governante = Literal["tensao", "flecha", "cisalhamento", "flambagem", "flambagem_lateral", "normal_e_momento"]


class PedidoDeSugestao(BaseModel):
    """Que seção faz a peça passar: o pórtico como está e a peça."""

    portico: Portico
    peca: str


class OpcaoDeSecao(BaseModel):
    """Uma seção que passa, conferida com o pórtico resolvido de novo com ela."""

    forma: SecaoDaViga
    nome: str
    u: float
    governa: Governante
    massa_kg_m: float | None = None
    area_mm2: float


class SugestaoDeSecao(BaseModel):
    peca: str
    #: O U da peça hoje (o pior entre as combinações ou, sem elas, entre os casos) e o que governa.
    u: float | None = None
    governa: Governante | None = None
    #: Da mais leve para a mais pesada; vazia quando nada da mesma família passa.
    opcoes: list[OpcaoDeSecao] = []
    #: De onde vieram as opções ("perfis W do catálogo", "a mesma forma, maior").
    origem: str = ""
    aviso: str = ""


class VerificacaoNoMontador(BaseModel):
    """Uma conta do Montador já preenchida com os esforços do conjunto (base: N, mm, MPa)."""

    modelo: str
    rotulo: str
    explicacao: str
    valores: dict[str, float]
    alvo: str
