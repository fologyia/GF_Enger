# Derivado de tests/test_memorial_estrutura_solidworks.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 3 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Memorial com o modelo do SolidWorks: os mesmos capítulos e figuras do memorial com o Robot
(materiais, geometria, cargas de cada caso, combinações, grupos, esforços da barra que governa e o
plano de bases), tirados do esqueleto da macro, dos estudos do Simulation e do plano de cargas."""

from __future__ import annotations

import json
from io import BytesIO

from docx import Document

from core import apoios_do_modelo as am
from core import esforcos_modelo as em
from core import graficos_memorial as gm
from core import leitura_do_modelo as ld
from core import load_combinations as comb
from core import memorial_modelo as mmod
from core import plano_de_cargas as pc
from core import verificacao_barras as vb
from tests import portico_3d_teste01 as t
from tests.test_nucleo_esforcos_ponta_a_ponta import montar


def _projeto_solidworks() -> dict:
    """O teste01 como fica gravado depois de enviar os arquivos, verificar e registrar as barras;
    as cargas da sobrecarga e de um vento lançadas por corpo, como a página Cargas do esqueleto."""
    dados, apoios, geometria = montar()
    dados = em.com_parametros(
        dados,
        {
            "Pilar": em.ParametrosDoTipo(b2=1.10, lx_m=2.0, ly_m=2.0),
            "Viga": em.ParametrosDoTipo(lx_m=1.5, ly_m=1.5),
        },
    )
    plano = t.plano()
    plano = pc.com_acao(
        plano,
        pc.nova_acao(
            "SC",
            cargas=[
                pc.CargaDoModelo(f"Contorno[{i}]", 1.5, "kN/m", "Z (vertical)")
                for i in (1, 2, 3, 4)
            ],
        ),
    )
    plano = pc.com_acao(
        plano,
        pc.nova_acao(
            "W180",
            cargas=[pc.CargaDoModelo(f"Pilar[{i}]", -0.45, "kN/m", "−X") for i in (1, 2, 3, 4)]
            + [pc.CargaDoModelo("Contorno[1]", -0.6, "kN", "−X")],
        ),
    )
    projeto = {
        "id": "sw",
        "codigo": "SW-1",
        "nome": "Plataforma",
        "descricao": "Plataforma de manutenção apoiada em quatro pilares.",
        "esforcos_do_modelo": em.para_dicionario(dados),
        "apoios_do_modelo": am.para_dicionario(apoios),
        "geometria_do_modelo": ld.para_dicionario(geometria),
        "plano_de_cargas": pc.para_dicionario(plano),
        "registros_tecnicos": [],
    }
    resultados, _ = vb.verificar_barras(dados, plano, [comb.ELU_NORMAL])
    projeto["registros_tecnicos"].append(
        mmod.com_origem_solidworks(
            vb.registro_das_barras(resultados, dados, [comb.ELU_NORMAL]),
            projeto,
            elemento="Modelo inteiro",
        )
    )
    return json.loads(json.dumps(projeto, default=str))


def _blocos(secoes, tipo):
    return [b for s in secoes for b in s["blocos"] if b["tipo"] == tipo]








def test_rotulo_do_zero_no_grafico_de_colunas():
    # A soma do passo da escala deixava o zero como "-2,77556e-16".
    imagem = gm.grafico_de_colunas(
        [("A1", [("PP", 0.5), ("W0", -0.6)]), ("A2", [("PP", 1.9), ("W0", -1.1)])],
        titulo="t",
        legenda="l",
        unidade="N (kN)",
    )
    assert imagem is not None
