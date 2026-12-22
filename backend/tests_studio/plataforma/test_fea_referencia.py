"""Casos de referência dos Resultados do SolidWorks: a versão atual tem de dar os números das fórmulas."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from app.calculo.fea import referencia
from tests_studio import gerar_casos_fea


@pytest.mark.parametrize("pasta", referencia.casos(), ids=lambda p: p.name)
def test_caso_de_referencia_atende(pasta: Path) -> None:
    caso = referencia.rodar(pasta)
    assert not caso.erro
    falhas = [f"{x.o_que}: esperado {x.esperado}, obtido {x.obtido}" for x in caso.itens if not x.atende]
    assert caso.itens and not falhas, falhas


def test_ha_os_quatro_casos() -> None:
    assert [p.name for p in referencia.casos()] == ["barra-em-ciclos", "barra-em-fadiga", "placa-com-furo", "viga-em-balanco"]


def test_arquivos_guardados_sao_os_do_gerador(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Os arquivos do repositório saem das fórmulas documentadas no gerador, sem retoque."""
    monkeypatch.setattr(gerar_casos_fea, "PASTA", tmp_path)
    gerar_casos_fea.placa_com_furo()
    gerar_casos_fea.viga_em_balanco()
    gerar_casos_fea.barra_em_ciclos()
    gerar_casos_fea.barra_em_fadiga()
    for pasta in referencia.casos():
        novos = {p.name: p.read_bytes() for p in (tmp_path / pasta.name).iterdir()}
        guardados = {p.name: p.read_bytes() for p in pasta.iterdir()}
        assert novos.keys() == guardados.keys()
        diferentes = [n for n in novos if novos[n].replace(b"\r\n", b"\n") != guardados[n].replace(b"\r\n", b"\n")]
        assert not diferentes, diferentes


def test_numero_fora_da_tolerancia_nao_atende(tmp_path: Path) -> None:
    pasta = tmp_path / "viga"
    shutil.copytree(referencia.PASTA / "viga-em-balanco", pasta)
    caso = json.loads((pasta / "caso.json").read_text(encoding="utf-8"))
    caso["esperado"][0]["valor"] *= 1.01
    caso["esperado"][3]["texto"] = "FAIL"
    (pasta / "caso.json").write_text(json.dumps(caso), encoding="utf-8")
    r = referencia.rodar(pasta)
    assert not r.atende and [x.atende for x in r.itens] == [False, True, True, False, True]
    assert r.itens[0].desvio_pct == pytest.approx(-100 * 0.01 / 1.01, rel=1e-6)


def test_verificacao_do_programa_junta_os_casos() -> None:
    v = referencia.verificar_programa()
    assert v.atende and len(v.casos) == 4 and v.revisao_das_regras


def test_memorial_traz_a_verificacao_do_programa() -> None:
    from io import BytesIO

    from docx import Document

    from app.calculo.fea import analise, memorial

    estudo, carregar, _ = referencia.montar(referencia.PASTA / "viga-em-balanco")
    doc = Document(BytesIO(memorial.word(estudo, analise.analisar(estudo, carregar), carregar)))
    tabela = next(t for t in doc.tables if t.rows[0].cells[0].text == "Caso" and t.rows[0].cells[1].text == "O que se confere")
    assert len(tabela.rows) == 1 + sum(len(c.itens) for c in referencia.verificar_programa().casos)
    assert any("Todos deram os números esperados" in p.text for p in doc.paragraphs)
