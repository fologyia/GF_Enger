# Derivado de tests/test_memorial_estrutura.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 7 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Memorial do modelo do Robot: cargas e apoios da remessa, figuras, capítulos do modelo, um cálculo
de cada assunto e a paginação das tabelas (largura inteira, sem linha sozinha)."""

from __future__ import annotations

import math
from io import BytesIO

import pytest
from docx import Document
from docx.oxml.ns import qn

from core import figuras_do_modelo as fm
from core import robot
from core import robot_cargas as rc
from tests.test_robot_automaticas import _esforcos, _projeto_com_modelo, _selecoes

CARGAS = """#;Caso;Tipo de carga;Lista;Valores da carga
1;1;peso próprio;1para3;PZ Negativo Fator=1,10
2;2;carga uniforme;2;PZ=-0,36(kN/m)
3;2;carga uniforme;1 3;PY=0,50(kN/m) PZ=-0,10(kN/m) local
4;2;(EF) uniforme;9;PZ=-5,00(kN/m2)
"""
APOIOS = """;Nome do apoio;Lista de nós;Lista de arestas;Lista de objetos;Condições de apoio
;Engastado;1 4;;;UX UY UZ RX RY RZ
"""


def _com_cargas(modelo):
    linhas = [l.split(";") for l in CARGAS.strip().splitlines()]
    cab = linhas[0]
    modelo = dict(modelo)
    modelo["cargas"] = rc.ler_cargas([dict(zip(cab, l, strict=True)) for l in linhas[1:]])
    modelo["apoios_robot"] = {
        "nos": {"1": "Engastado", "4": "Engastado"},
        "condicoes": {"Engastado": "UX UY UZ RX RY RZ"},
    }
    return modelo


def test_valores_da_carga_unidades_e_vinculo():
    comp, unidade, local = rc.ler_valores("PY=-0,08(kN/m) PZ=0,06(kN/m) local")
    assert comp == {"PY": pytest.approx(-0.08), "PZ": pytest.approx(0.06)}
    assert unidade == "kN/m" and local
    comp, unidade, local = rc.ler_valores("PZ=-1,00(tf/m)")
    assert comp["PZ"] == pytest.approx(-9.80665) and unidade == "kN/m" and not local
    assert rc.ler_valores("PZ=-5,00(kN/m2)")[1] == "kN/m²"
    assert rc.vinculo("UX UY UZ RZ") == "rotulado"
    assert rc.vinculo("UX UY UZ RX RY RZ") == "engastado"
    assert rc.vinculo("UX UY UZ RY") == "com UX, UY, UZ, RY impedidos"


def test_carga_nos_eixos_locais_vai_para_os_eixos_globais():
    # Barra horizontal ao longo de X: y local = Y global, z local = Z global.
    viga = {"componentes": {"PY": 1.0, "PZ": 2.0}, "local": True}
    assert rc.vetor_global(viga, (0, 0, 3), (4, 0, 3)) == pytest.approx((0.0, 1.0, 2.0))
    # Barra vertical: y local = Y global e z local = x × y = −X global (convenção do Robot,
    # conferida na remessa real: o vento X+ simulado nos eixos locais soma +X nos globais).
    pilar = {"componentes": {"PZ": 1.0}, "local": True}
    assert rc.vetor_global(pilar, (0, 0, 0), (0, 0, 3)) == pytest.approx((-1.0, 0.0, 0.0))
    # Carga global passa direto.
    assert rc.vetor_global({"componentes": {"PX": 3.0}}, (0, 0, 0), (0, 0, 3)) == (3.0, 0.0, 0.0)
    # O gama gira y e z em torno do eixo da barra.
    _, y, z = rc.eixos_locais((0, 0, 3), (4, 0, 3), 90.0)
    assert y == pytest.approx((0.0, 0.0, 1.0)) and z == pytest.approx((0.0, -1.0, 0.0))


def test_importacao_le_cargas_e_apoios_sem_mudar_a_assinatura():
    selecoes = _selecoes(_esforcos())
    base = robot.importar(selecoes, robot.Unidades(), "Pórtico", "A")
    for tipo, texto in (("Cargas", CARGAS), ("Apoios", APOIOS)):
        (tabela,) = robot.ler_tabelas(f"{tipo}.txt", texto.encode("utf-8"))
        cabecalho = 1
        selecoes[tipo] = robot.Selecao(
            tabela, cabecalho, robot.colunas_sugeridas(tipo, tabela.linhas[0])
        )
    novo = robot.importar(selecoes, robot.Unidades(), "Pórtico", "A")
    assert novo["assinatura"] == base["assinatura"]  # os cálculos registrados não desatualizam
    assert len(novo["cargas"]) == 4 and novo["cargas"][1]["elementos"] == ["2"]
    assert novo["apoios_robot"]["condicoes"] == {"Engastado": "UX UY UZ RX RY RZ"}
    # Enviar de novo a mesma remessa, agora com as cargas, traz as cargas para o modelo gravado.
    de_novo = robot.importar(selecoes, robot.Unidades(), "Pórtico", "A", anterior=base)
    assert de_novo["cargas"] == novo["cargas"]


def test_figuras_do_modelo_saem_em_png():
    _, modelo = _projeto_com_modelo()
    modelo = _com_cargas(modelo)
    est = fm.da_estrutura_do_robot(modelo)
    assert est is not None and [b.numero for b in est.barras] == ["1", "2", "3"]
    assert {v for _, _, v in est.apoios} == {"engastado"}
    assert fm.planos_de_elevacao(est, 1) == [0.0]  # o pórtico está no plano Y = 0
    for png in (
        fm.modelo_3d(est),
        fm.secoes(est),
        fm.elevacao(est, 1, 0.0),
        fm.grupo(est, ["2"]),
        fm.cargas_do_caso(est, rc.cargas_nas_barras(modelo, "2"), vento="X+"),
    ):
        assert png and png[:4] == b"\x89PNG"
    # A carga local dos pilares vira global antes do desenho.
    cargas = dict(rc.cargas_nas_barras(modelo, "2"))
    assert cargas["2"] == pytest.approx((0.0, 0.0, -0.36))
    assert math.hypot(*cargas["1"]) == pytest.approx(math.hypot(0.5, 0.1))
    assert fm.cargas_do_caso(est, []) is None


def _registro(rid, modulo, titulo, criado, entradas=None):
    return {
        "id": rid,
        "modulo_id": modulo,
        "titulo": titulo,
        "criado_em": criado,
        "entradas": entradas or {},
        "resultados": {},
    }






def _mantem(linha) -> bool:
    return all(p.paragraph_format.keep_with_next for c in linha.cells for p in c.paragraphs)












