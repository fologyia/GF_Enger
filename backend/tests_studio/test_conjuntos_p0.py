"""Adendo A, P0: contratos, unidades, referenciais e conferência do conjunto.

O conjunto de referência é a viga biapoiada de 2,0 m das figuras A.6 e A.7 (CONTINUACAO.md, 10.6),
com os pinos e chapas dos apoios A e B: F a 0,5 m de A e Q a 1,5 m de A, ambas multiplicadas pelo
λ comum. A P0 não resolve o conjunto; os testes conferem os contratos e o transporte de esforços,
e a reação de referência sai do equilíbrio da resultante calculada aqui.
"""

from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.calculo.conjuntos import fisica, validacao
from app.calculo.conjuntos import unidades as un
from app.schemas import conjuntos as c

BIBLIOTECA = {("solidos", "Viga biapoiada"): [1], ("solidos", "Pino"): [1, 2], ("solidos", "Chapa com furo"): [1]}


def _porta(id_: str, x: float) -> dict:
    return {"id": id_, "ponto": {"coordenadas": [x, 0, 0]}}


def _viga() -> dict:
    def peca(id_: str, nome: str, subfluxo: str, versao: int = 1) -> dict:
        return {
            "id": id_, "nome": nome, "portas": [_porta("p", 0.0)],
            "regioes": [{"id": "r1", "posicao": {"coordenadas": [0, 0, 0]}}],
            "modelos": [{"id": "m1", "regiao": "r1", "subfluxo": {"nome": subfluxo, "versao": versao}}],
        }

    viga = peca("viga", "Viga", "Viga biapoiada")
    viga["portas"] = [_porta("A", 0.0), _porta("B", 2000.0)]
    kn = {"unidade": "kN", "dimensao": "forca"}
    return {
        "id": "viga-biapoiada", "nome": "Viga biapoiada com pinos e chapas",
        "instancias": [viga, peca("pinoA", "Pino A", "Pino", 2), peca("chapaA", "Chapa A", "Chapa com furo"),
                       peca("pinoB", "Pino B", "Pino", 2), peca("chapaB", "Chapa B", "Chapa com furo")],
        "interfaces": [
            {"id": "i1", "tipo": "articulacao", "a": {"instancia": "viga", "porta": "A"}, "b": {"instancia": "pinoA", "porta": "p"}},
            {"id": "i2", "tipo": "rigida", "a": {"instancia": "pinoA", "porta": "p"}, "b": {"instancia": "chapaA", "porta": "p"}},
            {"id": "i3", "tipo": "articulacao", "a": {"instancia": "viga", "porta": "B"}, "b": {"instancia": "pinoB", "porta": "p"}},
            {"id": "i4", "tipo": "rigida", "a": {"instancia": "pinoB", "porta": "p"}, "b": {"instancia": "chapaB", "porta": "p"}},
            {"id": "i5", "tipo": "engaste", "a": {"instancia": "chapaA", "porta": "p"}},
            {"id": "i6", "tipo": "apoio_simples", "a": {"instancia": "chapaB", "porta": "p"}},
        ],
        "parametros": [{"id": "lambda", "dimensao": "puro", "incognita": True}],
        "fontes": [
            {"id": "F", "tipo": "forca", "instancia": "viga", "ponto": {"coordenadas": [500, 0, 0]},
             "vetor": {"componentes": [0, -40, 0], **kn}, "variavel": "lambda"},
            {"id": "Q", "tipo": "forca", "instancia": "viga", "ponto": {"coordenadas": [1500, 0, 0]},
             "vetor": {"componentes": [0, -20, 0], **kn}, "variavel": "lambda"},
        ],
        "casos": [{"id": "c1", "nome": "Trajetória comum", "parcelas": [{"fonte": "F"}, {"fonte": "Q"}]}],
        "criterios": [
            {"id": "k1", "instancia": "viga", "modelo": "m1", "condicao": "Momento na viga",
             "limite": {"valor": 28, "unidade": "kN·m", "dimensao": "momento"}},
            {"id": "k2", "instancia": "chapaA", "modelo": "m1", "condicao": "Esmagamento da chapa A",
             "limite": {"valor": 49, **kn}},
        ],
    }


def _conferir(dados: dict) -> c.ConferenciaDoConjunto:
    return validacao.conferir(c.Conjunto.model_validate(dados), BIBLIOTECA)


def _codigos(conferencia: c.ConferenciaDoConjunto) -> set[str]:
    return {d.codigo for d in conferencia.diagnosticos if d.nivel == "erro"}


def test_conjunto_de_referencia_e_valido() -> None:
    conferencia = _conferir(_viga())
    assert conferencia.estado == c.EstadoDoResultado.valido
    assert all(d.nivel == "alerta" for d in conferencia.diagnosticos)


def test_reacoes_de_referencia_pela_resultante() -> None:
    """R_A = 0,75F + 0,25Q e R_B = 0,25F + 0,75Q: com F = 40λ e Q = 20λ, 35λ e 25λ kN."""
    conjunto = c.Conjunto.model_validate(_viga())
    lam = 1.4
    forca, momento = fisica.resultante(conjunto, [(f, lam) for f in conjunto.fontes], o=(0.0, 0.0, 0.0))
    r_b = -momento[2] / 2000.0  # ΣM_A = 0
    r_a = -forca[1] - r_b  # ΣF_y = 0
    assert r_a == pytest.approx(35_000 * lam)
    assert r_b == pytest.approx(25_000 * lam)
    assert forca[1] + r_a + r_b == pytest.approx(0.0, abs=1e-9)  # equilíbrio global


@pytest.mark.parametrize("angulo", [0.0, 0.3, math.pi / 2, 2.5])
@pytest.mark.parametrize("origem", [(0.0, 0.0, 0.0), (250.0, -40.0, 7.0)])
def test_resultante_nao_depende_do_referencial(angulo: float, origem: tuple[float, float, float]) -> None:
    """A mesma ação escrita num referencial girado e transladado dá a mesma resultante global."""
    dados = _viga()
    base = c.Conjunto.model_validate(dados)
    eixos = fisica.rotacao_z(angulo)
    dados["referenciais"] = [{"id": "local", "origem": list(origem), "eixos": [list(e) for e in eixos]}]
    for fonte in dados["fontes"]:
        # Componentes e ponto no referencial local: a inversa da rotação (transposta) e da translação.
        global_v = fonte["vetor"]["componentes"]
        global_p = [p - o for p, o in zip(fonte["ponto"]["coordenadas"], origem, strict=True)]
        local = lambda v: [sum(eixos[i][k] * v[k] for k in range(3)) for i in range(3)]  # noqa: E731
        fonte["vetor"] = {**fonte["vetor"], "componentes": local(global_v), "referencial": "local"}
        fonte["ponto"] = {"coordenadas": local(global_p), "referencial": "local"}
    girado = c.Conjunto.model_validate(dados)
    assert validacao.conferir(girado, BIBLIOTECA).estado == c.EstadoDoResultado.valido
    o = (100.0, 50.0, 0.0)
    esperado = fisica.resultante(base, [(f, 1.0) for f in base.fontes], o)
    obtido = fisica.resultante(girado, [(f, 1.0) for f in girado.fontes], o)
    for a, b in zip(esperado, obtido, strict=True):
        assert a == pytest.approx(b, abs=1e-6)


def test_transporte_do_momento() -> None:
    # M_O = M_P + r_OP × F: força de 10 N em y, a 100 mm em x de O, dá 1000 N·mm em z.
    assert fisica.transportar((0, 0, 5), (0, 10, 0), (100, 0, 0), (0, 0, 0)) == (0, 0, 1005)


def test_unidades_na_base_do_montador() -> None:
    assert un.para_base(2.0, "kN·m", "momento") == 2e6
    assert un.para_base(200, "kN/mm", un.RIGIDEZ) == 2e5
    assert un.para_base(180, "°", "angulo") == pytest.approx(math.pi)
    assert not un.mesma_dimensao("momento", un.RIGIDEZ_ROTACIONAL)  # mesmas potências, outra coisa
    assert un.mesma_dimensao("medida", "comprimento")
    with pytest.raises(un.ErroDeUnidade, match="não é unidade de forca"):
        un.para_base(1, "MPa", "forca")


def test_contrato_recusa_unidade_errada_e_incognita_com_valor() -> None:
    with pytest.raises(ValidationError, match="não é unidade"):
        c.Grandeza(valor=1, unidade="mm", dimensao="forca")
    with pytest.raises(ValidationError, match="incógnita não tem valor"):
        c.Parametro(id="x", dimensao="puro", incognita=True, valor={"valor": 1, "unidade": "", "dimensao": "puro"})
    with pytest.raises(ValidationError, match="mínimo passa do máximo"):
        c.Parametro(id="d", dimensao="medida", minimo={"valor": 2, "unidade": "cm", "dimensao": "medida"},
                    maximo={"valor": 10, "unidade": "mm", "dimensao": "medida"})


def test_erros_de_montagem_do_conjunto() -> None:
    dados = _viga()
    dados["instancias"].append({**dados["instancias"][1]})  # pinoA repetido
    dados["interfaces"][0]["b"]["porta"] = "nao-existe"
    dados["interfaces"].append({"id": "i7", "tipo": "mola_linear", "a": {"instancia": "viga", "porta": "A"}})
    dados["interfaces"].append({"id": "i8", "tipo": "mola_rotacional", "a": {"instancia": "viga", "porta": "B"},
                                "rigidez": {"valor": 10, "unidade": "N/mm", "dimensao": un.RIGIDEZ}})
    dados["fontes"][0]["vetor"] = {"componentes": [0, 1, 0], "unidade": "N·m", "dimensao": "momento"}
    dados["fontes"][1]["variavel"] = "comprimento"
    dados["parametros"] += [
        {"id": "comprimento", "dimensao": "medida", "valor": {"valor": 2, "unidade": "m", "dimensao": "medida"}},
        {"id": "a", "dimensao": "puro", "de": "b"}, {"id": "b", "dimensao": "puro", "de": "a"},
    ]
    dados["casos"][0]["parcelas"].append({"fonte": "fantasma"})
    dados["instancias"][0]["modelos"][0]["subfluxo"] = {"nome": "Viga biapoiada", "versao": 3}
    conferencia = _conferir(dados)
    assert conferencia.estado == c.EstadoDoResultado.incompativel
    textos = " | ".join(d.texto for d in conferencia.diagnosticos)
    assert {"id_repetido", "interface", "lei", "dimensao", "ciclo", "caso", "subfluxo"} <= _codigos(conferencia)
    assert "precisa da rigidez" in textos and "é rigidez_rotacional, não rigidez" in textos
    assert "a → b → a" in textos or "b → a → b" in textos
    assert "versão 3" in textos


def test_graus_da_interface_tem_que_existir_na_porta() -> None:
    dados = _viga()
    dados["instancias"][0]["portas"][0]["graus"] = ["uy"]
    assert "graus" in _codigos(_conferir(dados))  # a articulação passa ux, uy e uz


def test_versao_nova_do_subfluxo_avisa_mas_mantem_a_usada() -> None:
    dados = _viga()
    dados["instancias"][1]["modelos"][0]["subfluxo"]["versao"] = 1
    conferencia = _conferir(dados)
    assert conferencia.estado == c.EstadoDoResultado.valido
    assert any(d.codigo == "subfluxo" and "versão 2" in d.texto for d in conferencia.diagnosticos)


def test_referenciais_com_ciclo_ou_eixos_tortos() -> None:
    dados = _viga()
    dados["referenciais"] = [
        {"id": "r1", "pai": "r2"}, {"id": "r2", "pai": "r1"},
        {"id": "torto", "eixos": [[1, 0, 0], [1, 1, 0], [0, 0, 1]]},
    ]
    textos = " | ".join(d.texto for d in _conferir(dados).diagnosticos)
    assert "ciclo" in textos and "ortonormais" in textos


def test_api_confere_com_a_biblioteca_do_montador(cliente: TestClient) -> None:
    conjunto = {"nome": "Pino", "grafo": {"nos": [], "fios": []}, "portas": {"entradas": [], "saidas": []}}
    from app.repositories import banco
    from app.repositories import conjuntos as biblioteca

    sessao = next(banco.sessao())
    biblioteca.salvar(sessao, "solidos", conjunto)
    sessao.close()
    dados = {"id": "so-pino", "nome": "Só o pino", "instancias": [
        {"id": "pino", "nome": "Pino", "modelos": [{"id": "m1", "subfluxo": {"nome": "Pino", "versao": 1}}]},
        {"id": "outro", "nome": "Pino velho", "modelos": [{"id": "m1", "subfluxo": {"nome": "Pino", "versao": 9}}]},
    ]}
    resposta = cliente.post("/api/v1/assemblies/validate", json=dados)
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["estado"] == "incompativel"
    assert [d["onde"] for d in resposta.json()["diagnosticos"]] == ["outro.m1"]
    assert cliente.post("/api/v1/assemblies/validate", json={**dados, "x": 1}).status_code == 422
    unidades = cliente.get("/api/v1/assemblies/units").json()
    assert unidades["rigidez"] == ["N/mm", "kN/mm", "kN/m", "N/m"]
