"""Sensibilidade de modelos industriais por OAT e Monte Carlo."""

from dataclasses import asdict
from math import isfinite
from typing import Any

import numpy as np

from app.schemas import analises as s
from app.schemas.maquinas import GraficoMaquina, TabelaMaquina
from core import sensitivity as sen


def catalogo() -> list[s.ModeloSensibilidade]:
    return [
        s.ModeloSensibilidade.model_validate({
            k: v for k, v in asdict(modelo).items() if k != "calcular"
        }) for modelo in sen.listar_modelos()
    ]


def sugestao(registro: dict[str, Any], id_: str, titulo: str) -> s.OrigemSensibilidade | None:
    origem = sen.sugerir_de_registro(registro)
    if origem is None:
        return None
    nominais = {
        k: float(v) for k, v in origem["entradas"].items()
        if isinstance(v, (int, float)) and not isinstance(v, bool) and isfinite(v)
    }
    return s.OrigemSensibilidade(id=id_, titulo=titulo, modelo_id=origem["modelo_id"], nominais=nominais)


def calcular(e: s.Sensibilidade) -> tuple[s.ResultadoAnalise, dict[str, Any]]:
    modelo = sen.obter_modelo(e.modelo_id)
    nominais = {campo.chave: e.nominais.get(campo.chave, campo.padrao) for campo in modelo.entradas}
    incertezas = {
        campo.chave: e.incertezas.get(campo.chave, s.IncertezaAnalise()).model_dump()
        for campo in modelo.entradas
    }
    criterio = e.criterio or s.CriterioAnalise(
        operador=">=" if modelo.melhor_quando == "maior" else "<=",
        limite=1.5 if modelo.melhor_quando == "maior" else 1,
    )
    oat = sen.analisar_oat(e.modelo_id, nominais, variacao_percentual=e.variacao)
    mc = sen.analisar_monte_carlo(e.modelo_id, nominais, incertezas, amostras=e.amostras,
                                 semente=e.semente, criterio=criterio.model_dump())
    histograma, bordas = np.histogram(mc.pop("amostra_saida"), bins=30)
    probs = [(float((a + b) / 2), float(v), "Monte Carlo")
             for a, b, v in zip(bordas[:-1], bordas[1:], histograma, strict=True)]
    curvas = [
        GraficoMaquina(titulo=campo.rotulo, rotulo_x=f"{campo.rotulo} ({campo.unidade})",
                      rotulo_y=f"{modelo.saida} ({modelo.unidade_saida})",
                      pontos=[(p["entrada"], p["saida"], campo.rotulo) for p in oat["curvas"][campo.chave]])
        for campo in modelo.entradas
    ]
    curvas.append(GraficoMaquina(titulo="Distribuição de Monte Carlo", rotulo_x=modelo.saida,
                               rotulo_y="Frequência", pontos=probs, area=True))
    r = s.ResultadoAnalise(
        titulo=modelo.titulo, resumo=f"Variável com maior efeito OAT: {oat['ranking'][0]['variavel']}.",
        status="Calculado", graficos=curvas, hipoteses=[mc["aviso"]], referencias=[modelo.equacao],
        tabelas=[
            TabelaMaquina(titulo="Ranking OAT", linhas=[
                {"Variável": x["variavel"], "Unidade": x["unidade"], "Nominal": x["nominal"],
                 "Saída −": x["saida_menos"], "Saída +": x["saida_mais"], "Impacto (%)": x["impacto_percentual"],
                 "Elasticidade": x["elasticidade"], "Direção crítica": x["direcao_critica"]}
                for x in oat["ranking"]
            ]),
            TabelaMaquina(titulo="Correlação de Spearman", linhas=[
                {"Variável": x["variavel"], "Correlação": x["correlacao"] if isfinite(x["correlacao"]) else None}
                for x in mc["correlacoes_spearman"]
            ]),
        ],
    )
    return r, {"nominais": nominais, "incertezas": incertezas, "equacao": modelo.equacao,
               "unidade": modelo.unidade_saida, "nominal": oat["saida_nominal"], **mc}
