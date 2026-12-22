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
