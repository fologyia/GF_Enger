"""Catálogo, DXF e salvar/abrir da seção, contra as funções da tela original.

Referências: ``migration/gerar_referencias.py --secoes-entradas`` (``_por_perfil``,
``_ao_escolher_dxf``/``_abrir_dxf``, ``_salvar`` e ``_abrir_salva`` de desenhar_secao_ui.py).
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from paridade import parecido

from app.modules import secoes
from core import section_catalog as catalogo

RAIZ = Path(__file__).resolve().parents[2]
REF = json.loads((RAIZ / "fixtures/referencias/secoes_entradas.json").read_text(encoding="utf-8"))
_vazio = secoes.esboco_vazio()


def _em_json(valor: object) -> object:
    return json.loads(json.dumps(valor))


@pytest.mark.parametrize("ref", REF["perfis"], ids=[p["nome"] for p in REF["perfis"]])
def test_perfil_do_catalogo_entra_como_na_tela(ref: dict) -> None:
    antes = None if ref["antes"] == _em_json(_vazio) else ref["antes"]
    esboco, aviso = secoes.por_perfil(antes, ref["nome"], ref["lado"])
    assert _em_json(esboco) == ref["esboco"]
    assert aviso == ref["aviso"]


def test_dxf_le_camadas_e_abre_como_na_tela() -> None:
    dxf = REF["dxf"]
    conteudo = (RAIZ / dxf["arquivo"]).read_bytes()
    assert secoes.camadas_do_dxf(conteudo) == dxf["camadas"]
    for leitura in dxf["leituras"]:
        esboco, aviso = secoes.abrir_dxf(
            "secao_chapa_furada.dxf", conteudo, leitura["usar"], leitura["origem"]
        )
        assert _em_json(esboco) == leitura["esboco"]
        assert aviso == leitura["aviso"]


def test_salvar_e_reabrir_do_catalogo_como_na_tela() -> None:
    ref = REF["salvar"]
    assert secoes.salvar_no_catalogo("Chapa furada de teste", ref["esboco_salvo"]) == ref["erro"]
    item = catalogo.obter("Chapa furada de teste")
    perfil = item.perfil.__dict__ if hasattr(item.perfil, "__dict__") else item.perfil
    assert parecido(_em_json(perfil), ref["perfil"])
    assert "Chapa furada de teste" in secoes.salvas()
    esboco, configuracoes, aviso = secoes.abrir_salva("Chapa furada de teste")
    assert parecido(_em_json(esboco), ref["reaberto"])
    assert configuracoes == [] and aviso == ""
    assert secoes.salvar_no_catalogo(secoes.perfis()[0], ref["esboco_salvo"]) == ref["repetido"]
