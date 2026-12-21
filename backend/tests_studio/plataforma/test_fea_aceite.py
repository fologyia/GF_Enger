"""Resultados do SolidWorks: roteiro para fechar o estudo, modelos de escopo, aceite e revisões."""

from __future__ import annotations

import hashlib
import io
from typing import Any

from docx import Document
from fastapi.testclient import TestClient

from app.calculo.fea import modelos
from app.schemas import resultados_fea as s
from tests_studio.plataforma.test_resultados_fea_api import RAIZ, _bloco, _enviar


def _estudo(cliente: TestClient, fechado: bool = True) -> dict[str, Any]:
    """O bloco em análise linear com fy de 200 MPa: com escopo de resposta elástica, o parecer fecha (reprovado)."""
    estudo = _enviar(cliente, _bloco())["estudo"]
    estudo["material"] |= {"nome": "Aço", "fy_MPa": 200}
    estudo["rodadas"][0]["analise"] = "linear"
    if fechado:
        estudo["escopo"] = {"peca": "Bloco", "uso": "Teste", "modos": ["elastico"]}
    return estudo


def _texto(dados: bytes) -> str:
    doc = Document(io.BytesIO(dados))
    return "\n".join([p.text for p in doc.paragraphs] + [c.text for t in doc.tables for linha in t.rows for c in linha.cells])


# --------------------------------------------------------------------------- roteiro


def test_roteiro_diz_o_que_falta_como_e_onde(cliente: TestClient) -> None:
    estudo = _estudo(cliente, fechado=False)
    estudo["material"]["fy_MPa"] = None
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).json()["resultado"]["rodadas"][0]
    passos = r["roteiro"]
    # Sem escopo, o primeiro passo exigido é defini-lo, no grupo do escopo.
    assert {k: passos[0][k] for k in ("codigo", "prioridade", "destino", "campo")} == {
        "codigo": "escopo", "prioridade": "obrigatoria", "destino": "escopo", "campo": "peca"}
    assert passos[0]["onde"] == "Inspetor › Escopo do estudo"
    por_codigo = {p["codigo"]: p for p in passos}
    # O dado digitado vai ao campo; o que falta exportar vai para o envio dos arquivos.
    assert (por_codigo["fy"]["destino"], por_codigo["fy"]["campo"]) == ("material", "fy_MPa")
    assert por_codigo["deslocamento"]["destino"] == "arquivos" and por_codigo["deslocamento"]["prioridade"] == "complementa"
    ordem = [p["prioridade"] for p in passos]
    assert ordem == sorted(ordem, key=["bloqueia", "obrigatoria", "complementa"].index)
    # A verificação carrega o mesmo destino, para o botão da aba.
    escopo = next(v for v in r["verificacoes"] if v["codigo"] == "escopo")
    assert (escopo["destino"], escopo["campo"]) == ("escopo", "peca")


def test_roteiro_no_word(cliente: TestClient) -> None:
    r = cliente.post(f"{RAIZ}/report/docx", json={"estudo": _estudo(cliente, fechado=False)})
    texto = _texto(r.content)
    assert "Roteiro para fechar o estudo" in texto and "Inspetor › Escopo do estudo" in texto and "Exigido" in texto


# --------------------------------------------------------------------------- modelos de escopo


def test_modelo_aplicado_e_o_que_o_estudo_mudou() -> None:
    estudo = s.EstudoFea(projeto=s.CriteriosDoProjeto(pares=[s.ParDeNos(nome="Ponta", e=1, d=2)]))
    aplicado = modelos.aplicar(estudo, modelos.DO_PROGRAMA[modelos.CHAVE_REV_C], modelos.CHAVE_REV_C)
    assert aplicado.escopo.peca == "Chave de contra-aperto" and aplicado.projeto.usar
    assert aplicado.projeto.pares == estudo.projeto.pares and modelos.diferencas(aplicado) == []
    aplicado.criterios.limite_plastico_pct = 8
    aplicado.escopo.modos = ["plastico"]
    assert modelos.diferencas(aplicado) == [("Modos de falha", "deformação plástica, falha local", "deformação plástica"),
                                            ("Limite plástico [%]", "5", "8")]
    # Mudar o estudo não muda o modelo do programa.
    assert modelos.DO_PROGRAMA[modelos.CHAVE_REV_C].criterios.limite_plastico_pct == 5


def test_modelos_gravados_valem_em_todos_os_projetos_da_conta(cliente: TestClient) -> None:
    lista = cliente.get(f"{RAIZ}/templates").json()
    assert [m["id"] for m in lista] == [modelos.CHAVE_REV_C] and lista[0]["origem"] == "programa"
    um = cliente.post("/api/v1/projects", json={"nome": "Um"}).json()["id"]
    outro = cliente.post("/api/v1/projects", json={"nome": "Outro"}).json()["id"]
    modelo = {"nome": "Garra", "revisao": "Rev. A", "escopo": {"peca": "Garra", "uso": "Içamento", "modos": ["plastico"]},
              "criterios": {"limite_plastico_pct": 3}, "projeto": {"pares": [{"nome": "x", "e": 1, "d": 2}]}}
    r = cliente.post(f"{RAIZ}/projects/{um}/templates", json=modelo)
    assert r.status_code == 201, r.text
    gravado = r.json()
    assert gravado["modelo"]["projeto"]["pares"] == [] and gravado["projeto"] == "Um"
    lista = cliente.get(f"{RAIZ}/templates").json()
    assert [m["modelo"]["nome"] for m in lista] == ["Chave de contra-aperto", "Garra"]
    # O modelo é interno: não aparece como documento que se abre, e outro projeto o enxerga pela lista da conta.
    assert cliente.get(f"/api/v1/projects/{outro}").status_code == 200
    r = cliente.delete(f"{RAIZ}/projects/{um}/templates/{gravado['id']}?versao={gravado['versao']}")
    assert r.status_code == 204 and len(cliente.get(f"{RAIZ}/templates").json()) == 1


def test_modelo_no_memorial(cliente: TestClient) -> None:
    estudo = _estudo(cliente)
    base = s.EstudoFea.model_validate(estudo)
    aplicado = modelos.aplicar(base, modelos.DO_PROGRAMA[modelos.CHAVE_REV_C], modelos.CHAVE_REV_C)
    aplicado.criterios.fs_requerido = 2
    texto = _texto(cliente.post(f"{RAIZ}/report/docx", json={"estudo": aplicado.model_dump(mode="json")}).content)
    assert "modelo “Chave de contra-aperto Rev. C”" in texto and "Mudanças em relação ao modelo" in texto and "FS requerido" in texto


# --------------------------------------------------------------------------- aceite e revisões


def test_aceite_trava_o_estudo_e_guarda_o_memorial(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Chave"}).json()["id"]
    estudo = _estudo(cliente)
    doc = cliente.post(f"{RAIZ}/projects/{projeto}", json={"estudo": estudo, "nome": "Bloco", "versao": 0}).json()
    assert doc["conclusao"] == "REPROVADO" and doc["revisao"] == 0 and doc["aceite"] is None
    d = doc["documento"]
    pedido = {"versao": d["versao"], "nome": "Eng. Responsável", "funcao": "Responsável técnico", "registro": "CREA 123"}
    r = cliente.post(f"{RAIZ}/projects/{projeto}/{d['id']}/accept", json=pedido)
    assert r.status_code == 200, r.text
    aceito = r.json()
    aceite = aceito["aceite"]
    assert aceite["nome"] == "Eng. Responsável" and aceite["conclusao"] == "REPROVADO" and aceite["revisao_das_regras"]
    d = aceito["documento"]

    # Travado: não regrava, não aceita de novo, não exclui.
    for resposta in (cliente.put(f"{RAIZ}/projects/{projeto}/{d['id']}", json={"estudo": estudo, "nome": "Bloco", "versao": d["versao"]}),
                     cliente.post(f"{RAIZ}/projects/{projeto}/{d['id']}/accept", json=pedido | {"versao": d["versao"]}),
                     cliente.delete(f"{RAIZ}/projects/{projeto}/{d['id']}?versao={d['versao']}")):
        assert resposta.status_code == 409 and resposta.json()["codigo"] == "estudo_aceito"

    # T08: o memorial do aceite volta byte a byte, mesmo depois de outra emissão.
    um = cliente.get(f"{RAIZ}/projects/{projeto}/{d['id']}/memorial")
    assert um.status_code == 200 and hashlib.sha256(um.content).hexdigest() == aceite["memorial_sha256"]
    cliente.post(f"{RAIZ}/report/docx", json={"estudo": estudo})
    assert cliente.get(f"{RAIZ}/projects/{projeto}/{d['id']}/memorial").content == um.content
    texto = _texto(um.content)
    assert "Aceite técnico" in texto and "Eng. Responsável, Responsável técnico" in texto and "CREA 123" in texto and "Rev. 0" in texto

    # Revisão nova: outro estudo, que aponta para este; o de origem fica como estava.
    r = cliente.post(f"{RAIZ}/projects/{projeto}/{d['id']}/revision", json={"versao": d["versao"]})
    assert r.status_code == 201, r.text
    nova = r.json()
    assert nova["revisao"] == 1 and nova["origem"] == d["id"] and nova["aceite"] is None
    assert cliente.post(f"{RAIZ}/projects/{projeto}/{d['id']}/revision", json={"versao": d["versao"]}).json()["codigo"] == "revisao_existente"
    lista = {x["documento"]["id"]: x for x in cliente.get(f"{RAIZ}/projects/{projeto}").json()}
    assert lista[d["id"]]["substituido"] and not lista[nova["documento"]["id"]]["substituido"]
    n = nova["documento"]
    r = cliente.put(f"{RAIZ}/projects/{projeto}/{n['id']}", json={"estudo": estudo, "nome": "Bloco", "versao": n["versao"]})
    assert r.status_code == 200 and r.json()["revisao"] == 1
    n = r.json()["documento"]
    r = cliente.post(f"{RAIZ}/projects/{projeto}/{n['id']}/accept", json=pedido | {"versao": n["versao"], "nome": "Outra pessoa"})
    texto = _texto(cliente.get(f"{RAIZ}/projects/{projeto}/{n['id']}/memorial").content)
    assert "Revisões anteriores do estudo" in texto and "Eng. Responsável" in texto and "Rev. 1" in texto

    # O memorial aceito é guardado no projeto e não sai quando os arquivos são limpos.
    tipos = [x["tipo"] for x in cliente.get(f"/api/v1/projects/{projeto}").json()["documentos"]]
    assert tipos.count("fea_file") == 5


def test_so_aceita_parecer_fechado(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Chave"}).json()["id"]
    d = cliente.post(f"{RAIZ}/projects/{projeto}", json={"estudo": _estudo(cliente, fechado=False), "nome": "B", "versao": 0}).json()
    assert d["conclusao"] == "INCOMPLETO"
    r = cliente.post(f"{RAIZ}/projects/{projeto}/{d['documento']['id']}/accept", json={"versao": d["documento"]["versao"], "nome": "X"})
    assert r.status_code == 422 and r.json()["codigo"] == "parecer_aberto"
    assert cliente.get(f"{RAIZ}/projects/{projeto}/{d['documento']['id']}/memorial").status_code == 404
