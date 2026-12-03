"""Propriedades de referência dos modelos originais de Desenhar seção."""

import json
from dataclasses import asdict
from pathlib import Path

import numpy as np
import pytest

from core import esboco as eb
from core import esboco_regioes as er
from core import secao_desenhada as sd

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_desenhadas.json"
MODELOS = json.loads(REFERENCIA.read_text(encoding="utf-8"))["modelos"]


def test_referencia_cobre_todo_o_catalogo_de_modelos() -> None:
    assert [m["id"] for m in MODELOS] == [m.id for m in sd.MODELOS]


@pytest.mark.parametrize("ref", MODELOS, ids=[m["id"] for m in MODELOS])
def test_modelo_reproduz_as_propriedades_do_original(ref: dict) -> None:
    modelo = sd.MODELOS_POR_ID[ref["id"]]
    assert modelo.nome == ref["nome"]
    partes = sd.partes_do_modelo(modelo.id, ref["medidas"])
    regioes = er.Regioes(eb.Sistema(eb.esboco_das_partes(partes)))
    problemas = [{"mensagem": p.mensagem, "onde": p.onde} for p in regioes.problemas]
    assert problemas == ref["problemas"]
    regioes_de_aco = regioes.partes(regioes.q_base) if regioes.ok else []
    assert len(regioes_de_aco) == ref["partes"]
    if not regioes_de_aco:
        return
    props = asdict(sd.analisar(regioes_de_aco).prop)
    esperado = dict(ref["malha"])
    angulo = (props.pop("angulo") - esperado.pop("angulo") + 90) % 180 - 90
    assert angulo == pytest.approx(0, abs=1e-7)  # o mesmo eixo pode apontar em sentidos opostos
    assert props == pytest.approx(esperado, rel=1e-6, abs=1e-7)
    exatas = regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas
    for chave, esperado in ref["exatas"].items():
        assert getattr(exatas, chave)[0] == pytest.approx(esperado, rel=1e-8, abs=1e-7)
