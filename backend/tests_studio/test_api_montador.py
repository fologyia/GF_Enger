"""Contrato da API do Montador: catálogo, conta, arquivos e regra de ligação."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.calculo.formulas.pecas_do_studio import BLOCOS_DO_STUDIO, MODELOS_DO_STUDIO
from core.montador_modelos import PARTE_SOLIDOS

EXEMPLOS = Path(__file__).resolve().parents[2] / "fixtures" / "exemplos"
REFERENCIAS = Path(__file__).resolve().parents[2] / "fixtures" / "referencias" / "montador"


def _abrir(cliente: TestClient, modelo: str) -> dict:
    resposta = cliente.post(
        "/api/v1/formulas/solve", json={"acoes": [{"acao": "modelo", "nome": modelo}]}
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def test_motor_informa_a_procedencia(cliente: TestClient):
    motor = cliente.get("/api/v1/system/engine").json()
    manifesto = json.loads(
        (Path(__file__).resolve().parents[2] / "migration" / "manifesto_nucleo.json").read_text(encoding="utf-8")
    )
    assert motor["commit_nucleo"] == manifesto["origem"]["commit"]
    assert len(motor["sha_manifesto"]) == 64


def test_catalogo_tem_os_blocos_os_grupos_e_os_modelos_da_tela_original(cliente: TestClient):
    catalogo = cliente.get("/api/v1/components", params={"parte": "solidos"}).json()
    # Os 52 blocos da biblioteca de Sólidos, mais os 3 do Studio (parafuso ao corte, parafuso
    # tracionado e solda de filete), que ficam fora do núcleo copiado.
    assert len(catalogo["blocos"]) == 52 + len(BLOCOS_DO_STUDIO)
    assert catalogo["grupos"][0] == "Seção"
    assert {m["nome"] for m in catalogo["modelos"]} == {
        m.nome for m in (*PARTE_SOLIDOS.modelos, *MODELOS_DO_STUDIO)
    }
    von_mises = next(b for b in catalogo["blocos"] if b["chave"] == "von_mises")
    assert [p["tipo"] for p in von_mises["entradas"]] == ["secao", "material"]
    assert catalogo["maximo_de_casos"] == 12


def test_parte_desconhecida_e_recusada(cliente: TestClient):
    assert cliente.get("/api/v1/components", params={"parte": "x"}).status_code == 422


def test_conta_do_eixo_pela_api_igual_a_pagina_original(cliente: TestClient):
    ref = json.loads((REFERENCIAS / "eixo_estatica_e_fadiga.json").read_text(encoding="utf-8"))
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    resposta = saida["resultado"]["resposta"]
    assert resposta["texto"] == "d ≥ 41,48 mm"
    assert resposta["manda"]["nome"] == "Fadiga (Goodman) na fibra externa"
    assert saida["resultado"]["marcas"]["faces"] == ref["funcoes"]["faces"]
    assert saida["motor"]["commit_nucleo"] == ref["origem"]["commit"]
    assert saida["milissegundos"] >= 0


def test_estado_devolvido_reproduz_a_mesma_conta(cliente: TestClient):
    """O navegador guarda o estado e manda de volta: a conta tem de sair igual."""
    primeira = _abrir(cliente, "Eixo: estática e fadiga")
    segunda = cliente.post("/api/v1/formulas/solve", json={"estado": primeira["estado"]}).json()
    assert segunda["resultado"]["resposta"] == primeira["resultado"]["resposta"]
    assert segunda["resultado"]["assinatura"] == primeira["resultado"]["assinatura"]


def test_mensagens_do_historico_reproduzem_o_original(cliente: TestClient):
    ref = json.loads((REFERENCIAS.parent / "historico.json").read_text(encoding="utf-8"))
    antes = _abrir(cliente, ref["modelo"])
    mudanca = cliente.post("/api/v1/formulas/solve", json={
        "estado": antes["estado"], "acoes": [{"acao": "valor", **ref["mudanca"]}],
    })
    assert mudanca.status_code == 200, mudanca.text
    estados = [antes["estado"], mudanca.json()["estado"]]
    for i, operacao in enumerate(("desfazer", "refazer")):
        resposta = cliente.post("/api/v1/formulas/solve", json={
            "estado": estados[i],
            "restauracao": {"operacao": operacao, "estado_anterior": estados[1 - i]},
        })
        assert resposta.status_code == 200, resposta.text
        resultado = resposta.json()
        assert resultado["estado"]["valores"]["n"] == estados[i]["valores"]["n"]
        assert resultado["motor"]["commit_nucleo"] == ref["commit"]
        assert resultado["resultado"]["mensagem_do_historico"] == ref["mensagens"][operacao]


def test_mover_um_bloco_nao_muda_a_assinatura(cliente: TestClient):
    """Arrastar não é alteração de engenharia (``rg.assinatura`` ignora x e y)."""
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    grafo = saida["estado"]["grafo"]
    grafo["nos"][0]["x"] = grafo["nos"][0].get("x", 0) + 333
    movido = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": saida["estado"],
            "acoes": [{"acao": "grafo", "grafo": grafo, "so_posicao": True}],
        },
    ).json()
    assert movido["resultado"]["assinatura"] == saida["resultado"]["assinatura"]


def test_valor_digitado_na_unidade_da_tela_vai_para_a_base(cliente: TestClient):
    """O fator de segurança passa de 2 para 3: o diâmetro aumenta (cubo de 1,5 ≈ 1,145)."""
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    mudou = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": saida["estado"],
            "acoes": [{"acao": "valor", "chave": "n", "valor": 3, "unidade": ""}],
        },
    ).json()
    assert mudou["estado"]["valores"]["n"] == 3.0
    assert mudou["estado"]["origens"]["n"] == "Digitado"
    antes = saida["resultado"]["resposta"]["valor"]
    depois = mudou["resultado"]["resposta"]["valor"]
    assert depois == __import__("pytest").approx(antes * 1.5 ** (1 / 3), rel=1e-6)


def test_valor_com_unidade_que_mudou_e_ignorado_como_na_tela(cliente: TestClient):
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    mudou = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": saida["estado"],
            "acoes": [{"acao": "valor", "chave": "M_x", "valor": 1.0, "unidade": "N·mm"}],
        },
    ).json()
    assert mudou["estado"]["valores"]["M_x"] == saida["estado"]["valores"]["M_x"]


def test_adotado_mostra_o_uso_de_cada_condicao(cliente: TestClient):
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    adotado = cliente.post(
        "/api/v1/formulas/solve",
        json={"estado": saida["estado"], "acoes": [{"acao": "adotado", "valor": 45}]},
    ).json()
    resposta = adotado["resultado"]["resposta"]
    assert resposta["adotado"] == 45.0
    assert "Uso no adotado (%)" in resposta["quadro"]["linhas"][0]
    assert adotado["resultado"]["resposta_no_inspetor"]["sub"].startswith(
        "Quem manda: Fadiga (Goodman) na fibra externa. Com d = 45 mm: passa"
    )


def test_trocar_a_letra_pedida(cliente: TestClient):
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    trocada = cliente.post(
        "/api/v1/formulas/solve",
        json={"estado": saida["estado"], "acoes": [{"acao": "alvo", "chave": "n"}]},
    ).json()
    assert trocada["resultado"]["alvo"] == "n"
    assert trocada["resultado"]["resposta"]["alvo"]["chave"] == "n"


def test_abre_arquivo_salvo_pelo_programa_antigo(cliente: TestClient):
    arquivo = EXEMPLOS / "eixo_estatica_e_fadiga.montagem.json"
    resposta = cliente.post(
        "/api/v1/formulas/import",
        files={"arquivo": ("eixo.json", arquivo.read_bytes(), "application/json")},
    )
    assert resposta.status_code == 200, resposta.text
    saida = resposta.json()
    assert saida["resultado"]["resposta"]["texto"] == "d ≥ 41,48 mm"
    # Aberto do arquivo, a situação diz "salvo", como na tela original.
    assert "· salvo ·" in saida["resultado"]["marcas"]["situacao"]["detalhe"]
    assert saida["assinatura_salva"] == saida["resultado"]["assinatura"]


def test_arquivo_que_nao_e_montagem_e_recusado(cliente: TestClient):
    resposta = cliente.post(
        "/api/v1/formulas/import",
        files={"arquivo": ("x.json", b'{"formato": "outra coisa"}', "application/json")},
    )
    assert resposta.status_code == 422
    assert "não é uma montagem" in resposta.json()["detail"]


def test_exportar_e_abrir_de_novo_devolve_a_mesma_conta(cliente: TestClient):
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    arquivo = cliente.post("/api/v1/formulas/export", json={"estado": saida["estado"]})
    assert arquivo.status_code == 200
    assert json.loads(arquivo.content)["formato"] == "mecanica-toolkit/montagem/v1"
    reaberto = cliente.post(
        "/api/v1/formulas/import",
        files={"arquivo": ("m.json", arquivo.content, "application/json")},
    ).json()
    assert reaberto["resultado"]["resposta"] == saida["resultado"]["resposta"]


def test_regra_de_ligacao(cliente: TestClient):
    def liga(saida: dict, entrada: dict) -> bool:
        r = cliente.post(
            "/api/v1/formulas/connections/check", json={"saida": saida, "entrada": entrada}
        )
        return r.json()["liga"]

    momento = {"tipo": "valor", "dimensao": "momento"}
    assert liga(momento, {"tipo": "valor", "dimensao": "momento"})
    assert not liga(momento, {"tipo": "valor", "dimensao": "tensão"})
    assert not liga({"tipo": "secao", "dimensao": None}, {"tipo": "material", "dimensao": None})


def test_acao_desconhecida_e_recusada(cliente: TestClient):
    resposta = cliente.post("/api/v1/formulas/solve", json={"acoes": [{"acao": "x"}]})
    assert resposta.status_code == 422


def test_trocar_o_material_muda_s_y_e_a_resposta(cliente: TestClient):
    """Como a lista "Material" do inspetor original: o S_y do catálogo entra na conta."""
    catalogo = cliente.get("/api/v1/components").json()
    material = next(b for b in catalogo["blocos"] if b["chave"] == "material")
    (opcao,) = material["opcoes"]
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    no = next(n for n in saida["estado"]["grafo"]["nos"] if n["tipo"] == "material")
    atual = (no.get("opcoes") or {}).get(opcao["chave"], opcao["padrao"])
    outro = next(e for e in opcao["escolhas"] if e != atual)
    trocado = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": saida["estado"],
            "acoes": [{"acao": "opcao", "no": no["id"], "chave": opcao["chave"], "texto": outro}],
        },
    ).json()
    no_novo = next(n for n in trocado["estado"]["grafo"]["nos"] if n["id"] == no["id"])
    assert no_novo["opcoes"][opcao["chave"]] == outro
    assert trocado["estado"]["modelo_atual"] is None


def test_escolha_que_nao_existe_e_recusada(cliente: TestClient):
    saida = _abrir(cliente, "Eixo: estática e fadiga")
    no = next(n for n in saida["estado"]["grafo"]["nos"] if n["tipo"] == "material")
    resposta = cliente.post(
        "/api/v1/formulas/solve",
        json={
            "estado": saida["estado"],
            "acoes": [
                {"acao": "opcao", "no": no["id"], "chave": "material", "texto": "Unobtainium"}
            ],
        },
    )
    assert resposta.status_code == 422
