# Derivado de tests/test_robustez.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 7 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Contenção de falhas: a página segue, um aviso discreto no fim e o detalhe no diagnóstico."""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import pytest

from core import diagnostico as dg

RAIZ = Path(__file__).resolve().parent.parent


@pytest.fixture
def contido(monkeypatch, banco_isolado):
    """Modo de quem usa o programa: a falha é contida (os testes, por padrão, levantam)."""
    monkeypatch.delenv(dg.VARIAVEL_MODO, raising=False)
    return banco_isolado


def _falha(mensagem: str = "boom") -> ZeroDivisionError:
    try:
        1 / 0  # noqa: B018
    except ZeroDivisionError as erro:
        erro.args = (mensagem,)
        return erro
    raise AssertionError


# ------------------------------------------------------------------ núcleo
def test_referencia_e_estavel_e_aponta_o_lugar_do_codigo():
    a, b = _falha("um"), _falha("outro")
    assert dg.referencia_da_falha(a) == dg.referencia_da_falha(b)  # mesmo lugar, mesma ref.
    try:
        int("x")
    except ValueError as outra:
        assert dg.referencia_da_falha(outra) != dg.referencia_da_falha(a)
    ocorrencia = dg.ocorrencia_de_falha("Página › seção", a)
    assert len(ocorrencia.referencia) == 6 and ocorrencia.tipo == dg.TIPO_FALHA
    assert ocorrencia.resumo.startswith("ZeroDivisionError em tests/test_robustez.py:")
    assert "Traceback" in ocorrencia.detalhe


def test_gravar_ler_girar_e_nunca_levantar(tmp_path, monkeypatch):
    destino = tmp_path / "diag"
    for i in range(3):
        assert dg.gravar(dg.ocorrencia_de_conferencia(f"origem {i}", "x"), destino=destino)
    lidas = dg.ler(destino=destino)
    assert [o["origem"] for o in lidas] == ["origem 0", "origem 1", "origem 2"]
    monkeypatch.setattr(dg, "TAMANHO_MAXIMO", 10)
    for i in range(6):
        dg.gravar(dg.ocorrencia_de_conferencia(f"giro {i}", "x"), destino=destino)
    arquivos = sorted(p.name for p in destino.iterdir())
    assert arquivos == [dg.NOME_ARQUIVO, *(f"{dg.NOME_ARQUIVO}.{n}" for n in (1, 2, 3))]
    arquivo_no_lugar_da_pasta = tmp_path / "arquivo"
    arquivo_no_lugar_da_pasta.write_text("não é pasta")
    assert (
        dg.gravar(dg.ocorrencia_de_conferencia("o", "x"), destino=arquivo_no_lugar_da_pasta)
        is False
    )
    assert dg.ler(destino=tmp_path / "nada") == []


def test_pasta_do_diagnostico_fica_ao_lado_do_banco(banco_isolado):
    assert dg.pasta() == banco_isolado.parent / dg.NOME_PASTA


def test_numeros_invalidos_em_valores_aninhados():
    @dataclass
    class R:
        a: float
        b: list

    valor = {"ok": 1.0, "bool": True, "lista": [1, math.nan], "r": R(math.inf, [2.0])}
    assert dg.numeros_invalidos(valor) == ["lista[1]", "r.a"]
    assert dg.numeros_invalidos({"x": 1, "y": "nan"}) == []


def test_modo_levantar_vem_do_ambiente(monkeypatch):
    monkeypatch.setenv(dg.VARIAVEL_MODO, "levantar")
    assert dg.levantar_erros()
    monkeypatch.delenv(dg.VARIAVEL_MODO)
    assert not dg.levantar_erros()


# ------------------------------------------------------------------ interface




















