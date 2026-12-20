"""Contratos do Montador de fórmulas.

Os campos de domínio têm os nomes do núcleo (``grafo``, ``nos``, ``fios``, ``valores``, ``alvo``,
``adotado``, ``origens``, ``casos``), os mesmos do arquivo ``mecanica-toolkit/montagem/v1``.
O conteúdo de ``resultado`` é o que a tela original mostrava (ver
``app.calculo.formulas.sessao.avaliar``).
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, FiniteFloat

from app.calculo.formulas.limites import MAXIMO_DE_CASOS, TAMANHO_DO_NOME


class Motor(BaseModel):
    repositorio: str
    commit_nucleo: str
    sha_manifesto: str
    versao_app: str


class TrechoDeEixo(BaseModel):
    nome: str
    comprimento: FiniteFloat
    relacao: FiniteFloat
    entalhe: str
    raio: FiniteFloat


class ElementoDeEixo(BaseModel):
    nome: str
    x: FiniteFloat
    funcao: str
    vertical: str
    horizontal: str
    torque: str
    axial: bool
    raio: FiniteFloat
    binario: str
    massa: FiniteFloat
    engrenagem: bool


class LinhaDeCaso(BaseModel):
    nome: str = Field("", max_length=TAMANHO_DO_NOME)
    valores: dict[str, FiniteFloat] = Field(default_factory=dict)


class AlteracaoDeCasos(BaseModel):
    ligado: bool | None = None
    base: str | None = Field(None, max_length=TAMANHO_DO_NOME)
    letras: list[str] | None = None
    lista: list[LinhaDeCaso] | None = Field(None, max_length=MAXIMO_DE_CASOS)


class FormulaDigitada(BaseModel):
    """Uma fórmula que entra na folha, no formato do leitor (``M = q*L^2/8``)."""

    texto: str = Field(max_length=2000)
    titulo: str = Field("", max_length=120)
    #: Só vale com cada letra numa unidade certa, como as empíricas.
    fixa: bool = False


class Acao(BaseModel):
    """Uma mudança aplicada antes da conta, como os callbacks da tela original.

    * ``modelo``: abre um modelo pronto (``nome``);
    * ``limpar``: prancheta vazia;
    * ``grafo``: o desenho mudou (``grafo``, ``so_posicao``, ``colados``);
    * ``valor``: número digitado num campo (``chave``, ``valor`` e ``unidade`` da tela);
    * ``alvo``: a letra pedida (``chave``);
    * ``adotado``: o valor adotado (``valor``, na unidade da tela);
    * ``unidades``: as unidades da tela (``escolhas``: dimensão → unidade);
    * ``opcao``: uma escolha de um bloco, como o material (``no``, ``chave``, ``texto``).
    * ``formula``: edita o bloco indicado por ``no`` (``texto``, ``dimensoes`` ou ``saida``).
    * ``eixo``: substitui as tabelas informadas para o bloco ``no``, na unidade da tela.
    * ``casos``: ajusta os casos de carga, com os valores da tabela na unidade da tela.
    * ``catalogo``: aplica a peça de catálogo ``nome`` ao bloco ``no``.
    * ``conjunto``: agrupa, desagrupa, renomeia ou define as portas públicas no nível indicado.
    * ``abrir_com_valores``: o modelo ``nome`` com ``valores`` (base do núcleo), a letra pedida
      ``chave`` e o adotado ``valor``, como a Análise sobre desenho abre o Montador.
    * ``folha``: a prancheta de fórmulas de artigos. ``nova`` começa a folha; ``incluir`` põe
      ``formulas``; ``editar`` muda a fórmula ``no`` (``texto``, ``titulo``, ``fixa``); ``letra``
      muda ``letra`` (``dimensao``, ``descricao``, ``sinal``, ``unidade``, esta no artigo quando há
      ``no``); ``preencher`` põe o ``valor`` de ``letra`` na ``unidade`` escrita; ``renomear`` e ``separar`` trocam o nome dela, na folha ou só em ``no``; ``ligar``
      leva o resultado de ``de`` à ``letra`` de ``para``; ``comparar`` cria o bloco para ``ids`` ou
      muda o de ``no``; ``juntar`` traz o ``grafo`` de uma fórmula salva.
    * ``artigo``: na fórmula salva ``no`` do Montador, as ``letras`` passam a ter nome próprio,
      porque medem coisa diferente das que a montagem já tem.
    """

    acao: Literal[
        "modelo", "limpar", "grafo", "valor", "alvo", "adotado", "unidades",
        "opcao", "formula", "eixo", "casos", "catalogo", "conjunto", "abrir_com_valores", "folha", "artigo",
    ]
    nome: str | None = None
    grafo: dict[str, Any] | None = None
    so_posicao: bool = False
    colados: dict[str, dict[str, str]] | None = None
    chave: str | None = None
    valor: float | None = None
    unidade: str | None = None
    conferir: bool = False
    escolhas: dict[str, str] | None = None
    no: str | None = None
    texto: str | None = None
    dimensoes: dict[str, str] | None = None
    saida: str | None = None
    trechos: list[TrechoDeEixo] | None = None
    elementos: list[ElementoDeEixo] | None = None
    casos: AlteracaoDeCasos | None = None
    operacao: Literal[
        "agrupar", "desagrupar", "renomear", "portas",
        "nova", "incluir", "juntar", "editar", "letra", "preencher", "separar", "ligar", "comparar",
    ] | None = None
    caminho: list[str] = Field(default_factory=list)
    ids: list[str] | None = None
    valores: dict[str, float] | None = None
    entradas_publicas: list[tuple[str, str]] | None = None
    saidas_publicas: list[tuple[str, str]] | None = None
    formulas: list[FormulaDigitada] | None = Field(None, max_length=60)
    titulo: str | None = Field(None, max_length=120)
    fixa: bool | None = None
    letra: str | None = None
    letras: list[str] | None = Field(None, max_length=60)
    dimensao: str | None = None
    descricao: str | None = Field(None, max_length=120)
    sinal: bool | None = None
    de: str | None = None
    para: str | None = None
    criterio: str | None = None
    x: FiniteFloat | None = None
    y: FiniteFloat | None = None


class PedidoDeConjunto(BaseModel):
    parte: str = "solidos"
    grafo: dict[str, Any]
    no: str


class VersaoDeConjunto(BaseModel):
    nome: str
    versao: int


class RestauracaoDoHistorico(BaseModel):
    operacao: Literal["desfazer", "refazer"]
    estado_anterior: dict[str, Any]


class PedidoDeAvaliacao(BaseModel):
    parte: str = "solidos"
    #: O estado da montagem devolvido pela última avaliação (vazio: abre o primeiro modelo).
    estado: dict[str, Any] = Field(default_factory=dict)
    acoes: list[Acao] = []
    #: A assinatura do que está salvo, para a situação dizer "salvo" ou "alterações não salvas".
    assinatura_salva: str | None = None
    restauracao: RestauracaoDoHistorico | None = None


class Avaliacao(BaseModel):
    estado: dict[str, Any]
    resultado: dict[str, Any]
    motor: Motor
    milissegundos: float
    assinatura_salva: str | None = None


class PedidoDeLigacao(BaseModel):
    saida: dict[str, Any]
    entrada: dict[str, Any]


class PedidoDeExploracao(BaseModel):
    parte: str = "solidos"
    estado: dict[str, Any]
    #: Sem letra: sensibilidade e curvas de uso. Com letra: varredura daquela entrada.
    letra: str | None = None


class FotoDeMontagem(BaseModel):
    grafo: dict[str, Any]
    valores: dict[str, FiniteFloat | None]
    alvo: str | None = None
    adotado: FiniteFloat | None = None
    casos: dict[str, Any] | None = None


class PedidoDeComparacao(BaseModel):
    parte: str = "solidos"
    a: FotoDeMontagem
    b: FotoDeMontagem
    unidades: list[str]


class LinhaDaComparacao(BaseModel):
    rotulo: str
    a: str
    b: str
    diferenca: str


class Comparacao(BaseModel):
    linhas: list[LinhaDaComparacao]


class PesoNaResposta(BaseModel):
    letra: str
    nome: str
    valor: str
    sobe: float | None
    desce: float | None
    manda_depois: str | None


class SerieDeExploracao(BaseModel):
    nome: str
    pontos: list[tuple[float, float]]


class GraficoDeExploracao(BaseModel):
    x: str
    y: str
    series: list[SerieDeExploracao]


class EntradaDeVarredura(BaseModel):
    chave: str
    nome: str
    texto: str


class Exploracao(BaseModel):
    alvo: str = ""
    pesos: list[PesoNaResposta] = Field(default_factory=list)
    quase_nada: list[str] = Field(default_factory=list)
    letras: list[EntradaDeVarredura] = Field(default_factory=list)
    curvas_limitadas: bool = False
    uso: GraficoDeExploracao | None = None
    varredura: GraficoDeExploracao | None = None


class ValorComUnidade(BaseModel):
    valor: FiniteFloat
    unidade: str = Field("", max_length=40)


class LimitesDaIncognita(BaseModel):
    de: ValorComUnidade | None = None
    ate: ValorComUnidade | None = None


class FaixaDaFolha(BaseModel):
    """A aba Testar faixa, como a folha a guarda: o resultado desejado e as incógnitas."""

    #: O bloco do resultado; sem ele, o que a folha procura.
    no: str | None = None
    tipo: Literal["igual", "entre", "max", "min"]
    de: ValorComUnidade | None = None
    ate: ValorComUnidade | None = None
    #: As letras tiradas do teste.
    fora: list[str] = Field(default_factory=list)
    limites: dict[str, LimitesDaIncognita] = Field(default_factory=dict)
    #: As duas testadas juntas; em branco, a que falta escolher.
    par: tuple[str, str] | None = None


class PedidoDeExportacao(BaseModel):
    parte: str = "solidos"
    estado: dict[str, Any]
    #: Assunto, subtítulo, fonte e limites da folha de fórmulas, para o memorial dela.
    identificacao: dict[str, str] | None = None
    faixa: FaixaDaFolha | None = None
