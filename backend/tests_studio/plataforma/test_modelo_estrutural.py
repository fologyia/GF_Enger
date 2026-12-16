"""Paridade da importação por arquivo e do modelo comum às nove páginas."""

import json
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

ORACULO = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/modelo_estrutural.json").read_text(encoding="utf-8")
)


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _projeto(cliente: TestClient) -> tuple[str, str]:
    id_ = _ok(cliente.post("/api/v1/projects", json={"nome": "Pórtico de referência"}))["id"]
    return f"/api/v1/projects/{id_}", f"/api/v1/modelo/projects/{id_}"


def _arquivos(arquivos: dict[str, str], codificacao: str = "cp1252") -> list[tuple[str, tuple[str, bytes, str]]]:
    return [("arquivos", (n, txt.encode(codificacao), "text/plain")) for n, txt in arquivos.items()]


def _consulta(cliente: TestClient, rota: str, ferramenta: str, **opcoes: Any) -> dict[str, Any]:
    return _ok(cliente.post(f"{rota}/consult/{ferramenta}", json=opcoes))


def _tabela(consulta: dict[str, Any], titulo: str) -> list[list[Any]]:
    return next(t["linhas"] for t in consulta["tabelas"] if t["titulo"] == titulo)


def _comparar(linhas: list[list[Any]], oraculo: list[list[Any]]) -> None:
    # O oráculo original grava as forças no seu JSON com arredondamento antes da conta.
    for linha, original in zip(linhas, oraculo, strict=True):
        for celula, esperado in zip(linha, original, strict=True):
            if isinstance(esperado, float):
                assert celula == pytest.approx(esperado, abs=1e-5)
            else:
                assert celula == esperado


@pytest.mark.parametrize(("tipo", "programa"), [("robot", "Robot"), ("solidworks", "SolidWorks")])
def test_recorte_do_esqueleto_para_portico(cliente: TestClient, tipo: str, programa: str) -> None:
    _, rota = _projeto(cliente)
    arquivos = _arquivos(ORACULO[tipo]["arquivos"], "utf-8" if tipo == "robot" else "cp1252")
    importado = _ok(cliente.post(f"{rota}/import/{tipo}", files=arquivos, data={"versao": 0}))
    revisao = importado["documento"]["versao"]
    planos = _ok(cliente.get(f"{rota}/frame-skeleton"))
    plano = planos["planos"][0]
    assert planos["programa"] == programa and planos["versao"] == revisao
    params = {"plano": plano["plano"], "cota_mm": plano["cota_mm"], "versao": revisao}
    portico = _ok(cliente.get(f"{rota}/frame-skeleton", params=params))["portico"]
    assert len(portico["pecas"]) == plano["barras"]
    assert portico["origem_esqueleto"]["documento"] == importado["documento"]["id"]
    assert portico["origem_esqueleto"]["programa"] == programa
    assert not (portico["cargas"] or portico["apoios"] or portico["combinacoes"])
    nos = {no["id"]: no for no in portico["nos"]}
    assert max(no["y"] for no in nos.values()) - min(no["y"] for no in nos.values()) >= 1000
    assert all(peca["no_i"] in nos and peca["no_j"] in nos for peca in portico["pecas"])
    assert cliente.get(f"{rota}/frame-skeleton", params={**params, "versao": revisao - 1}).status_code == 409


def test_solidworks_forcas_reacoes_nomes_pilares_e_cena(cliente: TestClient) -> None:
    projeto, rota = _projeto(cliente)
    plano = ORACULO["solidworks"]["plano"]
    id_ = projeto.rsplit("/", 1)[1]
    _ok(cliente.put(f"/api/v1/loads/projects/{id_}/plano_cargas", json={"versao": 0, "dados": {"plano": plano}}))
    original = ORACULO["solidworks"]
    vista = _ok(cliente.post(f"{rota}/import/solidworks", files=_arquivos(original["arquivos"]), data={"versao": 0}))
    assert vista["origem"] == "SolidWorks"
    assert vista["barras_solidworks"] == original["barras"]
    assert set(vista["casos_solidworks"]) == {"PP", "SC"}
    assert vista["plano"]

    esforcos = _consulta(cliente, rota, "esforcos_modelo", caso="PP")
    assert _tabela(esforcos, "model.memberForces")
    _comparar(_tabela(esforcos, "model.envelope"), original["envoltoria"])
    reacoes = _consulta(cliente, rota, "reacoes_nas_bases")
    acoes = _tabela(reacoes, "model.actionsOnBases")
    _comparar(acoes, original["reacoes"])
    # A sobrecarga de 1,5 kN/m age ao longo de 5 m de vigas de contorno.
    assert sum(linha[4] for linha in acoes if linha[1] == "SC") == pytest.approx(-1.5 * 5)
    assert reacoes["cena"]["cena"]["apoios"]
    colunas = _consulta(cliente, rota, "colunas_do_modelo")
    _comparar(_tabela(colunas, "model.columnChecks"), original["colunas"])

    nomes = _consulta(cliente, rota, "nomes_das_barras")
    assert {c[0]: c[2] for c in _tabela(nomes, "model.namePlan") if c[0] != c[2]} == original["nomes"]
    assert nomes["imagens_2d"]["model.planView"].startswith("data:image/svg+xml;base64,")
    cena = _consulta(cliente, rota, "modelo_3d", caso="PP", rotulos=True)
    assert len(cena["cena"]["cena"]["barras"]) >= original["barras"]
    vento = _consulta(cliente, rota, "modelo_3d", cor="vento", direcao_vento=90, guardas=False, chapas=False)
    assert vento["cena"]["cena"]["escala"]
    assert "renomear-corpos.csv" in nomes["exportacoes"]


def test_robot_reconhecimento_validacao_origem_e_reacoes(cliente: TestClient) -> None:
    _, rota = _projeto(cliente)
    original = ORACULO["robot"]
    files = _arquivos(original["arquivos"], "utf-8")
    previa = _ok(cliente.post(f"{rota}/import/robot", files=files, data={"versao": 0, "prever": True}))
    assert previa["completa"]
    falha = cliente.post(f"{rota}/import/robot", files=files[:1], data={"versao": 0})
    assert falha.status_code == 422
    assert _ok(cliente.get(rota))["documento"] is None
    vista = _ok(cliente.post(f"{rota}/import/robot", files=files, data={"versao": 0, "nome": "Pórtico Robot"}))
    assert vista["origem"] == "Robot" and vista["barras_robot"] == original["barras"]
    reacoes = _consulta(cliente, rota, "reacoes_nas_bases")
    assert _tabela(reacoes, "model.actionsOnBases") == original["reacoes"]
    assert len(reacoes["cena"]["cena"]["barras"]) == original["barras"]
    assert _tabela(_consulta(cliente, rota, "esforcos_modelo"), "model.memberForces")
    download = cliente.post(f"{rota}/files/reacoes_nas_bases/reacoes-nas-bases.xlsx", json={})
    assert download.is_success, download.text
    with ZipFile(BytesIO(download.content)) as xlsx:
        assert "xl/workbook.xml" in xlsx.namelist()
    troca = _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "origem": "SolidWorks"}))
    assert troca["origem"] == "SolidWorks"
    assert troca["barras_robot"] == original["barras"]
    assert cliente.put(rota, json={"versao": vista["documento"]["versao"], "origem": "Robot"}).status_code == 409


def _registrar_consulta(cliente: TestClient, rota: str, consulta: str, tipo: str, **opcoes: Any) -> list[dict[str, Any]]:
    vista = _ok(cliente.get(rota))
    anterior = vista["resultados"].get(tipo)
    salvo = _ok(cliente.put(f"{rota}/consult/{consulta}", json={
        "versao": anterior["versao"] if anterior else 0, "fontes": vista["fontes"], "opcoes": opcoes,
    }))
    doc = salvo["resultados"][tipo]
    return _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": doc["versao"]}))


def _texto_do_word(dados: bytes) -> str:
    from docx import Document

    doc = Document(BytesIO(dados))
    return "\n".join([p.text for p in doc.paragraphs]
                     + [c.text for tab in doc.tables for linha in tab.rows for c in linha.cells])


def test_robot_registra_com_a_origem_do_modelo(cliente: TestClient) -> None:
    projeto, rota = _projeto(cliente)
    vista = _ok(cliente.post(f"{rota}/import/robot", files=_arquivos(ORACULO["robot"]["arquivos"], "utf-8"),
                             data={"versao": 0, "nome": "Pórtico"}))
    # Eixo forte confirmado: no Robot, barra com o eixo a confirmar fica sem verificação.
    membros = [{"barra": b, "perfil": "W 150 x 13,0", "eixo_forte": "Momento 1", "lx_m": 3.0, "ly_m": 3.0}
               for b in ("1", "2", "3")]
    _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "membros": membros}))
    registros = _registrar_consulta(cliente, rota, "esforcos_modelo", "model_forces")
    assert {r["capacidade"] for r in registros} == {"modelo.esforcos"}
    registros += _registrar_consulta(cliente, rota, "reacoes_nas_bases", "model_reactions")
    word = _texto_do_word(cliente.get(f"{projeto}/report/docx").content)
    # O bloco de origem de cada cálculo, as remessas usadas e o item único do escopo.
    assert "Origem dos esforços." in word and "Autodesk Robot Structural Analysis" in word
    assert "Remessas do Autodesk Robot usadas neste memorial." in word
    assert "Casos simples do Robot" in word
    assert "Estrutura do modelo do Autodesk Robot: Pórtico, revisão A" in word
    assert "Esforços simultâneos transferidos do Robot" in word
    # Os capítulos do modelo (com as figuras) entram no memorial completo, também para o Robot.
    for capitulo in ("Materiais do modelo estrutural", "Geometria da estrutura", "Carregamentos do modelo",
                     "Plano de bases e forças nos pés"):
        assert capitulo in word, capitulo
    # O IPE 200 do Robot verificado como W 150 x 13,0: uma família só e a nota das barras.
    assert 'Perfis "I" laminados' in word and 'Perfis "W" laminados' not in word
    assert "1 a 3 (IPE 200 no modelo, W 150 x 13,0 na verificação)" in word
    # Casos e combinações uma vez só: na base de projeto, não de novo no cálculo das barras.
    assert word.count("Combinações do Autodesk Robot e seus fatores") == 1
    assert "Casos e combinações do modelo Pórtico" not in word
    opcoes = _ok(cliente.get(f"{projeto}/report-options"))
    assert opcoes["tem_modelo"] and "Autodesk Robot" in opcoes["sugestoes"]["modelo"]
    assert "Casos de carga do modelo" in opcoes["sugestoes"]["acoes"]
    assert "combinações de ELU" in opcoes["sugestoes"]["combinacoes"]


def test_deslocamentos_de_servico_do_robot_pela_familia_els_e_registrados() -> None:
    from app.calculo import modelo as calculo
    from app.schemas.modelo import Opcoes
    from core import robot
    from tests.test_robot_automaticas import _com_definicao_e_deslocamentos

    remessa = _com_definicao_e_deslocamentos()
    projeto = {"id": "p1", "nome": "Plataforma", robot.CAMPO: remessa, robot.CAMPO_ORIGEM: robot.ROBOT}
    saida = calculo.consultar(projeto, "esforcos_modelo", Opcoes())
    servico = saida.resultado.edicao["servico"]
    # Como o original: a família de serviço é a padrão, mesmo quando não é a primeira.
    assert servico["familias"][servico["padrao"]].casefold().startswith("els")
    deslocamentos = saida.extras["deslocamentos"]
    assert deslocamentos["capacidade_id"] == "modelo.deslocamentos"
    assert deslocamentos["entradas"]["modelo_robot"] == "Pórtico"
    assert deslocamentos["resultados"]["tabelas_memorial"]


def test_solidworks_registra_com_a_origem_e_o_quadro_das_fundacoes(cliente: TestClient) -> None:
    projeto, rota = _projeto(cliente)
    id_ = projeto.rsplit("/", 1)[1]
    _ok(cliente.put(f"/api/v1/loads/projects/{id_}/plano_cargas",
                    json={"versao": 0, "dados": {"plano": ORACULO["solidworks"]["plano"]}}))
    _ok(cliente.post(f"{rota}/import/solidworks", files=_arquivos(ORACULO["solidworks"]["arquivos"]),
                     data={"versao": 0}))
    esforcos = _consulta(cliente, rota, "esforcos_modelo")
    assert _tabela(esforcos, "model.columnBases") and "quadro-fundacoes.csv" in esforcos["exportacoes"]
    registros = _registrar_consulta(cliente, rota, "esforcos_modelo", "model_forces")
    assert {r["capacidade"] for r in registros} == {"modelo.esforcos", "modelo.fundacoes"}
    _registrar_consulta(cliente, rota, "reacoes_nas_bases", "model_reactions")
    word = _texto_do_word(cliente.get(f"{projeto}/report/docx").content)
    assert "SolidWorks Simulation" in word and "Apoios do modelo" in word
    assert "Quadro de cargas para as fundações" in word
    # Os cálculos do modelo inteiro ficam sob um item do escopo, não um por cálculo.
    assert word.count("Estrutura do modelo do SolidWorks") >= 2
    assert "[a preencher] | Verificação das barras" not in word


def test_solidworks_sugestoes_parametros_diagnostico_e_calculo_da_barra(cliente: TestClient) -> None:
    projeto, rota = _projeto(cliente)
    id_ = projeto.rsplit("/", 1)[1]
    _ok(cliente.put(f"/api/v1/loads/projects/{id_}/plano_cargas",
                    json={"versao": 0, "dados": {"plano": ORACULO["solidworks"]["plano"]}}))
    vista = _ok(cliente.post(f"{rota}/import/solidworks", files=_arquivos(ORACULO["solidworks"]["arquivos"]),
                             data={"versao": 0}))
    edicao = _consulta(cliente, rota, "esforcos_modelo")["edicao"]
    assert [p["tipo"] for p in edicao["parametros"]] == ["—", "Pilar", "Viga", "Diagonal", "Contraventamento", "Outro"]
    assert {n["id"] for n in edicao["normas"]} >= {"NBR8800_2024"} and "ASTM A572 Gr 50" in edicao["acos"]
    assert edicao["bases"] and "W 150 x 13,0" in edicao["perfis"]
    assert {"achados", "certos", "tratados", "tudo_certo"} <= set(edicao["diagnostico"])
    versao = vista["documento"]["versao"]
    # As sugestões só preenchem o vazio; sem nada a preencher, o pedido explica.
    if edicao["sugestoes"]:
        versao = _ok(cliente.put(rota, json={"versao": versao, "aplicar_sugestoes": True}))["documento"]["versao"]
        assert _consulta(cliente, rota, "esforcos_modelo")["edicao"]["sugestoes"] == 0
    assert cliente.put(rota, json={"versao": versao, "aplicar_sugestoes": True}).status_code == 422
    assert cliente.put(rota, json={"versao": versao, "acao_diagnostico": "bases_automaticas"}).status_code == 422
    # Parâmetros por tipo e a norma (seção 6 do original), com as faixas da tabela.
    parametros = [{"tipo": "Pilar", "aco": "ASTM A36", "lx_m": 3.0, "ly_m": 1.5, "cb": 1.2, "b2": 1.1}]
    assert cliente.put(rota, json={"versao": versao, "parametros": [{**parametros[0], "b2": 2.5}]}).status_code == 422
    assert cliente.put(rota, json={"versao": versao, "norma": "EUROCODE"}).status_code == 422
    assert cliente.put(rota, json={"versao": versao, "membros": [
        {"barra": edicao["membros"][0]["barra"], "tipo": "Ponte"}]}).status_code == 422
    versao = _ok(cliente.put(rota, json={"versao": versao, "parametros": parametros,
                                         "norma": "AISC360_16_LRFD"}))["documento"]["versao"]
    membros = [{"barra": m["barra"], "perfil": "W 150 x 13,0"} for m in edicao["membros"]]
    _ok(cliente.put(rota, json={"versao": versao, "membros": membros}))
    esforcos = _consulta(cliente, rota, "esforcos_modelo")
    edicao = esforcos["edicao"]
    pilar = next(p for p in edicao["parametros"] if p["tipo"] == "Pilar")
    assert edicao["norma"] == "AISC360_16_LRFD"
    assert (pilar["aco"], pilar["lx_m"], pilar["cb"], pilar["b2"]) == ("ASTM A36", 3.0, 1.2, 1.1)
    verificacao = edicao["verificacao"]
    assert verificacao["total"] == len(membros)
    assert verificacao["atendem"] + verificacao["nao_atendem"] + verificacao["pendentes"] == verificacao["total"]
    detalhe = next(d for d in verificacao["detalhes"] if d["barra"] == verificacao["pior"])
    assert detalhe["linhas"] and {"nome", "solicitante", "resistente", "status", "formula"} <= set(detalhe["linhas"][0])
    assert set(verificacao["situacao"]) == {m["barra"] for m in membros}
    assert detalhe["aproveitamento"] == verificacao["maior"]


def test_robot_barras_com_a_secao_do_robot_e_o_aco_do_material(cliente: TestClient) -> None:
    _, rota = _projeto(cliente)
    vista = _ok(cliente.post(f"{rota}/import/robot", files=_arquivos(ORACULO["robot"]["arquivos"], "utf-8"),
                             data={"versao": 0, "nome": "Pórtico"}))
    edicao = _consulta(cliente, rota, "esforcos_modelo")["edicao"]
    linha = edicao["membros"][0]
    assert {"secao_robot", "material_robot", "l_m"} <= set(linha) and "base" not in linha
    assert linha["l_m"] > 0 and not edicao["bases"] and edicao["sugestoes"] == len(edicao["membros"])
    versao = _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "membros": [
        {"barra": linha["barra"], "aco": "", "perfil": "W 150 x 13,0"}]}))["documento"]["versao"]
    membros = _consulta(cliente, rota, "esforcos_modelo")["edicao"]["membros"]
    salvo = next(m for m in membros if m["barra"] == linha["barra"])
    # O eixo forte a confirmar das outras barras continua a confirmar (não vira Momento 2 sozinho).
    pendentes = [m["barra"] for m in edicao["membros"] if not m["eixo_forte"] and m["barra"] != linha["barra"]]
    assert pendentes and all(not m["eixo_forte"] for m in membros if m["barra"] in pendentes)
    from core import robot
    assert salvo["aco"] == (robot.aco_do_robot(linha["material_robot"]) if robot.aco_do_robot(
        linha["material_robot"]) in edicao["acos"] else "")
    _ok(cliente.put(rota, json={"versao": versao, "norma": "NBR8800_2008",
                                "parametros": [{"tipo": "Viga", "lx_m": 2.0, "b2": 1.05}]}))
    edicao = _consulta(cliente, rota, "esforcos_modelo")["edicao"]
    assert edicao["norma"] == "NBR8800_2008"
    assert next(p for p in edicao["parametros"] if p["tipo"] == "Viga")["b2"] == 1.05
    # A sugestão do Robot: o L da barra (K = 1) só nos comprimentos vazios.
    _ok(cliente.put(rota, json={"versao": versao + 1, "membros": [{"barra": linha["barra"], "lx_m": 1.5}]}))
    _ok(cliente.put(rota, json={"versao": versao + 2, "aplicar_sugestoes": True}))
    edicao = _consulta(cliente, rota, "esforcos_modelo")["edicao"]
    primeira = next(m for m in edicao["membros"] if m["barra"] == linha["barra"])
    assert (primeira["lx_m"], primeira["ly_m"], primeira["lb_m"]) == (1.5, linha["l_m"], linha["l_m"])
    assert edicao["sugestoes"] == 0
    assert cliente.put(rota, json={"versao": versao + 3, "aplicar_sugestoes": True}).status_code == 422


def test_memorial_do_modelo_com_perfis_identificacao_concepcao_e_selecao(cliente: TestClient) -> None:
    projeto, rota = _projeto(cliente)
    id_ = projeto.rsplit("/", 1)[1]
    _ok(cliente.put(f"/api/v1/loads/projects/{id_}/plano_cargas",
                    json={"versao": 0, "dados": {"plano": ORACULO["solidworks"]["plano"]}}))
    _ok(cliente.post(f"{rota}/import/solidworks", files=_arquivos(ORACULO["solidworks"]["arquivos"]),
                     data={"versao": 0}))
    registros = _registrar_consulta(cliente, rota, "esforcos_modelo", "model_forces")
    opcoes = _ok(cliente.get(f"{projeto}/report-options"))
    assert set(opcoes["perfis"]) == {"completo", "estrutural", "calculos", "resumo", "outro_documento"}
    assert opcoes["perfil"] == "completo" and opcoes["tem_modelo"]
    assert "modelo_geometria" in opcoes["perfis"]["completo"] and "contexto_estrutural" not in opcoes["perfis"]["completo"]
    assert "contexto_estrutural" in opcoes["perfis"]["estrutural"]
    # As sugestões da concepção vêm do cadastro, dos cálculos e do modelo estrutural.
    assert "pilares" in opcoes["sugestoes"]["sistema"] and "SolidWorks Simulation" in opcoes["sugestoes"]["modelo"]

    pedido = {"perfil": "estrutural", "gravar": True,
              "identificacao": {"codigo": "MC-001", "verificador": "Verificadora Teste", "situacao": "Para aprovação"},
              "contexto": {"sistema": "Pórtico espacial de conferência", "servico": "L/250 nas vigas"}}
    word = _texto_do_word(_conteudo(cliente.post(f"{projeto}/report/docx", json=pedido)))
    for trecho in ("Materiais do modelo estrutural", "Geometria da estrutura", "Carregamentos do modelo",
                   "Concepção e análise estrutural", "Pórtico espacial de conferência", "L/250 nas vigas",
                   "MC-001", "Verificadora Teste", "Para aprovação", "Verificação das barras"):
        assert trecho in word, trecho
    salvo = _ok(cliente.get(f"{projeto}/report-options"))
    assert salvo["perfil"] == "estrutural" and salvo["identificacao"]["codigo"] == "MC-001"
    assert salvo["contexto"]["sistema"] == "Pórtico espacial de conferência"
    pdf = _conteudo(cliente.post(f"{projeto}/report/pdf", json={**pedido, "gravar": False}))
    assert pdf.startswith(b"%PDF")

    # Resumo executivo: sem os capítulos do modelo; seleção vazia: sem os cálculos.
    resumo = _texto_do_word(_conteudo(cliente.post(f"{projeto}/report/docx", json={"perfil": "resumo"})))
    assert "Geometria da estrutura" not in resumo and "Concepção e análise estrutural" not in resumo
    sem = _texto_do_word(_conteudo(cliente.post(f"{projeto}/report/docx", json={"perfil": "calculos", "registros": []})))
    assert "Verificação das barras do modelo - 8 barras" not in sem
    com = _texto_do_word(_conteudo(cliente.post(f"{projeto}/report/docx", json={
        "perfil": "calculos", "registros": [registros[0]["id"]]})))
    assert "Verificação das barras do modelo - 8 barras" in com and "Geometria da estrutura" not in com


def _conteudo(resposta: Any) -> bytes:
    assert resposta.is_success, resposta.text
    return bytes(resposta.content)


def test_sensores_materiais_e_memorial_com_fontes_versionadas(cliente: TestClient) -> None:
    projeto, rota = _projeto(cliente)
    for versao, (tipo, chave, ferramenta, tabela) in enumerate((
        ("sensores", "sensores", "sensores_do_modelo", "model.sensorSummary"),
        ("lista", "materiais", "lista_de_material", "model.materialItems"),
    )):
        original = ORACULO[chave]
        vista = _ok(cliente.post(f"{rota}/import/{tipo}", files=_arquivos({f"{tipo}.csv": original["csv"]}),
                                 data={"versao": versao}))
        assert _tabela(_consulta(cliente, rota, ferramenta), tabela) == original["linhas"]
    salvo = _ok(cliente.put(f"{rota}/consult/lista_de_material", json={
        "versao": 0, "fontes": vista["fontes"], "opcoes": {},
    }))
    doc = salvo["resultados"]["model_bom"]
    registro = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records",
                                json={"versao_documento": doc["versao"]}))[0]
    assert registro["situacao"] == "atual"
    assert cliente.get(f"{projeto}/records/{registro['id']}/report/docx").content.startswith(b"PK")
    assert cliente.get(f"{projeto}/report/pdf").content.startswith(b"%PDF")
    pacote = _ok(cliente.get(f"{projeto}/export"))
    restaurado = _ok(cliente.post("/api/v1/projects/import", json=pacote))["projeto"]["id"]
    reaberto = _ok(cliente.get(f"/api/v1/modelo/projects/{restaurado}"))
    assert reaberto["materiais"] and not reaberto["desatualizados"]

    _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "eixo": "Z"}))
    assert _ok(cliente.get(f"{projeto}/records"))[0]["situacao"] == "superado"
    assert cliente.put(f"{rota}/consult/lista_de_material", json={
        "versao": 1, "fontes": vista["fontes"], "opcoes": {},
    }).status_code == 409
