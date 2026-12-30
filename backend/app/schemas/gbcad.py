"""A peça do GB CAD: a lista de operações que a refaz, em milímetros. O desenho em si roda no navegador."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.projetos import ResumoDeDocumento

GBCAD_PART = "gbcad_part"
#: O arquivo STEP de uma peça importada: um documento imutável do projeto, com o sha256 no nome.
GBCAD_FILE = "gbcad_file"
NOMES = {GBCAD_PART: "Peça do GB CAD"}
NOMES_DE_ARQUIVO = {GBCAD_FILE: "Arquivo do GB CAD"}

type Vetor = tuple[float, float, float]
type Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
type Medida = Annotated[float, Field(ge=-1e6, le=1e6, allow_inf_nan=False)]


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


class PecaGbCad(_Fixo):
    formato: Literal["gbcad/peca/v1"] = "gbcad/peca/v1"
    operacoes: list[Operacao] = Field(default=[], max_length=500)
    #: O número da próxima operação: o de uma apagada não volta, porque o nome das faces depende dele.
    proxima: int = Field(default=1, ge=1, le=999_999)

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
