"""Testar o desenho (até onde vai, varredura, regras, configurações) contra a tela original.

Referências: ``migration/gerar_referencias.py --secoes-teste``.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import pytest

from app.calculo import secoes

REF = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_teste.json").read_text(
        encoding="utf-8"
    )
)
SITUACAO = ("Parede mais fina agora", "O desenho de agora já não passa", "O esboço ainda tem")


def _parecido(a: object, b: object) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_parecido(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_parecido(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, float) and isinstance(b, float):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)
    return a == b


@pytest.mark.parametrize("ref", REF["casos"], ids=[c["nome"] for c in REF["casos"]])
def test_teste_do_desenho_igual_ao_da_tela(ref: dict) -> None:
    r = secoes.teste_do_desenho(ref["esboco"], ref["configuracoes"])
    textos = ref["textos"]
    assert [s["texto"] for s in r["situacao"]] == [
        x["texto"] for x in textos if x["texto"].startswith(SITUACAO)
    ]
    assert [f["texto"] for f in r["faixas"]] == [
        x["texto"] for x in textos if x["tipo"] == "markdown" and x["texto"][:3] == "**" + x["texto"][2:3] and " mm: " in x["texto"]
    ]
    numeros = [v for f in r["faixas"] for v in (f["de"], f["ate"], f["passo"])]
    assert numeros == [n["valor"] for n in ref["faixas"]]
    assert [x["texto"] for x in r["avaliacao_das_regras"]] == [
        x["texto"] for x in textos if x["texto"].startswith("- `")
    ]
    if r["fora"]:
        assert r["fora"] in [x["texto"] for x in textos]
    if r["letras"]:
        assert r["configuracoes"]["resultado"] == ref["tabelas"][0]
    else:
        assert secoes.SEM_LETRAS in [x["texto"] for x in textos]
    for letra, esperado in ref.get("varreduras", {}).items():
        assert _parecido(secoes.varredura(ref["esboco"], letra)["pontos"], esperado)


def test_faixa_e_regras_como_na_tela() -> None:
    faixa = REF["faixa"]
    assert secoes.mudar_faixa(faixa["base"], "d", 3.0, 15.0, 0.5) == faixa["ok"]
    with pytest.raises(ValueError) as erro:
        secoes.mudar_faixa(faixa["base"], "d", 9.0, 5.0, 0.5)
    assert str(erro.value) == faixa["aviso"]
    for texto, esperado in REF["regras"].items():
        if esperado["aviso"]:
            with pytest.raises(ValueError) as erro:
                secoes.aplicar_regras(faixa["base"], texto)
            assert str(erro.value) == esperado["aviso"]
        else:
            assert secoes.aplicar_regras(faixa["base"], texto) == esperado["esboco"]
