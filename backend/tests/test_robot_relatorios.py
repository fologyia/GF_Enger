# Derivado de tests/test_robot_relatorios.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 6 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
from __future__ import annotations

from dataclasses import replace
from io import BytesIO
from zipfile import ZipFile

import pytest
from pypdf import PdfReader

from core import load_combinations as comb
from core import plano_de_cargas as pc
from core import project_report as pr
from core import reacoes_nas_bases as rb
from core import robot
from core import robot_integracao as ri
from core.project_store import obter_projeto_ativo, registrar_calculo_tecnico, salvar_projeto
from tests.test_robot import ARQUIVOS_ROBOT, EXPORTACAO_ROBOT, TIPOS_ROBOT, _ajustar, _modelo


def _selecao(esquema, tabela):
    return robot.Selecao(tabela, 1, robot.colunas_sugeridas(esquema, tabela.linhas[0]))


@pytest.mark.parametrize("extensao", ["htm", "rtf"])
def test_notas_reais_do_robot_equivalem_ao_txt(extensao):
    doc = EXPORTACAO_ROBOT / f"relatorio.{extensao}"
    extraidas = robot.ler_tabelas(doc.name, doc.read_bytes())
    tabelas = {e: _selecao(e, t) for e, t in zip(TIPOS_ROBOT, extraidas, strict=True)}
    txt = {
        e: _selecao(e, robot.ler_tabelas(a.name, a.read_bytes())[0])
        for e, n in zip(TIPOS_ROBOT, ARQUIVOS_ROBOT, strict=True)
        for a in (EXPORTACAO_ROBOT / f"{n}.txt",)
    }
    modelo = robot.importar(tabelas, robot.Unidades(), "Pórtico", "A")
    base = robot.importar(txt, robot.Unidades(), "Pórtico", "A")
    for chave in ("nos", "barras", "casos"):
        assert modelo[chave] == base[chave]
    assert rb.linhas(rb.montar_do_robot(modelo)) == rb.linhas(rb.montar_do_robot(base))
    dados = robot.dados_do_modelo(modelo)
    comparavel = robot.dados_do_modelo(base)
    assert {k: v.membros for k, v in dados.casos.items()} == {
        k: v.membros for k, v in comparavel.casos.items()
    }


def test_rohtml_reune_colunas_e_rejeita_resultados_de_testes_por_conteudo():
    original = EXPORTACAO_ROBOT / "esforcos.htm"
    (tabela,) = robot.ler_tabelas("report.html", original.read_bytes())
    assert len(tabela.linhas[0]) == 7
    assert tabela.linhas[-1][0].endswith("4 (C)")
    for nome, conteudo in [
        ("qualquer.xml", b'<robot generator="Robot 7"><suite name="Teste"/></robot>'),
        ("qualquer.html", b'<meta name="generator" content="Robot Framework 7">'),
    ]:
        with pytest.raises(robot.ImportacaoRobotInvalida, match="Robot Framework"):
            robot.ler_tabelas(nome, conteudo)


def test_relatorio_parcial_e_cabecalho_repetido():
    html = """<table><tr><th>Nó</th><th>X (m)</th><th>Y (m)</th><th>Z (m)</th></tr>
        <tr><td>1</td><td>0</td><td>0</td><td>0</td></tr>
        <tr><th>Nó</th><th>X (m)</th><th>Y (m)</th><th>Z (m)</th></tr>
        <tr><td>2</td><td>0</td><td>0</td><td>3</td></table>"""
    (tabela,) = robot.ler_tabelas("parcial.html", html.encode())
    s = _selecao("Nós", tabela)
    assert len(list(s.registros())) == 2
    with pytest.raises(robot.ImportacaoRobotInvalida, match="tabela de barras"):
        robot.importar({"Nós": s}, robot.Unidades(), "Pórtico", "A")




def _plano():
    return pc.PlanoDeCargas((pc.nova_acao("PP"), pc.nova_acao("SC")))


def test_comparacao_por_fatores_e_pontos_exatos():
    modelo = _ajustar(_modelo(deslocar_posicao=True), origem=robot.ROBOT)
    casos = modelo["casos"]
    casos["3"]["componentes"] = ri.ler_fatores("1:1,25; 2:1,5", casos)
    casos["3"]["analise"] = robot.LINEAR
    dados = robot.dados_do_modelo(modelo)
    c = ri.comparar(modelo, dados, _plano(), [comb.ELU_NORMAL])
    assert c.pares == (("3", "C01-ELU"),)
    assert c.pontos == 2
    assert c.sem_ponto == 2
    assert {p[-1] for p in c.pontos_sem_par} == {"x/L = 0.5", "x/L = 0.6"}
    assert c.sem_par == ("Toolkit C02-ELU",)
    assert not c.divergencias
    ponto, *resto = dados.casos["3"].membros["10"]
    casos_em = {
        **dados.casos,
        "3": replace(
            dados.casos["3"],
            membros={
                "10": (replace(ponto, n=ponto.n - 5), *resto),
            },
        ),
    }
    diferente = ri.comparar(modelo, replace(dados, casos=casos_em), _plano(), [comb.ELU_NORMAL])
    assert len(diferente.divergencias) == 1
    assert diferente.maior[7] == -5


def test_posicao_ausente_e_segunda_ordem_e_rotacao_da_placa():
    modelo = _modelo()
    dados = robot.dados_do_modelo(modelo)
    parametros = {
        dados.membros["10"].tipo: replace(
            dados.parametros_do_tipo(dados.membros["10"].tipo),
            b2=2.0,
        )
    }
    dados = replace(dados, parametros=parametros)
    (elu,) = ri.selecionar(modelo, dados, _plano(), "10", "0.5", "", comb.ELU_NORMAL)
    (els,) = ri.selecionar(modelo, dados, _plano(), "10", "0.5", "", comb.ELS_RARA)
    assert elu.vetor[0] == -42.5 and elu.b2 == 1.0
    assert els.vetor[0] == -60.0 and els.b2 == 2.0
    with pytest.raises(robot.ImportacaoRobotInvalida, match="0.25"):
        ri.selecionar(modelo, dados, _plano(), "10", "0.25", "", comb.ELU_NORMAL)
    placa = ri.placa_com_reacao((1, 2, 10, 3, 4, 5), 90)
    assert placa["n_sd_kN"] == 10
    assert placa["vx_kN"] == pytest.approx(-2)
    assert placa["vy_kN"] == pytest.approx(1)
    assert placa["m_sd_kNm"] == pytest.approx(3)
    assert placa["mz_kNm"] == -5


def test_corte_no_apoio_exclusivo_concorda_com_reacao_e_barra_invertida():
    modelo = _modelo()
    (forca,) = ri.selecionar(
        robot.modelo_do_projeto({robot.CAMPO: modelo}),
        robot.dados_do_modelo(modelo),
        _plano(),
        "10",
        "0",
        "",
        comb.ELU_NORMAL,
    )
    valores = forca.vetor
    em_pe = ri.placa_com_corte(valores, "0", "Momento 1")
    n, vy, vz, my, mz, t = valores
    # Ao inverter x local, inverte-se também y local e a face que chega à placa.
    invertida = ri.placa_com_corte((n, vy, -vz, my, -mz, t), "1", "Momento 1")
    assert em_pe == invertida
    # Para x da placa = +z local, adota-se x global = x placa neste exemplo.
    exemplo = ri.placa_com_reacao(
        (
            -em_pe["vx_kN"],
            -em_pe["vy_kN"],
            em_pe["n_sd_kN"],
            em_pe["m_sd_y_kNm"],
            -em_pe["m_sd_kNm"],
            -em_pe["mz_kNm"],
        ),
        0,
    )
    assert exemplo == em_pe




def _salvar_modelo_ativo(*, compartilhado=False):
    projeto = obter_projeto_ativo()
    modelo = _modelo()
    if compartilhado:
        modelo["barras"]["11"] = {"nos": [1, 3], "secao": "W 200", "material": "ASTM A36"}
    return salvar_projeto(
        {
            **projeto,
            robot.CAMPO: modelo,
            robot.CAMPO_ORIGEM: robot.ROBOT,
            "plano_de_cargas": pc.para_dicionario(_plano()),
        },
        motivo="Amostra Robot",
    )








