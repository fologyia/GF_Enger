""""O que é isto?": as peças da Análise sobre desenho, os modelos novos e os esforços de Estruturas."""

import pytest
from fastapi.testclient import TestClient

from app.calculo import nucleo
from app.calculo import pecas_da_analise as pa
from app.schemas import portico as p

BASE = "/api/v1/drawing-analysis"


def _avaliar(cliente: TestClient, *marcas: dict) -> list[dict]:
    resposta = cliente.post(f"{BASE}/evaluate", json={"marcas": list(marcas)})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def test_fontes_trazem_as_familias_e_todo_modelo_existe(cliente: TestClient) -> None:
    fontes = cliente.get(f"{BASE}/sources").json()
    familias = {f["id"]: f for f in fontes["familias"]}
    assert {"pino", "parafuso", "chapa", "barra", "coluna", "eixo", "solda"} <= set(familias)
    pino = {v["id"]: v for v in familias["pino"]["variantes"]}
    assert pino["pino-simples"]["modelo"] == "Pino em corte simples"
    assert pino["pino-duplo"]["modelo"] == "Pino: força máxima"
    for familia in fontes["familias"]:
        for variante in familia["variantes"]:
            assert variante["modelo"] in fontes["analises"], variante["id"]
            assert variante["alvos"], variante["id"]
    assert fontes["analises"][-1] == fontes["nota"]


@pytest.mark.parametrize("variante", list(pa.POR_ID))
def test_cada_variante_acha_cada_letra(cliente: TestClient, variante: str) -> None:
    nova = _avaliar(cliente, {"id": "m1", "x": 0, "y": 0, "variante": variante})[0]
    marca = nova["marca"]
    assert marca["variante"] == variante
    assert marca["analise"] == pa.POR_ID[variante].modelo
    assert nova["resultado"]["situacao"] == "limite", nova["resultado"]
    for alvo in pa.POR_ID[variante].alvos:
        outra = _avaliar(cliente, {**marca, "alvo": alvo.chave, "conferir": False})[0]
        assert outra["resultado"]["situacao"] == "limite", (alvo.chave, outra["resultado"])
        assert outra["marca"]["variante"] == variante


def test_a_coluna_em_balanco_usa_k_2_e_pede_mais_diametro(cliente: TestClient) -> None:
    articulada, balanco = _avaliar(
        cliente,
        {"id": "a", "x": 0, "y": 0, "variante": "coluna-articulada"},
        {"id": "b", "x": 0, "y": 0, "variante": "coluna-balanco"},
    )
    assert articulada["marca"]["valores"]["K"] == 1.0
    assert balanco["marca"]["valores"]["K"] == 2.0
    # Euler: d⁴ cresce com K², então d cresce com √K.
    razao = balanco["marca"]["valores"]["d"] / articulada["marca"]["valores"]["d"]
    assert razao == pytest.approx(2**0.5, rel=0.02)
    assert balanco["rotulo"].startswith("2 · Coluna · engastada e livre")


def test_contas_dos_modelos_novos_conferem_a_mao(cliente: TestClient) -> None:
    parafuso, solda, barra = _avaliar(
        cliente,
        {"id": "p", "x": 0, "y": 0, "variante": "parafuso-simples"},
        {"id": "s", "x": 0, "y": 0, "variante": "solda-direta"},
        {"id": "b", "x": 0, "y": 0, "variante": "barra-tracao"},
    )
    # Dois M12 8.8, rosca no corte: τ manda 28,2 kN; a chapa de 8 mm (250 MPa, n = 2) esmaga em
    # 2·(125·12·8) = 24 kN.
    assert parafuso["marca"]["valores"]["F_lig"] == pytest.approx(24e3, rel=1e-3)
    assert "esmagamento" in parafuso["resultado"]["texto"].lower()
    # 50 kN em dois cordões de 100 mm, τ ≤ 0,577·393/2: h ≥ 50e3/(113,4·0,707·200) = 3,12 mm.
    assert solda["marca"]["valores"]["h_s"] == pytest.approx(3.12, abs=0.01)
    # 50 kN em barra de 20 mm, σ ≤ 250/1,5: h ≥ 15 mm.
    assert barra["marca"]["valores"]["h"] == pytest.approx(15.0, abs=0.01)


def test_marca_guarda_variaveis_e_origens_e_solta_a_variante_trocada(cliente: TestClient) -> None:
    nova = _avaliar(cliente, {"id": "m1", "x": 0, "y": 0, "variante": "pino-duplo"})[0]["marca"]
    vinculo = {"expressao": "F_pino", "valor_base": 30000.0, "usa": ["F_pino"], "unidade": "kN", "rotulo": "F"}
    origem = {"documento": "d1", "caso": "C1", "item": "no:N2:forca", "rotulo": "Força no nó N2"}
    guardada = _avaliar(cliente, {**nova, "vinculos": {"F_lig": vinculo}, "origens": {"t_a": origem}})[0]
    assert guardada["marca"]["vinculos"] == {"F_lig": vinculo}
    assert guardada["marca"]["origens"] == {"t_a": origem}
    trocada = _avaliar(cliente, {**nova, "analise": "Coluna em compressão", "alvo": ""})[0]
    assert trocada["marca"]["variante"] == ""
    resposta = cliente.post(f"{BASE}/evaluate", json={"marcas": [{"id": "x", "x": 0, "y": 0, "variante": "nada"}]})
    assert resposta.status_code == 422


def test_campos_dizem_o_tipo_para_puxar_de_estruturas(cliente: TestClient) -> None:
    campos = {c["chave"]: c for c in _avaliar(cliente, {"id": "m", "x": 0, "y": 0, "variante": "eixo-flexao-torcao"})[0]["campos"]}
    assert campos["M_x"]["tipo"] == "momento"
    assert campos["S_y"]["tipo"] == "outro"
    pino = {c["chave"]: c for c in _avaliar(cliente, {"id": "m", "x": 0, "y": 0, "variante": "pino-simples"})[0]["campos"]}
    assert pino["t_a"]["tipo"] == "comprimento"
    assert "t_b" not in pino  # corte simples não tem chapa de dentro


def test_esforcos_de_uma_estrutura_para_a_marca(cliente: TestClient) -> None:
    po = p.Portico(
        nos=[p.No(id="N0", x=0, y=0), p.No(id="N1", x=4000, y=0)],
        pecas=[p.Peca(id="P1", nome="Viga", no_i="N0", no_j="N1")],
        apoios=[p.Apoio(id="A", no="N0", tipo="pino"), p.Apoio(id="B", no="N1", tipo="rolete")],
        cargas=[p.Forca(id="F", peca="P1", s=2000, fy=-10000)],
    )
    resposta = cliente.post(f"{BASE}/frame-forces", json={"portico": po.model_dump(mode="json"), "caso": "C1"})
    assert resposta.status_code == 200, resposta.text
    dados = resposta.json()
    assert dados["caso"] == "C1"
    por_item = {e["item"]: e for e in dados["esforcos"]}
    assert por_item["no:N0:forca"]["valor"] == pytest.approx(5000, rel=1e-6)
    assert por_item["no:N0:forca"]["tipo"] == "forca"
    assert por_item["peca:P1:M"]["valor"] == pytest.approx(10000 * 4000 / 4, rel=1e-6)
    assert por_item["peca:P1:M"]["grupo"] == "Peça Viga"
    assert por_item["peca:P1:L"]["valor"] == pytest.approx(4000)
    vazio = cliente.post(f"{BASE}/frame-forces", json={"portico": {"formato": "x", "nos": "nada"}})
    assert vazio.status_code == 422


def test_modelos_do_studio_entram_no_montador(cliente: TestClient) -> None:
    from app.calculo.formulas import montador
    from app.calculo.formulas import pecas_do_studio as ps

    nucleo.preparar()
    nomes = [m.nome for m in montador.parte("solidos").modelos]
    assert nomes[-1] == "Fórmula própria"
    for modelo in ps.MODELOS_DO_STUDIO:
        assert modelo.nome in nomes
    resposta = cliente.post(f"{BASE}/to-assembly", json={
        "marcas": [{"id": "m1", "x": 0, "y": 0, "variante": "solda-braco"}], "marca": "m1",
    })
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["modelo"] == "Solda de filete: força com braço"
