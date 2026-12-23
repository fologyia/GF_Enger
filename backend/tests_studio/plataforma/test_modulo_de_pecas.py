"""Análise de peças como módulo à parte: o catálogo, a lista dos estudos de todos os projetos e a miniatura."""

from __future__ import annotations

import io
from typing import Any

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session

from app.models import tabelas as t
from app.modules.pecas import api
from app.repositories import banco
from tests_studio.plataforma.test_fea_aceite import _estudo
from tests_studio.plataforma.test_resultados_fea_api import RAIZ


def _projeto(cliente: TestClient, nome: str) -> str:
    return cliente.post("/api/v1/projects", json={"nome": nome}).json()["id"]


def _gravar(cliente: TestClient, projeto: str, nome: str, fechado: bool = True) -> dict[str, Any]:
    r = cliente.post(f"{RAIZ}/projects/{projeto}", json={"estudo": _estudo(cliente, fechado), "nome": nome, "versao": 0})
    assert r.status_code == 201, r.text
    return r.json()["documento"]


def _lista(cliente: TestClient) -> list[dict[str, Any]]:
    r = cliente.get(f"{RAIZ}/studies")
    assert r.status_code == 200, r.text
    return r.json()


def test_pecas_e_um_modulo_a_parte(cliente: TestClient) -> None:
    modulos = {m["id"]: m for m in cliente.get("/api/v1/platform/modules").json()}
    pecas = modulos["pecas"]
    assert pecas["titulo"] == {"pt_br": "Análise de peças", "en": "Part analysis"} and pecas["areas"] == ["pecas"]
    assert [f["id"] for f in pecas["ferramentas"]] == ["resultados_solidworks"]
    # O nome de antes continua achando a ferramenta na busca.
    ferramenta = pecas["ferramentas"][0]
    assert ferramenta["titulo"]["pt_br"] == "Resultados do SolidWorks" and "Análise de peças" in ferramenta["outros_nomes"]
    assert [f["id"] for f in modulos["analises"]["ferramentas"]] == [
        "analise_estatica", "circulo_mohr", "analise_fadiga", "analise_sensibilidade"]
    assert cliente.get("/api/v1/analysis/solidworks-results/templates").status_code == 404


def test_lista_os_estudos_de_todos_os_projetos(cliente: TestClient) -> None:
    assert _lista(cliente) == []
    gancho, garra = _projeto(cliente, "Gancho"), _projeto(cliente, "Garra")
    um = _gravar(cliente, gancho, "Bloco")
    aberto = _gravar(cliente, garra, "Sem escopo", fechado=False)
    lista = _lista(cliente)
    assert [(x["documento"]["id"], x["projeto"]) for x in lista] == [(aberto["id"], "Garra"), (um["id"], "Gancho")]

    primeiro = lista[1]
    assert primeiro["modelo"].startswith("peca") and primeiro["material"] == "Aço" and primeiro["resumo"]
    assert primeiro["conclusao"] == "REPROVADO" and primeiro["utilizacao"] > 1
    assert primeiro["figura"] and not (primeiro["aceito"] or primeiro["desatualizado"] or primeiro["substituido"])
    # Sem escopo não há requisito que decida: a lista não mostra uso.
    assert lista[0]["conclusao"] == "INCOMPLETO" and lista[0]["utilizacao"] is None

    # A revisão nova passa para a frente e a de origem fica marcada como substituída.
    caminho = f"{RAIZ}/projects/{gancho}/{um['id']}"
    aceito = cliente.post(f"{caminho}/accept", json={"versao": um["versao"], "nome": "Eng."}).json()["documento"]
    nova = cliente.post(f"{caminho}/revision", json={"versao": aceito["versao"]}).json()["documento"]
    lista = _lista(cliente)
    assert [x["documento"]["id"] for x in lista] == [nova["id"], um["id"], aberto["id"]]
    assert [(x["revisao"], x["aceito"], x["substituido"]) for x in lista] == [(1, False, False), (0, True, True), (0, False, False)]


def test_a_lista_mostra_so_o_que_a_conta_enxerga(cliente: TestClient) -> None:
    projeto = _projeto(cliente, "Gancho")
    _gravar(cliente, projeto, "Bloco")
    with Session(banco.motor()) as db:
        dono = db.get_one(t.Projeto, projeto).dono_id
        assert [x.documento.nome for x in api.estudos(db, t.Usuario(id=dono, papel="usuario"))] == ["Bloco"]
        assert api.estudos(db, t.Usuario(id="outra-conta", papel="usuario")) == []


def test_miniatura_da_peca(cliente: TestClient) -> None:
    projeto = _projeto(cliente, "Gancho")
    doc = _gravar(cliente, projeto, "Bloco")
    caminho = f"{RAIZ}/projects/{projeto}/{doc['id']}/picture"
    r = cliente.get(caminho)
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg" and "private" in r.headers["cache-control"]
    figura = Image.open(io.BytesIO(r.content))
    assert figura.width == 360 and figura.height < figura.width and len(r.content) < 40_000
    assert cliente.get(f"{RAIZ}/projects/{projeto}/nao-existe/picture").status_code == 404

    # Estudo gravado sem figura: a lista avisa e a rota diz por quê.
    with Session(banco.motor()) as db:
        gravado = db.get_one(t.Documento, doc["id"])
        registro = {k: v for k, v in gravado.conteudo["registro"].items() if not k.startswith("figura_studio")}
        gravado.conteudo = {**gravado.conteudo, "registro": registro}
        db.commit()
    assert _lista(cliente)[0]["figura"] is False
    r = cliente.get(caminho)
    assert r.status_code == 404 and r.json()["codigo"] == "estudo_sem_figura"
