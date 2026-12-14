"""Tanques e linhas no tempo (FL-003) contra a página original rodada (``fixtures/referencias/fluidos``)."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.fluidos import tanques_e_linhas as motor
from app.calculo.fluidos.rede_de_tubos import _sem_nan
from app.schemas import tanques as s
from core import tanque_no_tempo as tq

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures" / "referencias" / "fluidos" / "tanques_e_linhas.json")
    .read_text(encoding="utf-8")
)
CASOS = REFERENCIA["casos"]
_N = tq._n
FORMAS = {"Cilíndrico vertical": "vertical", "Retangular": "retangular", "Cilíndrico horizontal": "horizontal"}
SAIDAS = {"Orifício no fundo": "orificio", "Tubo saindo do fundo": "tubo", "Bomba de vazão fixa": "bomba",
          "Nenhuma (só enche)": "nenhuma", "Tubo para outro tanque (vasos comunicantes)": "vasos"}
AQUECIMENTOS = {"Resistência (potência fixa)": "potencia", "Serpentina ou camisa": "serpentina", "Nenhum": "nenhum"}
EVENTOS = {"Abrir a válvula": "valvula", "Ligar a bomba": "bomba"}
#: chave da página -> campo da entrada, por aba.
CAMPOS = {
    "tqn": {"h": "altura_m", "d": "diametro_m", "c": "comprimento_m", "l": "largura_m", "h0": "nivel_m",
            "qe": "entrada_L_s", "do": "furo_mm", "cd": "cd", "dt": "tubo_mm", "lt": "tubo_m", "mat": "material",
            "k": "k_local", "z": "desnivel_m", "fluido": "fluido", "qb": "vazao_bomba_L_s", "d2": "diametro2_m",
            "h2": "altura2_m", "n2": "nivel2_m", "z2": "cota2_m"},
    "tqt": {"v": "volume_m3", "t0": "t_inicial", "rho": "rho", "cp": "cp", "p": "potencia_kW", "uas": "ua_serpentina",
            "ts": "t_serpentina", "set": "termostato", "uap": "ua_parede", "ta": "t_ar", "m": "vazao_kg_s",
            "te": "t_entrada"},
    "lnp": {"l": "comprimento_m", "d": "diametro_mm", "mat": "material", "k": "k_local", "z": "desnivel_m",
            "fluido": "fluido", "tm": "t_manobra", "kv": "k_valvula", "a": "celeridade", "h0": "h0_m", "qm": "qmax_L_s"},
    "lnt": {"l": "comprimento_m", "d": "diametro_mm", "e": "parede_mm", "mat": "material", "q": "vazao_L_s",
            "iso": "isolamento_mm", "kiso": "k_isolamento", "h": "h_externo", "ta": "t_ar", "t0": "t_inicial",
            "te": "t_entrada", "prazo": "prazo", "prazo_u": "prazo_unidade"},
}
ABAS = {"nivel": ("nivel", "tqn"), "vasos": ("nivel", "tqn"), "termico": ("termico", "tqt"),
        "partida": ("partida", "lnp"), "tubo": ("tubo", "lnt")}


def _entrada(caso: dict[str, Any]) -> s.EntradaDeTanques:
    aba, p = ABAS[caso["aba"]]
    estado = caso["estado"]
    dados: dict[str, Any] = {campo: estado[f"{p}_{k}"] for k, campo in CAMPOS[p].items() if f"{p}_{k}" in estado}
    tempo: dict[str, Any] = {"automatico": estado.get(f"{p}_modo", "Automático") == "Automático"}
    tempo.update({c: estado[f"{p}_{k}"] for c, k in (("duracao", "dur"), ("unidade", "dur_u"), ("alvo", "alvo"))
                  if f"{p}_{k}" in estado})
    dados["tempo"] = tempo
    if f"{p}_forma" in estado:
        dados["forma"] = FORMAS[estado[f"{p}_forma"]]
    if f"{p}_saida" in estado:
        dados["saida"] = SAIDAS[estado[f"{p}_saida"]]
    if "tqt_aq" in estado:
        dados["aquecimento"] = AQUECIMENTOS[estado["tqt_aq"]]
    if "tqt_liq" in estado:
        dados["agua"] = estado["tqt_liq"] == "Água (CoolProp)"
    if "lnp_evento" in estado:
        dados["evento"] = EVENTOS[estado["lnp_evento"]]
    dados["com_bomba"] = {k.removeprefix("lnp_bomba_"): v for k, v in estado.items() if k.startswith("lnp_bomba_")}
    return s.EntradaDeTanques.model_validate({"aba": aba, aba: dados})


def _parecido(a: Any, b: Any, onde: str = "") -> None:
    if isinstance(a, dict) and isinstance(b, dict):
        assert set(a) == set(b), onde
        for k in a:
            _parecido(a[k], b[k], f"{onde}.{k}")
    elif isinstance(a, list) and isinstance(b, list):
        assert len(a) == len(b), onde
        for i, (x, y) in enumerate(zip(a, b, strict=True)):
            _parecido(x, y, f"{onde}[{i}]")
    elif isinstance(a, float) or isinstance(b, float):
        assert math.isclose(float(a), float(b), rel_tol=1e-9, abs_tol=1e-12), onde
    else:
        assert a == b, onde


def _avisos(r: s.ResultadoDeTanques) -> list[str]:
    avisos = []
    if r.nao_chega:
        n = r.nao_chega
        avisos.append(
            f"A saída não chega a {_N(n.alvo, 1)} °C nem em regime permanente: a perda "
            f"pelo caminho a deixa em {_N(n.permanente, 1)} °C. Isolar o tubo ou "
            "aumentar a vazão resolve."
        )
    return avisos + list(r.avisos)


@pytest.mark.parametrize("nome", CASOS)
def test_tela_igual_a_da_pagina(nome: str) -> None:
    caso, ref = CASOS[nome], CASOS[nome]["tela"]
    r = motor.calcular(_entrada(caso))
    assert r.erros == ref["erros"]
    assert [[m.rotulo, m.texto] for m in r.metricas] == ref["metricas"]
    assert _avisos(r) == ref["avisos"]
    legendas = [] if r.agua is None else [
        f"ρ = {_N(r.agua.rho, 1)} kg/m³\n\nc_p = {_N(r.agua.cp, 0)} J/(kg·K)\n\na {_N(r.agua.t, 1)} °C, 1 atm"
    ]
    assert legendas == [x for x in ref["legendas"] if x.startswith("ρ =")]
    tabelas = {t["colunas"][0]: t["linhas"] for t in ref["tabelas"]}
    assert [(v.nome, v.status, v.formula) for v in r.verificacoes] == [
        (v["Verificação"], v["Status"], v["Fórmula"]) for v in tabelas.get("Verificação", [])
    ]
    assert r.vasos == (caso["aba"] == "vasos")


@pytest.mark.parametrize("nome", CASOS)
def test_cena_hipoteses_e_registro_iguais(nome: str) -> None:
    caso, ref = CASOS[nome], CASOS[nome]["tela"]
    e = _entrada(caso)
    r = motor.calcular(e)
    if not r.calculado:
        assert ref["cena"] is None and ref["registro"] is None
        with pytest.raises(ValueError):
            motor.registrar(e.model_dump())
        return
    assert r.hipoteses == ref["hipoteses"]
    assert r.cena is not None
    # O id da cena sai do hash() do Python, que muda a cada processo (no original também).
    esperada = _sem_nan(ref["cena"])
    assert esperada is not None
    _parecido({k: v for k, v in r.cena.items() if k != "id"}, {k: v for k, v in esperada.items() if k != "id"}, "cena")
    registro = motor.registrar(e.model_dump())
    assert registro["capacidade_id"] == motor.CAPACIDADES[caso["aba"]]
    fora = {"id", "criado_em", "atualizado_em", "capacidade_id"}
    _parecido({k: v for k, v in json.loads(json.dumps(registro, default=str)).items() if k not in fora},
              {k: v for k, v in ref["registro"].items() if k not in fora}, "registro")


def test_catalogo_e_padrao() -> None:
    c = motor.catalogo()
    assert c.fluidos[0] == c.padrao.nivel.fluido == c.padrao.partida.fluido
    assert c.materiais_tubo[0] == c.padrao.nivel.material
    assert c.materiais_parede[0] == c.padrao.tubo.material


def test_rotas_e_calculos_do_projeto(cliente: TestClient) -> None:
    base = "/api/v1/fluids/tanks-and-lines"
    assert cliente.get(f"{base}/catalog").status_code == 200
    resposta = cliente.post(f"{base}/calculate", json={"aba": "partida"})
    assert resposta.status_code == 200
    assert resposta.json()["metricas"][0]["texto"] == "16,86 L/s"
    projeto = cliente.post("/api/v1/projects", json={"nome": "Tanques"}).json()["id"]
    criado = cliente.post(f"{base}/projects/{projeto}", json={"nome": "Tanque de água", "entrada": {"aba": "termico"}})
    assert criado.status_code == 201, criado.text
    doc = criado.json()["documento"]
    assert doc["tipo"] == "tanks_and_lines"
    assert criado.json()["resumo"] == {"aba": "termico", "calculado": True}
    registros = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1})
    assert registros.status_code == 200, registros.text
    assert [r["componente"] for r in registros.json()] == ["tanques_e_linhas"]
    word = cliente.get(f"/api/v1/projects/{projeto}/records/{registros.json()[0]['id']}/report/docx")
    assert word.status_code == 200, word.text
    gravado = cliente.put(f"{base}/projects/{projeto}/{doc['id']}",
                          json={"nome": "Tanque de água", "entrada": {"aba": "tubo"}, "versao": 1})
    assert gravado.status_code == 200, gravado.text
    lista = cliente.get(f"{base}/projects/{projeto}").json()["calculos"]
    assert len(lista) == 1 and lista[0]["documento"]["versao"] == 2
    apagado = cliente.delete(f"{base}/projects/{projeto}/{doc['id']}", params={"versao": 2})
    assert apagado.json() == {"calculos": []}
