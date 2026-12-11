"""Configuração do backend, lida do ambiente (prefixo ``GBENGER_``)."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

VERSAO_DO_APP = "0.1.0"


def _pasta_padrao() -> Path:
    """Pasta de dados do usuário: ``%LOCALAPPDATA%\\GBEngerStudio`` no Windows, ``~/.gbenger-studio``
    nos outros sistemas. Nunca a pasta do programa antigo."""
    local = os.environ.get("LOCALAPPDATA")
    if local:
        return Path(local) / "GBEngerStudio"
    return Path.home() / ".gbenger-studio"


class Configuracao(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="GBENGER_", env_file=".env", extra="ignore")

    data_dir: Path = Field(default_factory=_pasta_padrao)
    #: Vazio: SQLite dentro de ``data_dir``. PostgreSQL: ``postgresql+psycopg://...``.
    database_url: str = ""
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    #: Tamanho máximo de arquivo enviado (bytes).
    max_upload: int = 20 * 1024 * 1024
    modo_de_acesso: Literal["local", "online"] = "local"
    politica_de_modulos: Literal["todos", "por_conta"] = "todos"

    @property
    def url_do_banco(self) -> str:
        if self.database_url:
            return self.database_url
        return f"sqlite:///{(self.data_dir / 'studio.sqlite3').as_posix()}"


@lru_cache
def obter() -> Configuracao:
    configuracao = Configuracao()
    configuracao.data_dir.mkdir(parents=True, exist_ok=True)
    return configuracao
