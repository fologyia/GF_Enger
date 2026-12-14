"""Circuito fechado (TE-003) contra a página original rodada (``fixtures/referencias/termica``)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.fluidos.rede_de_tubos import _sem_nan
from app.calculo.termica import circuito_fechado as motor
from app.schemas import termica as s
from core import circuito as ci

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures" / "referencias" / "termica" / "circuito_fechado.json")
    .read_text(encoding="utf-8")
)
CASOS = REFERENCIA["casos"]
STATUS = {
    "OK": ("sucessos", "O circuito atende: pressões, velocidades, temperaturas e vaso dentro dos limites."),
    "ALERTA": ("avisos", "O circuito funciona, mas pede atenção: veja os alertas na tabela de verificação."),
    "NÃO OK": ("erros", "O circuito não atende em algum ponto: o que não passa está em vermelho no desenho e NÃO OK na tabela."),
}


def _entrada(estado: dict[str, Any]) -> s.EntradaDoCircuito:
    campos = {"fluido": "circ_fluido", "t_ar": "circ_t_ar", "t_inicial": "circ_t0", "p_min": "circ_pmin",
              "v_max": "circ_vmax", "horas": "circ_dur", "dia": "circ_dia"}
    dados: dict[str, Any] = {"desenho": estado.get("circ_dados") or ci.exemplo_desenhado()}
    dados.update({campo: estado[chave] for campo, chave in campos.items() if chave in estado})
    dados["automatico"] = estado.get("circ_dur_modo", "Automático") == "Automático"
    return s.EntradaDoCircuito.model_validate(dados)


def _br(v: float, casas: int) -> str:
    return f"{v:,.{casas}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _tela(r: s.ResultadoDoCircuito) -> dict[str, Any]:
    tela: dict[str, Any] = {"erros": [*r.erros] + ([r.falha] if r.falha else []), "sucessos": [], "avisos": [], "metricas": []}
    if r.status is None:
        return tela
    lista, texto = STATUS.get(r.status, STATUS["NÃO OK"])
    tela[lista].append(texto)
    assert r.vazao_bomba_m3h is not None
    tela["metricas"].append(["Vazão da bomba", f"{_br(r.vazao_bomba_m3h, 2)} m³/h"])
    if r.saida_mais_quente:
        tela["metricas"].append(["Saída mais quente", f"{_br(r.saida_mais_quente['valor'], 1)} °C ({r.saida_mais_quente['nome']})"])
    if r.tem_vaso:
        assert r.vaso_bar is not None
        tela["metricas"] += [["Vaso de expansão", f"até {_br(r.vaso_bar, 2)} bar"], ["Estabiliza em", r.estabiliza or "—"]]
    tela["avisos"] += r.avisos
    return tela


@pytest.mark.parametrize("nome", CASOS)
def test_tela_igual_a_da_pagina(nome: str) -> None:
    ref = CASOS[nome]["tela"]
    tela = _tela(motor.calcular(_entrada(CASOS[nome]["estado"])))
    for chave in ("metricas", "erros", "sucessos", "avisos"):
        assert tela[chave] == ref[chave], chave


def _tabela(ref: dict[str, Any], colunas: tuple[str, ...]) -> list[dict[str, Any]] | None:
    achadas = [t["linhas"] for t in ref["tabelas"] if tuple(t["colunas"][: len(colunas)]) == colunas]
    return achadas[0] if achadas else None


@pytest.mark.parametrize("nome", CASOS)
def test_tabelas_marcas_cena_e_registro_iguais(nome: str) -> None:
    ref = CASOS[nome]["tela"]
    e = _entrada(CASOS[nome]["estado"])
    r = motor.calcular(e)
    tubos = _tabela(ref, ("Tubo", "Diâmetro interno (mm)"))
    if tubos is not None:
        ids = [str(t["id"]) for t in e.desenho.trechos if (t.get("tipo") or ci.TUBO) == ci.TUBO]
        assert [round(r.comprimentos[i], 2) for i in ids] == [t["Desenhado (m)"] for t in tubos]
    if r.status is None:
        assert ref["registro"] is None and ref["cena"] is None
        return
    assert r.elementos is not None and r.pontos is not None
    assert [dict(zip(r.elementos.colunas, x, strict=True)) for x in r.elementos.linhas] == _tabela(ref, ("Elemento", "Tipo"))
    assert [dict(zip(r.pontos.colunas, x, strict=True)) for x in r.pontos.linhas] == _tabela(ref, ("Ponto", "Cota (m)", "Pressão (bar)"))
    verificacoes = _tabela(ref, ("Verificação",)) or []
    assert [(v.nome, v.status, v.formula, v.referencia) for v in r.verificacoes] == [
        (v["Verificação"], v["Status"], v["Fórmula"], v["Referência"]) for v in verificacoes
    ]
    assert r.premissas == ref["premissas"]
    assert r.marcas == _sem_nan(ref["marcas"])
    cena, esperada = r.cena, _sem_nan(ref["cena"])
    assert cena is not None and esperada is not None
    # O id da cena sai do hash() do Python, que muda a cada processo (no original também).
    assert {k: v for k, v in cena.items() if k != "id"} == {k: v for k, v in esperada.items() if k != "id"}
    registro = motor.registrar(e.model_dump())
    assert registro["capacidade_id"] == motor.CAPACIDADE
    fora = {"id", "criado_em", "atualizado_em", "capacidade_id"}
    assert {k: v for k, v in json.loads(json.dumps(registro, default=str)).items() if k not in fora} == {
        k: v for k, v in ref["registro"].items() if k not in fora
    }


def test_catalogo_igual_a_pagina() -> None:
    c = motor.catalogo()
    assert c.exemplo.model_dump() == REFERENCIA["pagina"]["exemplo"]
    assert c.fluidos == REFERENCIA["pagina"]["fluidos"]
    assert set(c.campos) == set(ci.NOMES)


def test_circuito_no_projeto_gravado_registrado_e_no_memorial(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Resfriamento das máquinas"}).json()["id"]
    base = "/api/v1/thermal/closed-circuit"
    entrada = motor.catalogo().padrao.model_dump(mode="json")
    criado = cliente.post(f"{base}/projects/{projeto}", json={"nome": "Circuito das injetoras", "entrada": entrada})
    assert criado.status_code == 201, criado.text
    doc = criado.json()["documento"]
    assert criado.json()["resumo"] == {"pontos": 12, "trechos": 13, "status": "OK"}
    assert cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": 1, "conteudo": {}}).status_code == 422
    registros = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1})
    assert registros.status_code == 200, registros.text
    assert [r["componente"] for r in registros.json()] == ["circuito_fechado"]
    word = cliente.get(f"/api/v1/projects/{projeto}/records/{registros.json()[0]['id']}/report/docx")
    assert word.status_code == 200, word.text
    lista = cliente.get(f"{base}/projects/{projeto}").json()["circuitos"]
    assert len(lista) == 1 and len(lista[0]["registro_ids"]) == 1
    apagado = cliente.delete(f"{base}/projects/{projeto}/{doc['id']}", params={"versao": 1})
    assert apagado.json() == {"circuitos": []}
