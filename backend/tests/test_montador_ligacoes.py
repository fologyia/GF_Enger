# Derivado de tests/test_montador_ligacoes.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 11 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Itens 5 e 11 do Montador: comparar duas montagens e levar os números a outras análises.

O 11 leva o ponto escolhido à Análise estática e ao Círculo de Mohr, e a fadiga à Análise de fadiga,
pelas mesmas chaves que o Assistente de cargas usa. A página que recebeu avisa quando a montagem
muda depois do envio, e traz os números novos se a pessoa quiser.
"""

from __future__ import annotations

import math
from pathlib import Path
from unittest import mock

import pytest
import sympy as sp

from core import montador as mt
from core import montador_modelos as mm
from core import montador_repasse as rp

SOLIDOS = mm.PARTE_SOLIDOS


def _modelo(nome: str) -> mm.Modelo:
    return next(m for m in mm.MODELOS if m.nome == nome)


def _conta(nome: str) -> tuple[mt.Montagem, mt.Resposta, dict]:
    modelo = _modelo(nome)
    base = mt.montar(mt.grafo_de_dados(modelo.grafo()))
    valores = dict(base.padroes) | dict(modelo.valores)
    for item in base.grandezas:
        if item.chave not in valores and item.padrao is not None:
            valores[item.chave] = item.padrao
    resposta = mt.isolar(base, modelo.alvo, valores)
    usados = dict(resposta.valores_usados) | {resposta.alvo.chave: resposta.valor}
    numeros = {sp.Symbol(k, positive=True): sp.Float(v) for k, v in usados.items()}
    return base, resposta, numeros








# ---------------------------------------------------------------------------
# As contas do repasse, sem tela
# ---------------------------------------------------------------------------


def test_pontos_do_eixo_batem_com_a_conta_de_mao():
    base, resposta, numeros = _conta("Eixo com flexão e torção")
    pontos = {x.nome: x for x in rp.pontos(base, numeros, resposta.manda.condicao.no)}
    d = resposta.valor
    m, t = dict(resposta.valores_usados)["M_x"], dict(resposta.valores_usados)["T"]
    fibra = pontos["fibra externa"]
    assert fibra.sigma_x == pytest.approx(32 * m / (math.pi * d**3))
    assert fibra.tau_xy == pytest.approx(16 * t / (math.pi * d**3))
    assert fibra.sigma_y == 0.0
    assert pontos["linha neutra"].sigma_x == 0.0


def test_tubo_sob_pressao_vai_com_as_duas_tensoes():
    base, resposta, numeros = _conta("Tubo sob pressão")
    (fibra, *_) = rp.pontos(base, numeros)
    assert fibra.sigma_y == pytest.approx(2 * fibra.sigma_x)  # circunferencial é o dobro
    assert fibra.von_mises == pytest.approx(math.sqrt(3) / 2 * fibra.sigma_y)


def test_fadiga_leva_as_parcelas_e_o_d_da_secao_redonda():
    base, resposta, numeros = _conta("Eixo: estática e fadiga")
    fadiga = rp.fadiga(base, numeros)
    assert fadiga is not None
    assert fadiga.d == pytest.approx(resposta.valor)
    assert fadiga.sigma_a > fadiga.sigma_m > 0
    base, _, numeros = _conta("Base conhecida: achar a altura")
    assert rp.fadiga(base, numeros) is None  # sem o bloco Fadiga de eixo


def test_conta_com_letra_sem_numero_nao_leva_nada():
    base, resposta, _ = _conta("Eixo com flexão e torção")
    assert rp.pontos(base, {}) == []




# ---------------------------------------------------------------------------
# Levar para outras análises, na página
# ---------------------------------------------------------------------------
















# ---------------------------------------------------------------------------
# Comparar duas montagens
# ---------------------------------------------------------------------------








