"""Contratos do registro de cálculos no projeto."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.tempo import Instante


class PedidoDeRegistro(BaseModel):
    versao_documento: int = Field(ge=1)


class ResumoDeRegistro(BaseModel):
    id: str
    documento_id: str
    versao_documento: int
    modulo: str
    capacidade: str
    componente: str
    titulo: str
    status: str
    situacao: Literal["atual", "superado"]
    motivo: str | None
    motivo_codigo: Literal["documento_removido", "versao_atual", "vinculos_pendentes"] | None
    versao_atual: int | None
    criado_em: Instante


class RegistroNoPacote(BaseModel):
    id: str = Field(min_length=1, max_length=36)
    documento_id: str = Field(min_length=1, max_length=32)
    versao_documento: int = Field(ge=1)
    modulo: str = Field(min_length=1, max_length=60)
    capacidade: str = Field(min_length=1, max_length=100)
    componente: str = Field(min_length=1, max_length=200)
    conteudo: dict[str, Any]
    criado_em: Instante


PerfilDoMemorial = Literal["completo", "estrutural", "calculos", "resumo", "outro_documento"]


class IdentificacaoDoMemorial(BaseModel):
    """A capa e o controle do documento (vazio = o do projeto)."""

    titulo: str = Field(default="", max_length=300)
    subtitulo: str = Field(default="", max_length=300)
    codigo: str = Field(default="", max_length=120)
    revisao: str = Field(default="", max_length=40)
    responsavel: str = Field(default="", max_length=200)
    verificador: str = Field(default="", max_length=200)
    aprovador: str = Field(default="", max_length=200)
    situacao: str = Field(default="", max_length=120)
    emissao: str = Field(default="", max_length=40)


class ContextoEstrutural(BaseModel):
    """A "Concepção e análise estrutural" e o fecho da conclusão do memorial, em texto livre."""

    sistema: str = Field(default="", max_length=6000)
    vinculos: str = Field(default="", max_length=6000)
    acoes: str = Field(default="", max_length=6000)
    combinacoes: str = Field(default="", max_length=6000)
    modelo: str = Field(default="", max_length=6000)
    servico: str = Field(default="", max_length=6000)
    validacao: str = Field(default="", max_length=6000)
    conclusao_geral: str = Field(default="", max_length=6000)
    recomendacoes: str = Field(default="", max_length=6000)


class PedidoDoMemorial(BaseModel):
    perfil: PerfilDoMemorial = "completo"
    identificacao: IdentificacaoDoMemorial = Field(default_factory=IdentificacaoDoMemorial)
    contexto: ContextoEstrutural = Field(default_factory=ContextoEstrutural)
    #: Os cálculos a incluir; sem lista, todos os atuais.
    registros: list[str] | None = Field(default=None, max_length=5000)
    #: Guarda estas escolhas no projeto (como o original faz ao gerar).
    gravar: bool | None = None


class OpcoesDoMemorial(BaseModel):
    perfis: dict[str, list[str]]
    secoes: dict[str, str]
    perfil: PerfilDoMemorial
    identificacao: IdentificacaoDoMemorial
    #: O que o projeto preenche quando a identificação fica vazia.
    identificacao_do_projeto: IdentificacaoDoMemorial
    contexto: ContextoEstrutural
    sugestoes: ContextoEstrutural
    registros: list[str] | None
    #: Os campos do cadastro que sairiam "[a preencher]" (as chaves da carteira de projetos).
    a_preencher: list[str]
    tem_modelo: bool
