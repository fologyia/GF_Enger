"""Edição de fórmulas próprias, seguindo os callbacks do inspetor original."""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

from app.calculo.formulas import conjuntos
from core import montador_blocos as mb
from core import montador_conjuntos as mc
from core import montador_formula as mf
from core import montador_grandezas as g
from core import montador_historico as mh
from core import montador_registro as rg


def editar(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> None:
    no_id = str(acao.get("no") or "")
    no = rg.por_id(estado["grafo"]["nos"], no_id)
    if no is None or no.get("tipo") != mb.FORMULA:
        raise ValueError("Selecione um bloco de fórmula própria para editar.")
    opcoes = dict(no.get("opcoes") or {}, sistema=sistema)
    if "texto" in acao:
        opcoes["texto"] = acao["texto"].strip()
    escolhas = acao.get("dimensoes") or {}
    saida = acao.get("saida")
    if escolhas or saida is not None:
        formula = mf.ler(str(opcoes.get("texto", "")))
        dimensoes = mf.dimensoes_das_letras(opcoes.get("dimensoes"))
        novas = {letra for letra in formula.letras if mf.e_letra_nova(letra, sistema)}
        permitidas = set(g.dimensoes_do_sistema(sistema))
        if not escolhas.keys() <= novas or not set(escolhas.values()) <= permitidas:
            raise ValueError("Essa grandeza não pode ser escolhida para essa letra.")
        if escolhas:
            dimensoes.update(escolhas)
            opcoes["dimensoes"] = json.dumps(dimensoes, sort_keys=True)
        if saida is not None:
            if not _saida_editavel(formula, sistema) or saida not in mf.dimensoes_possiveis(
                formula, sistema, dimensoes
            ):
                raise ValueError("Essa grandeza não pode ser escolhida para o resultado.")
            opcoes["saida"] = saida

    # O original guarda também o texto com erro. Nesse caso as portas somem e o leitor
    # informa o motivo no inspetor. A mesma regra retira fios de letras que deixaram de existir.
    no.update(opcoes=opcoes, portas=mb.portas_para_a_tela(mb.FORMULA, opcoes))
    grafo = mc.tirar_fios_soltos(estado["grafo"], no_id.split("/")[:-1])
    estado["grafo"] = conjuntos.limpar_portas(grafo)
    estado["modelo_atual"] = None


def _saida_editavel(formula: mf.Formula, sistema: str) -> bool:
    return bool(formula.tem_valor and (not formula.nome or mf.e_letra_nova(formula.nome, sistema)))


def _metadados(opcoes: Mapping[str, Any], sistema: str) -> dict[str, Any]:
    try:
        formula = mf.ler(str(opcoes.get("texto", "")))
    except mf.ErroDeFormula as erro:
        return {"erro": str(erro)}
    dimensoes = mf.dimensoes_das_letras(opcoes.get("dimensoes"))
    resultado: dict[str, Any] = {
        "letras": [
            {"nome": letra, "dimensao": mf.grandeza_da_letra(letra, sistema, dimensoes).dimensao}
            for letra in formula.letras
            if mf.e_letra_nova(letra, sistema)
        ],
        "problemas": mf.problemas_de_unidade(formula, sistema, dimensoes),
    }
    if _saida_editavel(formula, sistema):
        possiveis = mf.dimensoes_possiveis(formula, sistema, dimensoes)
        if len(possiveis) > 1:
            resultado["saida"] = {
                "dimensao": mf.dimensao_da_saida(formula, sistema, dimensoes, opcoes.get("saida")),
                "opcoes": possiveis,
            }
    return resultado


def inspetores(grafo: Mapping[str, Any], sistema: str) -> dict[str, Any]:
    return {
        id_: _metadados(no.get("opcoes") or {}, sistema)
        for id_, no in mh.blocos(grafo).items()
        if no.get("tipo") == mb.FORMULA
    }
