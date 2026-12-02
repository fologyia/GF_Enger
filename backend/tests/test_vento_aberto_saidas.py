# Derivado de tests/test_vento_aberto_saidas.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 5 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Vento em estruturas abertas: forças nos nós, cargas nas barras, plano de cargas, CSV e memorial."""

from __future__ import annotations

import csv
import io
import json
from io import BytesIO

import pytest
from docx import Document
from pypdf import PdfReader

from core import plano_de_cargas as pc
from core import vento_estrutura_aberta as va
from core.project_report import (
    gerar_relatorio_industrial_pdf,
    gerar_relatorio_industrial_word,
    montar_modelo_relatorio,
)
from core.project_store import novo_projeto_documento
from core.technical_records import avaliar_contrato_registro, identificar_peca_registro
from tests.test_vento_estrutura_aberta import VENTO, plataforma

PALAVRAS_PROIBIDAS = ("Não informado", "bloqueio", "Snapshot", "Apêndice")


@pytest.fixture(scope="module")
def dois_pisos() -> tuple[va.GeometriaAberta, va.ResultadoVentoAberto]:
    tanque = va.Equipamento("Tanque", 2, va.FORMA_CILINDRO, 2.0, 2.0, 3.0, peso_kN=80.0)
    g = plataforma(cotas_m=(3.0, 6.0), equipamentos=(tanque,))
    return g, va.calcular_vento_aberto(g, VENTO)


@pytest.mark.parametrize("direcao", ["X", "Y"])
def test_forcas_nos_nos_somam_o_total_da_direcao(dois_pisos, direcao):
    _, r = dois_pisos
    d = r.direcao(direcao)
    nos = va.cargas_nodais(d, incluir_base=True)
    equipamentos = sum(f for nivel in d.equipamentos_por_nivel for _, f, _ in nivel)
    assert sum(c.total_kN for c in nos) + equipamentos == pytest.approx(d.total_kN)
    # Sem a base, a soma é a dos níveis.
    sem_base = va.cargas_nodais(d)
    assert sum(c.total_kN for c in sem_base) + equipamentos == pytest.approx(
        sum(d.forcas_nos_niveis_kN)
    )
    assert len(sem_base) == len(d.planos) * len(d.niveis)


def test_parcela_de_cada_pilar(dois_pisos):
    _, r = dois_pisos
    c = va.cargas_nodais(r.x)[0]
    assert c.pilares == r.x.pilares_por_portico == 2  # pórtico em X: 1 vão em Y, 2 pilares
    assert c.por_pilar_kN == pytest.approx(c.total_kN / 2)
    assert c.portico == 1 and c.coordenada_m == 0.0


def test_guarda_corpo_so_nos_porticos_das_pontas(dois_pisos):
    _, r = dois_pisos
    por_portico = r.x.guarda_corpo_por_portico_kN
    assert all(v > 0 for v in por_portico[0]) and all(v > 0 for v in por_portico[-1])
    assert all(v == 0 for v in por_portico[1])


def test_cargas_distribuidas_conferem_com_o_coeficiente(dois_pisos):
    g, r = dois_pisos
    linhas = va.cargas_distribuidas(g, r.x)
    plano = r.x.planos[0]
    viga = next(c for c in linhas if c.portico == 1 and c.elemento == "Vigas do nível 1")
    q1 = r.x.niveis[0].q_N_m2 / 1e3
    assert viga.w_kN_m == pytest.approx(plano.eta * plano.ca * q1 * g.altura_viga_m)
    assert not any("iagona" in c.elemento for c in linhas)
    assert any(c.elemento.startswith("Guarda-corpo") for c in linhas)




@pytest.mark.parametrize("direcao", ["X", "Y"])
def test_vento_simplificado_e_a_carga_dos_nos_espalhada_nas_linhas(dois_pisos, direcao):
    g, r = dois_pisos
    d = r.direcao(direcao)
    simples = va.cargas_simplificadas(g, d)
    assert [c.nivel for c in simples] == [n.nivel for n in d.niveis]
    linhas = g.vaos_y + 1 if direcao == "X" else g.vaos_x + 1
    comprimento = g.comprimento_x_m if direcao == "X" else g.largura_y_m
    for c, nivel in zip(simples, d.niveis, strict=True):
        assert c.total_kN == pytest.approx(nivel.estrutura_kN + nivel.guarda_corpo_kN)
        assert (c.linhas, c.comprimento_m) == (linhas, comprimento)
        assert c.q_kN_m * c.linhas * c.comprimento_m == pytest.approx(c.total_kN)
        # Cada linha de pilares recebe o mesmo que recebia nos nós: a soma das parcelas de cada
        # pilar dela, em todos os pórticos daquele nível.
        nos = [n for n in va.cargas_nodais(d) if n.nivel == nivel.nivel]
        assert c.total_kN / c.linhas == pytest.approx(sum(n.por_pilar_kN for n in nos))








