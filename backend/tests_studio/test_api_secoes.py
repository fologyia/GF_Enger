"""Contrato da API de Desenhar seção."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from core import secao_desenhada as sd

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_tela.json"


def test_fontes_listam_os_17_modelos(cliente: TestClient) -> None:
    modelos = cliente.get("/api/v1/sections/sources").json()["modelos"]
    assert [m["id"] for m in modelos] == [m.id for m in sd.MODELOS]
    assert all(m["medidas"] for m in modelos)


def test_modelo_e_avaliacao_iguais_a_tela_original(cliente: TestClient) -> None:
    ref = json.loads(REFERENCIA.read_text(encoding="utf-8"))["casos"][0]
    esboco = cliente.post(
        "/api/v1/sections/model", json={"id": ref["id"], "medidas": ref["medidas"]}
    ).json()["esboco"]
    resposta = cliente.post("/api/v1/sections/evaluate", json={"esboco": esboco})
    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["quadro"]["forma"]["nome"] == ref["selo"]
    assert [c["valor"] for c in corpo["quadro"]["cartoes"]] == [c["valor"] for c in ref["cartoes"]]
    assert corpo["exatas"]["area"] > 0
    assert corpo["motor"]["repositorio"] == "fologyia/engenering"


def test_medida_invalida_volta_422_com_o_motivo(cliente: TestClient) -> None:
    modelo = sd.MODELOS[0]
    resposta = cliente.post(
        "/api/v1/sections/model",
        json={"id": modelo.id, "medidas": {m.chave: -5 for m in modelo.medidas}},
    )
    assert resposta.status_code == 422 and resposta.json()["detail"]


def test_documento_de_secao_grava_e_reabre(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "P"}).json()
    esboco = cliente.post("/api/v1/sections/model", json={"id": sd.MODELOS[0].id}).json()["esboco"]
    doc = cliente.post(
        f"/api/v1/projects/{projeto['id']}/documents",
        json={"tipo": "section", "nome": "Seção", "conteudo": {"esboco": esboco}},
    ).json()
    reaberto = cliente.get(f"/api/v1/documents/{doc['id']}").json()
    avaliado = cliente.post(
        "/api/v1/sections/evaluate", json={"esboco": reaberto["conteudo"]["esboco"]}
    )
    assert avaliado.json()["quadro"]["forma"]["nome"]


ENTRADAS = Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_entradas.json"


def test_perfil_dxf_e_catalogo_pela_api(cliente: TestClient) -> None:
    ref = json.loads(ENTRADAS.read_text(encoding="utf-8"))
    fontes = cliente.get("/api/v1/sections/sources").json()
    assert ref["perfis"][1]["nome"] in fontes["perfis"] and fontes["lados"]
    perfil = cliente.post("/api/v1/sections/profile", json={"nome": ref["perfis"][0]["nome"]})
    assert perfil.json()["esboco"] == ref["perfis"][0]["esboco"]
    dxf = (Path(__file__).resolve().parents[2] / ref["dxf"]["arquivo"]).read_bytes()
    camadas = cliente.post("/api/v1/sections/dxf/layers", files={"arquivo": ("c.dxf", dxf)}).json()
    assert camadas == ref["dxf"]["camadas"]
    aberto = cliente.post(
        "/api/v1/sections/dxf/open",
        files={"arquivo": ("secao_chapa_furada.dxf", dxf)},
        data={"camadas": camadas, "origem": "true"},
    ).json()
    assert aberto["esboco"] == ref["dxf"]["leituras"][0]["esboco"]
    aberto = cliente.post(
        "/api/v1/sections/dxf/open",
        files={"arquivo": ("secao_chapa_furada.dxf", dxf)},
        data={"camadas": ["CHAPA"], "origem": "false"},
    ).json()
    assert aberto["esboco"] == ref["dxf"]["leituras"][1]["esboco"]
    salvo = cliente.post("/api/v1/sections/catalog", json={"nome": "Minha chapa", "esboco": aberto["esboco"]})
    assert salvo.status_code == 200, salvo.text
    assert "Minha chapa" in cliente.get("/api/v1/sections/sources").json()["salvas"]
    reaberto = cliente.post("/api/v1/sections/saved/open", json={"nome": "Minha chapa"}).json()
    assert reaberto["esboco"]["curvas"]
    repetido = cliente.post("/api/v1/sections/catalog", json={"nome": fontes["perfis"][0], "esboco": aberto["esboco"]})
    assert repetido.status_code == 422
    dwg = cliente.post("/api/v1/sections/dxf/layers", files={"arquivo": ("x.dwg", b"AC1027")})
    assert dwg.status_code == 422 and "DWG" in dwg.json()["detail"]


def test_tensoes_pela_api(cliente: TestClient) -> None:
    esboco = cliente.post("/api/v1/sections/model", json={"id": "i"}).json()["esboco"]
    r = cliente.post("/api/v1/sections/stresses", json={"esboco": esboco, "esforcos": {"vy": 50}})
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert set(corpo["figuras"]) == {"σ normal", "τ cisalhamento", "von Mises"}
    assert corpo["figuras"]["von Mises"]["png"].startswith("data:image/png;base64,")
    assert corpo["juncoes"] and corpo["verificacoes"]
    vazio = cliente.post("/api/v1/sections/stresses", json={"esboco": {"pontos": {"O": [0, 0]}}})
    assert vazio.status_code == 422


def test_testar_o_desenho_pela_api(cliente: TestClient) -> None:
    ref = json.loads((Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_teste.json").read_text(encoding="utf-8"))
    base = ref["faixa"]["base"]
    teste = cliente.post("/api/v1/sections/test", json={"esboco": base}).json()
    assert teste["letras"] == ["d", "h"] and teste["faixas"]
    varrida = cliente.post("/api/v1/sections/sweep", json={"esboco": base, "letra": "d"}).json()
    assert len(varrida["pontos"]["valor"]) == 61
    faixa = cliente.post("/api/v1/sections/range", json={"esboco": base, "letra": "d", "de": 3, "ate": 15, "passo": 0.5})
    assert faixa.json()["esboco"] == ref["faixa"]["ok"]
    ruim = cliente.post("/api/v1/sections/range", json={"esboco": base, "letra": "d", "de": 9, "ate": 5, "passo": 0.5})
    assert ruim.status_code == 422 and ruim.json()["detail"] == ref["faixa"]["aviso"]
    regra = cliente.post("/api/v1/sections/rules", json={"esboco": base, "texto": "x >= 2"})
    assert regra.status_code == 422


def test_secao_salva_aparece_no_bloco_secao_desenhada(cliente: TestClient) -> None:
    """``ev.nomes_dos_desenhos``: a lista do bloco é lida do catálogo a cada pedido (IN-002)."""
    esboco = cliente.post("/api/v1/sections/model", json={"id": "i"}).json()["esboco"]
    assert cliente.post("/api/v1/sections/catalog", json={"nome": "I para o bloco", "esboco": esboco}).status_code == 200
    blocos = cliente.get("/api/v1/components").json()["blocos"]
    desenhada = next(b for b in blocos if b["chave"] == "desenhada")
    opcao = next(o for o in desenhada["opcoes"] if o["chave"] == "desenho")
    assert "I para o bloco" in opcao["escolhas"]
