"""Adendo A, P3: solução global ao longo da trajetória (CONTINUACAO.md, §10.6).

Viga biapoiada de 2 m, F a 0,5 m e Q a 1,5 m de A: R_A = 0,75F + 0,25Q e R_B = 0,25F + 0,75Q;
o momento máximo é 0,5·max(R_A, R_B) (kN·m, com as reações em kN). Limites didáticos: viga
28 kN·m, pino A 70 kN, chapa A 49 kN, pino B 45 kN e chapa B 60 kN.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.modules.conjuntos import equilibrio, validacao
from app.schemas import conjuntos as c

EXEMPLO = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/exemplos/viga_pinos_chapas.conjunto.json").read_text(encoding="utf-8")
)


def _resolver(dados: dict, **pedido: object) -> c.ResultadoDoConjunto:
    return equilibrio.resolver(c.PedidoDeSolucao.model_validate(
        {"conjunto": dados, "revisao_de_entrada": dados.get("revisao", 1), **pedido}
    ))


def _criterio(dados: dict, id_: str) -> dict:
    return next(k for k in dados["criterios"] if k["id"] == id_)


def _fonte(dados: dict, id_: str) -> dict:
    return next(f for f in dados["fontes"] if f["id"] == id_)


def _cond(r: c.ResultadoDoConjunto, criterio: str, caso: str = "c1") -> c.LimiteDoCriterio:
    assert r.capacidade
    return next(k for k in r.capacidade.condicoes if k.criterio == criterio and k.caso == caso)


def test_trajetoria_comum_lambda_1_40_chapa_a_governa() -> None:
    r = _resolver(EXEMPLO)
    assert r.estado == c.EstadoDoResultado.valido
    cap = r.capacidade
    assert cap and cap.parametro == "lambda" and cap.objetivo == "maximo"
    assert cap.valor == pytest.approx(1.40, rel=1e-9)
    assert cap.governantes == ["k3"]
    assert cap.fontes["F"] == pytest.approx(56e3) and cap.fontes["Q"] == pytest.approx(28e3)
    assert cap.fontes["F"] + cap.fontes["Q"] == pytest.approx(84e3)
    # Cada critério dá seu teto: viga 28/17,5, pino A 70/35, chapa A 49/35, pino B 45/25, chapa B 60/25.
    tetos = {k: _cond(r, k).ate for k in ("k1", "k2", "k3", "k4", "k5")}
    assert tetos == pytest.approx({"k1": 1.6, "k2": 2.0, "k3": 1.4, "k4": 1.8, "k5": 2.4})
    assert _cond(r, "k3").utilizacao == pytest.approx(1.0)
    assert _cond(r, "k1").utilizacao == pytest.approx(17.5 * 1.4 / 28)
    assert [a.criterio for a in r.condicoes_ativas] == ["k3"]
    assert r.condicoes_ativas[0].instancia == "chapaA" and r.condicoes_ativas[0].regiao == "r1"
    assert not r.faltam


def test_chapa_a_reforcada_para_63_kn_a_viga_passa_a_governar() -> None:
    dados = copy.deepcopy(EXEMPLO)
    _criterio(dados, "k3")["limite"]["valor"] = 63
    cap = _resolver(dados).capacidade
    assert cap and cap.valor == pytest.approx(1.60)
    assert cap.governantes == ["k1"]
    assert cap.fontes["F"] + cap.fontes["Q"] == pytest.approx(96e3)


def test_q_fixo_em_20_kn_e_f_livre() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["parametros"] = [{"id": "F", "dimensao": "puro", "incognita": True}]
    _fonte(dados, "F").update(variavel="F", vetor={"componentes": [0, -1, 0], "unidade": "kN", "dimensao": "forca"})
    _fonte(dados, "Q").pop("variavel")
    cap = _resolver(dados).capacidade
    assert cap and cap.parametro == "F"
    assert cap.valor == pytest.approx(176 / 3)  # 0,75F + 5 = 49
    assert cap.governantes == ["k3"]
    assert (cap.fontes["F"] + cap.fontes["Q"]) / 1e3 == pytest.approx(78.667, abs=1e-3)


def test_empate_mostra_os_dois_governantes() -> None:
    dados = copy.deepcopy(EXEMPLO)
    _criterio(dados, "k1")["limite"]["valor"] = 24.5  # 17,5·1,4
    r = _resolver(dados)
    assert r.capacidade and r.capacidade.valor == pytest.approx(1.4)
    assert r.capacidade.governantes == ["k1", "k3"]


def test_restricoes_por_caso_o_pior_caso_governa() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["casos"].append({"id": "c2", "nome": "Só F", "parcelas": [{"fonte": "F"}]})
    r = _resolver(dados)
    assert r.capacidade and r.capacidade.valor == pytest.approx(1.4)
    # Com só F: R_A = 30λ e a chapa A aguenta 49/30.
    assert _cond(r, "k3", "c2").ate == pytest.approx(49 / 30)
    assert [(a.criterio, a.caso) for a in r.condicoes_ativas] == [("k3", "c1")]


def test_sem_incognita_verifica_nos_valores_dados() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["parametros"] = [{"id": "lambda", "dimensao": "puro", "valor": {"valor": 1, "unidade": "", "dimensao": "puro"}}]
    r = _resolver(dados)
    assert r.estado == c.EstadoDoResultado.valido
    assert r.capacidade and r.capacidade.parametro is None
    assert _cond(r, "k3").utilizacao == pytest.approx(35 / 49)
    assert _cond(r, "k1").solicitacao == pytest.approx(17.5e6)  # N·mm
    assert r.capacidade.governantes == ["k3"]

    dados["parametros"][0]["valor"]["valor"] = 2
    assert _resolver(dados).estado == c.EstadoDoResultado.sem_solucao_admissivel


def test_sem_solucao_admissivel_quando_a_parte_fixa_ja_passa() -> None:
    dados = copy.deepcopy(EXEMPLO)
    _fonte(dados, "Q").pop("variavel")
    _fonte(dados, "Q")["vetor"]["componentes"] = [0, -200, 0]  # R_B = 150 kN > 45 kN no pino B
    r = _resolver(dados)
    assert r.estado == c.EstadoDoResultado.sem_solucao_admissivel
    assert r.capacidade and r.capacidade.valor is None
    assert not _cond(r, "k4").admissivel


def test_dominio_do_parametro_limita() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["parametros"][0]["maximo"] = {"valor": 1.2, "unidade": "", "dimensao": "puro"}
    r = _resolver(dados)
    assert r.capacidade and r.capacidade.valor == pytest.approx(1.2)
    assert r.capacidade.governantes == []
    assert any("domínio" in a for a in r.avisos)


def test_curvas_de_utilizacao_cruzam_1_na_solucao() -> None:
    r = _resolver(EXEMPLO)
    assert r.capacidade
    curva = next(k for k in r.capacidade.curvas if k.criterio == "k3")
    assert curva.x[0] == 0 and curva.x[-1] == pytest.approx(2.1)
    # U é linear aqui: U = 35λ/49.
    assert all(u == pytest.approx(35 * x / 49) for x, u in zip(curva.x, curva.u, strict=True))


def test_rastreamento_diz_de_onde_vem_s() -> None:
    r = _resolver(EXEMPLO)
    trilha = " ".join(_cond(r, "k3").trilha)
    assert "i2" in trilha and "49 kN" in trilha and "1,4" in trilha
    assert "momento" in " ".join(_cond(r, "k1").trilha).lower()


def test_criterio_sem_solicitacao_fica_em_faltam() -> None:
    dados = copy.deepcopy(EXEMPLO)
    _criterio(dados, "k1").pop("solicitacao")
    r = _resolver(dados)
    assert any("k1" in f and "solicitação" in f for f in r.faltam)
    assert r.capacidade and r.capacidade.valor == pytest.approx(1.4)


def test_conferencia_acusa_limite_de_dimensao_errada() -> None:
    dados = copy.deepcopy(EXEMPLO)
    _criterio(dados, "k2")["solicitacao"] = {"tipo": "momento_maximo"}
    conferencia = validacao.conferir(c.Conjunto.model_validate(dados), {})
    assert any(d.codigo == "dimensao" and d.onde == "k2" for d in conferencia.diagnosticos)
    _criterio(dados, "k2")["solicitacao"] = {"tipo": "forca_na_interface", "interface": "nada"}
    conferencia = validacao.conferir(c.Conjunto.model_validate(dados), {})
    assert any(d.onde == "k2" and "nada" in d.texto for d in conferencia.diagnosticos)


def test_criterio_sem_modelo_usa_o_limite_dado() -> None:
    dados = copy.deepcopy(EXEMPLO)
    _criterio(dados, "k3").pop("modelo")
    conferencia = validacao.conferir(c.Conjunto.model_validate(dados), {})
    assert not any(d.onde == "k3" for d in conferencia.diagnosticos)
    r = _resolver(dados)
    assert r.capacidade and r.capacidade.governantes == ["k3"]
    assert _cond(r, "k3").regiao is None
