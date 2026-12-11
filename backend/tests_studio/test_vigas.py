"""Vigas e eixos: o desenho vira o modelo em texto do original e volta com reações e diagramas."""

from __future__ import annotations

import zipfile
from io import BytesIO
from typing import Any

import pytest
from docx import Document
from fastapi.testclient import TestClient

from app.calculo import vigas
from app.schemas import vigas as v
from core import beam_script as escrita


def _biapoiada(**extra: Any) -> dict[str, Any]:
    """Biapoiada de 6 m, 15 kN/m para baixo e 20 kN no meio: R = (15·6 + 20)/2 = 55 kN em cada apoio."""
    modelo = {
        "L_m": 6, "secao": {"tipo": "retangular", "medidas": [100, 200]}, "material": {"tipo": "pronto", "nome": "aco"},
        "apoios": [{"id": "A", "tipo": "pino", "x_m": 0}, {"id": "B", "tipo": "rolete", "x_m": 6}],
        "cargas": [{"id": "q1", "tipo": "distribuida", "x_m": 0, "x2_m": 6, "valor": -15},
                   {"id": "P1", "tipo": "forca", "x_m": 3, "valor": -20}],
    }
    modelo.update(extra)
    return modelo


def test_biapoiada_reacoes_momento_e_flecha(cliente: TestClient) -> None:
    r = cliente.post("/api/v1/beams/solve", json=_biapoiada()).json()
    assert r["erro"] == ""
    assert [(x["apoio"], round(x["fy_kN"], 6)) for x in r["reacoes"]] == [("A", 55.0), ("B", 55.0)]
    extremos = {e["grandeza"]: e for e in r["extremos"]}
    # M = qL²/8 + PL/4 = 67,5 + 30 = 97,5 kN·m no meio.
    assert extremos["momento"]["valor"] == pytest.approx(97.5, rel=1e-9)
    assert extremos["momento"]["x_m"] == pytest.approx(3.0)
    # Flecha: 5qL⁴/384EI + PL³/48EI, com I = 100·200³/12.
    ei = 200_000.0 * 100 * 200**3 / 12
    esperada = 5 * 15 * 6000**4 / (384 * ei) + 20_000 * 6000**3 / (48 * ei)
    assert extremos["flecha"]["valor"] == pytest.approx(-esperada, rel=1e-6)
    assert r["flecha"]["criterio"] == "L/350" and r["flecha"]["atende"] is False
    assert abs(r["equilibrio"]["residuo_fy_N"]) < 1e-6
    assert r["grau_hiperestaticidade"] == 0
    d = r["diagramas"]
    assert len(d["x_m"]) == len(d["M_kNm"]) == len(d["V_kN"]) > 50
    # O salto do cortante em x = 3: dois pontos no mesmo x, +10 e −10 kN.
    saltos = [d["V_kN"][k] for k, x in enumerate(d["x_m"]) if abs(x - 3) < 1e-9]
    assert sorted(saltos) == pytest.approx([-10.0, 10.0])
    assert "apoio 6 rolete" in r["texto"] and "q 0 6 -15" in r["texto"]


def test_erro_aponta_o_item_e_o_que_falta() -> None:
    sem_apoio = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(apoios=[])))
    assert sem_apoio.erro.startswith("Ponha ao menos um apoio")
    fora = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(
        apoios=[{"id": "A", "tipo": "pino", "x_m": 0}, {"id": "B", "tipo": "rolete", "x_m": 7}])))
    assert fora.item == "B" and "fora da barra" in fora.erro
    perfil = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(secao={"tipo": "perfil", "perfil": "W 999 x 1"})))
    assert perfil.item == "secao" and "não está no catálogo" in perfil.erro
    # Só um rolete: mecanismo, com o diagnóstico do núcleo.
    solto = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(apoios=[{"id": "A", "tipo": "rolete", "x_m": 0}])))
    assert solto.erro and solto.reacoes == []


def test_hiperestatica_gerber_mola_e_axial() -> None:
    continua = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(
        apoios=[{"id": "A", "tipo": "pino", "x_m": 0}, {"id": "B", "tipo": "rolete", "x_m": 3},
                {"id": "C", "tipo": "rolete", "x_m": 6}],
        cargas=[{"id": "q1", "tipo": "distribuida", "x_m": 0, "x2_m": 6, "valor": -10}])))
    # Contínua de dois vãos iguais: apoio central 10/8·qL = 1,25·10·6 = 37,5 kN.
    assert {x.apoio: round(x.fy_kN, 6) for x in continua.reacoes}["B"] == 37.5
    assert continua.grau_hiperestaticidade == 1
    mola = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(
        apoios=[{"id": "A", "tipo": "engaste", "x_m": 0}, {"id": "K", "tipo": "mola", "x_m": 6}])))
    assert mola.item == "K" and "rigidez" in mola.erro
    eixo = vigas.resolver(v.ModeloDaViga.model_validate(_biapoiada(
        secao={"tipo": "circular", "medidas": [60]},
        cargas=[{"id": "T1", "tipo": "torque", "x_m": 2, "valor": 1.5},
                {"id": "N1", "tipo": "axial", "x_m": 6, "valor": 25}])))
    extremos = {e.grandeza: e.valor for e in eixo.extremos}
    assert extremos["torque"] == pytest.approx(1.5) and extremos["normal"] == pytest.approx(25.0)


def test_casos_e_combinacoes_dao_a_envoltoria() -> None:
    modelo = v.ModeloDaViga.model_validate(_biapoiada(
        cargas=[{"id": "q1", "tipo": "distribuida", "x_m": 0, "x2_m": 6, "valor": -10},
                {"id": "q2", "tipo": "distribuida", "x_m": 0, "x2_m": 6, "valor": -20, "caso": "Sobrecarga"}],
        combinacoes=[{"nome": "ELU", "fatores": {"Permanente": 1.4, "Sobrecarga": 1.5}},
                     {"nome": "ELS", "fatores": {"Permanente": 1.0, "Sobrecarga": 1.0}}]))
    r = vigas.resolver(modelo)
    assert r.envoltoria is not None
    governante = next(g for g in r.envoltoria.governantes if g.grandeza == "Momento M")
    # ELU: (1,4·10 + 1,5·20)·6²/8 = 44·4,5 = 198 kN·m.
    assert governante.combinacao == "ELU" and abs(governante.valor) == pytest.approx(198.0, rel=1e-9)
    assert "combinacao ELU Permanente=1.4 Sobrecarga=1.5" in r.texto
    assert "caso=Sobrecarga" in r.texto


@pytest.mark.parametrize("nome", list(escrita.EXEMPLOS))
def test_exemplos_do_original_vao_ao_desenho_e_voltam_iguais(nome: str) -> None:
    """Texto → desenho → texto: a viga interpretada é a mesma (reações e momento máximo)."""
    original = escrita.EXEMPLOS[nome]
    modelo = vigas.do_texto(original)
    de_novo = vigas.resolver(modelo)
    assert de_novo.erro == "", de_novo.erro
    from core import beam_analysis as vb

    referencia = vb.analisar_viga(escrita.interpretar(original))
    assert [round(x.fy_kN, 6) for x in de_novo.reacoes] == [round(x.fy_N / 1e3, 6) for x in referencia.reacoes]
    momento = next(e.valor for e in de_novo.extremos if e.grandeza == "momento")
    assert momento == pytest.approx(referencia.extremos["momento"].valor / 1e6, rel=1e-9)


def test_texto_com_erro_diz_a_linha(cliente: TestClient) -> None:
    r = cliente.post("/api/v1/beams/from-text", json={"texto": "viga 6\napoio 0 pinoo\n"})
    assert r.status_code == 422 and "Linha 2" in r.json()["detail"]


def test_consulta_numa_secao_e_contas_do_montador(cliente: TestClient) -> None:
    r = cliente.post("/api/v1/beams/section", json={"modelo": _biapoiada(), "x_m": 3, "eixo_girante": True}).json()
    assert r["M_kNm"] == pytest.approx(97.5)
    # σ = M c / I = 97,5e6 · 100 / (100·200³/12) = 146,25 MPa (fibra extrema).
    assert abs(r["sigma_MPa"]) == pytest.approx(146.25, rel=1e-6)
    assert r["sigma_alternada_MPa"] == pytest.approx(146.25, rel=1e-6)
    modelos = {o["modelo"]: o["valores"] for o in r["montador"]}
    assert modelos["Base conhecida: achar a altura"]["M_x"] == pytest.approx(97.5e6)
    assert modelos["Base conhecida: achar a altura"]["S_y"] == 250.0
    assert "Eixo em fadiga" in modelos


def test_opcoes_e_exemplos(cliente: TestClient) -> None:
    opcoes = cliente.get("/api/v1/beams/options").json()
    assert "aco" in opcoes["materiais_prontos"] and len(opcoes["perfis"]) > 100
    exemplos = cliente.get("/api/v1/beams/examples").json()
    assert len(exemplos) == len(escrita.EXEMPLOS)


def test_memorial_da_barra_e_do_projeto(cliente: TestClient) -> None:
    word = cliente.post("/api/v1/beams/report/docx", json={"nome": "Viga V1", "modelo": _biapoiada()})
    assert word.status_code == 200
    texto = "\n".join(p.text for p in Document(BytesIO(word.content)).paragraphs)
    assert "Reações de apoio" in texto and "apoio 6 rolete" in texto
    projeto = cliente.post("/api/v1/projects", json={"nome": "Projeto com viga"}).json()
    novo = f"/api/v1/projects/{projeto['id']}/documents"
    criado = cliente.post(novo, json={"tipo": "beam", "nome": "Viga V1",
                                      "conteudo": {"formato": "gbenger-studio/viga/v1", "modelo": _biapoiada()}})
    assert criado.status_code == 201, criado.text
    cliente.post(novo, json={"tipo": "beam", "nome": "Viga solta", "conteudo": {
        "formato": "gbenger-studio/viga/v1", "modelo": _biapoiada(apoios=[{"id": "A", "tipo": "rolete", "x_m": 0}])}})
    zipado = cliente.post(f"/api/v1/projects/{projeto['id']}/memorial")
    assert zipado.status_code == 200, zipado.text
    nomes = zipfile.ZipFile(BytesIO(zipado.content)).namelist()
    assert any(n.endswith("Viga_V1.docx") for n in nomes)
    assert not any("Viga_solta" in n for n in nomes)


def test_caso_com_espaco_no_nome() -> None:
    modelo = v.ModeloDaViga.model_validate(_biapoiada(
        cargas=[{"id": "q1", "tipo": "distribuida", "x_m": 0, "x2_m": 6, "valor": -10, "caso": "Peso próprio"}],
        combinacoes=[{"nome": "ELU", "fatores": {"Peso próprio": 2.0}}]))
    r = vigas.resolver(modelo)
    assert r.envoltoria is not None and r.erro == ""
    assert abs(next(g.valor for g in r.envoltoria.governantes if g.grandeza == "Momento M")) == pytest.approx(90.0)
