"""GB CAD: guardar a peça, a foto e o STEP, com as recusas que protegem o que já está gravado."""

from base64 import b64encode
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import settings

ROTA = "/api/v1/gbcad"
PNG = b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 32).decode()
STEP = b"ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n"


def _esboco() -> dict[str, Any]:
    pontos = {"O": [0, 0], "p1": [0, 0], "p2": [100, 0], "p3": [100, 60], "p4": [0, 60]}
    curvas = [{"id": f"l{i + 1}", "tipo": "linha", "pontos": [f"p{i + 1}", f"p{(i + 1) % 4 + 1}"]} for i in range(4)]
    return {"versao": 1, "pontos": pontos, "curvas": curvas, "restricoes": [], "cotas": [], "variaveis": []}


def _extrusao(id_: str = "E1", **mais: Any) -> dict[str, Any]:
    return {"tipo": "extrusao", "id": id_, "nome": "Base", "plano": {"tipo": "base", "base": "topo"}, "esboco": _esboco(), "distancia": 20, **mais}


def _projeto(cliente: TestClient, nome: str = "Suportes") -> str:
    return str(cliente.post("/api/v1/projects", json={"nome": nome}).json()["id"])


def _nova(cliente: TestClient, projeto: str, **peca: Any) -> dict[str, Any]:
    resposta = cliente.post(f"{ROTA}/projects/{projeto}/parts", json={"nome": "Suporte", "peca": peca})
    assert resposta.status_code == 201, resposta.text
    return dict(resposta.json())


def test_a_peca_gravada_volta_igual_e_aparece_na_lista(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    peca = _nova(cliente, projeto)
    id_ = peca["documento"]["id"]
    assert peca["versao"] == 1 and peca["peca"]["operacoes"] == [] and not peca["tem_foto"]
    assert cliente.get(f"{ROTA}/parts/{id_}/picture").status_code == 404

    corpo = {"versao": 1, "nome": "Suporte da viga", "peca": {"operacoes": [_extrusao()], "proxima": 2}, "foto": PNG,
             "resumo": {"lados_mm": [100, 60, 20], "volume_mm3": 120000, "faces": 6, "corpos": 1, "falhas": 0}}
    gravada = cliente.put(f"{ROTA}/parts/{id_}", json=corpo)
    assert gravada.status_code == 200, gravada.text
    assert gravada.json()["versao"] == 2
    aberta = cliente.get(f"{ROTA}/parts/{id_}").json()
    assert aberta["peca"]["operacoes"][0]["esboco"] == _esboco()
    assert aberta["peca"]["operacoes"][0]["distancia"] == 20
    [na_lista] = [p for p in cliente.get(f"{ROTA}/parts").json() if p["documento"]["id"] == id_]
    assert (na_lista["projeto"], na_lista["documento"]["nome"], na_lista["operacoes"], na_lista["tem_foto"]) == ("Suportes", "Suporte da viga", 1, True)
    assert na_lista["resumo"]["lados_mm"] == [100, 60, 20]
    foto = cliente.get(f"{ROTA}/parts/{id_}/picture")
    assert foto.headers["content-type"] == "image/png" and foto.content.startswith(b"\x89PNG")

    # Sem foto nova, fica a que estava; versão velha não passa por cima da nova.
    sem_foto = cliente.put(f"{ROTA}/parts/{id_}", json={**corpo, "versao": 2, "foto": ""})
    assert sem_foto.json()["tem_foto"]
    velha = cliente.put(f"{ROTA}/parts/{id_}", json={**corpo, "versao": 2})
    assert velha.status_code == 409


def test_a_peca_abre_em_continuar_e_so_a_rota_dela_a_altera(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    id_ = _nova(cliente, projeto)["documento"]["id"]
    assert cliente.put(f"/api/v1/documents/{id_}", json={"versao": 1, "conteudo": {}}).status_code == 422
    assert cliente.get(f"{ROTA}/parts/nao-existe").status_code == 404
    pacote = cliente.get(f"/api/v1/projects/{projeto}/export").json()
    copia = cliente.post("/api/v1/projects/import", json=pacote)
    assert copia.status_code == 201, copia.text
    assert len([p for p in cliente.get(f"{ROTA}/parts").json() if p["documento"]["nome"] == "Suporte"]) == 2


@pytest.mark.parametrize(("peca", "parte"), [
    ({"operacoes": [_extrusao(), _extrusao()], "proxima": 5}, "mesmo número"),
    ({"operacoes": [_extrusao("E7")], "proxima": 3}, "próxima operação"),
    ({"operacoes": [_extrusao(esboco={"pontos": {}, "curvas": [{"id": "l1", "tipo": "linha", "pontos": ["p1", "p9"]}]})], "proxima": 2}, "Base"),
    ({"operacoes": [_extrusao(tipo="varredura")], "proxima": 2}, "varredura"),
    ({"operacoes": [_extrusao(distancia=1e9)], "proxima": 2}, ""),
])
def test_recusa_peca_que_o_desenho_nao_abriria(cliente: TestClient, peca: dict[str, Any], parte: str) -> None:
    resposta = cliente.post(f"{ROTA}/projects/{_projeto(cliente)}/parts", json={"nome": "Ruim", "peca": peca})
    assert resposta.status_code == 422
    assert parte in resposta.text


def test_recusa_foto_que_nao_e_imagem(cliente: TestClient) -> None:
    id_ = _nova(cliente, _projeto(cliente))["documento"]["id"]
    for foto in ("não é base64", b64encode(b"<svg onload=alert(1)>").decode()):
        resposta = cliente.put(f"{ROTA}/parts/{id_}", json={"versao": 1, "nome": "x", "peca": {}, "foto": foto})
        assert (resposta.status_code, resposta.json()["codigo"]) == (422, "foto_invalida")


def test_step_fica_no_projeto_enquanto_uma_peca_o_usa(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    envio = cliente.post(f"{ROTA}/projects/{projeto}/files", files={"arquivo": ("C:\\pecas\\olhal.STEP", STEP)})
    assert envio.status_code == 201, envio.text
    arquivo = envio.json()
    assert arquivo["nome"] == "olhal.STEP" and arquivo["tamanho"] == len(STEP)
    assert cliente.post(f"{ROTA}/projects/{projeto}/files", files={"arquivo": ("de novo.step", STEP)}).json()["sha256"] == arquivo["sha256"]
    lido = cliente.get(f"{ROTA}/projects/{projeto}/files/{arquivo['sha256']}")
    assert lido.content == STEP
    ruim = cliente.post(f"{ROTA}/projects/{projeto}/files", files={"arquivo": ("foto.step", b"\x89PNG")})
    assert (ruim.status_code, ruim.json()["codigo"]) == (422, "step_invalido")

    step = {"tipo": "step", "id": "I1", "nome": "Olhal", "arquivo": arquivo["sha256"], "nome_do_arquivo": "olhal.STEP"}
    com, outra = _nova(cliente, projeto, operacoes=[step], proxima=2), _nova(cliente, projeto)
    onde = f"{ROTA}/projects/{projeto}/files/{arquivo['sha256']}"
    assert cliente.delete(f"{ROTA}/parts/{outra['documento']['id']}?versao=1").status_code == 204
    assert cliente.get(onde).status_code == 200
    assert cliente.delete(f"{ROTA}/parts/{com['documento']['id']}?versao=9").status_code == 409
    assert cliente.delete(f"{ROTA}/parts/{com['documento']['id']}?versao=1").status_code == 204
    assert cliente.get(onde).status_code == 404


def test_modulo_bloqueado_responde_403_em_todas_as_rotas(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "por_conta")
    settings.obter.cache_clear()
    rotas = {c: r for c, r in cliente.get("/api/openapi.json").json()["paths"].items() if c.startswith(ROTA)}
    assert len(rotas) == 14
    for caminho, metodos in rotas.items():
        url = caminho.replace("{projeto_id}", "p").replace("{doc_id}", "d").replace("{sha}", "a" * 64).replace("{simulacao_id}", "s")
        for metodo in metodos:
            resposta = cliente.request(metodo, url)
            assert (resposta.status_code, resposta.json()["codigo"]) == (403, "modulo_bloqueado"), (metodo, url)
