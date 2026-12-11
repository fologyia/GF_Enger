"""Contratos de sessão, preferências e administração."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints

type Papel = Literal["admin", "usuario"]
type Idioma = Literal["pt-BR", "en"]
type Politica = Literal["todos", "por_conta"]
type Email = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")]


class Credenciais(BaseModel):
    email: Email
    senha: SecretStr


class ContaNova(Credenciais):
    papel: Papel = "usuario"


class ContaPublica(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    papel: Papel
    idioma: Idioma | None


class SessaoPublica(BaseModel):
    conta: ContaPublica
    local: bool


class PreferenciaDeIdioma(BaseModel):
    idioma: Idioma | None


class ConfiguracaoDeLiberacao(BaseModel):
    politica: Politica


class ModulosLiberados(BaseModel):
    modulos: list[str] = Field(max_length=128)


class ContaAdministrada(ContaPublica):
    modulos: list[str]


class QuadroDeContas(ConfiguracaoDeLiberacao):
    contas: list[ContaAdministrada]
