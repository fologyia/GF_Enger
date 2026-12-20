"""A folha calculada para vários valores: a tabela de casos e os pontos do gráfico."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Any

from app.calculo.formulas import sessao
from app.calculo.formulas.artigos import blocos, folha, unidades
from app.calculo.formulas.artigos.arvore import latex_do_nome
from core import montador as mt
from core import montador_grandezas as g
from core.montador_grandezas import Unidades

#: ``(valores na base) → o que a folha procura``, para quando se procura uma entrada.
Resolver = Callable[[dict[str, float]], float | None]


def calcular(
    estado: Mapping[str, Any], base: mt.Montagem, u: Unidades, sistema: str,
    casos: Sequence[Mapping[str, tuple[float, str]]], resolver: Resolver,
) -> dict[str, Any]:
    """Cada caso troca alguns valores da folha; o que ele não diz fica como está."""
    grafo, por_nome = estado["grafo"], folha.chaves(estado["grafo"])
    procurada = next((n for n, c in por_nome.items() if c == estado.get("alvo")), None)
    if procurada is None:
        raise folha.ErroDaFolha("A folha ainda não tem o que calcular.")
    campos = folha.campos(estado)
    dimensao = campos[por_nome[procurada]]
    dona = folha.saidas(grafo).get(procurada)
    blocos_da_tabela = [dona] if dona else []
    por_id = {str(n["id"]): n for n in grafo["nos"]}
    if dona and por_id[dona]["tipo"] == blocos.COMPARAR:  # cada fórmula comparada é uma coluna
        blocos_da_tabela += folha.fontes_do_comparar(grafo, dona)
    nomes = [folha.nome_da_saida(por_id[i]) for i in blocos_da_tabela] or [procurada]
    valores = {k: v for k, v in estado["valores"].items() if v is not None}

    linhas = []
    for caso in casos:
        deste = dict(valores)
        for nome, (valor, unidade) in caso.items():
            chave = por_nome.get(nome)
            if chave is None or nome in nomes:
                raise folha.ErroDaFolha(f"{nome} não é uma entrada desta folha.")
            fator, deslocamento = unidades.conversao(unidade, campos[chave], sistema)
            deste[chave] = valor * fator + deslocamento
        if dona is None:
            achados = [resolver(deste)]
        else:
            numeros = sessao.numeros_de(deste, None)
            achados = [
                None if (e := base.saidas.get(i, {}).get("saida")) is None
                else mt.numero_de(e, numeros)
                for i in blocos_da_tabela
            ]
        linhas.append([None if v is None else float(u.da_base(dimensao, v)) for v in achados])
    return {
        "colunas": [
            {"nome": n, "latex": latex_do_nome(n), "unidade": u.rotulo(dimensao)} for n in nomes
        ],
        "linhas": linhas,
        "rotulo": g.ROTULOS_DAS_DIMENSOES.get(dimensao, dimensao),
    }
