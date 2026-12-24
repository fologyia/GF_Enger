"""Paridade com o núcleo original e fluxo de ações até o memorial."""

import json
from base64 import b64decode
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from app.calculo import cargas as motor
from tests.dados_solidworks import csv_esqueleto

PREFIXO = "/api/v1/loads"
ORACULO = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/cargas_e_vento.json").read_text(encoding="utf-8")
)


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _projeto(cliente: TestClient) -> tuple[str, str]:
    id_ = _ok(cliente.post("/api/v1/projects", json={"nome": "Ações da plataforma"}))["id"]
    return f"/api/v1/projects/{id_}", f"{PREFIXO}/projects/{id_}"


def _calcular(cliente: TestClient, ferramenta: str, entradas: dict[str, Any], opcao: str = "") -> Any:
    return _ok(cliente.post(f"{PREFIXO}/preview/{ferramenta}", json={"dados": entradas, "opcao": opcao}))


def test_esqueleto_equilibrio_paridade_e_cena(cliente: TestClient) -> None:
    original = ORACULO["esqueleto"]
    resultado = _calcular(cliente, "cargas_esqueleto", original["entrada"], "SC")
    assert resultado["valores"] == original["resumo"]
    assert resultado["tabelas"][0]["linhas"] == original["cargas"]
    assert resultado["valores"]["SC"] == pytest.approx((12. * 3.) * 5.)
    assert resultado["cena"]["cena"]["distribuidas"]
    invalida = cliente.post(f"{PREFIXO}/preview/cargas_esqueleto", json={"dados": {"eixos_x_m": [0., 0.]}})
    assert invalida.status_code == 422


def test_vento_aberto_ambos_os_metodos(cliente: TestClient) -> None:
    original = ORACULO["aberto"]
    r = _calcular(cliente, "vento_estrutura_aberta", {"geometria": original["geometria"], "vento": original["vento"]}, "Y")
    assert r["valores"]["X (kN)"] == pytest.approx(original["forcas"]["X"])
    assert r["valores"]["Y (kN)"] == pytest.approx(original["forcas"]["Y"])
    assert r["cena"]["cena"]["setas"]
    tabelas = {tabela["chave"]: tabela for tabela in r["tabelas"]}
    assert {"levels", "nodes", "members", "coefficients", "simplified"} == set(tabelas)
    assert tabelas["levels"]["colunas"][-1] == "Cortante do andar (kN)"
    assert tabelas["levels"]["linhas"][0][-1] > 0
    barras = ORACULO["por_barras"]
    r = _calcular(cliente, "vento_estrutura_aberta", {"metodo": "barras", "barras": barras["barras"]}, "W90")
    assert r["valores"]["Total (kN)"] == pytest.approx(barras["total"])
    assert r["cena"]["cena"]["barras"][0][0] == "B1"


def test_vento_aberto_perfis_identificacao_e_envio_do_calculo_gravado(cliente: TestClient) -> None:
    original = ORACULO["aberto"]
    dados = {
        "geometria": original["geometria"], "vento": original["vento"], "perfil_vigas": "W 310 x 32,7",
        "identificacao": {"obra": "Mezanino de teste", "tag": "VT-012", "responsavel": "Equipe A",
                          "data_do_calculo": "2026-12-14"},
    }
    projeto, cargas = _projeto(cliente)
    rota = f"{cargas}/vento_estrutura_aberta"
    gravado = _ok(cliente.put(rota, json={"versao": 0, "dados": dados}))
    geometria = gravado["dados"]["geometria"]
    assert geometria["altura_viga_m"] != dados["geometria"]["altura_viga_m"]
    assert gravado["dados"]["identificacao"] == dados["identificacao"]
    sem_catalogo = _calcular(cliente, "vento_estrutura_aberta", {"geometria": geometria, "vento": dados["vento"]})
    assert gravado["resultado"]["valores"] == sem_catalogo["valores"]
    id_ = gravado["documento"]["id"]
    registros = _ok(cliente.post(f"/api/v1/documents/{id_}/records", json={"versao_documento": 1}))
    relatorio = cliente.get(f"{projeto}/records/{registros[0]['id']}/report/docx")
    assert relatorio.is_success, relatorio.text
    with ZipFile(BytesIO(relatorio.content)) as pacote:
        xml = pacote.read("word/document.xml").decode("utf-8")
        for texto in ("VT-012", "Mezanino de teste", "Equipe A"):
            assert texto in xml
    plano = _ok(cliente.post(f"{rota}/plan", json={"versao": 1, "versao_plano": 0}))
    assert {a["codigo"] for a in plano["dados"]["plano"]["acoes"]} >= {"W0", "W90", "W180", "W270"}


def test_esqueleto_do_projeto_vale_mesmo_com_barras_digitadas_antes() -> None:
    modelo = ORACULO["piso"]["modelo"]
    digitadas = {"metodo": "grade", "barras": ORACULO["por_barras"]["barras"], "origem_barras": "digitadas",
                 "cota_do_terreno_m": -1.0}
    trazido = motor.com_o_esqueleto("vento_estrutura_aberta", digitadas, modelo, "Y")
    pelo_modelo = motor.calcular("vento_estrutura_aberta", {
        "metodo": "barras", "modelo": modelo, "eixo_vertical": "Y", "cota_do_terreno_m": -1.0})
    assert motor.calcular("vento_estrutura_aberta", trazido).resultado.valores == pelo_modelo.resultado.valores
    # Um cálculo antigo, sem a origem gravada, continua usando as barras digitadas.
    antigo = {**digitadas, "metodo": "barras", "origem_barras": "", "modelo": modelo, "cota_do_terreno_m": None}
    assert motor.calcular("vento_estrutura_aberta", antigo).resultado.valores["Total (kN)"] == pytest.approx(
        ORACULO["por_barras"]["total"])


def test_barras_do_esqueleto_mudadas_uma_a_uma(cliente: TestClient) -> None:
    arquivo = json.loads((Path(__file__).resolve().parents[3] / "fixtures/referencias/modelo_estrutural.json").read_text(
        encoding="utf-8"))["solidworks"]["arquivos"]["portico_esqueleto.csv"]
    modelo = motor.geometria_importada(arquivo.encode("utf-8"), "portico_esqueleto.csv")
    dados: dict[str, Any] = {"metodo": "barras", "modelo": modelo, "origem_barras": "modelo"}
    antes = _calcular(cliente, "vento_estrutura_aberta", dados, "W0")
    barras = antes["edicao"]["barras_modelo"]
    carga = _cargas_por_barra(antes, 0)
    fora, trocada = sorted(carga, key=lambda nome: -carga[nome])[:2]
    ajustes = {fora: {"usar": False}, trocada: {"maior_m": 0.6, "menor_m": 0.6, "alma": "livre"}, "sumiu": {"usar": False}}
    projeto, cargas = _projeto(cliente)
    rota = f"{cargas}/vento_estrutura_aberta"
    gravado = _ok(cliente.put(rota, json={"versao": 0, "dados": {**dados, "ajustes_barras": ajustes}}))
    depois = gravado["resultado"]
    nova = _cargas_por_barra(depois, 0)
    assert fora not in nova
    assert nova[trocada] > carga[trocada]
    # A barra tirada continua na lista, para poder voltar, e as medidas do modelo não se perdem.
    linhas = {b["nome"]: b for b in depois["edicao"]["barras_modelo"]}
    assert list(linhas) == [b["nome"] for b in barras]
    assert linhas[trocada]["maior_m"] == 0.6
    assert linhas[trocada]["maior_m_do_modelo"] == next(b["maior_m"] for b in barras if b["nome"] == trocada)
    assert any("sumiu" in aviso for aviso in depois["avisos"])
    # O memorial diz o que mudou e o plano recebe a mesma conta.
    registros = _ok(cliente.post(f"/api/v1/documents/{gravado['documento']['id']}/records", json={"versao_documento": 1}))
    relatorio = cliente.get(f"{projeto}/records/{registros[0]['id']}/report/docx")
    with ZipFile(BytesIO(relatorio.content)) as pacote:
        assert "fora do vento" in pacote.read("word/document.xml").decode("utf-8")
    plano = _ok(cliente.post(f"{rota}/plan", json={"versao": 1, "versao_plano": 0}))
    w0 = next(a for a in plano["dados"]["plano"]["acoes"] if a["codigo"] == "W0")
    assert fora not in json.dumps(w0["cargas"], ensure_ascii=False)
    assert trocada in json.dumps(w0["cargas"], ensure_ascii=False)


def _cargas_por_barra(resultado: Any, angulo: int) -> dict[str, float]:
    tabela = next(t for t in resultado["tabelas"] if t["chave"] == "members")
    linhas = [dict(zip(tabela["colunas"], linha, strict=True)) for linha in tabela["linhas"]]
    return {linha["barra"]: linha["forca_kN"] for linha in linhas if linha["Ângulo"] == angulo}


def test_perfil_trocado_na_barra_sai_do_catalogo_e_entrada_ruim_e_recusada() -> None:
    modelo = ORACULO["piso"]["modelo"]
    dados = {"metodo": "barras", "modelo": modelo, "cota_do_terreno_m": -1.0}
    nome = motor.calcular("vento_estrutura_aberta", dados).resultado.edicao["barras_modelo"][0]["nome"]
    linha = motor.calcular(
        "vento_estrutura_aberta", {**dados, "ajustes_barras": {nome: {"perfil": "W 310 x 32,7"}}},
    ).resultado.edicao["barras_modelo"][0]
    assert (linha["perfil"], linha["maior_m"], linha["menor_m"]) == ("W 310 x 32,7", 0.313, 0.102)
    for ruim in ({"perfil": "W 1 x 1"}, {"maior_m": -0.2}, {"alma": "diagonal"}, {"cor": "azul"}):
        with pytest.raises(ValueError):
            motor.calcular("vento_estrutura_aberta", {**dados, "ajustes_barras": {nome: ruim}})


@pytest.mark.parametrize("vista", ["W0", "W45", "W90"])
def test_o_que_o_vento_ve_acompanha_a_direcao(vista: str) -> None:
    dados = {"metodo": "barras", "barras": ORACULO["por_barras"]["barras"], "direcoes": [0, 45, 90]}
    imagem = motor.calcular("vento_estrutura_aberta", dados, vista).resultado.imagens_2d["O que o vento vê"]
    svg = b64decode(imagem.split(",")[1]).decode("utf-8")
    assert f"vento a {vista[1:]}°" in svg
    assert ("Vento diagonal" in svg) is (vista == "W45")
    assert "O que o vento vê" not in motor.calcular("vento_estrutura_aberta", {}).resultado.imagens_2d


def test_modelo_de_piso_e_importacao_da_macro(cliente: TestClient) -> None:
    original = ORACULO["piso"]
    resultado = _calcular(cliente, "cargas_esqueleto", {"metodo": "modelo", "modelo": original["modelo"]}, "SC")
    assert resultado["cena"]["cena"]["distribuidas"]
    tabela = resultado["tabelas"][2]
    linhas = [dict(zip(tabela["colunas"], linha, strict=True)) for linha in tabela["linhas"]]
    assert linhas == original["conferencia"]
    assert next(linha for linha in linhas if linha["Caso"] == "SC")["Nas vigas (kN)"] == pytest.approx(6 * 3 * 5)
    guarda_corpo = resultado["tabelas"][3]
    peso = guarda_corpo["colunas"].index("total_kN")
    assert sum(linha[peso] for linha in guarda_corpo["linhas"]) == pytest.approx(original["peso_do_guarda_corpo_kN"])
    assert resultado["edicao"]["bordas_modelo"]
    modelo = _ok(cliente.post(
        f"{PREFIXO}/model", files={"arquivo": ("p_esqueleto.csv", csv_esqueleto(versao="v6"), "text/csv")},
    ))
    resultado = _calcular(cliente, "vento_estrutura_aberta", {"metodo": "barras", "modelo": modelo}, "W0")
    assert resultado["cena"]["cena"]["barras"]


def test_vento_edificacao_pressoes_portico_e_memorial(cliente: TestClient) -> None:
    projeto, cargas = _projeto(cliente)
    original = ORACULO["edificio"]
    entrada = {"versao": 0, "dados": original["entrada"]}
    gravado = _ok(cliente.put(f"{cargas}/vento_nbr6123", json=entrada))
    resultado = gravado["resultado"]
    assert resultado["valores"]["q a 0° (kN/m²)"] == pytest.approx(original["q"]["0"])
    assert resultado["valores"]["q a 90° (kN/m²)"] == pytest.approx(original["q"]["90"])
    assert resultado["cena"]["cena"]["paineis"]
    pressao = resultado["tabelas"][0]
    primeira = dict(zip(pressao["colunas"], pressao["linhas"][0], strict=True))
    assert {k: primeira[k] for k in original["pressoes"][0]} == original["pressoes"][0]
    doc = gravado["documento"]
    registros = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    relatorio = cliente.get(f"{projeto}/records/{registros[0]['id']}/report/docx")
    assert relatorio.is_success, relatorio.text
    with ZipFile(BytesIO(relatorio.content)) as zip_:
        assert any(nome.startswith("word/media/") for nome in zip_.namelist())


def test_plano_vincula_versoes_e_exporta_xlsx(cliente: TestClient) -> None:
    projeto, cargas = _projeto(cliente)
    base = _ok(cliente.get(f"{projeto}/design-basis"))["padroes"]["anglo"]
    _ok(cliente.put(f"{projeto}/design-basis", json={"versao": 0, "base": base}))
    edicao = {"versao": 0, "dados": ORACULO["esqueleto"]["entrada"], "usar_base": True, "base_versao": 1}
    origem = _ok(cliente.put(f"{cargas}/cargas_esqueleto", json=edicao))
    assert origem["usar_base"] and origem["base_versao"] == 1
    envio = {"versao": 1, "versao_plano": 0}
    destino = _ok(cliente.post(f"{cargas}/cargas_esqueleto/plan", json=envio))
    plano = destino["dados"]["plano"]
    assert set(a["codigo"] for a in plano["acoes"]) == set(ORACULO["plano"]["acoes"])
    assert plano["fator_peso_proprio"] == pytest.approx(ORACULO["plano"]["fator_peso_proprio"])
    tabela = destino["resultado"]["tabelas"][2]
    assert len(tabela["linhas"]) == len(ORACULO["plano"]["combinacoes"])
    assert destino["resultado"]["vistas"]
    xlsx = cliente.post(f"{PREFIXO}/files/plano_cargas/plano-de-cargas.xlsx", json={"dados": destino["dados"]})
    assert xlsx.is_success and xlsx.content.startswith(b"PK")
    opcoes = {"dados": destino["dados"]}
    sw = cliente.post(f"{PREFIXO}/files/plano_cargas/solidworks-casos.csv", json=opcoes)
    assert sw.is_success
    preenchido = _ok(cliente.post(
        f"{PREFIXO}/solidworks/fill", data={"plano": json.dumps(destino["dados"])},
        files={"arquivo": ("casos.csv", sw.content, "text/csv")},
    ))
    assert preenchido["ligacoes"] and preenchido["conteudo"]
    assert cliente.post(f"{cargas}/cargas_esqueleto/plan", json=envio).status_code == 409
    novo = _ok(cliente.post("/api/v1/projects/import", json=_ok(cliente.get(f"{projeto}/export"))))
    restaurado = _ok(cliente.get(f"{PREFIXO}/projects/{novo['projeto']['id']}/plano_cargas"))
    assert not restaurado["base_desatualizada"]
    _ok(cliente.put(f"{projeto}/design-basis", json={"versao": 1, "base": {**base, "local": "Bloco B"}}))
    assert _ok(cliente.get(f"{cargas}/plano_cargas"))["base_desatualizada"]
    plano_id = destino["documento"]["id"]
    assert cliente.post(f"/api/v1/documents/{plano_id}/records", json={"versao_documento": 1}).status_code == 409


def test_casos_e_combinacoes_envelope_e_sinal(cliente: TestClient) -> None:
    _, cargas = _projeto(cliente)
    casos = ORACULO["casos"]
    gravado = _ok(cliente.put(f"{cargas}/casos_carga", json={"versao": 0, "dados": {**casos, "com_casos_isolados": False}}))
    tabelas = gravado["resultado"]["tabelas"]
    colunas, linha = tabelas[0]["colunas"], tabelas[0]["linhas"][0]
    assert dict(zip(colunas[2:], linha[2:], strict=True)) == casos["envelope"]["resultados"][0]["vetor"]
    assert linha[colunas.index("Fz_kN")] == pytest.approx(-10 * 1.25)
    assert linha[colunas.index("Fx_kN")] == pytest.approx(8 * 1.4)
    assert tabelas[1]["linhas"][0][tabelas[1]["colunas"].index("cenario_governante")] == "ELU"
