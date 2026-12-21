"""API dos resultados do SolidWorks: envio, análise, campo do 3D e documentos do projeto."""

from __future__ import annotations

import io
import json
import shutil
import zipfile
from base64 import b64decode
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from docx import Document
from fastapi.testclient import TestClient

from tests_studio import dados_fea as d

RAIZ = "/api/v1/analysis/solidworks-results"


def _bloco() -> dict[str, bytes]:
    """Face de cima de um bloco de 40 × 20 × 10, com a tensão crescendo em X, e o STL dele."""
    xyz = d.grade(21, 11)
    xyz[:, 2] = 10
    ids = np.arange(len(xyz)) + 1
    tensao = 40 + 5 * xyz[:, 0]
    return {
        "t.csv": d.csv(ids, xyz, tensao), "Bloco.stl": d.stl(d.caixa((0, 0, 0), (40, 20, 10))),
        "e.csv": d.csv(ids, xyz - [0, 0, 1], tensao / d.RAZAO, resultado="ESTRN", unidade="", elemento=True,
                       plotagem="Total Deformação Deformação1", virgula=True),
    }


def _enviar(cliente: TestClient, arquivos: dict[str, bytes], estudo: dict[str, Any] | None = None) -> dict[str, Any]:
    r = cliente.post(f"{RAIZ}/files", files=[("arquivos", (n, b)) for n, b in arquivos.items()],
                     data={"estudo": json.dumps(estudo or {})})
    assert r.status_code == 200, r.text
    return r.json()


def _f4(texto: str) -> np.ndarray:
    return np.frombuffer(b64decode(texto), dtype="<f4")


def test_envio_monta_o_estudo_e_junta_sem_perder_o_preenchido(cliente: TestClient) -> None:
    a = _bloco()
    primeiro = _enviar(cliente, {"t.csv": a["t.csv"]})
    rodada = primeiro["estudo"]["rodadas"][0]
    assert (rodada["modelo"], rodada["estudo"], rodada["analise"]) == ("peca", "Não linear 1", "nao_linear")
    assert primeiro["estudo"]["principal"] == rodada["chave"] and rodada["etapas"][0]["etapa"] == 13
    primeiro["estudo"]["rodadas"][0]["carga_de_verificacao"] = 34.5
    segundo = _enviar(cliente, {**a, "lixo.txt": b"nada"}, primeiro["estudo"])
    rodada = segundo["estudo"]["rodadas"][0]
    assert len(segundo["estudo"]["rodadas"]) == 1 and len(rodada["arquivos"]) == 2 and rodada["stl"]
    assert rodada["carga_de_verificacao"] == 34.5 and "já estava" in segundo["avisos"][0]
    assert segundo["recusados"][0]["nome"] == "lixo.txt"


def test_envio_por_zip(cliente: TestClient) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for nome, dados in _bloco().items():
            z.writestr("pasta/" + nome, dados)
    r = _enviar(cliente, {"tudo.zip": buf.getvalue()})
    assert sorted(a["tipo"] for a in r["arquivos"]) == ["campo", "campo", "stl"] and not r["recusados"]


def test_previa_e_campo_no_3d(cliente: TestClient) -> None:
    estudo = _enviar(cliente, _bloco())["estudo"]
    estudo["material"]["fy_MPa"] = 200
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo})
    assert r.status_code == 200, r.text
    rodada = r.json()["resultado"]["rodadas"][0]
    assert rodada["tensao_maxima_MPa"] == 240 and rodada["faces"][0]["nome"] == "Plano Z = 10,00 mm"
    assert len(r.json()["arquivos"]) == 3

    pedido = {"estudo": estudo, "rodada": rodada["chave"], "grandeza": "tensao_vm", "etapa": 13}
    c = cliente.post(f"{RAIZ}/field", json=pedido).json()
    assert c["superficie"] == "stl" and c["limite"] == 200 and c["zonas"][0]["n"] > 0
    v, cor = _f4(c["vertices"]).reshape(-1, 3), _f4(c["valores"])
    tri = np.frombuffer(b64decode(c["triangulos"]), dtype="<u4")
    assert len(v) == len(cor) and tri.max() < len(v) and len(b64decode(c["faces"])) // 4 == len(tri) // 3
    assert np.nanmax(cor) <= 240 and np.isnan(cor).any()  # fora dos nós, cinza
    assert len(_f4(c["pontos_valor"])) == 231 and c["pico"]["valor"] == 240
    assert len(_f4(c["contorno"])) == 12 * 2 * 3  # as 12 arestas do bloco

    # A deformação vem nos centros dos elementos, por dentro da peça.
    e = cliente.post(f"{RAIZ}/field", json={**pedido, "grandeza": "deformacao_total"}).json()
    assert e["local"] == "elemento" and e["superficie"] == "stl"
    # STL de outra posição: só os pontos, com o motivo.
    torto = _enviar(cliente, {**_bloco(), "Bloco.stl": d.stl(d.caixa((100, 0, 0), (140, 20, 10)))})["estudo"]
    assert cliente.post(f"{RAIZ}/field", json={**pedido, "estudo": torto}).json()["aviso"] == "stl_fora_de_posicao"
    assert cliente.post(f"{RAIZ}/field", json={**pedido, "grandeza": "ux"}).status_code == 422


def test_completa_a_tensao_pelo_fos(cliente: TestClient) -> None:
    xyz = d.grade(21, 11)
    ids = np.arange(len(xyz)) + 1
    tensao = 130 + 5 * xyz[:, 0]
    metade = xyz[:, 0] < 20
    estudo = _enviar(cliente, {
        "t.csv": d.csv(ids[metade], xyz[metade], tensao[metade]),
        "f.csv": d.csv(ids, xyz, np.minimum(350 / tensao, 2.5), resultado="FOS", unidade="", plotagem="Fator de segurança1")})["estudo"]
    estudo["material"]["fy_MPa"] = 350
    pedido = {"estudo": estudo, "rodada": estudo["rodadas"][0]["chave"], "grandeza": "tensao_vm", "etapa": 13}
    assert cliente.post(f"{RAIZ}/field", json=pedido).json()["maximo"] == pytest.approx(220)
    assert cliente.post(f"{RAIZ}/field", json={**pedido, "completar_pelo_fos": True}).json()["maximo"] == pytest.approx(330, rel=1e-4)


def test_grava_no_projeto_com_os_arquivos_e_apaga_junto(cliente: TestClient, dados_do_studio: Path) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Chave"}).json()["id"]
    estudo = _enviar(cliente, _bloco())["estudo"]
    r = cliente.post(f"{RAIZ}/projects/{projeto}", json={"estudo": estudo, "nome": "Face de cima", "versao": 0})
    assert r.status_code == 201, r.text
    doc = r.json()["documento"]

    def tipos() -> list[str]:
        return sorted(x["tipo"] for x in cliente.get(f"/api/v1/projects/{projeto}").json()["documentos"])

    assert tipos() == ["fea_file", "fea_file", "fea_file", "fea_study"]
    # Regravar não duplica os arquivos.
    r = cliente.put(f"{RAIZ}/projects/{projeto}/{doc['id']}", json={"estudo": estudo, "nome": "Face de cima", "versao": 1})
    assert r.status_code == 200 and r.json()["documento"]["versao"] == 2 and tipos().count("fea_file") == 3
    assert cliente.put(f"{RAIZ}/projects/{projeto}/{doc['id']}", json={"estudo": estudo, "nome": "x", "versao": 1}).status_code == 409

    # Sem a cópia de trabalho (outro dia, outro computador), o projeto basta, inclusive depois de exportado.
    shutil.rmtree(dados_do_studio / "fea")
    assert cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).status_code == 200
    pacote = cliente.get(f"/api/v1/projects/{projeto}/export").json()
    restaurado = cliente.post("/api/v1/projects/import", json=pacote).json()["projeto"]["id"]
    assert cliente.delete(f"/api/v1/projects/{projeto}").status_code == 204
    shutil.rmtree(dados_do_studio / "fea")
    gravado = cliente.get(f"{RAIZ}/projects/{restaurado}").json()[0]
    assert cliente.post(f"{RAIZ}/preview", json={"estudo": gravado["estudo"]}).status_code == 200

    projeto, doc = restaurado, gravado["documento"]
    assert cliente.delete(f"{RAIZ}/projects/{projeto}/{doc['id']}?versao={doc['versao']}").status_code == 204
    assert tipos() == []
    shutil.rmtree(dados_do_studio / "fea")
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo})
    assert r.status_code == 404 and r.json()["codigo"] == "arquivo_fea_ausente"


def _texto_do_word(dados: bytes) -> str:
    doc = Document(io.BytesIO(dados))
    celulas = [c.text for t in doc.tables for linha in t.rows for c in linha.cells]
    return "\n".join([p.text for p in doc.paragraphs] + celulas)


def test_memorial_word_e_csv(cliente: TestClient) -> None:
    estudo = _enviar(cliente, _bloco())["estudo"]
    estudo["material"] |= {"nome": "Aço de teste", "fy_MPa": 200}
    estudo["identificacao"] = {"componente": "Mandíbula", "desenho": "DE-01", "revisao": "2"}
    r = cliente.post(f"{RAIZ}/report/docx", json={"estudo": estudo})
    assert r.status_code == 200 and "resultados_solidworks.docx" in r.headers["content-disposition"]
    texto = _texto_do_word(r.content)
    for trecho in ("Mandíbula", "DE-01", "Aço de teste", "240,0", "Plano Z = 10,00 mm", "Roteiro para fechar o estudo", "Conclusão", "Bloco.stl"):
        assert trecho in texto, trecho
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert sum(n.startswith("word/media/") for n in z.namelist()) >= 5
    r = cliente.post(f"{RAIZ}/report/csv", json={"estudo": estudo})
    assert r.content.startswith(b"\xef\xbb\xbf") and "Plano Z = 10,00 mm;231" in r.content.decode("utf-8-sig")


def test_estudo_gravado_vira_registro_do_memorial_geral(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Chave"}).json()["id"]
    estudo = _enviar(cliente, _bloco())["estudo"]
    doc = cliente.post(f"{RAIZ}/projects/{projeto}", json={"estudo": estudo, "nome": "Face", "versao": 0}).json()["documento"]
    r = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": doc["versao"]})
    assert r.status_code == 200, r.text
    assert r.json()[0]["titulo"] == "Face"


def test_baixa_a_macro_e_a_planilha_de_forcas(cliente: TestClient) -> None:
    r = cliente.get(f"{RAIZ}/tools/macro")
    assert r.status_code == 200 and "exportar_resultados_fea.bas" in r.headers["content-disposition"]
    assert b"Sub main()\r\n" in r.content and b"\r\r\n" not in r.content
    r = cliente.get(f"{RAIZ}/tools/forces-template")
    assert r.content.startswith(b"Dados do estudo do SolidWorks Simulation\r\n")


def test_memorial_com_o_pacote_da_macro(cliente: TestClient) -> None:
    estudo = _enviar(cliente, d.pacote_da_macro())["estudo"]
    estudo["rodadas"][0]["unidade_da_carga"] = "kN"
    for etapa, carga in zip(estudo["rodadas"][0]["etapas"], (20, 40, 0), strict=True):
        etapa |= {"carga": carga, "fase": "carga" if carga else "alivio"}
    r = cliente.post(f"{RAIZ}/report/docx", json={"estudo": estudo})
    assert r.status_code == 200, r.text
    texto = _texto_do_word(r.content)
    for trecho in ("Estado de tensão no ponto crítico", "Abertura entre faces", "Divisão da reação entre os apoios", "75,0", "Pino-1",
                   "Força de contato por face", "deslocamento ampliado", "Com equilíbrio"):
        assert trecho in texto, trecho
    csv = cliente.post(f"{RAIZ}/report/csv", json={"estudo": estudo}).content.decode("utf-8-sig")
    assert "Conector: etapa" in csv and "Abertura: par de faces" in csv


def test_casos_de_referencia_pela_api(cliente: TestClient) -> None:
    r = cliente.get(f"{RAIZ}/reference")
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["atende"] and [c["pasta"] for c in corpo["casos"]] == ["barra-em-ciclos", "barra-em-fadiga", "placa-com-furo", "viga-em-balanco"]
