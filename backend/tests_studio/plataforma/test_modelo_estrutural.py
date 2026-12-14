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
