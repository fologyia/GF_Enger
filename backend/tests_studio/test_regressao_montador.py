"""Regressão do Montador: o pipeline extraído contra a página original.

As referências em ``fixtures/referencias/montador/*.json`` foram geradas rodando o programa
original (``migration/gerar_referencias.py``): ``pagina`` é o que a página Streamlit mostrou de
verdade (caixa-preta, ``AppTest``) e ``funcoes`` é o que as funções da tela original devolveram
ou desenharam com o mesmo estado (caixa-branca).

Aqui cada modelo é aberto do zero no pipeline do Studio (``app.calculo.formulas.sessao``),
como a página abre: ``iniciar`` → ``aplicar`` (o modelo) → ``avaliar``. O resultado tem de ser
o mesmo, campo a campo.
"""

from __future__ import annotations

import html
import json
from pathlib import Path
from typing import Any

import pytest

from app.calculo.formulas import sessao
from core.montador_modelos import PARTE_FLUIDOS, PARTE_PROCESSOS, PARTE_SOLIDOS, PARTE_TERMICA

REFS = Path(__file__).resolve().parents[2] / "fixtures" / "referencias"
PASTA = REFS / "montador"
#: As partes do Montador e a pasta das referências de cada uma (sólidos em ``montador``).
PARTES = {
    PARTE_SOLIDOS.prefixo: (PARTE_SOLIDOS, PASTA),
    PARTE_FLUIDOS.prefixo: (PARTE_FLUIDOS, REFS / "montador_fluidos"),
    PARTE_TERMICA.prefixo: (PARTE_TERMICA, REFS / "montador_termico"),
    PARTE_PROCESSOS.prefixo: (PARTE_PROCESSOS, REFS / "montador_processos"),
}
REFERENCIAS = sorted(c for _, pasta in PARTES.values() for c in pasta.glob("*.json"))


def _ler(caminho: Path) -> dict[str, Any]:
    return json.loads(caminho.read_text(encoding="utf-8"))


def _em_json(valor: Any) -> Any:
    """O mesmo formato das referências: tuplas viram listas, chaves viram texto."""
    return json.loads(json.dumps(valor, ensure_ascii=False, default=str))


def _avaliar(nome_do_modelo: str, prefixo: str = PARTE_SOLIDOS.prefixo) -> tuple[dict[str, Any], dict[str, Any]]:
    parte = PARTES[prefixo][0]
    estado = sessao.iniciar(parte)
    sessao.aplicar(estado, parte.por_nome[nome_do_modelo])
    resultado = sessao.avaliar(parte, estado)
    return estado, resultado


def _sem_ligacao(linhas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: v for k, v in linha.items() if k != "_no"} for linha in linhas]


def _desenho_da_resposta(principal: dict[str, Any]) -> list[tuple[str, str]]:
    """Os blocos do Studio no vocabulário do Streamlit da tela original."""
    para = {"sucesso": "success", "latex": "latex", "legenda": "caption", "info": "info"}
    saida = []
    for bloco in principal["blocos"]:
        if bloco["tipo"] == "titulo":
            saida.append(("markdown", f"**{bloco['texto']}**"))
        else:
            saida.append((para[bloco["tipo"]], bloco["texto"]))
    return saida


def _desenho_do_passo_a_passo(etapas: list[dict[str, Any]]) -> list[tuple[str, str]]:
    saida = []
    for etapa in etapas:
        saida.append(("markdown", f"**{etapa['condicao']}**"))
        saida.extend(("latex", linha) for linha in etapa["latex"])
        if "formula" in etapa:
            saida.append(("latex", etapa["formula"]))
            saida.append(("popover", "Fórmula em texto"))
            saida.append(("code", etapa["formula_texto"]))
        else:
            saida.append(("caption", etapa["legenda"]))
    return saida


def _chamadas(
    desenho: list[dict[str, Any]], ignorar: tuple[str, ...] = ()
) -> list[tuple[str, str]]:
    return [(c["tipo"], c["args"][0]) for c in desenho if c["tipo"] not in ignorar]


@pytest.mark.parametrize("prefixo", PARTES)
def test_ha_referencias_de_todos_os_modelos(prefixo: str):
    parte, pasta = PARTES[prefixo]
    nomes = {_ler(c)["modelo"] for c in pasta.glob("*.json")}
    assert nomes == {m.nome for m in parte.modelos}


@pytest.mark.parametrize("caminho", REFERENCIAS, ids=lambda c: f"{c.parent.name}/{c.stem}")
def test_estado_da_montagem_igual_ao_da_pagina(caminho: Path):
    ref = _ler(caminho)
    estado, resultado = _avaliar(ref["modelo"], ref["parte"])
    pagina = ref["pagina"]["estado"]
    assert resultado["alvo"] == pagina["alvo"]
    assert _em_json(estado["valores"]) == pagina["valores"]
    assert _em_json(estado["origens"]) == pagina["origens"]
    assert _em_json(estado["padroes"]) == pagina["padroes"]
    assert _em_json(estado["campos"]) == pagina["campos"]
    assert _em_json(estado["letras_por_no"]) == pagina["letras_por_no"]


@pytest.mark.parametrize("caminho", REFERENCIAS, ids=lambda c: f"{c.parent.name}/{c.stem}")
def test_cartoes_e_situacao_iguais_aos_da_tela(caminho: Path):
    ref = _ler(caminho)
    _, resultado = _avaliar(ref["modelo"], ref["parte"])
    funcoes = ref["funcoes"]
    marcas = _em_json(resultado["marcas"])
    assert marcas["faces"] == funcoes["faces"]
    assert marcas["luzes"] == funcoes["luzes"]
    assert marcas["situacao"] == funcoes["situacao"]
    assert marcas["rastro"] == funcoes["rastro"]
    assert marcas["campos"] == funcoes["campos"]
    assert [o["chave"] for o in resultado["opcoes_de_alvo"]] == funcoes["opcoes_de_alvo"]
    assert resultado["hipoteses"] == funcoes["hipoteses"]
    assert resultado["assinatura"] == funcoes["assinatura"]
    assert _em_json(resultado["documento"]) == funcoes["documento"]


@pytest.mark.parametrize("caminho", REFERENCIAS, ids=lambda c: f"{c.parent.name}/{c.stem}")
def test_resposta_igual_a_da_pagina(caminho: Path):
    ref = _ler(caminho)
    _, resultado = _avaliar(ref["modelo"], ref["parte"])
    pagina, funcoes = ref["pagina"], ref["funcoes"]

    caixa = resultado["resposta_no_inspetor"]
    if caixa is None:
        assert pagina["html_resposta"] == []
    else:
        e = lambda texto: html.escape(str(texto), quote=False)  # noqa: E731 (como _e da tela)
        assert pagina["html_resposta"] == [
            f'<div class="mi-resposta {caixa["classe"]}"><span class="mi-rot">Resposta</span>'
            f'<div class="mi-valor">{e(caixa["valor"])}</div>'
            f'<div class="mi-sub">{e(caixa["sub"])}</div></div>'
        ]
    resposta = resultado["resposta"]
    if "resposta" not in funcoes:
        assert resposta is None
        return
    assert resposta is not None
    assert resposta["valor"] == funcoes["resposta"]["valor"]
    assert resposta["sentido"] == funcoes["resposta"]["sentido"]
    assert (resposta["manda"] or {}).get("nome") == funcoes["resposta"]["manda"]
    assert resposta["faltam"] == funcoes["resposta"]["faltam"]
    assert resposta["quem_manda"] == funcoes["quem_manda"]
    assert resposta["texto"] == (
        funcoes["texto_da_resposta"] if resposta["valor"] is not None else ""
    )
    conferencia = [
        {k: x[k] for k in ("nome", "esquerda", "direita", "uso")} for x in resposta["conferencia"]
    ]
    assert conferencia == funcoes["resposta"]["conferencia"]
    # O que a página mostrou de verdade: a mensagem verde e a tabela de condições.
    sucesso = [b["texto"] for b in resposta["principal"]["blocos"] if b["tipo"] == "sucesso"]
    assert sucesso == pagina["sucesso"][: len(sucesso)]
    assert _sem_ligacao(resposta["quadro"]["linhas"]) in pagina["tabelas"]


@pytest.mark.parametrize("caminho", REFERENCIAS, ids=lambda c: f"{c.parent.name}/{c.stem}")
def test_quadro_resposta_e_passo_a_passo_desenham_o_mesmo(caminho: Path):
    ref = _ler(caminho)
    _, resultado = _avaliar(ref["modelo"], ref["parte"])
    funcoes = ref["funcoes"]
    resposta = resultado["resposta"]
    if resposta is None:
        pytest.skip("modelo sem resposta")
    quadro = resposta["quadro"]
    esperado = [(c["tipo"], c["args"][0]) for c in funcoes["desenho_quadro"]]
    obtido = [("dataframe", _sem_ligacao(quadro["linhas"])), ("caption", quadro["legenda"])]
    if quadro["adotado"]:
        obtido.append(
            (
                "error" if quadro["adotado"]["tipo"] == "erro" else "caption",
                quadro["adotado"]["texto"],
            )
        )
    assert obtido == esperado
    assert _desenho_da_resposta(resposta["principal"]) == _chamadas(
        funcoes["desenho_resposta"], ignorar=("button",)
    )
    assert _desenho_do_passo_a_passo(resposta["passo_a_passo"]) == _chamadas(
        funcoes["desenho_passo_a_passo"]
    )


@pytest.mark.parametrize("caminho", REFERENCIAS, ids=lambda c: f"{c.parent.name}/{c.stem}")
def test_de_onde_veio_igual(caminho: Path):
    ref = _ler(caminho)
    _, resultado = _avaliar(ref["modelo"], ref["parte"])
    (chamada,) = ref["funcoes"]["desenho_de_onde_veio"]
    assert chamada["tipo"] == "dataframe"
    assert resultado["de_onde_veio"] == chamada["args"][0]


def test_eixo_estatica_e_fadiga_reproduz_o_exemplo_de_referencia():
    """O exemplo do prompt: d ≥ 41,48 mm, com Goodman governando (números do original)."""
    ref = _ler(PASTA / "eixo_estatica_e_fadiga.json")
    _, resultado = _avaliar("Eixo: estática e fadiga")
    resposta = resultado["resposta"]
    assert resposta["texto"] == "d ≥ 41,48 mm" == ref["funcoes"]["texto_da_resposta"]
    assert resposta["manda"]["nome"] == "Fadiga (Goodman) na fibra externa"
    linhas = {linha["Condição"]: linha for linha in resposta["quadro"]["linhas"]}
    assert linhas["von Mises na fibra externa"]["Pede"] == "d ≥ 32,84 mm"
    assert linhas["von Mises na linha neutra"]["Pede"] == "d ≥ 21,6 mm"
    assert linhas["Fadiga (Goodman) na fibra externa"]["Uso (%)"] == 100.0
    assert linhas["Escoamento no primeiro ciclo"]["Uso (%)"] == 49.6
