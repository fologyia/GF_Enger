# Derivado de tests/test_esboco_edicao.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 16 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Marco 2 do esboço: as ferramentas de edição (no Node, com o solver) e a parte de testar.

As ferramentas são funções puras de ``components/esboco/edicao.js``: recebem o esboço e devolvem
outro. Cada teste confere a forma que sai, que o solver fecha com ela e, quando é o caso, que os
contornos viram uma seção (os mesmos contornos que o Python lê).
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path
from unittest import mock

import numpy as np
import pytest

from core import elementos_vigas as ev
from core import esboco as eb
from core import esboco_regioes as er
from core import esboco_secao as es
from core import montador as mt
from core import secao_desenhada as sd
from core import section_catalog as catalogo
from tests.test_esboco import chapa_com_furos

RAIZ = Path(__file__).resolve().parent.parent
_JS = ("conta.js", "solver.js", "contornos.js", "edicao.js")


def _ret(prefixo: str, x0: float, y0: float, x1: float, y1: float) -> dict:
    ids = [f"{prefixo}{i}" for i in range(1, 5)]
    pontos = dict(zip(ids, ([x0, y0], [x1, y0], [x1, y1], [x0, y1]), strict=True))
    curvas = [
        {"id": f"{prefixo}l{i}", "tipo": "linha", "pontos": [ids[i], ids[(i + 1) % 4]]}
        for i in range(4)
    ]
    restricoes = [
        {"id": f"{prefixo}h", "tipo": "horizontal", "curvas": [curvas[0]["id"], curvas[2]["id"]]},
        {"id": f"{prefixo}v", "tipo": "vertical", "curvas": [curvas[1]["id"], curvas[3]["id"]]},
    ]
    return {"pontos": pontos, "curvas": curvas, "restricoes": restricoes}


def _esboco(*partes: dict, variaveis: list | None = None) -> dict:
    esb = {
        "pontos": {"O": [0, 0]},
        "curvas": [],
        "restricoes": [],
        "cotas": [],
        "variaveis": variaveis or [],
    }
    for parte in partes:
        esb["pontos"].update(parte.get("pontos", {}))
        esb["curvas"] += parte.get("curvas", [])
        esb["restricoes"] += parte.get("restricoes", [])
    return esb




def _regioes(esboco: dict) -> er.Regioes:
    return er.Regioes(eb.Sistema(eb.esboco_resolvido(eb.esboco_de_dicionario(esboco))))


















# ---------------------------------------------------------------------------
# Formas prontas, mover e girar, copiar e colar, unir
# ---------------------------------------------------------------------------


def _area(esboco: dict) -> float:
    regioes = _regioes(esboco)
    assert regioes.ok, [p.mensagem for p in regioes.problemas]
    return float(regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas.area[0])


def _livres(esboco: dict) -> int:
    return eb.graus_de_liberdade(eb.Sistema(eb.esboco_de_dicionario(esboco))).livres


















# ---------------------------------------------------------------------------
# A parte de testar: regras de projeto e faixas
# ---------------------------------------------------------------------------


def test_regra_le_e_mede():
    regra = eb.ler_regra("parede >= 1,5*d")
    assert regra.comparacao == ">=" and eb.letras_da_regra(regra) == {"parede", "d"}
    assert eb.folga_da_regra(regra, {"parede": 9.0, "d": 4.0}) == pytest.approx(3.0)
    assert eb.folga_da_regra(eb.ler_regra("d <= 0,6*h"), {"d": 13.0, "h": 20.0}) == pytest.approx(
        -1.0
    )
    with pytest.raises(eb.ErroDeEsboco, match=">= ou <="):
        eb.ler_regra("d = 3")


def test_regra_com_letra_que_nao_existe_e_recusada():
    dados = chapa_com_furos()
    dados["regras"] = ["parede >= 2*x"]
    with pytest.raises(eb.ErroDeEsboco, match="não é letra"):
        eb.esboco_de_dicionario(dados)


def test_regra_de_parede_corta_a_faixa_da_letra():
    """Parede ≥ 1,5·d: com a chapa de 20 e o furo no meio, (20 − d)/2 ≥ 1,5·d dá d ≤ 5."""
    dados = chapa_com_furos(d=4.0)
    dados["regras"] = ["parede >= 1,5*d"]
    modelo = es.Modelo(eb.esboco_de_dicionario(dados))
    faixa = modelo.faixa("d")
    assert faixa.maximo == pytest.approx(5.0, abs=1e-3)
    assert faixa.motivo_maximo == er.REGRA + "parede >= 1,5*d"
    assert "regra de projeto" in faixa.texto()
    assert modelo.numero(es.FOLGA, {"d": 6.0})[0] == -1.0


def test_faixa_da_letra_vai_para_a_busca_do_montador():
    dados = chapa_com_furos()
    dados["variaveis"][0].update(de=2.0, ate=18.0, passo=0.5)
    modelo = es.Modelo(eb.esboco_de_dicionario(dados))
    assert modelo.faixa_de_teste("d") == (2.0, 18.0, 0.5)
    sem = es.Modelo(eb.esboco_de_dicionario(chapa_com_furos()))
    de, ate, _ = sem.faixa_de_teste("d")
    assert de == pytest.approx(2.5) and ate == pytest.approx(19.98, abs=0.01)  # até o furo encostar


def test_dicionario_guarda_faixa_regras_e_cotas_escondidas():
    dados = chapa_com_furos()
    dados["variaveis"][0].update(de=2.0, ate=18.0, passo=0.5)
    dados["regras"] = ["parede >= 1,5*d"]
    dados["cotas"][0]["oculta"] = True
    volta = eb.esboco_de_dicionario(dados).como_dicionario()
    assert volta["variaveis"][0]["de"] == 2.0 and volta["regras"] == ["parede >= 1,5*d"]
    assert volta["cotas"][0]["oculta"] is True


@pytest.fixture
def catalogo_vazio(tmp_path):
    with mock.patch.object(catalogo, "ARQUIVO_USUARIO", tmp_path / "perfis.json"):
        ev._analisar_desenho.cache_clear()
        yield
        ev._analisar_desenho.cache_clear()


def _salvar(nome: str, dados: dict) -> None:
    modelo = es.Modelo(eb.esboco_de_dicionario(dados))
    partes = modelo.regioes.partes(modelo.sistema.q0[None, :])
    catalogo.salvar_perfil(
        sd.perfil_da_secao(nome, sd.analisar(partes)),
        desenho=tuple(p.como_dicionario() for p in partes),
        esboco=dados,
    )


def test_montador_para_na_regra_de_projeto(catalogo_vazio):
    from tests.test_montador_esboco import _montar

    dados = chapa_com_furos(d=4.0)
    dados["regras"] = ["parede >= 1,5*d"]
    _salvar("Chapa com regra", dados)
    m = _montar("Chapa com regra", "flexao", "von_mises")
    r = mt.isolar(m, "d", {"M_x": 1.0e6, "S_y": 250.0, "n": 1.0})
    assert r.valor == pytest.approx(5.0, abs=1e-3)
    assert any("regra de projeto" in a for a in r.alertas)
    assert m.grandeza("d").faixa is not None


