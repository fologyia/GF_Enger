from fastapi.testclient import TestClient


def test_erros_tem_codigo_e_mensagem_pt_br_independentes_do_idioma_do_navegador(cliente: TestClient) -> None:
    idioma = {"Accept-Language": "en-GB"}
    ausente = cliente.get("/api/v1/projects/inexistente", headers=idioma)
    assert ausente.status_code == 404
    assert ausente.json() == {
        "codigo": "projeto_nao_encontrado",
        "mensagem": "Projeto não encontrado.",
        "parametros": {},
        "detail": "Projeto não encontrado.",
    }

    invalido = cliente.post("/api/v1/projects", headers=idioma, json={"nome": ""})
    assert invalido.status_code == 422
    assert invalido.json()["codigo"] == "validacao_requisicao"
    assert invalido.json()["mensagem"] == "Os dados enviados são inválidos."
    assert invalido.json()["detail"][0]["loc"] == ["body", "nome"]

    diagnostico = cliente.post("/api/v1/sections/dxf/layers", files={"arquivo": ("desenho.dwg", b"arquivo")})
    assert diagnostico.status_code == 422
    assert diagnostico.json()["codigo"] == "mensagem_da_operacao"
    assert "DWG" in diagnostico.json()["mensagem"]

    esquema = cliente.get("/api/openapi.json").json()
    respostas = esquema["paths"]["/api/v1/projects"]["post"]["responses"]
    assert respostas["4XX"]["content"]["application/json"]["schema"]["$ref"].endswith("/ErroDaApi")


def test_conflito_de_versao_publica_os_parametros_do_codigo(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Confere conflito"}).json()
    doc = cliente.post(f"/api/v1/projects/{projeto['id']}/documents", json={
        "nome": "Montagem", "tipo": "formula", "conteudo": {},
    }).json()
    url = f"/api/v1/documents/{doc['id']}"
    dados = {"versao": doc["versao"], "conteudo": {}}
    assert cliente.put(url, json=dados).status_code == 200
    conflito = cliente.put(url, json=dados)
    assert conflito.status_code == 409
    assert conflito.json()["codigo"] == "versao_do_documento"
    assert conflito.json()["parametros"] == {"atual": doc["versao"] + 1, "lida": doc["versao"]}
