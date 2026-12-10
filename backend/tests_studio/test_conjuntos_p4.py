"""Adendo A, P4: acoplamento elástico no modelo das tabelas (rigidez linear e compatibilidade).

Referência da §10.6: duas molas paralelas com F = 100 kN, k₁ = 200 e k₂ = 100 kN/mm levam
66,667 e 33,333 kN, com deslocamento comum de 0,3333 mm.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.modules.conjuntos import equilibrio
from app.schemas import conjuntos as c

EXEMPLO = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/exemplos/viga_pinos_chapas.conjunto.json").read_text(encoding="utf-8")
)


def _porta(id_: str, x: float) -> dict:
    return {"id": id_, "ponto": {"coordenadas": [x, 0, 0]}}


def _mola(id_: str, porta: str, k: float) -> dict:
    return {"id": id_, "tipo": "mola_linear", "a": {"instancia": "placa", "porta": porta},
            "rigidez": {"valor": k, "unidade": "kN/mm", "dimensao": "rigidez"}}


def _molas(x_da_forca: float = 500, guia: list[str] | None = None) -> dict:
    """Placa rígida de 1 m sobre duas molas (x = 0 e x = 1000 mm) e uma guia."""
    return {
        "id": "molas", "nome": "Duas molas paralelas",
        "instancias": [{"id": "placa", "nome": "Placa", "portas": [_porta("p1", 0), _porta("p2", 1000)]}],
        "interfaces": [
            _mola("m1", "p1", 200), _mola("m2", "p2", 100),
            {"id": "guia", "tipo": "rigida", "a": {"instancia": "placa", "porta": "p1"},
             "transferidos": guia if guia is not None else ["ux", "rz"]},
        ],
        "fontes": [{"id": "F", "tipo": "forca", "instancia": "placa", "ponto": {"coordenadas": [x_da_forca, 0, 0]},
                    "vetor": {"componentes": [0, -100, 0], "unidade": "kN", "dimensao": "forca"}}],
        "casos": [{"id": "c1", "nome": "F", "parcelas": [{"fonte": "F"}]}],
    }


def _resolver(dados: dict, **pedido: object) -> c.ResultadoDoConjunto:
    return equilibrio.resolver(c.PedidoDeSolucao.model_validate(
        {"conjunto": dados, "revisao_de_entrada": dados.get("revisao", 1), **pedido}
    ))


def _r(res: c.ResultadoDoConjunto, interface: str, grau: str = "uy") -> float:
    valor = next(r for r in res.reacoes if r.interface == interface and r.grau == grau).valor
    assert valor is not None
    return valor


def _u(res: c.ResultadoDoConjunto, grau: str, corpo: str = "placa") -> float:
    valor = next(d for d in res.deslocamentos if d.instancia == corpo and d.grau == grau).valor
    assert valor is not None
    return valor


def test_duas_molas_paralelas_de_referencia() -> None:
    res = _resolver(_molas())
    assert res.estado == c.EstadoDoResultado.valido and res.metodo == "rigidez_linear"
    assert _r(res, "m1") == pytest.approx(200e3 / 3)
    assert _r(res, "m2") == pytest.approx(100e3 / 3)
    assert _u(res, "uy") == pytest.approx(-1 / 3)  # mm, o mesmo nas duas molas
    assert _u(res, "rz") == pytest.approx(0, abs=1e-15)
    # A guia segura o giro: M = 100·0,5 − 33,33·1 = 16,67 kN·m.
    assert abs(_r(res, "guia", "rz")) == pytest.approx(50e6 / 3)
    assert max(res.equilibrio["c1"].values()) < 1e-6


def test_sem_guia_de_giro_a_forca_no_centro_de_rigidez_tambem_so_translada() -> None:
    res = _resolver(_molas(x_da_forca=1000 / 3, guia=["ux"]))
    assert _r(res, "m1") == pytest.approx(200e3 / 3)
    assert _r(res, "m2") == pytest.approx(100e3 / 3)
    assert _u(res, "rz") == pytest.approx(0, abs=1e-15)


def test_compatibilidade_a_placa_gira_quando_a_forca_sai_do_centro_de_rigidez() -> None:
    # F no meio: o equilíbrio dá 50 kN em cada mola; as molas encurtam 0,25 e 0,5 mm.
    res = _resolver(_molas(x_da_forca=500, guia=["ux"]))
    assert _r(res, "m1") == pytest.approx(50e3) and _r(res, "m2") == pytest.approx(50e3)
    uy, rz = _u(res, "uy"), _u(res, "rz")
    assert uy == pytest.approx(-0.25)
    assert uy + rz * 1000 == pytest.approx(-0.5)


def test_rigidez_em_conjunto_isostatico_rigido_da_o_mesmo_que_o_equilibrio() -> None:
    a = _resolver(EXEMPLO)
    b = _resolver(EXEMPLO, metodo="rigidez_linear")
    assert b.metodo == "rigidez_linear"
    for ra, rb in zip(a.reacoes, b.reacoes, strict=True):
        assert rb.coeficientes == pytest.approx(ra.coeficientes)
    assert all(d.coeficientes.get("lambda", 0) == 0 for d in b.deslocamentos)
    assert b.capacidade and b.capacidade.valor == pytest.approx(1.4)


def test_ligacoes_rigidas_redundantes_pedem_a_rigidez_das_pecas() -> None:
    dados = _molas()
    dados["interfaces"] = [
        {"id": "e1", "tipo": "engaste", "a": {"instancia": "placa", "porta": "p1"}},
        {"id": "e2", "tipo": "engaste", "a": {"instancia": "placa", "porta": "p2"}},
    ]
    res = _resolver(dados, metodo="rigidez_linear")
    assert res.estado == c.EstadoDoResultado.indeterminado
    assert "redundantes" in res.faltam[0]
    # Pelo equilíbrio só, o mesmo conjunto diz que é hiperestático e sugere a mola.
    assert "mola" in _resolver(dados).faltam[0]


def test_mola_sem_guia_lateral_e_mecanismo() -> None:
    dados = _molas()
    dados["interfaces"] = dados["interfaces"][:2]  # nada segura x
    res = _resolver(dados)
    assert res.estado == c.EstadoDoResultado.indeterminado
    assert "mecanismo" in res.faltam[0]


def test_criterio_na_mola_com_lambda() -> None:
    dados = _molas()
    dados["parametros"] = [{"id": "lambda", "dimensao": "puro", "incognita": True}]
    dados["fontes"][0]["variavel"] = "lambda"
    dados["criterios"] = [{"id": "k1", "instancia": "placa", "condicao": "Força na mola 1",
                           "solicitacao": {"tipo": "forca_na_interface", "interface": "m1"},
                           "limite": {"valor": 50, "unidade": "kN", "dimensao": "forca"}}]
    res = _resolver(dados)
    assert res.capacidade and res.capacidade.valor == pytest.approx(0.75)  # 50 / 66,67
    desl = next(d for d in res.deslocamentos if d.grau == "uy")
    assert desl.valor is None and desl.coeficientes["lambda"] == pytest.approx(-1 / 3)


def test_mola_rotacional() -> None:
    # Barra em balanço presa por pino e mola de torção: M = F·L passa toda pela mola; θ = M/k.
    dados = {
        "id": "torcao", "nome": "Mola de torção",
        "instancias": [{"id": "placa", "nome": "Barra", "portas": [_porta("p1", 0), _porta("p2", 1000)]}],
        "interfaces": [
            {"id": "pino", "tipo": "articulacao", "a": {"instancia": "placa", "porta": "p1"}},
            {"id": "mola", "tipo": "mola_rotacional", "a": {"instancia": "placa", "porta": "p1"},
             "rigidez": {"valor": 50, "unidade": "kN·m/rad", "dimensao": "rigidez_rotacional"}},
        ],
        "fontes": [{"id": "F", "tipo": "forca", "instancia": "placa", "ponto": {"coordenadas": [1000, 0, 0]},
                    "vetor": {"componentes": [0, -1, 0], "unidade": "kN", "dimensao": "forca"}}],
        "casos": [{"id": "c1", "nome": "F", "parcelas": [{"fonte": "F"}]}],
    }
    res = _resolver(dados)
    assert _r(res, "mola", "rz") == pytest.approx(1e6)  # 1 kN·m, na base N·mm
    assert _u(res, "rz") == pytest.approx(-1 / 50)  # rad


def test_metodo_implicito_ainda_nao_entra() -> None:
    res = _resolver(copy.deepcopy(EXEMPLO), metodo="implicito")
    assert res.estado == c.EstadoDoResultado.indeterminado and "implícito" in res.faltam[0]
