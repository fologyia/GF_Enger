# Derivado de tests/test_registros_por_peca.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 3 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Identificação da peça nos registros e agrupamento por peça no memorial."""

from io import BytesIO

from docx import Document
from pypdf import PdfReader

from core.project_report import (
    gerar_relatorio_industrial_pdf,
    gerar_relatorio_industrial_word,
    montar_modelo_relatorio,
)
from core.project_store import criar_item
from core.technical_records import (
    agrupar_registros_por_componente,
    criar_registro_tecnico,
    identificar_peca_registro,
    normalizar_registro_tecnico,
    rotulo_componente,
)


def _registro(titulo: str, **extras):
    return criar_registro_tecnico(
        modulo="Flambagem de colunas",
        titulo=titulo,
        status="Atende",
        resumo="Verificação de flambagem.",
        entradas={"L_mm": 3000},
        resultados={"fator_seguranca": 2.1},
        conclusao="Atende.",
        **extras,
    )


def test_identificar_peca_prefixa_titulo_e_vincula_componente():
    registro = _registro("Flambagem de coluna — W 200 x 26,6")
    identificado = identificar_peca_registro(registro, peca="Coluna P1", componentes_ids=["c1"])
    assert identificado["titulo"] == "Coluna P1 — Flambagem de coluna — W 200 x 26,6"
    assert identificado["peca"] == "Coluna P1"
    assert identificado["componentes_ids"] == ["c1"]

    # Aplicar duas vezes não duplica o prefixo nem o vínculo.
    repetido = identificar_peca_registro(identificado, peca="Coluna P1", componentes_ids=["c1"])
    assert repetido["titulo"] == identificado["titulo"]
    assert repetido["componentes_ids"] == ["c1"]

    # Sem nome de peça o título fica como está; só o vínculo é adicionado.
    so_vinculo = identificar_peca_registro(registro, componentes_ids=["c2"])
    assert so_vinculo["titulo"] == registro["titulo"]
    assert so_vinculo["componentes_ids"] == ["c2"]
    assert normalizar_registro_tecnico(so_vinculo)["peca"] == ""


def test_duas_colunas_iguais_geram_registros_distintos():
    base = _registro("Flambagem de coluna — W 200 x 26,6")
    p1 = normalizar_registro_tecnico(identificar_peca_registro(base, peca="Coluna P1"))
    p2 = normalizar_registro_tecnico(identificar_peca_registro(base, peca="Coluna P2"))
    assert p1["hash_calculo"] != p2["hash_calculo"]


def test_registros_legados_mantem_assinatura():
    legado = normalizar_registro_tecnico(_registro("Registro antigo"))
    assinatura = legado["hash_calculo"]
    # Um registro salvo antes do campo ``peca`` existir precisa continuar
    # validando a assinatura ao ser relido.
    sem_peca = {chave: valor for chave, valor in legado.items() if chave != "peca"}
    assert normalizar_registro_tecnico(sem_peca)["hash_calculo"] == assinatura


def test_agrupamento_segue_ordem_do_escopo_e_deixa_soltos_ao_final():
    coluna = criar_item(tag="P1", descricao="Coluna principal")
    viga = criar_item(tag="V1", descricao="Viga contínua")
    componentes = [coluna, viga]
    registros = [
        _registro("Viga", componentes_ids=[viga["id"]]),
        _registro("Solto"),
        _registro("Coluna", componentes_ids=[coluna["id"]]),
        _registro("Compartilhado", componentes_ids=[coluna["id"], viga["id"]]),
        _registro("Vínculo órfão", componentes_ids=["nao-existe"]),
    ]
    grupos = agrupar_registros_por_componente(registros, componentes)
    assert [grupo["rotulo"] for grupo in grupos] == [
        "P1 · Coluna principal",
        "V1 · Viga contínua",
        "Registros sem peça vinculada",
    ]
    assert [item["titulo"] for item in grupos[0]["registros"]] == ["Coluna", "Compartilhado"]
    assert [item["titulo"] for item in grupos[1]["registros"]] == ["Viga", "Compartilhado"]
    assert [item["titulo"] for item in grupos[2]["registros"]] == ["Solto", "Vínculo órfão"]
    assert rotulo_componente({"tag": "P1"}) == "P1"
    assert rotulo_componente({"descricao": "Só descrição"}) == "Só descrição"
    assert rotulo_componente({}) == "Componente sem identificação"








