"""Sessões, propriedade, liberação por conta e proteção de origem."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from hashlib import sha256

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.erros import FalhaDaApi
from app.main import criar_app
from app.models import tabelas as t
from app.modules import contas
from app.repositories import banco

_BASE = "https://studio.example.invalid"
_ADMIN = "admin@example.invalid"
_SENHA_DE_TESTE = "Credencial sintética de teste"


@pytest.fixture
def online(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("GBENGER_MODO_DE_ACESSO", "online")
    settings.obter.cache_clear()
    with TestClient(criar_app(), base_url=_BASE) as c:
        with Session(banco.motor()) as db:
            contas.criar_conta(db, _ADMIN, _SENHA_DE_TESTE, "admin")
        yield c


def _entrar(c: TestClient, email: str = _ADMIN):
    resposta = c.post("/api/v1/auth/login", json={"email": email, "senha": _SENHA_DE_TESTE})
    assert resposta.status_code == 200, resposta.text
    return resposta


def test_conta_local_autenticada_apenas_em_loopback(cliente: TestClient) -> None:
    sessao = cliente.get("/api/v1/auth/session")
    assert sessao.status_code == 200
    assert sessao.json()["local"] and sessao.json()["conta"]["papel"] == "admin"
    assert "set-cookie" not in sessao.headers
    assert cliente.get("/api/v1/projects", headers={"Host": "externo.example.invalid"}).status_code == 403
    with TestClient(cliente.app, base_url="http://127.0.0.1", client=("192.0.2.10", 50000)) as externo:
        assert externo.get("/api/v1/auth/session").status_code == 403
    pedido = cliente.post("/api/v1/projects", headers={"Origin": _BASE}, json={"nome": "Recusado"})
    assert pedido.status_code == 403
    assert pedido.json()["codigo"] == "origem_externa"


def test_online_autentica_com_cookie_seguro_rejeita_origem_e_encerra_sessao(online: TestClient) -> None:
    assert online.get("/api/v1/system/health").status_code == 200
    assert online.get("/api/v1/projects").status_code == 401
    assert online.get("/api/v1/assemblies/examples").status_code == 401
    assert online.get("/api/v1/sections/sources").status_code == 401
    assert online.get("/api/v1/auth/session").status_code == 401

    dados = {"email": _ADMIN, "senha": _SENHA_DE_TESTE}
    cruzado = online.post("/api/v1/auth/login", headers={"Origin": "https://outro.example.invalid"}, json=dados)
    assert cruzado.status_code == 403 and cruzado.json()["codigo"] == "origem_externa"
    invalido = online.post("/api/v1/auth/login", json={"senha": _SENHA_DE_TESTE})
    assert invalido.status_code == 422 and _SENHA_DE_TESTE not in invalido.text
    errado = online.post("/api/v1/auth/login", json={**dados, "senha": "outra credencial"})
    assert errado.status_code == 401
    assert errado.json()["codigo"] == "credenciais_invalidas"

    resposta = _entrar(online, _ADMIN.upper())
    cookie = resposta.headers["set-cookie"].lower()
    assert all(flag in cookie for flag in ("httponly", "secure", "samesite=strict", "path=/"))
    assert resposta.headers["cache-control"] == "private, no-store"
    assert "senha" not in resposta.json()["conta"] and resposta.json()["local"] is False
    token = online.cookies[contas.COOKIE]
    registro = sha256(token.encode()).hexdigest()
    with Session(banco.motor()) as db:
        assert db.get(t.Sessao, registro) is not None
        assert db.get(t.Sessao, token) is None
        assert db.scalar(select(t.Usuario.senha_hash).where(t.Usuario.email == _ADMIN)).startswith("scrypt-v1$")

    assert online.post("/api/v1/projects", headers={"Origin": _BASE}, json={"nome": "Permitido"}).status_code == 201
    assert online.post("/api/v1/projects", headers={"Sec-Fetch-Site": "same-site"}, json={"nome": "Recusado"}).status_code == 403
    assert online.get("/api/v1/auth/session").status_code == 200
    assert online.post("/api/v1/auth/logout", headers={"Origin": _BASE}).status_code == 204
    with Session(banco.motor()) as db:
        assert db.get(t.Sessao, registro) is None
    with TestClient(online.app, base_url=_BASE, cookies={contas.COOKIE: token}) as outra:
        assert outra.get("/api/v1/projects").status_code == 401

    _entrar(online)
    with Session(banco.motor()) as db:
        sessao = db.get(t.Sessao, contas.hash_do_token(online.cookies[contas.COOKIE]))
        assert sessao
        sessao.expira_em = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert online.get("/api/v1/auth/session").status_code == 401


def test_conta_nova_aceita_senha_de_dez_caracteres(online: TestClient) -> None:
    _entrar(online)
    credenciais = {"email": "limite@example.invalid", "senha": "T3ste#ABc!"}
    curta = online.post("/api/v1/admin/accounts", json={**credenciais, "senha": credenciais["senha"][:-1]})
    assert curta.status_code == 422 and curta.json()["codigo"] == "tamanho_da_senha"
    criada = online.post("/api/v1/admin/accounts", json=credenciais)
    assert criada.status_code == 201, criada.text
    with TestClient(online.app, base_url=_BASE) as usuario:
        resposta = usuario.post("/api/v1/auth/login", json=credenciais)
        assert resposta.status_code == 200 and resposta.json()["conta"]["email"] == credenciais["email"]


def test_troca_senha_preserva_conta_e_encerra_sessoes(online: TestClient) -> None:
    antes = _entrar(online).json()["conta"]
    nova = "T3ste#ABc!"
    with Session(banco.motor()) as db:
        with pytest.raises(FalhaDaApi) as recusada:
            contas.trocar_senha(db, _ADMIN, "credencial incorreta", nova)
        assert recusada.value.status_code == 401
    assert online.get("/api/v1/auth/session").status_code == 200
    with Session(banco.motor()) as db:
        assert contas.trocar_senha(db, _ADMIN, _SENHA_DE_TESTE, nova).id == antes["id"]
    assert online.get("/api/v1/auth/session").status_code == 401
    assert online.post("/api/v1/auth/login", json={"email": _ADMIN, "senha": _SENHA_DE_TESTE}).status_code == 401
    resposta = online.post("/api/v1/auth/login", json={"email": _ADMIN, "senha": nova})
    assert resposta.status_code == 200 and resposta.json()["conta"] == antes


def test_contas_enxergam_seus_projetos_e_liberacoes_persistem(online: TestClient) -> None:
    admin = _entrar(online).json()["conta"]
    alice_email = "alice@example.invalid"
    bob_email = "bob@example.invalid"
    for email in (alice_email, bob_email):
        criada = online.post("/api/v1/admin/accounts", json={"email": email, "senha": _SENHA_DE_TESTE})
        assert criada.status_code == 201, criada.text
        assert criada.json()["papel"] == "usuario"
    assert online.get("/api/v1/admin/accounts").json()["politica"] == "todos"

    alice = TestClient(online.app, base_url=_BASE)
    bob = TestClient(online.app, base_url=_BASE)
    try:
        id_alice = _entrar(alice, alice_email).json()["conta"]["id"]
        id_bob = _entrar(bob, bob_email).json()["conta"]["id"]
        assert alice.get("/api/v1/admin/accounts").status_code == 403
        assert alice.get("/api/v1/system/log").status_code == 403
        plataforma = alice.get("/api/v1/platform/modules").json()[0]
        assert "administracao" not in {f["id"] for f in plataforma["ferramentas"]}
        assert alice.get("/api/v1/assemblies/examples").status_code == 200

        novo = alice.post("/api/v1/projects", json={"nome": "Projeto particular", "dono_id": id_bob})
        projeto = novo.json()
        assert novo.status_code == 201 and projeto["dono_id"] == id_alice
        url = f"/api/v1/projects/{projeto['id']}"
        doc = alice.post(f"{url}/documents", json={"tipo": "formula", "nome": "Montagem"}).json()
        documento = f"/api/v1/documents/{doc['id']}"
        pedido = {"versao": doc["versao"], "conteudo": {}}

        assert bob.get("/api/v1/projects").json() == []
        for caminho in (url, f"{url}/export", f"{url}/records", f"{url}/report/docx", f"{url}/variables/usage",
                        documento, f"{documento}/revisions"):
            assert bob.get(caminho).status_code == 404, caminho
        assert bob.patch(url, json={"nome": "Recusado"}).status_code == 404
        assert bob.delete(url).status_code == 404
        assert bob.put(documento, json=pedido).status_code == 404
        assert bob.delete(documento).status_code == 404
        assert bob.post(f"{documento}/records", json={"versao_documento": doc["versao"]}).status_code == 404

        pacote = online.get(f"{url}/export").json()
        assert pacote["formato"] == "gbenger-studio/projeto/v1"
        assert "dono_id" not in pacote["projeto"]
        assert online.get(documento).status_code == 200
        copia = online.post("/api/v1/projects/import", json=pacote)
        assert copia.status_code == 201
        assert copia.json()["projeto"]["dono_id"] == admin["id"]
        assert len(online.get("/api/v1/projects").json()) == 2
        assert len(alice.get("/api/v1/projects").json()) == 1

        assert alice.put("/api/v1/auth/language", json={"idioma": "en"}).json()["idioma"] == "en"
        assert bob.get("/api/v1/auth/session").json()["conta"]["idioma"] is None
        rota = f"/api/v1/admin/accounts/{id_alice}/modules"
        assert bob.put(rota, json={"modulos": ["estruturas"]}).status_code == 403
        assert online.put(rota, json={"modulos": ["nao-existe"]}).status_code == 422
        assert online.put(rota, json={"modulos": ["estruturas"]}).status_code == 200
        assert online.put("/api/v1/admin/module-policy", json={"politica": "por_conta"}).status_code == 200
        assert alice.get("/api/v1/assemblies/examples").status_code == 200
        assert bob.get("/api/v1/assemblies/examples").status_code == 403
        assert alice.get("/api/v1/components").status_code == 403
        assert alice.get(documento).status_code == 200
        assert online.get("/api/v1/admin/accounts").json()["politica"] == "por_conta"
    finally:
        alice.close()
        bob.close()
