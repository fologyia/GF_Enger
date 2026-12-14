"""Contenção lateral (EM-010) contra a página original rodada (``fixtures/referencias/metalica``)."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.metalica import contencao_lateral as motor
from app.calculo.metalica import padrao
from core import cena_3d as c3

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures" / "referencias" / "metalica" / "contencao_lateral.json")
    .read_text(encoding="utf-8")
)
CASOS = REFERENCIA["casos"]
_ESCAPAR = str.maketrans({c: "\\" + c for c in "\\`*_[]<>#$~|"})


def _md(texto: str) -> str:
    """``components.verification_table.texto_markdown`` do original."""
    return texto.translate(_ESCAPAR)


def _dados(estado: dict[str, Any]) -> dict[str, Any]:
    """As chaves ``cl_*`` da página nos campos da entrada (a bitola fica em ``cl_perfil_<letra>``)."""
    dados = {k[3:]: v for k, v in estado.items() if not k.startswith("cl_perfil_")}
    familia = dados.get("familia", motor.cl.EntradaContencao().familia)
    if (chave := f"cl_perfil_{familia[:1]}") in estado:
        dados["perfil"] = estado[chave]
    return dados


def _parecido(a: Any, b: Any, onde: str = "") -> None:
    if isinstance(a, dict) and isinstance(b, dict):
        assert set(a) == set(b), onde
        for k in a:
            _parecido(a[k], b[k], f"{onde}.{k}")
    elif isinstance(a, list | tuple) and isinstance(b, list | tuple):
        assert len(a) == len(b), onde
        for i, (x, y) in enumerate(zip(a, b, strict=True)):
            _parecido(x, y, f"{onde}[{i}]")
    elif isinstance(a, float) or isinstance(b, float):
        assert math.isclose(float(a), float(b), rel_tol=1e-9, abs_tol=1e-12), onde
    else:
        assert a == b, onde


@pytest.mark.parametrize("nome", list(CASOS))
def test_tela_igual_a_da_pagina(nome: str) -> None:
    caso = CASOS[nome]
    ref = caso["tela"]
    r = padrao.calcular(motor.FERRAMENTA, _dados(caso["estado"]))
    if r.erros:
        assert ref["erros"] == r.erros
        assert ref["tabelas"] == [] and ref["registro"] is None
        return
    assert ref["metricas"] == [["Situação", r.situacao], ["Maior aproveitamento", f"{100 * r.aproveitamento:.0f} %"]]
    assert f"**Governa**  \n{r.governa or '—'}" in ref["markdown"]
    if r.situacao == "ATENDE":
        assert ref["sucessos"] == [r.frase] and ref["erros"] == []
    elif r.situacao == "ATENDE COM RESSALVAS":
        assert r.frase in ref["avisos"]
    else:
        assert ref["erros"] == [r.frase]
    if r.avisos:
        assert "\n".join(f"- {a}" for a in r.avisos) in ref["markdown"]
    assert len(r.grupos) == len(ref["tabelas"])
    for grupo, tabela in zip(r.grupos, ref["tabelas"], strict=True):
        assert f"**{_md(grupo.nome)}**" in ref["markdown"] and f"#### {_md(grupo.nome)}" in ref["markdown"]
        assert [[x.verificacao, x.solicitante, x.resistente, x.aproveitamento, x.status] for x in grupo.linhas] == [
            [linha[c] for c in tabela["colunas"]] for linha in tabela["linhas"]]
        for x in grupo.linhas:
            partes = [f"**{_md(x.verificacao)}** — {x.status} ({_md(f'{x.solicitante} / {x.resistente}')})"]
            if x.formula:
                partes.append(f"Fórmula: {_md(x.formula)}")
            if x.referencia:
                partes.append(f"Referência: {_md(x.referencia)}")
            assert "  \n".join(partes) in ref["markdown"]
    # O gráfico do aproveitamento: as barras que ``grafico_das_verificacoes`` desenha.
    barras = [(n, v, st) for n, v, st in ref["grafico"] if v is not None and st in ("OK", "NÃO OK", "ALERTA")]
    esperadas = sorted(barras, key=lambda b: -b[1]) if len(barras) >= 2 else []
    _parecido([[b.nome, b.valor, b.status] for b in r.grafico], [list(b) for b in esperadas], "grafico")


@pytest.mark.parametrize("nome", [n for n, c in CASOS.items() if c["tela"]["registro"] is not None])
def test_desenho_e_registro_iguais(nome: str) -> None:
    caso = CASOS[nome]
    ref = caso["tela"]
    conta = motor.conta(_dados(caso["estado"]))
    _parecido([json.loads(json.dumps(c3.desenho_para_dicionario(d))) for d in conta.desenhos], ref["desenhos"], "desenhos")
    assert conta.registro is not None
    fora = {"id", "criado_em", "atualizado_em"}
    _parecido({k: v for k, v in json.loads(json.dumps(conta.registro, default=str)).items() if k not in fora},
              ref["registro"], "registro")
    registro = padrao.registrar(motor.FERRAMENTA, _dados(caso["estado"]))
    assert registro["capacidade_id"] == "metalica.contencao_lateral"


def test_campos_escondidos_ficam_no_padrao() -> None:
    """Como na página: o que o caso não mostra fica no valor de partida, seja qual for o da sessão."""
    P = motor.cl.EntradaContencao()
    e = padrao.entrada(motor.FERRAMENTA, {"N_Sd": 1.0, "n": 9, "beta": 1.0, "d": 5.0, "perfil": "I 3\" x 8,48"})
    assert (e.N_Sd, e.n, e.beta, e.d, e.perfil) == (P.N_Sd, P.n, P.beta, P.d, P.perfil)


def test_rotas_e_calculos_do_projeto(cliente: TestClient) -> None:
    base = "/api/v1/steel/lateral-restraint"
    catalogo = cliente.get(f"{base}/catalog").json()
    assert catalogo["padrao"]["caso"] == catalogo["opcoes"]["caso"][1]
    assert catalogo["padrao"]["perfil"] in catalogo["opcoes"]["perfil:W e HP (Gerdau)"]
    resposta = cliente.post(f"{base}/calculate", json={})
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["situacao"] == "ATENDE" and resposta.json()["figuras"][0]["svg"].startswith("data:image/svg+xml")
    erro = cliente.post(f"{base}/calculate", json={"familia": "Soldado (informar)", "d": 20.0}).json()
    assert erro["erros"] == ["Perfil: As mesas ocupam toda a altura do perfil."]
    word = cliente.post(f"{base}/report/docx", json={})
    assert word.status_code == 200 and word.content[:2] == b"PK"
    projeto = cliente.post("/api/v1/projects", json={"nome": "Contenções"}).json()["id"]
    criado = cliente.post(f"{base}/projects/{projeto}", json={"nome": "Travamento V1", "entrada": {"M_Sd": 250.0}})
    assert criado.status_code == 201, criado.text
    doc = criado.json()["documento"]
    assert doc["tipo"] == "lateral_restraint"
    assert criado.json()["resumo"]["situacao"] == "ATENDE"
    registros = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1})
    assert registros.status_code == 200, registros.text
    assert [r["componente"] for r in registros.json()] == ["contencao_lateral"]
    word = cliente.get(f"/api/v1/projects/{projeto}/records/{registros.json()[0]['id']}/report/docx")
    assert word.status_code == 200, word.text
    gravado = cliente.put(f"{base}/projects/{projeto}/{doc['id']}",
                          json={"nome": "Travamento V1", "entrada": {"familia": "Soldado (informar)", "d": 20.0},
                                "versao": 1})
    assert gravado.status_code == 200, gravado.text
    assert gravado.json()["resumo"] is None
    lista = cliente.get(f"{base}/projects/{projeto}").json()["calculos"]
    assert len(lista) == 1 and lista[0]["documento"]["versao"] == 2
    apagado = cliente.delete(f"{base}/projects/{projeto}/{doc['id']}", params={"versao": 2})
    assert apagado.json() == {"calculos": []}
