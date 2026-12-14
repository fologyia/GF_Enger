"""Rede de tubos (FL-002) contra a página original rodada (``fixtures/referencias/fluidos``).

Cada caso da referência é o estado da página (desenho, fluido, limites, padrão do dia); aqui o
mesmo estado vira a entrada do Studio, e a tela, as tabelas, as marcas no desenho, o CSV, os
registros e a cena do dia têm de sair iguais.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.fluidos import rede_de_tubos as motor
from app.schemas import fluidos as s
from core import montador_fluidos as fl
from core import rede_de_tubos as rt
from core import rede_no_tempo as rnt

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures" / "referencias" / "fluidos" / "rede_de_tubos.json")
    .read_text(encoding="utf-8")
)
CASOS = REFERENCIA["casos"]
ATENDE = "A rede atende: pressões e velocidades dentro dos limites."
NAO_ATENDE = (
    "A rede não atende em algum ponto: o que não passa está em vermelho no desenho e NÃO OK na "
    "tabela de verificação."
)
DIA_ATENDE = "A rede atende o dia inteiro: pressões e velocidades dentro dos limites."
DIA_NAO_ATENDE = "A rede não atende em algum momento do dia: veja a tabela de verificação."
VAZIA = (
    "Desenhe ao menos um reservatório, um nó e um tubo entre eles: o resultado aparece aqui e no "
    "próprio desenho."
)


def _entrada(estado: dict[str, Any]) -> s.EntradaDaRede:
    """O estado da página (as chaves ``rede_*`` da sessão) como a entrada do Studio."""
    campos = {
        "fluido": "rede_fluido", "rho": "rede_rho", "mu": "rede_mu", "p_min": "rede_p_min",
        "p_max": "rede_p_max", "v_max": "rede_v_max", "v_min": "rede_v_min", "horas": "rede_dia_horas",
        "passo": "rede_dia_passo", "padrao": "rede_padrao",
    }
    dados: dict[str, Any] = {"desenho": estado.get("rede_dados") or rt.exemplo_desenhado()}
    dados.update({campo: estado[chave] for campo, chave in campos.items() if chave in estado})
    return s.EntradaDaRede.model_validate(dados)


def _br(texto: str) -> str:
    return texto.replace(".", ",")


def _tela(e: s.EntradaDaRede) -> dict[str, Any]:
    """O que a tela do Studio mostra, no formato da página, para comparar."""
    r = motor.calcular(e)
    erros: list[str] = [*r.erros] + ([r.falha] if r.falha else [])
    sucessos: list[str] = []
    metricas: list[list[str]] = []
    infos = [VAZIA] if r.vazia else []
    if r.status is not None:
        (sucessos if r.status == "OK" else erros).append(ATENDE if r.status == "OK" else NAO_ATENDE)
        menor = "—" if r.menor_pressao is None else _br(f"{r.menor_pressao.valor:.1f} m ({r.menor_pressao.nome})")
        assert r.maior_velocidade is not None and r.consumo_L_s is not None and r.malhas_m is not None
        metricas += [
            ["Consumo", _br(f"{r.consumo_L_s:.2f} L/s")], ["Menor pressão", menor],
            ["Maior velocidade", _br(f"{r.maior_velocidade.valor:.2f} m/s ({r.maior_velocidade.nome})")],
            ["Fechamento das malhas", _br(f"{r.malhas_m:.1e} m")],
        ]
        d = motor.dia(e)
        erros += [*d.erros] + ([d.falha] if d.falha else [])
        if d.status is not None:
            if d.evento:
                erros.append(d.evento)
            else:
                (sucessos if d.status == "OK" else erros).append(DIA_ATENDE if d.status == "OK" else DIA_NAO_ATENDE)
            pior = d.menor_pressao
            assert d.maior_velocidade is not None
            metricas += [
                ["Menor pressão do dia", "—" if pior is None else _br(f"{pior.valor:.1f} m ({pior.nome}, {pior.hora})")],
                ["Maior velocidade do dia", _br(
                    f"{d.maior_velocidade.valor:.2f} m/s ({d.maior_velocidade.nome}, {d.maior_velocidade.hora})"
                )],
            ]
            if d.tanque_no_fim is not None:
                metricas.append([f"Tanque {d.tanque_no_fim.nome} no fim", _br(f"NA {d.tanque_no_fim.valor:.2f} m")])
    return {"metricas": metricas, "erros": erros, "sucessos": sucessos, "avisos": r.avisos, "infos": infos}


@pytest.mark.parametrize("nome", CASOS)
def test_tela_igual_a_da_pagina(nome: str) -> None:
    ref = CASOS[nome]["tela"]
    tela = _tela(_entrada(CASOS[nome]["estado"]))
    for chave in ("metricas", "erros", "sucessos", "avisos", "infos"):
        assert tela[chave] == ref[chave], chave


def _tabela(ref: dict[str, Any], primeira_coluna: tuple[str, ...]) -> list[dict[str, Any]]:
    achadas = [t for t in ref["tabelas"] if tuple(t["colunas"][: len(primeira_coluna)]) == primeira_coluna]
    return achadas[0]["linhas"] if achadas else []


@pytest.mark.parametrize("nome", CASOS)
def test_tabelas_marcas_e_csv_iguais(nome: str) -> None:
    ref = CASOS[nome]["tela"]
    e = _entrada(CASOS[nome]["estado"])
    r = motor.calcular(e)
    # As tabelas de completar: o comprimento que a planta dá a cada tubo.
    desenhados = [linha["Desenhado (m)"] for linha in _tabela(ref, ("Tubo", "De", "Para"))]
    assert [round(r.comprimentos[str(t["id"])], 2) for t in e.desenho.trechos] == desenhados if desenhados else True
    if r.status is None:
        assert ref["marcas"] is None and ref["csv"] is None
        return
    assert r.trechos is not None and r.nos is not None
    assert [dict(zip(r.trechos.colunas, linha, strict=True)) for linha in r.trechos.linhas] == _tabela(ref, rt.COLUNAS_TRECHOS[:2])
    assert [dict(zip(r.nos.colunas, linha, strict=True)) for linha in r.nos.linhas] == _tabela(ref, ("Nó", "Tipo", "Cota (m)", "Carga H (m)"))
    verificacoes = [t["linhas"] for t in ref["tabelas"] if t["colunas"][0] == "Verificação"][0]
    assert [(v.nome, v.status, v.formula, v.referencia, v.unidade) for v in r.verificacoes] == [
        (v["Verificação"], v["Status"], v["Fórmula"], v["Referência"], v["Unidade"]) for v in verificacoes
    ]
    assert r.marcas == ref["marcas"]
    assert motor.csv(e).decode("utf-8-sig") == ref["csv"]
    tanques = _tabela(ref, ("Reservatório", "Nível variável"))
    assert [[t.reservatorio, t.variavel, t.area, t.minimo, t.maximo] for t in r.tanques] == [list(t.values()) for t in tanques]


def _sem_volateis(registro: dict[str, Any]) -> dict[str, Any]:
    fora = {"id", "criado_em", "atualizado_em", "capacidade_id"}
    return {k: v for k, v in json.loads(json.dumps(registro, default=str)).items() if k not in fora}


@pytest.mark.parametrize("nome", [n for n, c in CASOS.items() if c["tela"]["registros"]])
def test_registros_e_cena_do_dia_iguais(nome: str) -> None:
    ref = CASOS[nome]["tela"]
    e = _entrada(CASOS[nome]["estado"])
    registros = dict(motor.registrar(e.model_dump()))
    esperados = {"rede_de_tubos": "registrar_rede_de_tubos", "rede_no_tempo": "registrar_rede_no_dia"}
    assert {esperados[k] for k in registros} == set(ref["registros"])
    for chave, registro in registros.items():
        assert registro["capacidade_id"] == f"fluidos.{chave}"
        assert _sem_volateis(registro) == _sem_volateis(ref["registros"][esperados[chave]])
    # O id da cena sai do hash() do Python, que muda a cada processo (no original também).
    cena, esperada = motor.dia(e).cena, motor._sem_nan(ref["cena"])
    if esperada is None:
        assert cena is None
        return
    assert cena is not None and cena.pop("id").startswith("rede-") and esperada.pop("id").startswith("rede-")
    assert cena == esperada


@pytest.mark.parametrize("nome", REFERENCIA["tanques"])
def test_dia_com_tanques_igual_ao_motor_da_pagina(nome: str) -> None:
    ref = REFERENCIA["tanques"][nome]
    e = s.EntradaDaRede(
        desenho=s.DesenhoDaRede.model_validate(rt.exemplo_desenhado()), padrao=ref["padrao"],
        tanques=[s.TanqueDoDia(reservatorio=t[0], variavel=True, area=t[1], minimo=t[2], maximo=t[3]) for t in ref["tanques"]],
    )
    d = motor.dia(e)
    assert (d.status, d.evento) == (ref["status"], ref["evento"])
    assert d.tanque_no_fim is not None and math.isclose(d.tanque_no_fim.valor, ref["nivel_no_fim"])
    assert [(v.nome, v.status, v.formula) for v in d.verificacoes] == [
        (v["nome"], v["status"], v["formula"]) for v in ref["verificacoes"]
    ]
    registro = dict(motor.registrar(e.model_dump()))["rede_no_tempo"]
    assert _sem_volateis(registro) == _sem_volateis(ref["registro"])


@pytest.mark.parametrize("nome", REFERENCIA["erros_do_dia"])
def test_erros_dos_tanques_iguais(nome: str) -> None:
    casos = {
        "tanque_que_nao_e_reservatorio": ("A", 10.0, 1.0, 2.0), "minimo_acima_do_maximo": ("R1", 10.0, 50.0, 47.0),
        "nivel_fora": ("R1", 10.0, 47.0, 49.0), "area_zero": ("R1", 0.0, 42.0, 47.0),
    }
    no, area, minimo, maximo = casos[nome]
    e = s.EntradaDaRede(desenho=s.DesenhoDaRede.model_validate(rt.exemplo_desenhado()), tanques=[
        s.TanqueDoDia(reservatorio=no, variavel=True, area=area, minimo=minimo, maximo=maximo),
    ])
    if no != "A":
        assert motor.dia(e).erros == REFERENCIA["erros_do_dia"][nome]
    else:
        # A tabela da página só tem os reservatórios: um tanque "A" nem chega ao motor.
        assert motor.dia(e).erros == []


def test_catalogo_igual_a_pagina() -> None:
    c = motor.catalogo()
    pagina = REFERENCIA["pagina"]
    assert c.exemplo.model_dump() == pagina["exemplo"]
    assert [f.nome for f in c.fluidos] == list(pagina["fluidos"])
    assert c.rugosidades == pagina["rugosidades"]
    assert (c.padrao_de_exemplo, c.padrao_plano) == (pagina["padrao_de_exemplo"], pagina["padrao_plano"])
    assert c.informar == fl.INFORMAR and c.padrao_plano == list(rnt.PADRAO_PLANO)


def test_rede_no_projeto_gravada_registrada_e_no_memorial(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Água da planta"}).json()["id"]
    base = "/api/v1/fluids/pipe-network"
    entrada = s.EntradaDaRede(desenho=s.DesenhoDaRede.model_validate(rt.exemplo_desenhado())).model_dump(mode="json")
    criada = cliente.post(f"{base}/projects/{projeto}", json={"nome": "Rede de água", "entrada": entrada})
    assert criada.status_code == 201, criada.text
    rede = criada.json()
    assert rede["resumo"] == {"nos": 6, "trechos": 7, "status": "OK"}
    # O documento é da ferramenta: o editor genérico não muda.
    generico = cliente.put(f"/api/v1/documents/{rede['documento']['id']}", json={"versao": 1, "conteudo": {}})
    assert generico.status_code == 422
    registros = cliente.post(f"/api/v1/documents/{rede['documento']['id']}/records", json={"versao_documento": 1})
    assert registros.status_code == 200, registros.text
    assert sorted(r["componente"] for r in registros.json()) == ["rede_de_tubos", "rede_no_tempo"]
    lista = cliente.get(f"{base}/projects/{projeto}").json()["redes"]
    assert len(lista) == 1 and len(lista[0]["registro_ids"]) == 2
    for registro in registros.json():
        word = cliente.get(f"/api/v1/projects/{projeto}/records/{registro['id']}/report/docx")
        assert word.status_code == 200, word.text
    apagada = cliente.delete(f"{base}/projects/{projeto}/{rede['documento']['id']}", params={"versao": 1})
    assert apagada.json() == {"redes": []}


def test_rotas_de_conta(cliente: TestClient) -> None:
    base = "/api/v1/fluids/pipe-network"
    catalogo = cliente.get(f"{base}/catalog").json()
    conta = cliente.post(f"{base}/calculate", json=catalogo["padrao"]).json()
    assert conta["status"] == "OK" and conta["marcas"]["trechos"]["t1"]["texto"].endswith("m/s")
    dia = cliente.post(f"{base}/day", json=catalogo["padrao"]).json()
    assert dia["status"] == "OK" and dia["cena"]["id"]
    csv = cliente.post(f"{base}/csv", json=catalogo["padrao"])
    assert csv.headers["content-disposition"].endswith('"rede_de_tubos.csv"')
    vazia = {**catalogo["padrao"], "desenho": {"nos": [], "trechos": []}}
    assert cliente.post(f"{base}/csv", json=vazia).status_code == 422
