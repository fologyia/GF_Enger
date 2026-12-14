"""Contratos das páginas da Estrutura metálica feitas no molde ``components/pagina_padrao`` do
original (campos com ajuda, um esquema, grupos de verificações, memorial e registro): Contenção
lateral, Forças localizadas, Monovia, Viga mista, Aberturas na alma e Terças."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.projetos import ResumoDeDocumento


class LinhaResumida(BaseModel):
    """Uma linha da tabela resumida do original: as cinco colunas já em texto e, para o expansor,
    a fórmula e o item da norma."""

    verificacao: str
    solicitante: str
    resistente: str
    aproveitamento: str
    status: str
    formula: str = ""
    referencia: str = ""


class GrupoDeVerificacoes(BaseModel):
    nome: str
    linhas: list[LinhaResumida]


class FiguraDaPagina(BaseModel):
    titulo: str
    svg: str
    dados: dict[str, Any] | None = None


class BarraDoAproveitamento(BaseModel):
    nome: str
    valor: float
    status: str


class ResultadoPadrao(BaseModel):
    erros: list[str] = Field(default_factory=list)
    calculado: bool = False
    situacao: str = ""
    aproveitamento: float | Literal["∞"] = 0.0
    governa: str | None = None
    frase: str = ""
    avisos: list[str] = Field(default_factory=list)
    grupos: list[GrupoDeVerificacoes] = Field(default_factory=list)
    figuras: list[FiguraDaPagina] = Field(default_factory=list)
    #: As barras do "Gráfico do aproveitamento" (as mesmas do memorial), da maior para a menor.
    grafico: list[BarraDoAproveitamento] = Field(default_factory=list)


class CatalogoPadrao(BaseModel):
    #: A entrada do original (os valores de partida da página).
    padrao: dict[str, Any]
    #: As listas dos campos de escolha (``perfil:<família>`` para as bitolas de cada família).
    opcoes: dict[str, list[str]]


class ResumoPadrao(BaseModel):
    situacao: str
    aproveitamento: float | Literal["∞"]
    titulo: str


class CalculoPadraoGravado(BaseModel):
    documento: ResumoDeDocumento
    entrada: dict[str, Any]
    resumo: ResumoPadrao | None
    registro_ids: list[str] = Field(default_factory=list)


class CalculosPadraoDoProjeto(BaseModel):
    calculos: list[CalculoPadraoGravado]
