"""Adendo A, P2: equilíbrio determinado do conjunto, caminho de carga e documento no projeto.

Referência: a viga biapoiada de 2,0 m com pinos e chapas (CONTINUACAO.md, 10.6), em
``fixtures/exemplos/viga_pinos_chapas.conjunto.json``. Com F = 40λ e Q = 20λ kN a 0,5 m e 1,5 m de
A, as reações são R_A = 35λ e R_B = 25λ kN, e cada uma desce pelo pino e pela chapa até o solo.
"""

from __future__ import annotations

import copy
import json
import math
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.modules.conjuntos import equilibrio, fisica
from app.schemas import conjuntos as c

EXEMPLO = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/exemplos/viga_pinos_chapas.conjunto.json").read_text(encoding="utf-8")
)


def _resolver(dados: dict, **pedido: object) -> c.ResultadoDoConjunto:
    return equilibrio.resolver(c.PedidoDeSolucao.model_validate(
        {"conjunto": dados, "revisao_de_entrada": dados.get("revisao", 1), **pedido}
    ))


def _reacao(resultado: c.ResultadoDoConjunto, interface: str, grau: str, caso: str = "c1") -> c.Reacao:
    return next(r for r in resultado.reacoes if r.interface == interface and r.grau == grau and r.caso == caso)


def test_reacoes_de_referencia_em_funcao_de_lambda() -> None:
    resultado = _resolver(EXEMPLO)
    assert resultado.estado == c.EstadoDoResultado.valido
    assert _reacao(resultado, "i1", "uy").coeficientes == {"lambda": pytest.approx(35_000)}
    assert _reacao(resultado, "i3", "uy").coeficientes == {"lambda": pytest.approx(25_000)}
    assert _reacao(resultado, "i1", "uy").valor is None  # λ é incógnita: sem número ainda
    assert _reacao(resultado, "i1", "ux").coeficientes == {"lambda": 0.0}


def test_com_lambda_dado_sai_o_valor_e_o_equilibrio_fecha() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["parametros"] = [{"id": "lambda", "dimensao": "puro", "valor": {"valor": 1.4, "unidade": "", "dimensao": "puro"}}]
    resultado = _resolver(dados)
    assert _reacao(resultado, "i5", "uy").valor == pytest.approx(35_000 * 1.4)
    assert _reacao(resultado, "i6", "uy").valor == pytest.approx(25_000 * 1.4)
    residuos = resultado.equilibrio["c1"]
    assert set(residuos) == {"viga", "pinoA", "chapaA", "pinoB", "chapaB", "conjunto"}
    assert max(residuos.values()) <= 1e-6


def test_caminho_de_carga_pelos_pinos_e_chapas() -> None:
    caminhos = _resolver(EXEMPLO).caminho["c1"]
    assert ["viga", "i1", "pinoA", "i2", "chapaA", "i5", "solo"] in caminhos
    assert ["viga", "i3", "pinoB", "i4", "chapaB", "i6", "solo"] in caminhos
    # O pino e a chapa levam a mesma força que a viga entrega.
    resultado = _resolver(EXEMPLO)
    for cadeia in (("i1", "i2", "i5"), ("i3", "i4", "i6")):
        forcas = {_reacao(resultado, i, "uy").coeficientes["lambda"] for i in cadeia}
        assert len({round(f, 6) for f in forcas}) == 1


def test_fonte_fixa_e_sinais_invertidos() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["fontes"][0]["variavel"] = None
    dados["fontes"][0]["vetor"]["componentes"] = [0, 40, 0]  # F para cima
    resultado = _resolver(dados)
    r_a = _reacao(resultado, "i1", "uy")
    assert r_a.fixo == pytest.approx(-30_000)  # −0,75·40 kN
    assert r_a.coeficientes == {"lambda": pytest.approx(5_000)}  # 0,25·20 kN


@pytest.mark.parametrize("angulo", [0.4, math.pi / 2])
def test_solucao_nao_depende_do_referencial(angulo: float) -> None:
    """Fontes escritas num referencial girado e transladado: as reações em y são as mesmas."""
    dados = copy.deepcopy(EXEMPLO)
    origem = (300.0, -50.0, 0.0)
    eixos = fisica.rotacao_z(angulo)
    dados["referenciais"] = [{"id": "local", "origem": list(origem), "eixos": [list(e) for e in eixos]}]

    def local(v: list[float]) -> list[float]:
        return [sum(eixos[i][k] * v[k] for k in range(3)) for i in range(3)]

    for fonte in dados["fontes"]:
        p = [a - b for a, b in zip(fonte["ponto"]["coordenadas"], origem, strict=True)]
        fonte["ponto"] = {"coordenadas": local(p), "referencial": "local"}
        fonte["vetor"] = {**fonte["vetor"], "componentes": local(fonte["vetor"]["componentes"]), "referencial": "local"}
    resultado = _resolver(dados)
    assert _reacao(resultado, "i1", "uy").coeficientes["lambda"] == pytest.approx(35_000)
    assert _reacao(resultado, "i3", "uy").coeficientes["lambda"] == pytest.approx(25_000)


def test_hiperestatico_pede_rigidez() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["interfaces"][-1]["transferidos"] = None  # engaste completo em B: ux a mais
    dados["interfaces"][2]["tipo"] = "rigida"
    resultado = _resolver(dados)
    assert resultado.estado == c.EstadoDoResultado.indeterminado
    assert "hiperestático" in resultado.faltam[0] and "rigidez" in resultado.faltam[0]


def test_apoio_insuficiente_aponta_quem_nao_tem_equilibrio() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["interfaces"] = [i for i in dados["interfaces"] if i["id"] not in ("i5", "i6")]
    resultado = _resolver(dados)
    assert resultado.estado == c.EstadoDoResultado.indeterminado
    assert "Sem equilíbrio" in resultado.faltam[0] and "chapa" in resultado.faltam[0]


def test_caso_sem_carga_tem_reacoes_nulas() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["casos"].append({"id": "vazio", "nome": "Sem carga", "parcelas": []})
    resultado = _resolver(dados)
    assert all(r.fixo == 0 and not r.coeficientes for r in resultado.reacoes if r.caso == "vazio")
    assert any("sem carga" in a for a in resultado.avisos)


def test_conferencia_com_erro_bloqueia_e_revisao_antiga_fica_desatualizada() -> None:
    dados = copy.deepcopy(EXEMPLO)
    dados["interfaces"][0]["b"]["porta"] = "nao-existe"
    assert _resolver(dados).estado == c.EstadoDoResultado.incompativel
    assert _resolver({**EXEMPLO, "revisao": 3}, revisao_de_entrada=2).estado == c.EstadoDoResultado.desatualizado


def test_api_resolve_o_exemplo_e_o_documento_grava(cliente: TestClient) -> None:
    exemplos = cliente.get("/api/v1/assemblies/examples")
    assert exemplos.status_code == 200
    conjunto = exemplos.json()[0]
    assert conjunto["id"] == "viga-pinos-chapas"
    resposta = cliente.post("/api/v1/assemblies/solve", json={"conjunto": conjunto, "revisao_de_entrada": 1})
    assert resposta.status_code == 200, resposta.text
    # A biblioteca do banco está vazia: o equilíbrio sai, e o subfluxo ausente vira aviso.
    saida = resposta.json()
    assert saida["estado"] == "valido"
    assert any("Pino" in a and "critérios" in a for a in saida["avisos"])

    projeto = cliente.post("/api/v1/projects", json={"nome": "Conjuntos"}).json()
    doc = cliente.post(f"/api/v1/projects/{projeto['id']}/documents",
                       json={"nome": "Viga", "tipo": "assembly",
                             "conteudo": {"formato": "gbenger-studio/conjunto/v1", "conjunto": conjunto}})
    assert doc.status_code == 201, doc.text
    lido = cliente.get(f"/api/v1/documents/{doc.json()['id']}").json()
    assert lido["tipo"] == "assembly" and lido["conteudo"]["conjunto"]["id"] == "viga-pinos-chapas"
