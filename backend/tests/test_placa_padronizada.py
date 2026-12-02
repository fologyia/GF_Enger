# Derivado de tests/test_placa_padronizada.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 6 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Placa de base padronizada: todos os pés da estrutura com a mesma placa, com o nome do pé das
Reações nas bases e o pilar de cada um."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path


from core import base_de_pilar as bdp
from core import reacoes_nas_bases as rb
from core import robot
from core import robot_integracao as ri
from core.project_store import obter_projeto_ativo, salvar_projeto
from tests.test_robot import ARQUIVOS_ROBOT, EXPORTACAO_ROBOT, TIPOS_ROBOT

RAIZ = Path(__file__).resolve().parent.parent
PERFIL = "W 200 x 19,3"


def _portico(perfil_do_pilar_3: str = PERFIL) -> dict:
    """O pórtico 3D do Robot 2027 (dois pilares, nós 1 e 4) com o perfil e o eixo forte."""
    tabelas = {}
    for tipo, nome in zip(TIPOS_ROBOT, ARQUIVOS_ROBOT, strict=True):
        arquivo = EXPORTACAO_ROBOT / f"{nome}.txt"
        (tabela,) = robot.ler_tabelas(arquivo.name, arquivo.read_bytes())
        tabelas[tipo] = robot.Selecao(tabela, 1, robot.colunas_sugeridas(tipo, tabela.linhas[0]))
    modelo = robot.importar(tabelas, robot.Unidades(), "Pórtico", "A")
    dados = robot.dados_do_modelo(modelo)
    perfis = {"1": PERFIL, "2": PERFIL, "3": perfil_do_pilar_3}
    membros = {
        b: replace(cfg, perfil=perfis[b], eixo_forte="Momento 1")
        for b, cfg in dados.membros.items()
    }
    return robot.com_configuracao(modelo, replace(dados, membros=membros))


def _projeto(modelo: dict) -> dict:
    return {robot.CAMPO: modelo, robot.CAMPO_ORIGEM: robot.ROBOT}














def test_distancia_a_automatica_ou_informada():
    import pytest

    e = bdp.EntradaBase()
    g = bdp.calcular(e).geometria
    assert g.a == g.lx / 2 - g.a1  # automática
    maior = bdp.calcular(replace(e, a_mm=g.a + 50)).geometria
    assert maior.a == g.a + 50 and maior.lx == 2 * (g.a + 50 + g.a1)
    assert {abs(x) for x, _ in maior.posicoes} == {g.a + 50}
    com_lx = bdp.calcular(replace(e, a_mm=g.a + 50, lx_mm=maior.lx + 100)).geometria
    assert com_lx.a == g.a + 50 and com_lx.lx == maior.lx + 100  # sobra borda
    with pytest.raises(bdp.BaseInvalida, match="d/2"):
        bdp.calcular(replace(e, a_mm=g.d / 2 + g.a1 - 5))
    with pytest.raises(bdp.BaseInvalida, match="ℓx"):
        bdp.calcular(replace(e, a_mm=g.a + 50, lx_mm=maior.lx - 10))
    # tipo 2: a é a₂/2, o campo não vale
    tipo2 = replace(e, tipo=bdp.TIPO_2, a_mm=999)
    assert bdp.calcular(tipo2).geometria.a == bdp.calcular(replace(tipo2, a_mm=0)).geometria.a


