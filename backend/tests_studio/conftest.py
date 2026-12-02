"""Fixtures dos testes do Studio.

Os testes do Studio usam o núcleo copiado do mesmo jeito que os testes do original
(``tests/conftest.py``): os erros sobem em vez de virar aviso, e nenhum teste grava nos catálogos
do usuário nem no banco de trabalho.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest

from core import diagnostico

Path(__file__).resolve().parent.parent.joinpath("tmp").mkdir(exist_ok=True)


@pytest.fixture(autouse=True)
def _erros_sobem(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(diagnostico.VARIAVEL_MODO, "levantar")


@pytest.fixture(autouse=True)
def _catalogos_do_usuario_isolados(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from core import material_catalog, montador_conjuntos, section_catalog

    monkeypatch.setattr(section_catalog, "ARQUIVO_USUARIO", tmp_path / "perfis_usuario.json")
    monkeypatch.setattr(material_catalog, "ARQUIVO_USUARIO", tmp_path / "materiais_usuario.json")
    monkeypatch.setattr(
        montador_conjuntos, "ARQUIVO_USUARIO", tmp_path / "conjuntos_usuario.json"
    )


@pytest.fixture
def dados_do_studio(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """Pasta de dados e banco do Studio só deste teste."""
    pasta = tmp_path / "studio"
    pasta.mkdir()
    monkeypatch.setenv("GBENGER_DATA_DIR", str(pasta))
    monkeypatch.setenv("GBENGER_DATABASE_URL", f"sqlite:///{pasta / 'studio.sqlite3'}")
    from app.config import settings

    settings.obter.cache_clear()
    yield pasta
    settings.obter.cache_clear()
