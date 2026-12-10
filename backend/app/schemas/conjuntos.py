"""Contratos dos conjuntos mecânicos (Adendo A, seção 10.3 do CONTINUACAO.md).

Os nomes seguem os contratos conceituais do PDF, em português como o resto da API:

| PDF | Aqui |
|---|---|
| ``Assembly`` / ``ComponentInstance`` | ``Conjunto`` / ``Instancia`` |
| ``SectionRegion`` | ``Regiao`` |
| ``PhysicalPort`` / ``Interface`` | ``PortaFisica`` / ``Interface`` |
| ``ActionSource`` / ``LoadCase`` | ``Fonte`` / ``CasoDeCarga`` |
| ``AnalysisModel`` / ``Criterion`` | ``ModeloDeAnalise`` / ``Criterio`` |
| ``Parameter`` / ``Reference`` | ``Parametro`` / ``Referencia`` |
| ``SolveRequest`` / ``Result`` | ``PedidoDeSolucao`` / ``ResultadoDoConjunto`` |

Os três grafos ficam separados: o visual (posições, em ``Instancia.esquema``), o matemático (o
subfluxo versionado do Montador em ``ModeloDeAnalise.subfluxo``) e o físico (interfaces, graus de
liberdade e fontes). A P0 só define e confere os contratos; resolver o equilíbrio é da P2.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, StringConstraints, model_validator

from app.modules.conjuntos import unidades as un

Identificador = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_.:-]{1,64}$")]
Nome = Annotated[str, StringConstraints(min_length=1, max_length=200, strip_whitespace=True)]
Vetor3 = tuple[FiniteFloat, FiniteFloat, FiniteFloat]


class Estrito(BaseModel):
    model_config = ConfigDict(extra="forbid")


class GrauDeLiberdade(StrEnum):
    ux = "ux"
    uy = "uy"
    uz = "uz"
    rx = "rx"
    ry = "ry"
    rz = "rz"


TODOS_OS_GRAUS = frozenset(GrauDeLiberdade)


class Grandeza(Estrito):
    """Um número com unidade e dimensão. A unidade é conferida contra a dimensão."""

    valor: FiniteFloat
    unidade: str
    dimensao: str

    @model_validator(mode="after")
    def _unidade_da_dimensao(self) -> Grandeza:
        un.para_base(self.valor, self.unidade, self.dimensao)
        return self

    def na_base(self) -> float:
        return un.para_base(self.valor, self.unidade, self.dimensao)


class Vetor(Estrito):
    """Componentes num referencial, com unidade e dimensão (força, momento, deslocamento...)."""

    componentes: Vetor3
    unidade: str
    dimensao: str
    referencial: Identificador = "global"

    @model_validator(mode="after")
    def _unidade_da_dimensao(self) -> Vetor:
        un.para_base(1.0, self.unidade, self.dimensao)
        return self

    def na_base(self) -> Vetor3:
        fator = un.para_base(1.0, self.unidade, self.dimensao)
        x, y, z = self.componentes
        return (x * fator, y * fator, z * fator)


class Ponto(Estrito):
    """Uma posição em mm num referencial."""

    coordenadas: Vetor3
    referencial: Identificador = "global"


class Referencial(Estrito):
    """Origem (mm) e eixos (linhas ortonormais) em relação ao referencial pai."""

    id: Identificador
    pai: Identificador | None = None
    origem: Vetor3 = (0.0, 0.0, 0.0)
    eixos: tuple[Vetor3, Vetor3, Vetor3] = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))


class PoliticaDeReferencia(StrEnum):
    vinculo = "vinculo"  # acompanha a fonte; mudou, o dependente fica desatualizado
    fixado = "fixado"  # guarda a versão escolhida
    copia = "copia"  # cópia independente, sem vínculo


class Referencia(Estrito):
    """De onde vem um dado: documento do projeto, item de catálogo ou conjunto da biblioteca."""

    documento: str | None = None
    nome: str
    versao: int | None = Field(None, ge=1)
    politica: PoliticaDeReferencia = PoliticaDeReferencia.vinculo


class DefinicaoVersionada(Estrito):
    """Uma versão de um conjunto da biblioteca do Montador (subfluxo matemático)."""

    nome: Nome
    versao: int = Field(ge=1)
    dominio: str = "solidos"


class Parametro(Estrito):
    """Valor ou incógnita, com escopo (global ou de uma instância) e limites."""

    id: Identificador
    escopo: Identificador = "global"
    dimensao: str
    valor: Grandeza | None = None
    incognita: bool = False
    minimo: Grandeza | None = None
    maximo: Grandeza | None = None
    origem: str = ""
    referencia: Referencia | None = None
    #: Outro parâmetro de onde este sai (um vínculo); vínculos não podem formar ciclo.
    de: Identificador | None = None

    @model_validator(mode="after")
    def _coerente(self) -> Parametro:
        un.unidades_de(self.dimensao)
        if self.incognita and self.valor is not None:
            raise ValueError(f"{self.id}: uma incógnita não tem valor dado.")
        for limite in (self.valor, self.minimo, self.maximo):
            if limite is not None and not un.mesma_dimensao(limite.dimensao, self.dimensao):
                raise ValueError(f"{self.id}: {limite.dimensao} não é {self.dimensao}.")
        if self.minimo and self.maximo and self.minimo.na_base() > self.maximo.na_base():
            raise ValueError(f"{self.id}: o mínimo passa do máximo.")
        return self


class Regiao(Estrito):
    """Uma seção ou ponto de análise de uma peça."""

    id: Identificador
    posicao: Ponto
    secao: Referencia | None = None
    material: str = ""
    revisao_geometrica: int = Field(1, ge=1)
    origem: str = ""


class PortaFisica(Estrito):
    """Um ponto da peça por onde passam movimentos e esforços."""

    id: Identificador
    ponto: Ponto
    graus: frozenset[GrauDeLiberdade] = TODOS_OS_GRAUS


class ModeloDeAnalise(Estrito):
    """A verificação local: um subfluxo versionado do Montador ligado a uma região."""

    id: Identificador
    regiao: Identificador | None = None
    subfluxo: DefinicaoVersionada
    #: Porta pública do subfluxo → parâmetro do conjunto que a alimenta.
    entradas: dict[str, Identificador] = {}
    hipoteses: list[str] = []


class Instancia(Estrito):
    id: Identificador
    nome: Nome
    definicao: DefinicaoVersionada | None = None
    referencial: Identificador = "global"
    parametros: list[Parametro] = []
    regioes: list[Regiao] = []
    portas: list[PortaFisica] = []
    modelos: list[ModeloDeAnalise] = []
    #: Só o desenho no esquema 2D: não entra na física nem na conta.
    esquema: tuple[FiniteFloat, FiniteFloat] | None = None
    #: Subconjunto: a instância de que esta faz parte.
    dentro_de: Identificador | None = None


class TipoDeInterface(StrEnum):
    rigida = "rigida"
    articulacao = "articulacao"
    apoio_simples = "apoio_simples"
    engaste = "engaste"
    rolamento = "rolamento"
    mola_linear = "mola_linear"
    mola_rotacional = "mola_rotacional"
    solda = "solda"
    parafuso = "parafuso"


#: Graus de liberdade transferidos por padrão (no plano xy para as idealizações de viga).
GRAUS_PADRAO: dict[TipoDeInterface, frozenset[GrauDeLiberdade]] = {
    TipoDeInterface.rigida: TODOS_OS_GRAUS,
    TipoDeInterface.engaste: TODOS_OS_GRAUS,
    TipoDeInterface.solda: TODOS_OS_GRAUS,
    TipoDeInterface.parafuso: TODOS_OS_GRAUS,
    TipoDeInterface.articulacao: frozenset({GrauDeLiberdade.ux, GrauDeLiberdade.uy, GrauDeLiberdade.uz}),
    TipoDeInterface.apoio_simples: frozenset({GrauDeLiberdade.uy}),
    TipoDeInterface.rolamento: frozenset({GrauDeLiberdade.ux, GrauDeLiberdade.uy, GrauDeLiberdade.uz}),
    TipoDeInterface.mola_linear: frozenset({GrauDeLiberdade.uy}),
    TipoDeInterface.mola_rotacional: frozenset({GrauDeLiberdade.rz}),
}
#: A dimensão da lei de força–deslocamento ou momento–rotação de cada mola.
LEI_DAS_MOLAS = {
    TipoDeInterface.mola_linear: un.RIGIDEZ,
    TipoDeInterface.mola_rotacional: un.RIGIDEZ_ROTACIONAL,
}


class LadoDaInterface(Estrito):
    instancia: Identificador
    porta: Identificador


class Interface(Estrito):
    """Quais movimentos e esforços passam, em que ponto e referencial, segundo qual lei."""

    id: Identificador
    tipo: TipoDeInterface
    a: LadoDaInterface
    b: LadoDaInterface | None = None  # sem o lado b: ligação com o solo (apoio)
    referencial: Identificador = "global"
    transferidos: frozenset[GrauDeLiberdade] | None = None
    rigidez: Grandeza | None = None

    def graus(self) -> frozenset[GrauDeLiberdade]:
        return self.transferidos if self.transferidos is not None else GRAUS_PADRAO[self.tipo]


class TipoDeFonte(StrEnum):
    forca = "forca"
    momento = "momento"
    pressao = "pressao"
    distribuida = "distribuida"
    deslocamento = "deslocamento"


DIMENSAO_DA_FONTE = {
    TipoDeFonte.forca: "forca",
    TipoDeFonte.momento: "momento",
    TipoDeFonte.pressao: "tensao",
    TipoDeFonte.distribuida: "distribuida",
    TipoDeFonte.deslocamento: "comprimento",
}


class Fonte(Estrito):
    """Uma ação conhecida ou variável, aplicada num ponto de uma instância."""

    id: Identificador
    tipo: TipoDeFonte
    instancia: Identificador
    ponto: Ponto
    vetor: Vetor
    #: Parâmetro adimensional que multiplica a fonte (ações correlacionadas por um λ comum).
    variavel: Identificador | None = None
    regime: str = ""
    procedencia: str = ""


class ParcelaDoCaso(Estrito):
    fonte: Identificador
    fator: FiniteFloat = 1.0


class CasoDeCarga(Estrito):
    id: Identificador
    nome: Nome
    parcelas: list[ParcelaDoCaso]
    regime: str = ""
    fase: str = ""


class TipoDeSolicitacao(StrEnum):
    #: Resultante no plano (|Fx, Fy|) do esforço que passa pela interface.
    forca_na_interface = "forca_na_interface"
    #: |Mz| que passa pela interface.
    momento_na_interface = "momento_na_interface"
    #: |M| máximo ao longo da instância (peça reta entre as portas extremas, cargas pontuais).
    momento_maximo = "momento_maximo"


#: A dimensão do limite que cada solicitação pede.
DIMENSAO_DA_SOLICITACAO = {
    TipoDeSolicitacao.forca_na_interface: "forca",
    TipoDeSolicitacao.momento_na_interface: "momento",
    TipoDeSolicitacao.momento_maximo: "momento",
}


class Solicitacao(Estrito):
    """O que o critério mede no conjunto (S em U = S/R)."""

    tipo: TipoDeSolicitacao
    interface: Identificador | None = None


class Criterio(Estrito):
    """Uma condição do subfluxo que entra na verificação do conjunto."""

    id: Identificador
    instancia: Identificador
    #: O modelo de análise (subfluxo) de onde vem a condição; sem ele, o limite R é dado à mão.
    modelo: Identificador | None = None
    condicao: Nome
    #: R: a resistência adotada (de referência ou vinda do subfluxo); U = S/R.
    limite: Grandeza | None = None
    solicitacao: Solicitacao | None = None


class Conjunto(Estrito):
    """``Assembly``: tudo o que define o conjunto numa revisão."""

    formato: Literal["gbenger-studio/conjunto/v1"] = "gbenger-studio/conjunto/v1"
    id: Identificador
    nome: Nome
    revisao: int = Field(1, ge=1)
    referenciais: list[Referencial] = []
    instancias: list[Instancia] = []
    interfaces: list[Interface] = []
    fontes: list[Fonte] = []
    casos: list[CasoDeCarga] = []
    parametros: list[Parametro] = []
    criterios: list[Criterio] = []


class EstadoDoResultado(StrEnum):
    valido = "valido"
    desatualizado = "desatualizado"
    indeterminado = "indeterminado"
    incompativel = "incompativel"
    fora_do_dominio = "fora_do_dominio"
    sem_convergencia = "sem_convergencia"
    sem_solucao_admissivel = "sem_solucao_admissivel"


class Trajetoria(Estrito):
    """A incógnita comum e como ela anda (carga máxima, dimensão comum...)."""

    parametro: Identificador
    objetivo: Literal["maximo", "minimo"] = "maximo"


class PedidoDeSolucao(Estrito):
    conjunto: Conjunto
    revisao_de_entrada: int = Field(ge=1)
    casos: list[Identificador] = []
    trajetoria: Trajetoria | None = None
    metodo: Literal["equilibrio", "rigidez_linear", "implicito"] = "equilibrio"
    tolerancia: FiniteFloat = Field(1e-9, gt=0)


class CondicaoAtiva(Estrito):
    instancia: Identificador
    regiao: Identificador | None
    caso: Identificador
    criterio: Identificador
    utilizacao: FiniteFloat | None


class Reacao(Estrito):
    """Um componente de reação numa interface, num caso, na base (N ou N·mm).

    Sinal: é o esforço que o lado ``b`` (ou o solo) faz sobre o lado ``a``, nos eixos do
    referencial da interface. ``coeficientes``: a parte que multiplica cada parâmetro variável
    (λ); o ``valor`` existe quando todos os parâmetros têm número.
    """

    interface: Identificador
    caso: Identificador
    grau: GrauDeLiberdade
    valor: FiniteFloat | None
    fixo: FiniteFloat
    coeficientes: dict[str, FiniteFloat] = {}
    unidade: str


class Deslocamento(Estrito):
    """Movimento de um corpo (na origem global) num caso, pela rigidez linear (P4).

    ux e uy em mm, rz em rad. Como nas reações, ``coeficientes`` é a parte em cada parâmetro (λ).
    """

    instancia: Identificador
    caso: Identificador
    grau: GrauDeLiberdade
    valor: FiniteFloat | None
    fixo: FiniteFloat
    coeficientes: dict[str, FiniteFloat] = {}
    unidade: str


class LimiteDoCriterio(Estrito):
    """Um critério num caso: o trecho admissível da incógnita e o uso na solução."""

    criterio: Identificador
    instancia: Identificador
    regiao: Identificador | None
    caso: Identificador
    condicao: str
    #: R e S na base (N ou N·mm); S é o da solução (ou dos valores dados, sem trajetória).
    limite: FiniteFloat
    solicitacao: FiniteFloat | None
    unidade: str
    utilizacao: FiniteFloat | None
    #: Trecho da incógnita em que S ≤ R (None = sem limite daquele lado).
    de: FiniteFloat | None = None
    ate: FiniteFloat | None = None
    #: Falso quando nenhum valor da incógnita atende este critério neste caso.
    admissivel: bool = True
    ativo: bool = False
    #: Rastreamento: de onde vem S, em texto.
    trilha: list[str] = []


class CurvaDeUtilizacao(Estrito):
    criterio: Identificador
    caso: Identificador
    x: list[FiniteFloat]
    u: list[FiniteFloat]


class Capacidade(Estrito):
    """Solução global ao longo da trajetória: o valor da incógnita e quem governa."""

    parametro: Identificador | None
    objetivo: Literal["maximo", "minimo"] | None
    valor: FiniteFloat | None
    #: O trecho admissível inteiro (interseção de todos os critérios, casos e do domínio).
    de: FiniteFloat | None = None
    ate: FiniteFloat | None = None
    governantes: list[Identificador] = []
    condicoes: list[LimiteDoCriterio] = []
    curvas: list[CurvaDeUtilizacao] = []
    #: Cada fonte na solução (na base), para conferir o total.
    fontes: dict[str, FiniteFloat] = {}


class ResultadoDoConjunto(Estrito):
    revisao: int
    estado: EstadoDoResultado
    reacoes: list[Reacao] = []
    #: Como as reações saíram: só do equilíbrio ou pela rigidez (molas e compatibilidade).
    metodo: Literal["equilibrio", "rigidez_linear"] = "equilibrio"
    deslocamentos: list[Deslocamento] = []
    capacidade: Capacidade | None = None
    #: Resíduo do equilíbrio (ΣF e ΣM, na base) de cada instância e do conjunto, por caso.
    equilibrio: dict[str, dict[str, FiniteFloat]] = {}
    #: Por caso: os caminhos de carga, de cada instância carregada até o solo.
    caminho: dict[str, list[list[str]]] = {}
    por_caso: dict[str, dict[str, FiniteFloat]] = {}
    condicoes_ativas: list[CondicaoAtiva] = []
    residuos: dict[str, FiniteFloat] = {}
    tolerancia: FiniteFloat | None = None
    avisos: list[str] = []
    #: O que foi avaliado e o que falta, quando o resultado é parcial.
    faltam: list[str] = []


class Diagnostico(Estrito):
    nivel: Literal["erro", "alerta"]
    codigo: str
    onde: str
    texto: str


class ConferenciaDoConjunto(Estrito):
    estado: EstadoDoResultado
    diagnosticos: list[Diagnostico]
