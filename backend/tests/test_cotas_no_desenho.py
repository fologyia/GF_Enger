# Derivado de tests/test_cotas_no_desenho.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 19 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Medidas editadas no desenho: toda letra ligada a um campo real, e a edição chega no cálculo."""

from __future__ import annotations

import re
from pathlib import Path
from unittest import mock
from xml.etree import ElementTree

import pytest

from core import cotas_dos_desenhos as cd
from core import elementos_catalogo as cat
from core.elementos_base import Metrica, calcular_caso

COM_COTAS = sorted(cd.COTAS)


def _textos(svg: str) -> set[str]:
    return set(re.findall(r">([^<>]+)</text>", svg))


def _alvos(mapa) -> tuple:
    return mapa if isinstance(mapa, tuple) else (mapa,)


def _valores(caso) -> dict:
    return {**caso.padroes()}


# ---------------------------------------------------------------------------
# O mapa
# ---------------------------------------------------------------------------


def test_quase_todo_caso_tem_medida_no_desenho():
    """De fora ficam o equilíbrio, com prancheta própria, e os casos feitos só de tabelas."""
    sem_cota = set(cat.CASOS) - set(cd.COTAS)
    assert sem_cota <= {
        "equilibrio_peca",
        "trelica_plana",
        "secao_montada",
        "desbalanceamento",
    }




@pytest.mark.parametrize("caso_id", COM_COTAS)
def test_rotulo_duplo_tem_uma_letra_para_cada_campo(caso_id):
    for rotulo, mapa in cd.COTAS[caso_id].items():
        if isinstance(mapa, tuple):
            assert len(rotulo.split(",")) == len(mapa), rotulo










def test_campo_escondido_fica_so_como_letra():
    caso = cat.CASOS["chaveta"]
    valores = _valores(caso)
    assert valores["dimensoes"] != "Informar"
    alvos = [c.alvo for c in cd.cotas_do_caso(caso, valores)]
    assert "b_mm" not in alvos and "d_mm" in alvos
    valores["dimensoes"] = "Informar"
    assert "b_mm" in [c.alvo for c in cd.cotas_do_caso(caso, valores)]


def test_celula_so_vale_enquanto_a_linha_for_daquele_tipo():
    caso = cat.CASOS["viga_reacoes"]
    valores = _valores(caso)
    assert any(c.letra == "q" for c in cd.cotas_do_caso(caso, valores))
    valores["cargas"] = ({"tipo": "Concentrada", "x1_m": 1.0, "valor": 5.0},)
    assert not any(c.letra == "q" for c in cd.cotas_do_caso(caso, valores))


def test_linha_que_nao_existe_fica_de_fora():
    caso = cat.CASOS["barra_axial"]
    valores = _valores(caso)
    valores["trechos"] = valores["trechos"][:1]
    assert not any(c.letra == "L₂" for c in cd.cotas_do_caso(caso, valores))


def test_valor_aceito_confere_a_faixa_e_o_inteiro():
    caso = cat.CASOS["chapa_furo"]
    cotas = {c.alvo: c for c in cd.cotas_do_caso(caso, _valores(caso))}
    assert cd.valor_aceito(cotas["b_mm"], 120.0) == (120.0, "")
    valor, motivo = cd.valor_aceito(cotas["b_mm"], -3.0)
    assert valor is None and "mínimo" in motivo
    valor, motivo = cd.valor_aceito(cotas["b_mm"], "abc")
    assert valor is None and "número" in motivo
    motor = {
        c.alvo: c for c in cd.cotas_do_caso(cat.CASOS["corrente"], _valores(cat.CASOS["corrente"]))
    }
    assert isinstance(cd.valor_aceito(motor["z1"], 21.0)[0], int)


# ---------------------------------------------------------------------------
# A edição chega no cálculo
# ---------------------------------------------------------------------------
















def test_mudancas_mostram_o_que_mais_andou():
    antes = {"Força": (100.0, "kN"), "Tensão": (80.0, "MPa"), "Igual": (5.0, "mm"), "FS": (2.0, "")}
    agora = [
        Metrica("Situação", "Isostática"),
        Metrica("Força", 150.0, "kN"),
        Metrica("Tensão", 76.0, "MPa"),
        Metrica("Igual", 5.0000001, "mm"),
        Metrica("Nova", 1.0, "mm"),
    ]
    achadas = cd.mudancas(antes, agora)
    assert [m.rotulo for m in achadas] == ["Força", "Tensão"]
    assert achadas[0].texto() == "Força: 100 → 150 kN (+50 %)"
    assert achadas[1].texto() == "Tensão: 80 → 76 MPa (−5 %)"


def test_mudanca_de_zero_nao_divide_por_zero():
    achada = cd.mudancas({"V": (0.0, "kN")}, [Metrica("V", 3.0, "kN")])[0]
    assert achada.texto() == "V: 0 → 3 kN"




# ---------------------------------------------------------------------------
# Tela
# ---------------------------------------------------------------------------




















