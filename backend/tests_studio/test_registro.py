"""Registro do servidor (E8): arquivo na pasta de dados, tempo de cada chamada e erros com traceback."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import registro


def test_chamada_leva_server_timing_e_lenta_vai_ao_registro(cliente: TestClient, dados_do_studio: Path,
                                                             monkeypatch: pytest.MonkeyPatch) -> None:
    r = cliente.get("/api/v1/system/health")
    assert r.headers["Server-Timing"].startswith("app;dur=")
    monkeypatch.setattr(registro, "LIMITE_LENTO_S", 0.0)
    cliente.get("/api/v1/system/engine")
    linhas = cliente.get("/api/v1/system/log").json()
    assert linhas["arquivo"] == str(dados_do_studio / "logs" / "studio.log")
    assert any("Lento: GET /api/v1/system/engine" in linha for linha in linhas["linhas"])


def test_erro_nao_tratado_vai_ao_registro_com_traceback(dados_do_studio: Path) -> None:
    from app.main import criar_app

    app = criar_app()

    def quebra() -> None:
        raise RuntimeError("defeito de teste")

    app.add_api_route("/api/v1/quebra", quebra)
    app.router.routes.insert(0, app.router.routes.pop())  # antes da rota que entrega a tela
    with TestClient(app, raise_server_exceptions=False) as c:
        assert c.get("/api/v1/quebra").status_code == 500
    texto = registro.arquivo(dados_do_studio).read_text(encoding="utf-8")
    assert "Erro em GET /api/v1/quebra" in texto and "RuntimeError: defeito de teste" in texto
