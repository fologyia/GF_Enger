"""Vigas de piso (EM-001): paridade com a página original e o ciclo da viga no projeto."""

import json
import math
import re
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from app.calculo.metalica import viga_de_piso as motor
from app.schemas.metalica import EntradaDaVigaDePiso
from core import base_tecnica as bt
from core.technical_records import avaliar_contrato_registro

PREFIXO = "/api/v1/steel/floor-beams"
ORACULO = json.loads(
    (Path(__file__).resolve().parents[3] / "fixtures/referencias/metalica/viga_de_piso.json").read_text(encoding="utf-8")
)
CASOS = sorted(ORACULO["casos"])


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _da_pagina(entrada: dict[str, Any]) -> dict[str, Any]:
    """A entrada do motor do jeito que a página a mostra: o espaçamento travado é um interruptor."""
    pagina = {chave: valor for chave, valor in entrada.items() if chave != "lb_m"}
    pagina["travada"] = entrada["lb_m"] is not None
    if entrada["lb_m"] is not None:
        pagina["lb_m"] = entrada["lb_m"]
    return pagina


def _infinito(valor: Any) -> Any:
    if isinstance(valor, float) and math.isinf(valor):
        return "∞" if valor > 0 else "−∞"
    return valor


def _igual(obtido: Any, esperado: Any, onde: str = "") -> None:
    """Igualdade recursiva; os números com tolerância de ponto flutuante."""
    esperado = _infinito(esperado)
    if isinstance(esperado, dict):
        assert isinstance(obtido, dict) and set(obtido) == set(esperado), onde
        for chave, valor in esperado.items():
            _igual(obtido[chave], valor, f"{onde}.{chave}")
    elif isinstance(esperado, list | tuple):
        assert isinstance(obtido, list | tuple) and len(obtido) == len(esperado), onde
        for indice, (a, b) in enumerate(zip(obtido, esperado, strict=True)):
            _igual(a, b, f"{onde}[{indice}]")
    elif isinstance(esperado, float) and not isinstance(esperado, bool):
        assert obtido == pytest.approx(esperado, rel=1e-9, abs=1e-12), onde
    else:
        assert obtido == esperado, onde


def _texto_do_word(conteudo: bytes) -> str:
    with ZipFile(BytesIO(conteudo)) as zip_:
        assert any(nome.startswith("word/media/") for nome in zip_.namelist())
        return re.sub(r"<[^>]+>", "", zip_.read("word/document.xml").decode("utf-8"))


def _projeto(cliente: TestClient) -> tuple[str, str]:
    id_ = _ok(cliente.post("/api/v1/projects", json={"nome": "Plataforma do britador"}))["id"]
    return f"/api/v1/projects/{id_}", f"{PREFIXO}/projects/{id_}"


@pytest.mark.parametrize("caso", CASOS)
def test_a_pagina_monta_a_mesma_entrada_do_motor(caso: str) -> None:
    original = ORACULO["casos"][caso]["entrada"]
    pagina = EntradaDaVigaDePiso.model_validate(_da_pagina(original))
    assert motor.entrada_em_dicionario(motor.entrada_do_motor(pagina)) == original


@pytest.mark.parametrize("caso", CASOS)
def test_resultado_verificacoes_e_perfil_mais_leve_iguais_ao_original(cliente: TestClient, caso: str) -> None:
    original = ORACULO["casos"][caso]
    r = _ok(cliente.post(f"{PREFIXO}/calculate", json=_da_pagina(original["entrada"])))
    assert r["status"] == original["status"]
    assert r["aproveitamento_maximo"] == pytest.approx(original["aproveitamento_maximo"])
    for chave, valor in original["resultado"].items():
        _igual(r[chave], valor, chave)
    _igual(r["verificacoes"], [
        {chave: valor for chave, valor in v.items() if chave != "equacoes"} for v in original["verificacoes"]
    ], "verificacoes")
    _igual(r["mais_leve"], original["mais_leve"], "mais_leve")
    # O desenho da página é a figura do registro, sem a legenda que o memorial põe embaixo.
    figura = dict(original["registro"]["resultados"]["figuras_2d"][0])
    figura.pop("legenda")
    assert {chave: valor for chave, valor in r["desenho"].items() if chave != "legenda"} == figura
    entrada = original["entrada"]
    assert r["vao_por_flecha"] == pytest.approx(entrada["vao_m"] * 1000 / original["resultado"]["flecha_mm"])


@pytest.mark.parametrize("caso", CASOS)
def test_csv_das_verificacoes_identico_ao_original(cliente: TestClient, caso: str) -> None:
    original = ORACULO["casos"][caso]
    resposta = cliente.post(f"{PREFIXO}/csv", json=_da_pagina(original["entrada"]))
    assert resposta.is_success, resposta.text
    assert resposta.headers["content-disposition"] == 'attachment; filename="viga_de_piso_verificacoes.csv"'
    assert resposta.content.startswith(b"\xef\xbb\xbf")
    assert resposta.content.decode("utf-8-sig") == original["csv"]


@pytest.mark.parametrize("caso", CASOS)
def test_registro_tecnico_igual_ao_do_original(caso: str) -> None:
    original = ORACULO["casos"][caso]
    registro = motor.registrar(_da_pagina(original["entrada"]))
    assert registro["capacidade_id"] == "metalica.viga_de_piso"
    assert avaliar_contrato_registro(registro)["valido"]
    # O hash muda só porque o registro do Studio diz qual capacidade (e versão) fez a conta.
    diferentes = {"hash_calculo", "metodo_versao"}
    _igual({k: v for k, v in registro.items() if k in original["registro"] and k not in diferentes},
           {k: v for k, v in original["registro"].items() if k not in diferentes}, "registro")


def test_listas_e_valores_iniciais_da_pagina(cliente: TestClient) -> None:
    pagina = ORACULO["pagina"]
    catalogo = _ok(cliente.get(f"{PREFIXO}/catalog"))
    assert [p["nome"] for p in catalogo["perfis"]] == pagina["perfis"]
    assert catalogo["acos"] == pagina["acos"]
    assert catalogo["tipos"] == pagina["tipos"]
    assert [n["valor"] for n in catalogo["normas"]] == pagina["normas"]
    assert {n["valor"]: n["rotulo"] for n in catalogo["normas"]} == pagina["rotulos_das_normas"]
    assert [u["uso"] for u in catalogo["usos"]] == pagina["usos_de_vibracao"]
    padrao = EntradaDaVigaDePiso.model_validate(catalogo["padrao"])
    assert padrao.aco == pagina["aco_padrao"] and padrao.norma == pagina["norma_padrao"]
    assert motor.entrada_em_dicionario(motor.entrada_do_motor(padrao)) == pagina["padrao"]


@pytest.mark.parametrize("caso", sorted(ORACULO["invalidas"]))
def test_entradas_invalidas_com_as_mensagens_do_original(cliente: TestClient, caso: str) -> None:
    invalida = ORACULO["invalidas"][caso]
    entrada = {**ORACULO["pagina"]["padrao"], **invalida["mudancas"]}
    resposta = cliente.post(f"{PREFIXO}/calculate", json=_da_pagina(entrada))
    assert resposta.status_code == 422, resposta.text
    corpo = resposta.json()
    assert corpo["codigo"] == "mensagem_da_operacao"
    assert corpo["mensagem"].split("\n") == invalida["erros"]


@pytest.mark.parametrize(("mudancas", "erro"), [
    ({"pe_kN_m2": 50.5}, "A carga do piso não pode passar de 50 kN/m²."),
    ({"sc_kN_m2": 120.0}, "A sobrecarga não pode passar de 100 kN/m²."),
    ({"linear_extra_kN_m": 101.0}, "A carga linear extra não pode passar de 100 kN/m."),
    ({"concentrada_kN": 1001.0}, "A carga concentrada não pode passar de 1000 kN."),
    ({"apoio_na_mesa": True, "comprimento_apoio_mm": 0.5}, "O comprimento de apoio precisa estar entre 1 e 2000 mm."),
    ({"concentrada_kN": 10.0, "base_equipamento_mm": 6000.0}, "A base do equipamento precisa estar entre 1 e 5000 mm."),
    ({"norma": "EC3"}, "Norma desconhecida: 'EC3'."),
])
def test_limites_dos_campos_da_pagina(cliente: TestClient, mudancas: dict[str, Any], erro: str) -> None:
    entrada = {**_da_pagina(ORACULO["pagina"]["padrao"]), **mudancas}
    resposta = cliente.post(f"{PREFIXO}/calculate", json=entrada)
    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["mensagem"] == erro


def test_campos_escondidos_pela_pagina_nao_entram_na_conta(cliente: TestClient) -> None:
    padrao = _da_pagina(ORACULO["pagina"]["padrao"])
    escondidos = {**padrao, "lb_m": 0.5, "comprimento_apoio_mm": 10.0, "base_equipamento_mm": 3000.0,
                  "mesa_travada_contra_giro": True}
    assert _ok(cliente.post(f"{PREFIXO}/calculate", json=escondidos)) == _ok(cliente.post(f"{PREFIXO}/calculate", json=padrao))


def test_base_tecnica_define_os_valores_iniciais(cliente: TestClient) -> None:
    projeto, vigas = _projeto(cliente)
    sem_base = _ok(cliente.get(vigas))
    assert sem_base["vigas"] == [] and sem_base["base"] is None
    assert sem_base["padrao"]["sc_kN_m2"] == 5.0 and not sem_base["padrao"]["anglo"]
    base = _ok(cliente.get(f"{projeto}/design-basis"))["padroes"]["anglo"]
    _ok(cliente.put(f"{projeto}/design-basis", json={"versao": 0, "base": base}))
    com_base = _ok(cliente.get(vigas))
    esperado = bt.de_dicionario(base)
    assert esperado is not None
    assert com_base["padrao"]["sc_kN_m2"] == pytest.approx(esperado.sobrecarga_kN_m2)
    assert com_base["padrao"]["anglo"] is esperado.anglo is True
    assert com_base["base"]["cliente"] == esperado.rotulo_cliente
    assert com_base["base"]["vento"] == bt.texto_do_vento(esperado)
    assert com_base["base"]["versao"] == 1


def test_viga_gravada_registrada_no_memorial_e_no_pacote(cliente: TestClient) -> None:
    projeto, vigas = _projeto(cliente)
    original = ORACULO["casos"]["equipamento_na_mesa"]
    entrada = _da_pagina(original["entrada"])
    criada = cliente.post(vigas, json={"nome": "V-101", "entrada": entrada})
    assert criada.status_code == 201, criada.text
    viga = criada.json()
    doc = viga["documento"]
    assert doc["tipo"] == "floor_beam" and doc["nome"] == "V-101" and doc["versao"] == 1
    assert viga["resumo"]["status"] == original["status"]
    assert viga["resumo"]["aproveitamento_maximo"] == pytest.approx(original["aproveitamento_maximo"])

    # Gravar de novo sobe a versão; a versão antiga é recusada; o editor genérico não mexe.
    gravada = _ok(cliente.put(f"{vigas}/{doc['id']}", json={"nome": "V-101", "entrada": entrada, "versao": 1}))
    assert gravada["documento"]["versao"] == 2
    assert cliente.put(f"{vigas}/{doc['id']}", json={"nome": "V-101", "entrada": entrada, "versao": 1}).status_code == 409
    generico = cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": 2, "conteudo": {}})
    assert generico.status_code == 422 and generico.json()["codigo"] == "editor_projeto"
    invalida = {**entrada, "vao_m": 0.1}
    assert cliente.put(f"{vigas}/{doc['id']}", json={"nome": "V-101", "entrada": invalida, "versao": 2}).status_code == 422

    registros = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 2}))
    assert [(r["capacidade"], r["componente"], r["status"]) for r in registros] == [
        ("metalica.viga_de_piso", "viga_de_piso", original["registro"]["status"]),
    ]
    assert registros[0]["titulo"] == original["registro"]["titulo"]
    lista = _ok(cliente.get(vigas))
    assert [v["registro_id"] for v in lista["vigas"]] == [registros[0]["id"]]

    trecho = cliente.get(f"{projeto}/records/{registros[0]['id']}/report/docx")
    assert trecho.is_success, trecho.text
    assert original["registro"]["titulo"] in _texto_do_word(trecho.content)
    geral = cliente.get(f"{projeto}/report/docx?somente_capitulos=false")
    assert geral.is_success, geral.text
    # O memorial geral do original troca o travessão do título por hífen.
    texto = _texto_do_word(geral.content)
    assert original["registro"]["titulo"].replace("—", "-") in texto and "Vigas de piso" in texto

    importado = _ok(cliente.post("/api/v1/projects/import", json=_ok(cliente.get(f"{projeto}/export"))))
    restaurado = _ok(cliente.get(f"{PREFIXO}/projects/{importado['projeto']['id']}"))
    assert [(v["documento"]["nome"], v["entrada"]) for v in restaurado["vigas"]] == [("V-101", gravada["entrada"])]

    assert cliente.delete(f"{vigas}/{doc['id']}?versao=1").status_code == 409
    assert _ok(cliente.delete(f"{vigas}/{doc['id']}?versao=2"))["vigas"] == []
    removido = _ok(cliente.get(f"{projeto}/records"))
    assert [r["motivo_codigo"] for r in removido if r["id"] == registros[0]["id"]] == ["documento_removido"]


def test_varias_vigas_no_mesmo_projeto(cliente: TestClient) -> None:
    _projeto_url, vigas = _projeto(cliente)
    padrao = _da_pagina(ORACULO["pagina"]["padrao"])
    for nome in ("V1", "V2"):
        assert cliente.post(vigas, json={"nome": nome, "entrada": padrao}).status_code == 201
    assert [v["documento"]["nome"] for v in _ok(cliente.get(vigas))["vigas"]] == ["V1", "V2"]
