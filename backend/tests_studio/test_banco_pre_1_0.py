"""Antes da 1.0, banco local com estrutura antiga é descartado (guardado) e recomeça."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.config import settings
from app.repositories import banco


def test_estrutura_nova_recomeca_e_guarda_o_antigo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    configuracao = settings.Configuracao(data_dir=tmp_path, database_url="")

    def obter() -> settings.Configuracao:
        return configuracao

    obter.cache_clear = lambda: None  # type: ignore[attr-defined]  # o conftest limpa o cache no fim
    monkeypatch.setattr(settings, "obter", obter)
    banco.motor.cache_clear()
    banco.criar_tabelas()
    arquivo = tmp_path / "studio.sqlite3"
    assert arquivo.is_file() and (tmp_path / "esquema.txt").read_text(encoding="utf-8") == banco.assinatura_do_esquema()

    banco.criar_tabelas()  # mesma estrutura: nada muda
    assert not (tmp_path / "descartados").exists()

    (tmp_path / "esquema.txt").write_text("estrutura-antiga")
    banco.criar_tabelas()
    guardados = list((tmp_path / "descartados").glob("studio-*.sqlite3"))
    assert len(guardados) == 1 and arquivo.is_file()
    banco.motor.cache_clear()
