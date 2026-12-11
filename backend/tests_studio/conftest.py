"""Fixtures dos testes do Studio.

Os testes do Studio usam o núcleo copiado do mesmo jeito que os testes do original
(``tests/conftest.py``): os erros sobem em vez de virar aviso, e nenhum teste grava nos catálogos
do usuário, na pasta de dados do Studio ou no banco de trabalho — cada teste tem os seus.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from core import diagnostico

Path(__file__).resolve().parent.parent.joinpath("tmp").mkdir(exist_ok=True)


@pytest.fixture(autouse=True)
def _erros_sobem(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(diagnostico.VARIAVEL_MODO, "levantar")


@pytest.fixture(autouse=True)
def dados_do_studio(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """Pasta de dados, banco e catálogos do usuário só deste teste."""
    from app.calculo import nucleo
    from app.config import settings
    from app.repositories import banco
    from core import material_catalog, montador_conjuntos, section_catalog

    pasta = tmp_path / "studio"
    pasta.mkdir()
    monkeypatch.setenv("GBENGER_DATA_DIR", str(pasta))
    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "todos")
    monkeypatch.setenv("GBENGER_MODO_DE_ACESSO", "local")
    monkeypatch.delenv("GBENGER_DATABASE_URL", raising=False)
    for modulo, nome in (
        (section_catalog, "perfis_usuario.json"),
        (material_catalog, "materiais_usuario.json"),
        (montador_conjuntos, "conjuntos_usuario.json"),
    ):
        monkeypatch.setattr(modulo, "ARQUIVO_USUARIO", pasta / "catalogos" / nome)
    settings.obter.cache_clear()
    banco.motor.cache_clear()
    monkeypatch.setattr(nucleo, "_preparado", False)
    yield pasta
    settings.obter.cache_clear()
    banco.motor.cache_clear()


@pytest.fixture
def cliente(dados_do_studio: Path) -> Iterator[TestClient]:
    from app.main import criar_app

    with TestClient(criar_app(), base_url="http://127.0.0.1", client=("127.0.0.1", 50000)) as c:
        yield c
