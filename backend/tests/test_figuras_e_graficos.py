# Derivado de tests/test_figuras_e_graficos.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 2 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Gráficos e desenhos do memorial que saem da mesma fonte da página: gráficos das verificações,
desenhos das contas, figuras gravadas pelas páginas, ligação de contraventamento, fadiga, incêndio e
os resultados do modelo do Robot (aproveitamento, esforços da barra, deformada e bases)."""

from __future__ import annotations

from core import cena_3d as c3
from core import fadiga_estrutural as fe
from core import figuras_do_modelo as fm
from core import incendio as inc
from core import memorial_verificacoes as mv
from core import robot
from core import verificacao_modulo as vm
from core.graficos_memorial import grafico_de_colunas
from core.record_charts import CHAVES_DE_FIGURA, imagens_do_registro
from tests.test_robot_automaticas import _projeto_com_modelo


def _imagens(blocos):
    return [b for b in blocos if b.get("tipo") == "imagem" and b.get("png")]


def test_capitulo_de_verificacoes_traz_o_grafico_do_aproveitamento():
    registro = {
        "titulo": "Peça",
        "resultados": {
            "verificações": [
                {"verificação": "Tração", "solicitante": 10.0, "resistente": 50.0,
                 "aproveitamento_pct": 20.0, "status": "OK"},
                {"verificação": "Esbeltez", "solicitante": 234.0, "resistente": 200.0,
                 "aproveitamento_pct": 117.0, "status": "NÃO OK"},
            ],
            "combinacoes": [
                {"Combinação": "C1", "Aproveitamento": 0.4, "Governa": "Tração", "Status": "OK"},
                {"Combinação": "C2", "Aproveitamento": 1.17, "Governa": "Esbeltez",
                 "Status": "NÃO OK"},
            ],
        },
    }  # fmt: skip
    linhas = mv.extrair_linhas(registro)
    blocos = mv.blocos_dos_graficos(registro, linhas)
    assert len(_imagens(blocos)) == 2  # o das verificações e o das combinações
    capitulo = mv.capitulo_de_verificacoes(
        registro, linhas, titulo="Peça", nivel=2, peca="-", formatar=str, rotular=str
    )
    titulos = [b.get("titulo") for b in _imagens(capitulo["blocos"])]
    assert "Aproveitamento das verificações" in titulos


def test_pagina_grava_o_desenho_que_mostra():
    desenho = c3.Desenho2D(
        200.0, 100.0, (c3.Linha2D((0.0, 0.0), (100.0, 50.0), "#000000"),), titulo="Detalhe"
    )
    vazio = c3.Desenho2D(200.0, 100.0, (), vazio=True)
    registro = vm.com_desenhos({"resultados": {"figuras_2d": [{"x": 1}]}}, [desenho, vazio])
    assert len(registro["resultados"]["figuras_2d"]) == 2  # o que havia + o desenho da página
    assert vm.com_desenhos({"resultados": {}}, [vazio]) == {"resultados": {}}
    imagens, aviso = imagens_do_registro(vm.com_desenhos({"resultados": {}}, [desenho]), {})
    assert not aviso and len(imagens) == 1 and imagens[0]["png"][:4] == b"\x89PNG"




def test_fadiga_e_incendio_tem_os_graficos_no_memorial():
    assert {"grafico_fadiga", "grafico_incendio"} <= CHAVES_DE_FIGURA
    fadiga = fe.registro(fe.calcular(fe.EntradaFadiga()))
    dados = fadiga["resultados"]["grafico_fadiga"]
    assert dados["N"] == fe.EntradaFadiga().N and len(dados["detalhes"]) == 3
    imagens, aviso = imagens_do_registro(fadiga, {})
    assert not aviso and [i["titulo"] for i in imagens] == [
        "Curvas S-N das categorias dos detalhes"
    ]
    incendio = inc.registro(inc.calcular(inc.EntradaIncendio()))
    imagens, aviso = imagens_do_registro(incendio, {})
    assert not aviso and len(imagens) == 2
    assert incendio["resultados"]["grafico_incendio"]["curva"][0] == [0.0, 20.0, 20.0]


def test_grafico_de_colunas_com_positivos_e_negativos():
    grafico = grafico_de_colunas(
        [("Nó 1", [("PP", 4.5), ("W0", -5.4)]), ("Nó 6", [("PP", 4.7), ("W0", 5.1)])],
        titulo="Força vertical",
        legenda="Teste.",
        unidade="N (kN)",
    )
    assert grafico is not None and grafico.png[:4] == b"\x89PNG"
    assert grafico_de_colunas([], titulo="", legenda="", unidade="") is None


def _verificacao_das_barras(projeto):
    return {
        "id": "vb",
        "modulo_id": "esforcos_modelo",
        "titulo": "Verificação das barras do modelo — 3 barras",
        "resultados": {
            "tabelas_memorial": [
                {
                    "cabecalhos": ["Barra", "Perfil", "Tipo", "Combinação", "Posição", "N (kN)",
                                   "M forte", "Aprov.", "Situação"],
                    "linhas": [
                        ["1", "IPE 200", "Pilar", "Robot 3/1 · ELU/1", "x/L = 0", "-10", "1",
                         "35,0 %", "OK"],
                        ["2", "IPE 200", "Viga", "Robot 3/1 · ELU/1", "x/L = 0,5", "0", "5",
                         "120,0 %", "NÃO OK"],
                    ],
                }
            ]
        },
    }  # fmt: skip


