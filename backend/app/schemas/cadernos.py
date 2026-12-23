"""O caderno de Cálculos. A conta é feita no navegador; aqui ele só é guardado."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, JsonValue, StringConstraints

from app.schemas.tempo import Instante

Nome = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Pasta = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]


class LinhaDoCaderno(BaseModel):
    """Uma conta, um título ou um comentário, na escrita neutra (ponto nos decimais)."""

    id: str = Field(min_length=1, max_length=40)
    texto: str = Field(max_length=4000)
    casas: int | None = Field(default=None, ge=0, le=12)


class ConteudoDoCaderno(BaseModel):
    versao: Literal[1] = 1
    contas: list[LinhaDoCaderno] = Field(default=[], max_length=3000)
    #: Estudos e tabelas, na ordem da tela.
    blocos: list[dict[str, JsonValue]] = Field(default=[], max_length=200)


class ResumoDoCaderno(BaseModel):
    """O resultado que aparece na lista, já escrito: "flecha", "13,02 mm"."""

    nome: str = Field(max_length=120)
    valor: str = Field(max_length=120)


class NovoCaderno(BaseModel):
    nome: Nome
    pasta: Pasta = ""
    conteudo: ConteudoDoCaderno
    resumo: ResumoDoCaderno | None = None


class SalvarCaderno(NovoCaderno):
    #: A versão que a tela abriu. Outra tela salvou depois: o pedido volta com 409.
    versao: int = Field(ge=1)


class MudarCaderno(BaseModel):
    """O nome ou a pasta, sem mexer nas contas."""

    nome: Nome | None = None
    pasta: Pasta | None = None


class CadernoNaLista(BaseModel):
    id: str
    nome: str
    pasta: str
    resumo: ResumoDoCaderno | None
    versao: int
    criado_em: Instante
    atualizado_em: Instante


class Caderno(CadernoNaLista):
    conteudo: ConteudoDoCaderno


# ------------------------------------------------------------------ a planilha que se baixa

NomeDeAba = Annotated[str, StringConstraints(min_length=1, max_length=31, pattern=r"^[^\[\]:*?/\\]+$")]


class CelulaDaPlanilha(BaseModel):
    """Uma célula: o valor e, quando é conta, a fórmula do Excel sem o "="."""

    l: int = Field(ge=1, le=60_000)
    c: int = Field(ge=0, le=400)
    v: bool | int | float | str | None = None
    f: str | None = Field(default=None, max_length=8000)
    n: str | None = Field(default=None, max_length=80)
    e: Literal["titulo", "secao", "cabeca", "nota", "dado", "conta", "total", "porCima"] | None = None


class FolhaDaPlanilha(BaseModel):
    nome: NomeDeAba
    larguras: list[float] = Field(max_length=401)
    celulas: list[CelulaDaPlanilha] = Field(max_length=1_000_000)
    congelar: int | None = Field(default=None, ge=1, le=20)
    filtro: str | None = Field(default=None, pattern=r"^[A-Z]{1,3}\d{1,6}:[A-Z]{1,3}\d{1,6}$")
    cores: str | None = Field(default=None, pattern=r"^[A-Z]{1,3}\d{1,6}:[A-Z]{1,3}\d{1,6}$")


class NomeDaPlanilha(BaseModel):
    nome: str = Field(min_length=1, max_length=200, pattern=r"^\w+$")
    onde: str = Field(max_length=120)


class PlanilhaDoCaderno(BaseModel):
    nome: Nome
    folhas: list[FolhaDaPlanilha] = Field(min_length=1, max_length=250)
    nomes: list[NomeDaPlanilha] = Field(default=[], max_length=3000)


# ------------------------------------------------------------------ a planilha que se abre


class CelulaLida(BaseModel):
    l: int
    c: int
    #: O valor que o Excel mostrava. Data é o número do dia, com `d`.
    v: bool | int | float | str | None
    f: str | None = None
    n: str | None = None
    d: bool = False


class AbaLida(BaseModel):
    nome: str
    celulas: list[CelulaLida]


class PlanilhaLida(BaseModel):
    nome: str
    abas: list[AbaLida]
    nomes: list[NomeDaPlanilha]
