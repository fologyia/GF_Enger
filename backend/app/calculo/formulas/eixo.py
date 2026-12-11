"""Tabelas e desenho de montador_eixo_ui, com os cálculos do núcleo original."""

from __future__ import annotations

import base64
import json
import math
from collections.abc import Mapping, Sequence
from dataclasses import asdict
from functools import lru_cache
from typing import Any

import sympy as sp

from app.calculo.formulas import conjuntos
from core import desenho_do_eixo as de
from core import montador as mt
from core import montador_blocos as mb
from core import montador_conjuntos as mc
from core import montador_eixo as me
from core import montador_grandezas as g
from core import montador_registro as rg
from core.montador_grandezas import Unidades


def _na_base(valor: float, fator: float) -> float:
    convertido = valor * fator
    if not math.isfinite(convertido):
        raise ValueError("A medida está fora da faixa que pode ser guardada.")
    return convertido


def editar(estado: dict[str, Any], u: Unidades, acao: Mapping[str, Any]) -> None:
    no_id = str(acao.get("no") or "")
    no = rg.por_id(estado["grafo"]["nos"], no_id)
    if no is None or no.get("tipo") != me.TIPO:
        raise ValueError("Selecione um bloco de eixo com trechos para editar.")
    if "trechos" not in acao and "elementos" not in acao:
        raise ValueError("Informe a tabela de trechos ou de elementos do eixo.")

    opcoes = dict(no.get("opcoes") or {})
    fator_c, fator_m = u.fator(g.COMPRIMENTO), u.fator(g.MEDIDA)
    if "trechos" in acao:
        trechos = [
            dict(
                t, nome=t["nome"] or f"Trecho {i}", comprimento=_na_base(t["comprimento"], fator_c)
            )
            for i, t in enumerate(acao["trechos"], 1)
        ]
        opcoes["trechos"] = json.dumps(trechos, ensure_ascii=False)
        opcoes.setdefault("elementos", json.dumps(me.ELEMENTOS_PADRAO, ensure_ascii=False))
    if "elementos" in acao:
        elementos = [
            dict(
                e,
                nome=e["nome"] or f"Elemento {i}",
                x=_na_base(e["x"], fator_c),
                raio=_na_base(e["raio"], fator_m),
            )
            for i, e in enumerate(acao["elementos"], 1)
        ]
        opcoes["elementos"] = json.dumps(elementos, ensure_ascii=False)
        opcoes.setdefault("trechos", json.dumps(me.TRECHOS_PADRAO, ensure_ascii=False))
    no.update(opcoes=opcoes, portas=mb.portas_para_a_tela(me.TIPO, opcoes))
    grafo = mc.tirar_fios_soltos(estado["grafo"], no_id.split("/")[:-1])
    estado["grafo"] = conjuntos.limpar_portas(grafo)
    estado["modelo_atual"] = None


def _secoes_na_tela(
    arranjo: me.Arranjo,
    conferidas: Sequence[me.Conferida],
    usos: Mapping[str, Mapping[str, float]],
    numeros: Mapping[sp.Symbol, sp.Float],
    d: float | None,
    u: Unidades,
) -> list[dict[str, Any]]:
    linhas = []
    for item in conferidas:
        s = item.secao
        momento = mt.numero_de(item.momento, numeros)
        torque = mt.numero_de(item.torque, numeros)
        uso = usos.get(s.rotulo, {})
        linhas.append(
            {
                "secao": s.rotulo,
                "trecho": arranjo.trechos[s.trecho].nome,
                "x": round(u.da_base(g.COMPRIMENTO, s.x), 4),
                "entalhe": s.descricao,
                "kt": round(item.kt[0], 2),
                "diametro": round(u.da_base(g.MEDIDA, s.relacao * d), 2) if d else None,
                "momento": round(u.da_base(g.MOMENTO, momento), 4) if momento is not None else None,
                "torque": round(u.da_base(g.MOMENTO, torque), 4) if torque is not None else None,
                "fadiga": round(uso["Fadiga"] * 100, 1) if "Fadiga" in uso else None,
                "escoamento": round(uso["Escoamento"] * 100, 1) if "Escoamento" in uso else None,
            }
        )
    return linhas


@lru_cache(maxsize=32)
def _figura(
    arranjo: me.Arranjo,
    secoes: tuple[me.Secao, ...],
    d: float | None,
    manda: str | None,
    comprimento: tuple[str, float],
    medida: tuple[str, float],
) -> dict[str, str] | None:
    if any(t.comprimento <= 0 or t.relacao <= 0 for t in arranjo.trechos):
        return None
    try:
        figura = de.desenhar_eixo(
            arranjo, secoes, d=d, manda=manda, comprimento=comprimento, medida=medida
        )
    except (ArithmeticError, ValueError):
        # Arranjos em edição podem ter um rasgo mais estreito que o desenho consegue traçar.
        return None
    if not figura.png:
        return None
    return {"png": base64.b64encode(figura.png).decode("ascii"), "legenda": figura.legenda}


def editores(
    grafo: mt.Grafo,
    base: mt.Montagem,
    resposta: mt.Resposta | None,
    u: Unidades,
    valores: Mapping[str, float | None],
) -> dict[str, Any]:
    resultado: dict[str, Any] = {}
    for no in grafo.nos:
        if no.tipo != me.TIPO:
            continue
        arranjo = me.ler_arranjo(dict(no.opcoes))
        chave_d = g.D.com_indice(dict(base.indices).get(no.id, 1)).chave
        d = valores.get(chave_d)
        manda = None
        usos: dict[str, dict[str, float]] = {}
        if resposta is not None:
            if resposta.alvo.chave == chave_d:
                d = resposta.adotado or resposta.valor
            if resposta.manda is not None and resposta.manda.condicao.no == no.id:
                manda = resposta.manda.condicao
            pontos = {i.condicao.nome: i.condicao for i in resposta.isoladas}
            for linha in resposta.conferencia_adotada or resposta.conferencia:
                condicao = pontos.get(linha.nome)
                if linha.no == no.id and condicao is not None and condicao.ponto:
                    tipo = "Escoamento" if condicao.criterio == "Escoamento" else "Fadiga"
                    usos.setdefault(condicao.ponto, {})[tipo] = linha.uso
        com_d = dict(valores, **({chave_d: d} if d is not None else {}))
        numeros = {g.simbolo_de(k): sp.Float(v) for k, v in com_d.items() if v is not None}
        conferidas = tuple(base.saidas.get(no.id, {}).get("secoes", ()))
        resultado[no.id] = {
            "trechos": [
                dict(asdict(t), comprimento=u.da_base(g.COMPRIMENTO, t.comprimento))
                for t in arranjo.trechos
            ],
            "elementos": [
                dict(asdict(e), x=u.da_base(g.COMPRIMENTO, e.x), raio=u.da_base(g.MEDIDA, e.raio))
                for e in arranjo.elementos
            ],
            "unidades": {k: u.rotulo(k) for k in (g.COMPRIMENTO, g.MEDIDA, g.MOMENTO)},
            "opcoes": {
                "entalhes": me.ENTALHES_DO_TRECHO,
                "funcoes": me.FUNCOES,
                "sentidos": me.SENTIDOS,
                "torques": me.TORQUES,
                "binarios": (me.MAIS, me.MENOS),
            },
            "novo_trecho": asdict(me.Trecho("", 0.0, 1.0, me.LISO, 0.02)),
            "novo_elemento": asdict(me.Elemento("", 0.0, me.CARGA)),
            "problemas": me.problemas(arranjo),
            "secoes": _secoes_na_tela(arranjo, conferidas, usos, numeros, d, u),
            "figura": _figura(
                arranjo,
                tuple(c.secao for c in conferidas),
                d,
                manda.ponto if manda else None,
                u.par(g.COMPRIMENTO),
                u.par(g.MEDIDA),
            ),
            "manda": manda.nome if manda else None,
            "chave_d": chave_d,
        }
    return resultado
