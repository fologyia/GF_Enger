"""A peça do GB CAD: a lista de operações que a refaz, em milímetros. O desenho em si roda no navegador."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.projetos import ResumoDeDocumento

GBCAD_PART = "gbcad_part"
#: O arquivo STEP de uma peça importada: um documento imutável do projeto, com o sha256 no nome.
GBCAD_FILE = "gbcad_file"
#: O último resultado da simulação de uma peça, com o id dela em ``peca``.
GBCAD_RESULT = "gbcad_result"
NOMES = {GBCAD_PART: "Peça do GB CAD"}
NOMES_DE_ARQUIVO = {GBCAD_FILE: "Arquivo do GB CAD", GBCAD_RESULT: "Resultado do GB CAD"}

type Vetor = tuple[float, float, float]
type Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
type Medida = Annotated[float, Field(ge=-1e6, le=1e6, allow_inf_nan=False)]
type Finito = Annotated[float, Field(ge=-1e12, le=1e12, allow_inf_nan=False)]
type Positivo = Annotated[float, Field(gt=0, le=1e12, allow_inf_nan=False)]


class _Fixo(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RefDeFace(_Fixo):
    """Uma face guardada pela origem: a operação e a curva do esboço que a criaram."""

    nome: str = Field(min_length=1, max_length=20_000)
    origem: list[str] = Field(min_length=1, max_length=500)
    quantas: int = Field(ge=1, le=100_000)
    vizinhos: str = Field(max_length=200_000)
    lugar: list[int | None] = Field(max_length=3)
    principal: int | None = Field(default=None, ge=0, le=2)


class PlanoBase(_Fixo):
    tipo: Literal["base"] = "base"
    base: Literal["frente", "topo", "direita"]
    afastamento: Medida = 0


class PlanoNaFace(_Fixo):
    tipo: Literal["face"] = "face"
    face: RefDeFace
    #: O eixo horizontal do esboço quando ele foi criado.
    x: Vetor
    afastamento: Medida = 0


class Referencia(_Fixo):
    """Uma curva de construção do esboço que acompanha a aresta que a face divide com ``outra``."""

    curva: str = Field(max_length=40)
    outra: str = Field(max_length=20_000)
    i: int = Field(ge=0)
    n: int = Field(ge=1)


class _Operacao(_Fixo):
    id: str = Field(pattern=r"^[A-Z][0-9]{1,6}$")
    nome: str = Field(default="", max_length=120)
    suprimida: bool = False


class Extrusao(_Operacao):
    tipo: Literal["extrusao"] = "extrusao"
    corta: bool = False
    plano: Annotated[PlanoBase | PlanoNaFace, Field(discriminator="tipo")]
    #: O esboço do editor de Desenhar seção, com cotas e restrições.
    esboco: dict[str, Any]
    referencias: list[Referencia] = Field(default=[], max_length=2000)
    fim: Literal["distancia", "meio", "tudo"] = "distancia"
    distancia: Medida = 10
    inverter: bool = False


class Importada(_Operacao):
    tipo: Literal["step"] = "step"
    arquivo: Sha256
    nome_do_arquivo: str = Field(max_length=260)


type Operacao = Annotated[Extrusao | Importada, Field(discriminator="tipo")]


# --------------------------------------------------------------------------- estudo (mm, N e MPa)


class MaterialDaPeca(_Fixo):
    nome: str = Field(default="", max_length=160)
    E_MPa: Positivo = 200_000
    nu: Annotated[float, Field(ge=0, lt=0.5)] = 0.3
    fy_MPa: Positivo | None = None
    fu_MPa: Positivo | None = None
    densidade_kg_m3: Positivo = 7850
    origem: str = Field(default="", max_length=300)


class ApoioDaPeca(_Fixo):
    """``fixo`` prende tudo; ``deslizante`` só impede sair da face ou entrar nela; ``direcoes`` prende X, Y e Z à escolha."""

    id: str = Field(pattern=r"^A[0-9]{1,4}$")
    nome: str = Field(default="", max_length=120)
    faces: list[RefDeFace] = Field(default=[], max_length=200)
    tipo: Literal["fixo", "deslizante", "direcoes"] = "fixo"
    direcoes: tuple[bool, bool, bool] = (True, True, True)


class Carga(_Fixo):
    """``forca``: o total em N, repartido pela área das faces. ``pressao``: em MPa, positiva contra a face."""

    id: str = Field(pattern=r"^C[0-9]{1,4}$")
    nome: str = Field(default="", max_length=120)
    faces: list[RefDeFace] = Field(default=[], max_length=200)
    tipo: Literal["forca", "pressao"] = "forca"
    forca_N: tuple[Finito, Finito, Finito] = (0, 0, 0)
    pressao_MPa: Finito = 0


class Refino(_Fixo):
    id: str = Field(pattern=r"^R[0-9]{1,4}$")
    faces: list[RefDeFace] = Field(default=[], max_length=200)
    tamanho_mm: Positivo = 5


class MalhaDoEstudo(_Fixo):
    #: Vazio: o tamanho sugerido pela tela, a partir da forma da peça.
    tamanho_mm: Positivo | None = None
    refinos: list[Refino] = Field(default=[], max_length=50)


class VerificacaoDoEstudo(_Fixo):
    """O que o memorial precisa além da conta."""

    uso: str = Field(default="", max_length=600)
    combinacoes: str = Field(default="", max_length=600)
    fs_requerido: Positivo = 1.5
    limite_deslocamento_mm: Positivo | None = None
    responsavel: str = Field(default="", max_length=120)


type PesoProprio = Literal["nao", "-x", "+x", "-y", "+y", "-z", "+z"]


class EstudoGbCad(_Fixo):
    """Estática linear de um corpo só. As faces são guardadas pela origem, como nos esboços."""

    material: MaterialDaPeca = MaterialDaPeca()
    apoios: list[ApoioDaPeca] = Field(default=[], max_length=50)
    cargas: list[Carga] = Field(default=[], max_length=50)
    peso_proprio: PesoProprio = "nao"
    malha: MalhaDoEstudo = MalhaDoEstudo()
    verificacao: VerificacaoDoEstudo = VerificacaoDoEstudo()

    @model_validator(mode="after")
    def _numeros(self) -> EstudoGbCad:
        ids = [*(a.id for a in self.apoios), *(c.id for c in self.cargas), *(r.id for r in self.malha.refinos)]
        if len(set(ids)) != len(ids):
            raise ValueError("Dois itens do estudo têm o mesmo número.")
        return self


class PecaGbCad(_Fixo):
    formato: Literal["gbcad/peca/v1"] = "gbcad/peca/v1"
    operacoes: list[Operacao] = Field(default=[], max_length=500)
    #: O número da próxima operação: o de uma apagada não volta, porque o nome das faces depende dele.
    proxima: int = Field(default=1, ge=1, le=999_999)
    estudo: EstudoGbCad = EstudoGbCad()

    @model_validator(mode="after")
    def _numeros(self) -> PecaGbCad:
        ids = [o.id for o in self.operacoes]
        if len(set(ids)) != len(ids):
            raise ValueError("Duas operações têm o mesmo número.")
        if any(int(i[1:]) >= self.proxima for i in ids):
            raise ValueError("O número da próxima operação já foi usado.")
        return self


class ResumoDaPeca(_Fixo):
    """O que a lista mostra, medido no desenho quando a peça foi gravada."""

    lados_mm: Vetor | None = None
    volume_mm3: float = Field(default=0, ge=0, allow_inf_nan=False)
    faces: int = Field(default=0, ge=0)
    corpos: int = Field(default=0, ge=0)
    falhas: int = Field(default=0, ge=0)


class PecaNova(_Fixo):
    nome: str = Field(min_length=1, max_length=200)
    peca: PecaGbCad = PecaGbCad()


class PecaGravada(_Fixo):
    """Gravação com controle de concorrência: ``versao`` é a que a tela leu."""

    versao: int
    nome: str = Field(min_length=1, max_length=200)
    peca: PecaGbCad
    resumo: ResumoDaPeca = ResumoDaPeca()
    #: A imagem da peça para a lista (PNG, JPEG ou WebP em base64); vazio: fica a que estava.
    foto: str = Field(default="", max_length=600_000)


class PecaAberta(BaseModel):
    documento: ResumoDeDocumento
    #: A versão, também aqui, para a gravação automática.
    versao: int
    peca: PecaGbCad
    resumo: ResumoDaPeca
    tem_foto: bool


class PecaNaLista(BaseModel):
    documento: ResumoDeDocumento
    projeto: str
    resumo: ResumoDaPeca
    operacoes: int
    tem_foto: bool


class ArquivoDoGbCad(BaseModel):
    sha256: str
    nome: str
    tamanho: int


# --------------------------------------------------------------------------- simulação


class Motivo(BaseModel):
    """Por que parou. O texto sai da tela, nos dois idiomas."""

    codigo: str
    dados: dict[str, str | float] = {}


class FaceDoDesenho(_Fixo):
    """O que identifica a face do outro lado do STEP: a malha usa outra versão do OpenCASCADE."""

    nome: str = Field(max_length=20_000)
    area_mm2: Positivo
    centro: tuple[Finito, Finito, Finito]


class PedidoDeSimulacao(_Fixo):
    """A tela resolve as faces no desenho aberto e manda a posição de cada uma na lista ``faces``."""

    #: A versão gravada da peça: o estudo é lido dela.
    versao: int
    so_malha: bool = False
    volume_mm3: Positivo
    faces: list[FaceDoDesenho] = Field(min_length=1, max_length=20_000)
    tamanho_mm: Positivo
    #: Id do apoio, da carga ou do refino → posições em ``faces``.
    escolhidas: dict[str, list[Annotated[int, Field(ge=0)]]] = Field(default={}, max_length=200)


type FaseDaSimulacao = Literal["malha", "cargas", "calculo", "leitura", "guardando", "pronta"]


class ResumoDaMalha(BaseModel):
    nos: int
    elementos: int
    equacoes: int
    tamanho_mm: float
    #: Razão de aspecto: 1 é o tetraedro regular.
    ate_3_pct: float
    acima_de_10_pct: float
    pior_razao: float
    pior_ponto: Vetor
    pior_jacobiano: float
    #: Elementos com a aresta curva trocada por reta, porque a curva os virava do avesso.
    endireitados: int = 0
    #: Diferença entre o volume da malha e o do desenho.
    volume_pct: float
    memoria_prevista_MB: float
    tempo_s: float


class ReacaoNoApoio(BaseModel):
    id: str
    forca_N: Vetor


class ResumoDaSimulacao(BaseModel):
    malha: ResumoDaMalha
    tensao_maxima_MPa: float
    ponto_da_tensao: Vetor
    deslocamento_maximo_mm: float
    carga_N: Vetor
    reacao_N: Vetor
    #: O que sobra entre as cargas e as reações, contra a soma das forças aplicadas.
    desequilibrio_pct: float
    #: A mesma resposta refeita pelo programa a partir do deslocamento (``conferencia.py``): energia, força nos nós e tensão.
    energia_pct: float
    forcas_pct: float
    tensoes_pct: float
    apoios: list[ReacaoNoApoio]
    memoria_MB: float
    tempo_s: float


class SimulacaoEmAndamento(BaseModel):
    id: str
    peca: str
    so_malha: bool
    situacao: Literal["executando", "cancelando", "cancelada", "concluida", "falhou"]
    fase: FaseDaSimulacao = "malha"
    falha: Motivo | None = None
    malha: ResumoDaMalha | None = None


class MalhaNaTela(BaseModel):
    """A casca da malha em base64 (float32 e uint32), com a razão de aspecto do elemento de cada triângulo."""

    vertices: str
    triangulos: str
    razao: str


class SituacaoDoSimulador(BaseModel):
    disponivel: bool
    malhador: str = ""
    calculix: str = ""
    #: Quanto uma simulação pode ocupar agora.
    memoria_MB: float


class ItemDoParecer(BaseModel):
    titulo: str
    status: Literal["PASS", "FAIL", "NOT_APPLICABLE", "NOT_EVALUATED"]
    texto: str
    utilizacao: float | None = None
    obrigatoria: bool = True


class ResultadoDaSimulacao(BaseModel):
    #: A forma, a malha, as cargas, os apoios e a rigidez da peça ainda são os da conta.
    atual: bool
    versao_da_peca: int
    em: datetime
    resumo: ResumoDaSimulacao
    #: O estudo a que o parecer se refere: o de agora, se o resultado é atual, ou o da conta.
    estudo: EstudoGbCad
    conclusao: Literal["APROVADO", "REPROVADO", "INCOMPLETO", "BLOQUEADO"]
    texto: str
    fator_de_seguranca: float | None = None
    itens: list[ItemDoParecer]
    hipoteses: list[str]
    programas: dict[str, str]


type GrandezaDaPeca = Literal["tensao_vm", "tensao_p1", "tensao_p3", "ures", "ux", "uy", "uz"]


class PedidoDoCampo(_Fixo):
    grandeza: GrandezaDaPeca = "tensao_vm"
