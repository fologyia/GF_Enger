"""Gera as referências de regressão rodando o **programa original** (Streamlit).

Roda no ambiente do programa antigo (com streamlit instalado), apontando para um clone de
``fologyia/engenering``::

    <venv do original>/bin/python migration/gerar_referencias.py --origem ../fologyia/engenering

Para cada modelo da parte de sólidos do Montador de fórmulas, grava
``fixtures/referencias/montador/<modelo>.json`` com duas fontes:

* ``pagina`` — caixa-preta: a página ``app_pages/montador_formulas.py`` aberta de verdade com o
  ``AppTest`` do Streamlit, o modelo escolhido na caixa "mf_modelo", e o que ficou no
  ``session_state`` e na tela (a mensagem da resposta, as tabelas, o quadro do inspetor);
* ``funcoes`` — caixa-branca: as funções da própria tela original (``components/montador_ui.py``)
  chamadas com um ``st`` gravador no lugar do Streamlit, com o mesmo estado que a página deixou.
  O que elas desenhariam (tabelas, fórmulas, legendas) fica gravado na ordem em que sairia.

Grava também ``fixtures/exemplos/<modelo>.montagem.json``: o arquivo que o botão "Salvar" do
programa antigo gera (``rg.em_json(rg.documento(...))``), para o teste de abrir um arquivo antigo.

Nada aqui é escrito à mão: os números vêm do programa original.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import tempfile
import unicodedata
from collections.abc import Mapping
from pathlib import Path
from typing import Any

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "fixtures" / "referencias" / "montador"
EXEMPLOS = RAIZ / "fixtures" / "exemplos"


def _slug(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", sem_acento.lower()).strip("_")


def _json(valor: Any) -> Any:
    """Converte para JSON sem perder informação útil (NaN vira None)."""
    import pandas as pd
    import sympy as sp

    if isinstance(valor, pd.DataFrame):
        return [_json(linha) for linha in valor.to_dict(orient="records")]
    if isinstance(valor, Mapping):
        return {str(k): _json(v) for k, v in valor.items()}
    if isinstance(valor, list | tuple | set | frozenset):
        itens = [_json(v) for v in valor]
        return sorted(itens, key=str) if isinstance(valor, set | frozenset) else itens
    if isinstance(valor, float):
        return None if math.isnan(valor) else valor
    if isinstance(valor, int | str | bool) or valor is None:
        return valor
    if isinstance(valor, sp.Basic):
        return str(valor)
    if hasattr(valor, "item"):  # números do numpy/pandas
        return _json(valor.item())
    return str(valor)


class _Contexto:
    def __enter__(self) -> _Contexto:
        return self

    def __exit__(self, *_: object) -> None:
        return None


class Gravador:
    """Um ``st`` de mentira: guarda o estado num dicionário e grava cada chamada de desenho."""

    def __init__(self) -> None:
        self.session_state: dict[str, Any] = {}
        self.chamadas: list[dict[str, Any]] = []

    def __getattr__(self, nome: str) -> Any:
        def chamar(*args: Any, **kwargs: Any) -> _Contexto:
            self.chamadas.append(
                {
                    "tipo": nome,
                    "args": [_json(a) for a in args],
                    "kwargs": {k: _json(v) for k, v in kwargs.items() if k in ("icon",)},
                }
            )
            return _Contexto()

        return chamar

    def tirar(self) -> list[dict[str, Any]]:
        feitas, self.chamadas = self.chamadas, []
        return feitas


def _da_pagina(at: Any, prefixo: str) -> dict[str, Any]:
    estado = {
        chave[len(prefixo) + 1 :]: _json(at.session_state[chave])
        for chave in (
            f"{prefixo}_{nome}"
            for nome in (
                "grafo",
                "valores",
                "origens",
                "padroes",
                "alvo",
                "adotado",
                "unidades",
                "casos",
                "letras_por_no",
                "campos",
                "modelo_atual",
            )
        )
        if chave in at.session_state
    }
    return {
        "estado": estado,
        "sucesso": [s.value for s in at.success],
        "erros": [e.value for e in at.error],
        "alertas": [w.value for w in at.warning],
        "tabelas": [_json(d.value) for d in at.dataframe],
        "latex": [x.value for x in at.latex],
        "html_resposta": [
            e.proto.body for e in at.get("html") if 'class="mi-resposta' in e.proto.body
        ],
    }


def _das_funcoes(mu: Any, estado_da_pagina: Mapping[str, Any], p: Any = None) -> dict[str, Any]:
    """Roda as funções da tela original com o estado que a página deixou (``p``: a parte)."""
    from core import montador as mt
    from core import montador_blocos as mb
    from core import montador_casos as mcs
    from core import montador_historico as mh
    from core import montador_registro as rg
    from core.montador_grandezas import Unidades
    from core.montador_modelos import PARTE_SOLIDOS

    p = p or PARTE_SOLIDOS
    gravador = Gravador()
    mu.st = gravador
    estado = gravador.session_state
    for chave, valor in estado_da_pagina.items():
        estado[p.k(chave)] = json.loads(json.dumps(valor))
    if estado.get(p.k("unidades")) is not None:
        estado[p.k("unidades")] = tuple(estado[p.k("unidades")])
    estado.setdefault(p.k("revisao"), 0)

    u = Unidades(p.sistema, tuple(estado[p.k("unidades")]))
    dados = estado[p.k("grafo")]
    grafo = mt.grafo_de_dados(dados)
    base = mt.montar(grafo)
    alvo = mu._alvo(p, base)
    resposta = None
    falha = ""
    conta = base
    if alvo is not None and base.condicoes and p.dominio == mb.SOLIDOS:
        caso_base, casos = mcs.para_a_conta(estado.get(p.k("casos")))
        if casos:
            conta, _ = mt.com_casos(base, estado[p.k("valores")], alvo, caso_base, casos)
    if alvo is not None and base.condicoes:
        try:
            resposta = mt.isolar(conta, alvo, estado[p.k("valores")], estado.get(p.k("adotado")))
        except ValueError as erro:
            falha = str(erro)
    doc = rg.documento(
        p.dominio,
        dados,
        estado[p.k("valores")],
        estado[p.k("origens")],
        alvo,
        estado.get(p.k("adotado")),
        estado[p.k("unidades")],
        estado.get(p.k("casos")),
    )
    padroes_em_uso = [
        item.texto
        for item in base.grandezas
        if estado[p.k("origens")].get(item.chave) == mu._PADRAO_DO_PROGRAMA
        and estado[p.k("valores")].get(item.chave) is not None
        and item.chave != alvo
    ]
    copiados = [
        item.texto
        for item in base.grandezas
        if mh.copiada(estado[p.k("origens")].get(item.chave))
        and estado[p.k("valores")].get(item.chave) is not None
        and item.chave != alvo
    ]
    faces, luzes = mu._faces(
        grafo,
        dados,
        base,
        resposta,
        estado[p.k("valores")],
        alvo,
        u,
        mu._numeros_da_conta(p, resposta),
    )
    saida: dict[str, Any] = {
        "alvo": alvo,
        "falha": falha,
        "assinatura": rg.assinatura(doc),
        "documento": _json(doc),
        "faces": _json(faces),
        "luzes": _json(luzes),
        "situacao": _json(
            mu._situacao(grafo, base, resposta, falha, [], padroes_em_uso, False, copiados)
        ),
        "rastro": _json(mu._rastro(grafo, resposta)),
        "campos": _json(
            mu._campos_do_cartao(base, estado[p.k("valores")], estado[p.k("origens")], alvo, u)
        ),
        "opcoes_de_alvo": [i.chave for i in mu._opcoes_de_alvo(base)],
        "hipoteses": [
            "Pré-dimensionamento: não substitui a verificação por norma.",
            mu._HIPOTESE_DA_PARTE[p.dominio],
            *base.hipoteses,
        ],
    }
    mu._resposta_no_inspetor(resposta, falha, base, u)
    saida["desenho_resposta_no_inspetor"] = gravador.tirar()
    mu._de_onde_veio(p, base, u)
    saida["desenho_de_onde_veio"] = gravador.tirar()
    if resposta is not None:
        saida["quem_manda"] = mu._quem_manda(resposta)
        saida["texto_da_resposta"] = rg.texto_da_resposta(resposta, u)
        saida["resposta"] = {
            "valor": resposta.valor,
            "sentido": resposta.sentido,
            "manda": None if resposta.manda is None else resposta.manda.condicao.nome,
            "faltam": [i.texto for i in resposta.faltam],
            "conferencia": [
                {"nome": x.nome, "esquerda": x.esquerda, "direita": x.direita, "uso": x.uso}
                for x in resposta.conferencia
            ],
        }
        mu._quadro(resposta, u)
        saida["desenho_quadro"] = gravador.tirar()
        mu._resposta(p, grafo, resposta, u)
        saida["desenho_resposta"] = gravador.tirar()
        mu._passo_a_passo(resposta)
        saida["desenho_passo_a_passo"] = gravador.tirar()
    return saida


def _editor_de_formula(mu: Any, commit: str) -> None:
    from core import montador as mt
    from core.montador_modelos import PARTE_SOLIDOS as p

    casos = [
        {"texto": "64*M_x/(pi*d^3) <= S_y/n"},
        {"texto": "32*M_x/"},
        {"texto": "M = d + S_y"},
        {
            "texto": "z_teste = fator_teste*tamanho_teste",
            "dimensoes": {"tamanho_teste": "medida"},
            "saida": "comprimento",
        },
    ]
    original = mu.st
    try:
        for caso in casos:
            gravador = Gravador()
            mu.st = gravador
            estado = gravador.session_state
            mu._aplicar(p, p.por_nome["Fórmula própria"])
            estado[p.k("unidades")] = tuple(s.padrao for s in p.sistema.seletores)
            estado["teste"] = caso["texto"]
            mu._ao_digitar_formula(p, "n2", "teste")
            for letra, dimensao in caso.get("dimensoes", {}).items():
                estado["teste"] = dimensao
                mu._ao_escolher_letra(p, "n2", letra, "teste")
            if "saida" in caso:
                estado["teste"] = caso["saida"]
                mu._ao_escolher_saida(p, "n2", "teste")
            desenho = estado[p.k("grafo")]
            grafo = mt.grafo_de_dados(desenho)
            mu._inspetor_da_formula(p, next(n for n in grafo.nos if n.id == "n2"))
            caso["grafo"] = _json(desenho)
            caso["campos"] = _json({
                k: v for k, v in estado.items() if k.startswith(("mf_letra_n2_", "mf_saida_n2"))
            })
            caso["problemas"] = [
                c["args"][0] for c in gravador.tirar() if c["tipo"] == "caption"
            ]
            caso["erro"] = dict(mt.montar(grafo).erros).get("n2")
            chaves = ("grafo", "unidades", "valores", "origens", "alvo", "adotado")
            resultado = _das_funcoes(mu, {c: estado[p.k(c)] for c in chaves})
            caso["resposta"] = (
                resultado.get("texto_da_resposta")
                if (resultado.get("resposta") or {}).get("valor") is not None
                else None
            )
    finally:
        mu.st = original
    destino = DESTINO.parent / "editor_formula.json"
    destino.write_text(
        json.dumps({"commit": commit, "casos": casos}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Referências do editor: {destino}")


def _editor_de_eixo(mu: Any, commit: str) -> None:
    from components import montador_eixo_ui as eu
    from core import montador as mt
    from core import montador_eixo as me
    from core import montador_grandezas as g
    from core import montador_registro as rg
    from core.montador_modelos import PARTE_SOLIDOS as p

    casos = [
        ("arranjo-padrao", {}, {}),
        ("trecho-em-centimetros", {g.COMPRIMENTO: "cm"}, {
            "trechos": {
                "edited_rows": {1: {"Comprimento (cm)": 7, "Raio do canto no fim / d": 0.08}},
                "added_rows": [{"Trecho": "Ponta", "Comprimento (cm)": 2}],
            },
        }),
        ("porta-removida", {}, {"elementos": {
            "edited_rows": {1: {"Força horizontal": me.NENHUMA}},
        }}),
        ("sem-mancal", {}, {"elementos": {"deleted_rows": [0]}}),
    ]
    chaves = {
        "trechos": ("nome", "comprimento", "relacao", "entalhe", "raio"),
        "elementos": (
            "nome", "x", "funcao", "vertical", "horizontal", "torque",
            "axial", "raio", "binario", "massa", "engrenagem",
        ),
    }
    referencias = []
    original_mu, original_eu = mu.st, eu.st
    try:
        for nome, unidades, mudancas in casos:
            gravador = Gravador()
            gravador.column_config = original_eu.column_config
            mu.st = eu.st = gravador
            estado = gravador.session_state
            mu._aplicar(p, p.por_nome["Eixo com trechos"])
            escolhas = tuple(unidades.get(s.dimensao, s.padrao) for s in p.sistema.seletores)
            estado[p.k("unidades")] = escolhas
            u = g.Unidades(p.sistema, escolhas)
            base = mt.montar(mt.grafo_de_dados(estado[p.k("grafo")]))
            mu._acompanhar_os_blocos(p, base)
            mu._sincronizar_valores(p, base)
            for campo, edicao in mudancas.items():
                estado["teste"] = edicao
                eu._ao_editar(p, "n1", "teste", campo)
            desenho = estado[p.k("grafo")]
            grafo = mt.grafo_de_dados(desenho)
            base = mt.montar(grafo)
            mu._acompanhar_os_blocos(p, base)
            mu._sincronizar_valores(p, base)
            alvo = mu._alvo(p, base)
            resposta = mt.isolar(base, alvo, estado[p.k("valores")]) if alvo and base.condicoes else None
            eu.editores_dos_eixos(p, grafo, base, resposta, u)
            chamadas = gravador.tirar()
            tabelas = {
                campo: [dict(zip(chaves[campo], linha.values(), strict=True)) for linha in linhas]
                for campo, linhas in zip(
                    chaves,
                    (c["args"][0] for c in chamadas if c["tipo"] == "data_editor"),
                    strict=True,
                )
            }
            referencias.append({
                "nome": nome, "unidades": unidades,
                "pedido": {k: tabelas[k] for k in mudancas},
                "grafo": desenho, "tabelas": tabelas,
                "problemas": [c["args"][0] for c in chamadas if c["tipo"] == "warning"],
                "secoes": next((c["args"][0] for c in chamadas if c["tipo"] == "dataframe"), []),
                "figura": any("data:image/png;base64," in c["args"][0] for c in chamadas if c["tipo"] == "html"),
                "resposta": rg.texto_da_resposta(resposta, u) if resposta and resposta.valor is not None else None,
            })
    finally:
        mu.st, eu.st = original_mu, original_eu
    destino = DESTINO.parent / "editor_eixo.json"
    destino.write_text(
        json.dumps({"commit": commit, "casos": _json(referencias)}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Referências do editor de eixo: {destino}")


def _casos_de_carga(mu: Any, commit: str) -> None:
    from core import montador as mt
    from core import montador_casos as mcs
    from core import montador_grandezas as g
    from core import montador_registro as rg
    from core.montador_modelos import PARTE_SOLIDOS as p

    original = mu.st
    gravador = Gravador()
    gravador.column_config = original.column_config
    gravador.columns = lambda *args, **kwargs: (gravador, gravador)
    mu.st = gravador
    modelo = "Fórmula própria"
    try:
        estado = gravador.session_state
        mu._aplicar(p, p.por_nome[modelo])
        u = g.Unidades(p.sistema, tuple(s.padrao for s in p.sistema.seletores))
        base = mt.montar(mt.grafo_de_dados(estado[p.k("grafo")]))
        mu._acompanhar_os_blocos(p, base)
        mu._sincronizar_valores(p, base)
        alvo = mu._alvo(p, base)
        valores = estado[p.k("valores")]
        opcoes = {i.chave: i for i in base.grandezas if i.chave != alvo}
        padrao = [k for k, i in opcoes.items() if i.dimensao in mu._DIMENSOES_DE_CARGA]
        base_valores = {k: v for k, v in valores.items() if v is not None and k in opcoes}

        def ligar(ligado: bool) -> None:
            estado[p.k("casos_ligado")] = ligado
            mu._ao_ligar_casos(p, padrao, base_valores)

        referencias = []

        def fotografar(pedido: dict[str, Any]) -> None:
            casos = estado[p.k("casos")]
            nome, outros = mcs.para_a_conta(casos)
            conta, avisos = mt.com_casos(base, valores, alvo, nome, outros) if outros else (base, ())
            resposta = mt.isolar(conta, alvo, valores)
            mu._casos_de_carga(p, base, alvo, resposta, u, avisos)
            chamadas = gravador.tirar()
            referencias.append({
                "pedido": pedido,
                "casos": _json(casos),
                "tabela": next((c["args"][0] for c in chamadas if c["tipo"] == "data_editor"), []),
                "resumo": next((c["args"][0] for c in chamadas if c["tipo"] == "dataframe"), []),
                "resposta": rg.texto_da_resposta(resposta, u),
            })

        ligar(True)
        fotografar({"ligado": True})

        estado[p.k("casos_base")] = "Regime"
        mu._ao_mudar_nome_do_caso_base(p)
        letras = ["M_x", "n"]
        estado[p.k("casos_letras")] = letras
        mu._ao_escolher_letras_dos_casos(p)
        colunas = []
        for k in letras:
            i = opcoes[k]
            rotulo, fator = u.par(i.dimensao)
            colunas.append((f"{i.texto} ({rotulo})" if rotulo else i.texto, k, fator))
        mudancas = [
            {"nome": "Partida", "valores": {"M_x": 1.0}},
            {"nome": "Vazio", "valores": {}},
        ]
        estado["teste"] = {
            "deleted_rows": [0],
            "added_rows": [
                {"Caso": item["nome"], **{rotulo: item["valores"].get(k) for rotulo, k, _ in colunas}}
                for item in mudancas
            ],
        }
        mu._ao_editar_casos(p, "teste", colunas)
        fotografar({"base": "Regime", "letras": letras, "lista": mudancas})
        ligar(False)
        fotografar({"ligado": False})
        ligar(True)
        fotografar({"ligado": True})
    finally:
        mu.st = original
    destino = DESTINO.parent / "casos_de_carga.json"
    destino.write_text(
        json.dumps({"commit": commit, "modelo": modelo, "etapas": referencias}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Referências dos casos de carga: {destino}")


def _curvas_de_exploracao(mu: Any, commit: str) -> None:
    from core import montador as mt
    from core.montador_grandezas import Unidades
    from core.montador_modelos import PARTE_SOLIDOS as p

    capturados: list[Any] = []
    escolha = "M_x"
    modelo = "Fórmula própria"

    class GravadorDeGraficos(Gravador):
        def selectbox(self, *_: Any, **__: Any) -> str:
            return escolha

        def altair_chart(self, grafico: Any, **_: Any) -> None:
            linha = grafico.layer[0] if hasattr(grafico, "layer") else grafico
            capturados.append(_json(linha.data))

    original = mu.st
    mu.st = g = GravadorDeGraficos()
    try:
        mu._aplicar(p, p.por_nome[modelo])
        estado = g.session_state
        u = Unidades(p.sistema, tuple(s.padrao for s in p.sistema.seletores))
        montagem = mt.montar(mt.grafo_de_dados(estado[p.k("grafo")]))
        mu._acompanhar_os_blocos(p, montagem)
        mu._sincronizar_valores(p, montagem)
        valores = estado[p.k("valores")]
        resposta = mt.isolar(montagem, mu._alvo(p, montagem), valores)
        mu._grafico_de_uso(resposta, valores, u)
        mu._grafico_de_varredura(p, resposta.montagem or montagem, resposta, valores, u)
    finally:
        mu.st = original
    uso, varredura = capturados
    destino = DESTINO.parent / "curvas_de_exploracao.json"
    destino.write_text(
        json.dumps({"commit": commit, "modelo": modelo, "letra": escolha, "uso": uso,
                    "varredura": varredura}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Referências das curvas: {destino}")


def _referencias_de_busca(mu: Any, commit: str) -> None:
    from dataclasses import asdict

    from core import montador as mt
    from core import montador_busca as bs
    from core import montador_catalogo as cat
    from core.montador_grandezas import Unidades
    from core.montador_modelos import PARTE_SOLIDOS as p

    original = mu.st
    gravador = Gravador()
    mu.st = gravador
    estado = gravador.session_state
    u = Unidades(p.sistema, tuple(s.padrao for s in p.sistema.seletores))

    def montagem(nome: str) -> Any:
        mu._aplicar(p, p.por_nome[nome])
        conta = mt.montar(mt.grafo_de_dados(estado[p.k("grafo")]))
        mu._acompanhar_os_blocos(p, conta)
        mu._sincronizar_valores(p, conta)
        return conta

    try:
        faixas = []
        for nome, entradas, objetivo in [
            ("Fórmula própria", [("d", 20, 60, 5)], bs.NO_LIMITE),
            ("Viga: resistência e flecha", [("b", 25, 200, 10), ("h", 30, 300, 10)], bs.MENOR_AREA),
        ]:
            conta = montagem(nome)
            letras = [f[0] for f in entradas]
            alvo = next(o for o in bs.objetivos(conta, letras) if o.tipo == objetivo)
            fixos = {k: v for k, v in estado[p.k("valores")].items() if v is not None and k not in letras}
            busca = bs.procurar(conta, [bs.Faixa(*f) for f in entradas], alvo, fixos)
            mu._quadro_da_grade(busca, conta, u)
            faixas.append({
                "modelo": nome, "faixas": [asdict(bs.Faixa(*f)) for f in entradas], "objetivo": alvo.rotulo,
                "testadas": busca.testadas, "aprovadas": busca.aprovadas,
                "convergido": asdict(busca.convergido) if busca.convergido else None,
                "grade": gravador.tirar()[0]["args"][0],
            })

        nome = "Viga: resistência e flecha"
        conta = montagem(nome)
        fonte = cat.fontes(conta)[0]
        escolha = cat.testar(conta, fonte, estado[p.k("valores")], fonte.familias)
        catalogo = {
            "modelo": nome, "no": fonte.no, "familias": fonte.familias,
            "testadas": escolha.testadas, "aprovadas": escolha.aprovadas,
            "grade": _json(mu._quadro_do_catalogo(escolha)),
        }
        if escolha.melhor:
            peca = escolha.melhor.peca
            estado["teste"] = peca.nome
            mu._ao_usar_do_catalogo(p, "teste", {peca.nome: peca}, estado[p.k("alvo")])
            catalogo["adotada"] = {
                "nome": peca.nome, "medidas": dict(peca.valores),
                "adotado": estado[p.k("adotado")],
                "origens": {k: estado[p.k("origens")][k] for k, _ in peca.valores if k != estado[p.k("alvo")]},
            }
    finally:
        mu.st = original
    destino = DESTINO.parent / "buscas.json"
    destino.write_text(
        json.dumps({"commit": commit, "faixas": faixas, "catalogo": catalogo},
                   ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Referências de busca: {destino}")


def _referencias_de_comparacao(mu: Any, commit: str) -> None:
    from copy import deepcopy

    from core import montador as mt
    from core import montador_grandezas as g
    from core.montador_modelos import PARTE_SOLIDOS as p

    original = mu.st
    gravador = Gravador()
    mu.st = gravador
    estado = gravador.session_state

    def foto(nome: str) -> dict[str, Any]:
        mu._aplicar(p, p.por_nome[nome])
        base = mt.montar(mt.grafo_de_dados(estado[p.k("grafo")]))
        mu._acompanhar_os_blocos(p, base)
        mu._sincronizar_valores(p, base)
        mu._alvo(p, base)
        return mu._instantaneo(p)

    def linhas(a: dict[str, Any], b: dict[str, Any], unidades: list[str]) -> Any:
        u = g.Unidades(p.sistema, tuple(unidades))
        return mu._linhas_da_comparacao(
            (*mu._conta_da_foto(p, a), a), (*mu._conta_da_foto(p, b), b), u,
        )

    try:
        viga = foto("Viga: resistência e flecha")
        carregada = deepcopy(viga)
        carregada["valores"]["F"] = 20000.0
        carregada["adotado"] = 180.0
        formula = foto("Fórmula própria")
        casos = deepcopy(formula)
        casos["casos"] = {
            "ligado": True, "base": "Regime", "letras": ["M_x"],
            "lista": [{"nome": "Partida", "valores": {"M_x": 1e6}}],
        }
        cenarios = [
            ("carga-e-adotado", viga, carregada, ["cm", "m", "kN", "kN·m"]),
            ("dois-modelos", viga, formula, ["mm", "m", "kN", "kN·m"]),
            ("casos-novos", formula, casos, ["mm", "m", "kN", "kN·m"]),
        ]
        registros = [
            {"nome": nome, "a": a, "b": b, "unidades": unidades, "linhas": linhas(a, b, unidades)}
            for nome, a, b, unidades in cenarios
        ]
    finally:
        mu.st = original
    destino = DESTINO.parent / "comparacao_ab.json"
    destino.write_text(
        json.dumps({"commit": commit, "cenarios": registros}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Referências da comparação: {destino}")


def _referencias_de_conjuntos(mu: Any, commit: str) -> None:
    from core import montador_conjuntos as mc
    from core.montador_modelos import PARTE_SOLIDOS as p

    original = mu.st
    gravador = Gravador()
    mu.st = gravador
    estado = gravador.session_state
    modelo = "Eixo: estática e fadiga"
    ids = ["n5", "n7"]
    try:
        mu._aplicar(p, p.por_nome[modelo])
        original_grafo = estado[p.k("grafo")]
        mu._agrupar(p, {"ids": ids})
        assert not estado[p.k("erro_conjunto")]
        agrupado = estado[p.k("grafo")]
        conjunto = agrupado["nos"][-1]
        entradas, saidas = mc.candidatas(conjunto)
        aberto = mc.desagrupar(agrupado, conjunto["id"])
        assert sorted(n["id"] for n in aberto["nos"]) == sorted(n["id"] for n in original_grafo["nos"])
    finally:
        mu.st = original
    destino = DESTINO.parent / "conjuntos.json"
    destino.write_text(json.dumps({
        "commit": commit, "modelo": modelo, "ids": ids, "agrupado": agrupado,
        "edicao": {"entradas": entradas, "saidas": saidas}, "desagrupado": aberto,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências dos conjuntos: {destino}")


def _referencias_dos_relatorios(mu: Any, commit: str) -> None:
    from io import BytesIO

    from docx import Document
    from openpyxl import load_workbook

    from core import montador as mt
    from core.montador_grandezas import Unidades
    from core.montador_modelos import PARTE_SOLIDOS as p

    arquivos: dict[str, bytes] = {}

    class Downloads(Gravador):
        def download_button(self, _rotulo: str, *, data: Any, file_name: str, **_: Any) -> None:
            arquivos[file_name] = data()

    original = mu.st
    projeto = mu.projeto_ativo_persistente
    mu.st = Downloads()
    mu.projeto_ativo_persistente = lambda: None
    estado = mu.st.session_state
    modelo = "Eixo: estática e fadiga"
    try:
        mu._aplicar(p, p.por_nome[modelo])
        dados = estado[p.k("grafo")]
        grafo = mt.grafo_de_dados(dados)
        base = mt.montar(grafo)
        mu._acompanhar_os_blocos(p, base)
        mu._sincronizar_valores(p, base)
        alvo = mu._alvo(p, base)
        valores = estado[p.k("valores")]
        adotado = 40.0
        resposta = mt.isolar(base, alvo, valores, adotado)
        u = Unidades(p.sistema, tuple(s.padrao for s in p.sistema.seletores))
        faces, _ = mu._faces(grafo, dados, base, resposta, valores, alvo, u, mu._numeros_de(valores, resposta))
        hipoteses = [
            "Pré-dimensionamento: não substitui a verificação por norma.",
            mu._HIPOTESE_DA_PARTE[p.dominio], *base.hipoteses,
        ]
        mu._documentos(p, modelo, dados, resposta, u, faces, hipoteses)
    finally:
        mu.st = original
        mu.projeto_ativo_persistente = projeto

    doc = Document(BytesIO(arquivos["montagem.docx"]))
    planilha = load_workbook(BytesIO(arquivos["montagem.xlsx"]))
    destino = DESTINO.parent / "relatorios.json"
    destino.write_text(json.dumps({
        "commit": commit, "modelo": modelo, "adotado": adotado,
        "word": {
            "paragrafos": [p.text for p in doc.paragraphs],
            "tabelas": [[[c.text for c in linha.cells] for linha in t.rows] for t in doc.tables],
            "equacoes": len(doc.element.xpath(".//m:oMath")),
            "figuras": len(doc.inline_shapes),
        },
        "excel": {
            "abas": planilha.sheetnames, "linhas": list(planilha.active.values),
            "nomes": {k: v.attr_text for k, v in planilha.defined_names.items()},
        },
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências dos relatórios: {destino}")


def _referencias_do_historico(mu: Any, commit: str) -> None:
    from copy import deepcopy

    from core import montador as mt
    from core.montador_grandezas import Unidades
    from core.montador_modelos import PARTE_SOLIDOS as p

    original = mu.st
    mu.st = Gravador()
    estado = mu.st.session_state
    modelo = "Eixo: estática e fadiga"
    try:
        mu._aplicar(p, p.por_nome[modelo])
        base = mt.montar(mt.grafo_de_dados(estado[p.k("grafo")]))
        mu._acompanhar_os_blocos(p, base)
        mu._sincronizar_valores(p, base)
        mu._alvo(p, base)
        antes = mu._instantaneo(p)
        depois = deepcopy(antes)
        depois["valores"]["n"] = 3.0
        depois["origens"]["n"] = mu._DIGITADO
        u = Unidades(p.sistema, tuple(s.padrao for s in p.sistema.seletores))
        mensagens = {
            "desfazer": f"Desfeito: {mu._o_que_mudou(depois, antes, base, u)}.",
            "refazer": f"Refeito: {mu._o_que_mudou(antes, depois, base, u)}.",
        }
    finally:
        mu.st = original
    destino = DESTINO.parent / "historico.json"
    destino.write_text(json.dumps({
        "commit": commit, "modelo": modelo, "mudanca": {"chave": "n", "valor": 3.0, "unidade": ""},
        "mensagens": mensagens,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências do histórico: {destino}")


def _referencias_de_analise(commit: str) -> None:
    from dataclasses import asdict, replace
    from io import BytesIO
    from types import SimpleNamespace

    from PIL import Image, ImageDraw

    from components import analise_desenho_ui as tela
    from core import analise_desenho as ad

    imagem = Image.new("RGB", (320, 180), "white")
    ImageDraw.Draw(imagem).line((20, 90, 300, 90), fill="black", width=2)
    arquivo = BytesIO()
    imagem.save(arquivo, format="PNG")

    original = tela.st
    tela.st = Gravador()
    estado = tela.st.session_state
    evento = {"marcas": [{"id": "m1", "x": 120.0, "y": 90.0}],
              "selecionada": "m1", "escala": 0.5, "versao": 1_000_001}
    try:
        tela._iniciar()
        tela._trocar_fundo(ad.fundo_do_arquivo("linha.png", arquivo.getvalue()))
        estado[tela.CHAVE] = SimpleNamespace(edicao=evento)
        tela._ao_editar()
        marca = tela._marcas()[0]
        fundo = estado[tela.FUNDO]
        alternativos = [
            ("limite", marca),
            ("dentro-do-limite", replace(marca, conferir=True)),
            ("acima-do-limite", replace(marca, conferir=True, valores={**marca.valores, marca.alvo: 40_000.0})),
            ("chapa", ad.trocar_analise(marca, "Chapa com furo: espessura mínima")),
            ("nota", replace(ad.trocar_analise(marca, ad.NOTA), nome="Apoio", nota="Verificar a ligação")),
        ]
        cenarios = []
        levados: list[dict[str, Any]] = []
        abrir = tela.montador_ui.abrir_com_valores
        tela.montador_ui.abrir_com_valores = lambda _p, modelo, valores, alvo, adotado: levados.append(
            {"modelo": modelo, "valores": dict(valores), "alvo": alvo, "adotado": adotado})
        for nome, item in alternativos:
            resultado = tela._resultado_da(item)
            cenario = {
                "nome": nome, "marca": item.como_dicionario(), "resultado": asdict(resultado),
                "rotulo": tela._rotulo(1, item, resultado),
            }
            if item.analise != ad.NOTA:
                # ``_abrir_no_montador``: o que o botão "Abrir no Montador" leva para lá.
                tela._guardar([item])
                levados.clear()
                tela._abrir_no_montador(item.id)
                cenario["montador"] = levados[0]
            cenarios.append(cenario)
        tela.montador_ui.abrir_com_valores = abrir
    finally:
        tela.st = original

    destino = DESTINO.parent / "analise_sobre_desenho.json"
    destino.write_text(json.dumps({
        "commit": commit,
        "fundo": {k: fundo[k] for k in ("nome", "tipo", "largura", "altura")},
        "edicao": evento, "marca_nova": marca.como_dicionario(), "cenarios": cenarios,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências da análise sobre desenho: {destino}")


def _referencias_das_secoes(commit: str) -> None:
    from dataclasses import asdict

    import numpy as np

    from components import desenhar_secao_ui as tela
    from core import esboco as eb
    from core import esboco_regioes as er
    from core import secao_desenhada as sd

    original = tela.st
    tela.st = Gravador()
    estado = tela.st.session_state
    modelos = []
    try:
        tela._iniciar()
        for modelo in sd.MODELOS:
            estado[tela.MODELO] = modelo.nome
            tela._aplicar_modelo()
            assert not estado[tela.ERRO_MODELO], estado[tela.ERRO_MODELO]
            partes = tela._partes_ativas()
            registro: dict[str, Any] = {
                "id": modelo.id, "nome": modelo.nome, "medidas": tela._medidas(modelo),
                "problemas": estado[tela.PROBLEMAS], "partes": len(partes),
            }
            if partes:
                analise = tela._analisar(tela._impressao(partes))
                esboco = eb.esboco_de_dicionario(estado[tela.ESBOCO])
                regioes = er.Regioes(eb.Sistema(esboco))
                exatas = regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas
                registro.update(malha=asdict(analise.prop), marcas=tela._marcas(analise), exatas={
                    k: float(getattr(exatas, k)[0]) for k in ("area", "ix", "iy", "ixy")
                })
            modelos.append(registro)
    finally:
        tela.st = original
    destino = DESTINO.parent / "secoes_desenhadas.json"
    destino.write_text(json.dumps({"commit": commit, "modelos": modelos},
                       ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências das seções: {destino}")


def _referencias_da_tela_de_secoes(commit: str) -> None:
    """As funções da tela de Desenhar seção, para os 17 modelos com as medidas padrão e com elas
    10 % maiores: esboço, partes, problemas, tabela, cartões, alertas, propriedades e marcas."""
    from components import desenhar_secao_ui as tela
    from core import secao_desenhada as sd

    original = tela.st
    gravador = Gravador()
    gravador.columns = lambda n, **_: [_Contexto() for _ in range(n if isinstance(n, int) else len(n))]
    tela.st = gravador
    estado = gravador.session_state
    cartoes: list[dict[str, str]] = []
    cartao_original = tela._cartao
    tela._cartao = lambda _c, rotulo, valor, unidade, ajuda: cartoes.append(
        {"rotulo": rotulo, "valor": valor, "unidade": unidade, "ajuda": ajuda}
    )
    casos = []
    try:
        tela._iniciar()
        for modelo in sd.MODELOS:
            for fator in (1.0, 1.1):
                estado[tela.MODELO] = modelo.nome
                for m in modelo.medidas:
                    estado[f"secao_m_{modelo.id}_{m.chave}"] = round(m.padrao * fator, 6)
                tela._aplicar_modelo()
                caso: dict[str, Any] = {
                    "id": modelo.id, "fator": fator, "medidas": tela._medidas(modelo),
                    "erro": estado[tela.ERRO_MODELO], "esboco": _json(estado[tela.ESBOCO]),
                    "partes": _json(tela._partes_ativas()), "problemas": _json(estado[tela.PROBLEMAS]),
                }
                gravador.tirar()
                tela._tabela()
                caso["tabela"] = next(c["args"][0] for c in gravador.tirar() if c["tipo"] == "dataframe")
                partes = tela._partes_ativas()
                if partes and not caso["erro"]:
                    analise = tela._analisar(tela._impressao(partes))
                    cartoes.clear()
                    tela._quadro(analise, sd.reconhecer(analise.partes))
                    chamadas = gravador.tirar()
                    caso["selo"] = next(c["args"][0] for c in chamadas if c["tipo"] == "badge")
                    caso["cartoes"] = list(cartoes)
                    caso["alertas"] = [c["args"][0] for c in chamadas if c["tipo"] == "warning"]
                    tela._propriedades(analise)
                    chamadas = gravador.tirar()
                    caso["propriedades"] = next(c["args"][0] for c in chamadas if c["tipo"] == "dataframe")
                    caso["legenda"] = next(c["args"][0] for c in chamadas if c["tipo"] == "caption")
                    caso["marcas"] = _json(tela._marcas(analise))
                casos.append(caso)
    finally:
        tela.st = original
        tela._cartao = cartao_original
    destino = DESTINO.parent / "secoes_tela.json"
    destino.write_text(json.dumps({"commit": commit, "casos": casos},
                       ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências da tela de seções: {destino} ({len(casos)} casos)")


def _dxf_de_exemplo() -> bytes:
    """Uma chapa 200×100 com furo de 40 mm, em polilinha e círculo, mais uma cota e um texto
    em outra camada (que devem ficar de fora)."""
    import io

    import ezdxf

    doc = ezdxf.new(units=4)  # mm
    msp = doc.modelspace()
    msp.add_lwpolyline([(0, 0), (200, 0), (200, 100), (0, 100)], close=True, dxfattribs={"layer": "CHAPA"})
    msp.add_circle((60, 50), 20, dxfattribs={"layer": "CHAPA"})
    msp.add_line((0, -20), (200, -20), dxfattribs={"layer": "COTAS"})
    msp.add_text("CHAPA 1", dxfattribs={"layer": "TEXTOS"}).set_placement((10, 110))
    fluxo = io.StringIO()
    doc.write(fluxo)
    return fluxo.getvalue().encode("utf-8")


def _referencias_das_entradas_de_secao(commit: str) -> None:
    """``_por_perfil``, ``_abrir_dxf`` e ``_salvar``/``_abrir_salva`` da tela de seção."""
    import types

    from components import desenhar_secao_ui as tela
    from core import section_catalog as catalogo

    temporaria = Path(tempfile.mkdtemp(prefix="gbenger-catalogo-"))
    catalogo.ARQUIVO_USUARIO = temporaria / "perfis_usuario.json"
    original = tela.st
    gravador = Gravador()
    tela.st = gravador
    estado = gravador.session_state
    saida: dict[str, Any] = {"commit": commit}
    try:
        tela._iniciar()
        perfis = sorted(catalogo.listar_perfis())
        escolhidos = [perfis[0], next(p for p in perfis if p.startswith("W")), next(p for p in perfis if p.startswith("U"))]
        cenarios = []
        for i, nome in enumerate(escolhidos):
            lado = tela.sd.LADOS[i % len(tela.sd.LADOS)]
            antes = _json(estado[tela.ESBOCO])
            estado["secao_add_perfil"] = nome
            estado["secao_add_lado"] = lado
            estado.pop(tela.AVISO, None)
            tela._por_perfil()
            cenarios.append({"nome": nome, "lado": lado, "antes": antes,
                             "esboco": _json(estado[tela.ESBOCO]), "aviso": estado.get(tela.AVISO, "")})
        saida["perfis"] = cenarios
        conteudo = _dxf_de_exemplo()
        (EXEMPLOS).mkdir(parents=True, exist_ok=True)
        (EXEMPLOS / "secao_chapa_furada.dxf").write_bytes(conteudo)
        arquivo = types.SimpleNamespace(getvalue=lambda: conteudo, name="secao_chapa_furada.dxf")
        estado[tela.DXF_ARQUIVO] = arquivo
        tela._ao_escolher_dxf()
        camadas = list(estado[tela.DXF_CAMADAS])
        dxf = []
        for usar, origem in ((camadas, True), (["CHAPA"], False)):
            estado[tela.DXF_USAR] = usar
            estado[tela.DXF_ORIGEM] = origem
            estado.pop(tela.AVISO, None)
            tela._abrir_dxf()
            dxf.append({"usar": usar, "origem": origem, "erro": estado[tela.DXF_ERRO],
                        "esboco": _json(estado[tela.ESBOCO]), "aviso": estado.get(tela.AVISO, "")})
        saida["dxf"] = {"arquivo": "fixtures/exemplos/secao_chapa_furada.dxf", "camadas": camadas, "leituras": dxf}
        esboco = estado[tela.ESBOCO]
        analise = tela._analisar(tela._impressao(tela._partes_ativas()))
        erro = tela._salvar("Chapa furada de teste", analise)
        item = catalogo.obter("Chapa furada de teste")
        estado["secao_abrir"] = "Chapa furada de teste"
        tela._abrir_salva()
        saida["salvar"] = {
            "erro": erro, "esboco_salvo": _json(esboco), "perfil": _json(item.perfil.__dict__ if hasattr(item.perfil, "__dict__") else item.perfil),
            "reaberto": _json(estado[tela.ESBOCO]),
            "repetido": tela._salvar(perfis[0], analise),
        }
    finally:
        tela.st = original
    destino = DESTINO.parent / "secoes_entradas.json"
    destino.write_text(json.dumps(saida, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências das entradas de seção: {destino}")


def _miniatura(png: bytes) -> list[list[int]]:
    """A figura reduzida a 32×32 em tons de cinza: as últimas casas dos números mudam alguns pixels."""
    from io import BytesIO

    from PIL import Image

    imagem = Image.open(BytesIO(png)).convert("L").resize((32, 32), Image.Resampling.BOX)
    pixels = list(imagem.getdata())
    return [pixels[i : i + 32] for i in range(0, 32 * 32, 32)]


def _referencias_das_tensoes_de_secao(commit: str) -> None:
    """``_tensoes`` (com ``_juncoes`` e ``_nos_pontos_de_analise``) da tela de seção."""
    import base64
    import hashlib
    from dataclasses import asdict

    from components import desenhar_secao_ui as tela
    from core import esboco as eb
    from core import secao_desenhada as sd

    original = tela.st
    gravador = Gravador()
    gravador.columns = lambda n, **_: [_Contexto() for _ in range(n if isinstance(n, int) else len(n))]
    escolha = {"mapa": "σ normal"}
    gravador.segmented_control = lambda *_a, **_k: escolha["mapa"]
    gravador.button = lambda *_a, **_k: False
    import types as _tipos
    gravador.column_config = _tipos.SimpleNamespace(NumberColumn=lambda **_k: None)
    tela.st = gravador
    registros: dict[str, Any] = {}
    salvos = {n: getattr(tela, n) for n in ("_cartao", "mostrar_figura", "tabela_de_verificacoes", "_esforcos_da_secao")}
    tela._cartao = lambda _c, r, v, u, a: registros["cartoes"].append({"rotulo": r, "valor": v, "unidade": u, "ajuda": a})
    tela.mostrar_figura = lambda figura, *_a, **_k: registros["figuras"].append(
        {"sha256": hashlib.sha256(figura.png).hexdigest(), "miniatura": _miniatura(figura.png),
         "legenda": figura.legenda})
    tela.tabela_de_verificacoes = lambda resultado, *_a, **_k: registros.__setitem__(
        "verificacoes", [asdict(v) for v in resultado.verificacoes])
    cenarios = [
        ("i", {"n": 0.0, "mx": 10.0, "my": 0.0, "t": 0.0, "vx": 0.0, "vy": 0.0}),
        ("i", {"n": -200.0, "mx": 30.0, "my": 5.0, "t": 0.5, "vx": 20.0, "vy": 80.0}),
        ("i", {"n": 0.0, "mx": 0.0, "my": 0.0, "t": 0.0, "vx": 0.0, "vy": 60.0, "pelo": tela._PELO_CG}),
        ("u", {"n": 50.0, "mx": 8.0, "my": 2.0, "t": 0.2, "vx": 10.0, "vy": 40.0, "pelo": tela._PELO_CG}),
        ("tubo_circ", {"n": 0.0, "mx": 5.0, "my": 0.0, "t": 3.0, "vx": 0.0, "vy": 30.0}),
    ]
    casos = []
    try:
        tela._iniciar()
        for modelo_id, esforcos in cenarios:
            if modelo_id not in sd.MODELOS_POR_ID:
                continue
            modelo = sd.MODELOS_POR_ID[modelo_id]
            estado = gravador.session_state
            estado[tela.MODELO] = modelo.nome
            tela._aplicar_modelo()
            esboco = dict(estado[tela.ESBOCO])
            # Um ponto de análise num canto do contorno, como o usuário marcaria no esboço.
            canto = next(k for k in esboco["pontos"] if k != "O")
            esboco["analises"] = [{"nome": "K1", "ponto": canto}]
            estado[tela.ESBOCO] = esboco
            e = {"pelo": tela._PELO_CC, "fy": 250.0, "fs": 1.5, **esforcos}
            tela._esforcos_da_secao = lambda e=e: e
            analise = tela._analisar(tela._impressao(tela._partes_ativas()))
            por_mapa = {}
            for rotulo in tela._MAPAS:
                escolha["mapa"] = rotulo
                registros.update(cartoes=[], figuras=[], verificacoes=[])
                gravador.tirar()
                tela._tensoes(analise, tela._impressao(tela._partes_ativas()))
                chamadas = gravador.tirar()
                por_mapa[rotulo] = registros["figuras"][0]
            tabelas = [c["args"][0] for c in chamadas if c["tipo"] == "dataframe"]
            casos.append({
                "modelo": modelo_id, "esboco": _json(esboco), "esforcos": e,
                "cartoes": registros["cartoes"], "figuras": por_mapa,
                "verificacoes": _json(registros["verificacoes"]),
                "avisos": [c["args"][0] for c in chamadas if c["tipo"] == "warning"],
                "tabelas": _json(tabelas),
            })
    finally:
        tela.st = original
        for nome, valor in salvos.items():
            setattr(tela, nome, valor)
    destino = DESTINO.parent / "secoes_tensoes.json"
    destino.write_text(json.dumps({"commit": commit, "casos": casos}, ensure_ascii=False, indent=1) + "\n",
                       encoding="utf-8")
    print(f"Referências das tensões da seção: {destino} ({len(casos)} casos)")


def _referencias_do_teste_de_secao(commit: str) -> None:
    """``_teste_do_desenho`` (até onde vai, varredura, regras, configurações) e ``_varredura``."""
    from components import desenhar_secao_ui as tela
    from core import esboco_secao as es
    from tests.test_esboco import chapa_com_furos

    original = tela.st
    gravador = Gravador()

    class _Coluna(_Contexto):
        def __getattr__(self, nome: str) -> Any:
            return getattr(gravador, nome)

    gravador.columns = lambda n, **_: [_Coluna() for _ in range(n if isinstance(n, int) else len(n))]
    gravador.tabs = lambda rotulos, **_: [_Contexto() for _ in rotulos]
    gravador.selectbox = lambda _rotulo, opcoes, **_: list(opcoes)[0]
    gravador.data_editor = lambda base, **_: base
    gravador.button = lambda *_a, **_k: False
    numeros: list[dict[str, Any]] = []
    gravador.number_input = lambda rotulo, **k: numeros.append({"rotulo": rotulo, "valor": k.get("value")})
    import types as _tipos
    gravador.column_config = _tipos.SimpleNamespace(TextColumn=lambda *a, **k: None, NumberColumn=lambda *a, **k: None)
    tela.st = gravador
    estado = gravador.session_state
    casos = []
    try:
        tela._iniciar()
        chapa = chapa_com_furos(letra_h=True)
        cenarios = [
            ("chapa", chapa, None, None),
            ("chapa_regras", {**chapa, "regras": ["parede >= 1,5*d", "d <= 0,6*h"]}, None,
             [{"Nome": "A", "d": 8.0, "h": 20.0}, {"Nome": "B", "d": 18.0, "h": 20.0}, {"Nome": "C", "d": None, "h": 25.0}]),
        ]
        estado[tela.MODELO] = tela.sd.MODELOS[0].nome
        tela._aplicar_modelo()
        cenarios.append(("perfil_sem_letras", dict(estado[tela.ESBOCO]), None, None))
        for nome, esboco, _x, configuracoes in cenarios:
            tela._trocar_esboco(esboco)
            estado.pop(tela.REGRAS, None)
            estado[tela.CONFIGURACOES] = configuracoes or []
            numeros.clear()
            gravador.tirar()
            tela._teste_do_desenho()
            chamadas = gravador.tirar()
            caso: dict[str, Any] = {
                "nome": nome, "esboco": _json(esboco), "configuracoes": _json(configuracoes or []),
                "textos": [{"tipo": c["tipo"], "texto": c["args"][0]} for c in chamadas
                           if c["tipo"] in ("markdown", "caption", "error", "warning")],
                "faixas": list(numeros),
                "tabelas": [c["args"][0] for c in chamadas if c["tipo"] == "dataframe"],
            }
            impressao = es.impressao(esboco)
            try:
                modelo = tela._modelo_do_esboco(impressao)
                caso["varreduras"] = {}
                for letra in modelo.letras:
                    de, ate, _ = modelo.faixa_de_teste(letra)
                    caso["varreduras"][letra] = _json(tela._varredura(impressao, letra, de, ate))
            except Exception as erro:  # noqa: BLE001
                caso["erro_do_modelo"] = str(erro)
            casos.append(caso)
        # As edições da faixa e das regras, com os avisos de erro.
        tela._trocar_esboco(chapa)
        estado.update({"secao_faixa_d_de": 3.0, "secao_faixa_d_ate": 15.0, "secao_faixa_d_passo": 0.5})
        tela._mudar_faixa("d")
        faixa_ok = _json(estado[tela.ESBOCO])
        estado.update({"secao_faixa_d_de": 9.0, "secao_faixa_d_ate": 5.0})
        tela._mudar_faixa("d")
        faixa_ruim = estado.pop(tela.AVISO_DO_TESTE, "")
        regras = {}
        for texto in ("parede >= 1,5*d\nd <= 0,6*h", "x >= 2", "d >="):
            tela._trocar_esboco(chapa)
            estado[tela.REGRAS] = texto
            tela._aplicar_regras()
            regras[texto] = {"aviso": estado.pop(tela.AVISO_DO_TESTE, ""), "esboco": _json(estado[tela.ESBOCO])}
    finally:
        tela.st = original
    destino = DESTINO.parent / "secoes_teste.json"
    destino.write_text(json.dumps({
        "commit": commit, "casos": casos,
        "faixa": {"base": _json(chapa), "ok": faixa_ok, "aviso": faixa_ruim}, "regras": regras,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências do teste do desenho: {destino} ({len(casos)} casos)")


def _referencias_do_memorial_de_secao(commit: str) -> None:
    """``_registro`` da tela de seção: o Word e o PNG baixados."""
    import hashlib
    from io import BytesIO

    from docx import Document

    from components import desenhar_secao_ui as tela
    from core import secao_desenhada as sd

    arquivos: dict[str, bytes] = {}

    class Downloads(Gravador):
        def download_button(self, _rotulo: str, *, data: Any, file_name: str, **_: Any) -> None:
            arquivos[file_name] = data() if callable(data) else data

    original = tela.st
    gravador = Downloads()
    gravador.columns = lambda n, **_: [_Contexto() for _ in range(n if isinstance(n, int) else len(n))]
    tela.st = gravador
    salvos = {n: getattr(tela, n) for n in ("botao_registrar_calculo", "obter_projeto_ativo")}
    tela.botao_registrar_calculo = lambda *_a, **_k: None
    tela.obter_projeto_ativo = lambda: None
    casos = []
    try:
        tela._iniciar()
        for modelo_id in ("retangulo", "i", "tubo_circ", "u"):
            if modelo_id not in sd.MODELOS_POR_ID:
                continue
            estado = gravador.session_state
            estado[tela.MODELO] = sd.MODELOS_POR_ID[modelo_id].nome
            tela._aplicar_modelo()
            analise = tela._analisar(tela._impressao(tela._partes_ativas()))
            arquivos.clear()
            tela._registro(analise)
            doc = Document(BytesIO(arquivos["secao_desenhada.docx"]))
            casos.append({
                "modelo": modelo_id, "esboco": _json(estado[tela.ESBOCO]),
                "word": {
                    "paragrafos": [p.text for p in doc.paragraphs],
                    "tabelas": [[[c.text for c in l.cells] for l in t.rows] for t in doc.tables],
                    "figuras": len(doc.inline_shapes),
                },
                "png": hashlib.sha256(arquivos["secao_desenhada.png"]).hexdigest(),
            })
    finally:
        tela.st = original
        for nome, valor in salvos.items():
            setattr(tela, nome, valor)
    destino = DESTINO.parent / "secoes_memorial.json"
    destino.write_text(json.dumps({"commit": commit, "casos": casos}, ensure_ascii=False, indent=1) + "\n",
                       encoding="utf-8")
    print(f"Referências do memorial da seção: {destino} ({len(casos)} casos)")


def _referencias_de_projeto(commit: str) -> None:
    from dataclasses import asdict

    from core import base_tecnica, calculo_externo, integridade_tecnica, planejamento, roteiro
    from core import vento_nbr6123
    from core.project_diff import comparar_documentos
    from core.project_portfolio import resumir_projeto
    from core.project_validation import validar_projeto
    from core.project_workflow import avaliar_todas_transicoes

    projeto = {"nome": "Passarela G", "responsavel": "Responsável", "revisao": 0}
    base = base_tecnica.base_do_cliente("anglo")
    q = vento_nbr6123.calcular_vento_no_local(
        base.vento.v0_m_s, s1=base.vento.s1, categoria=base.vento.categoria,
        classe="A", altura_m=10, s3=base.vento.s3,
    )
    externo, _ = calculo_externo.salvar_capitulo({}, campos={
        "titulo": "Cálculo de fornecedor", "preenchimento": "Informado", "resultado_tecnico": "Atende",
        "resultados": [{"grandeza": "Deslocamento", "valor": "8", "unidade": "mm", "fonte": "Fornecedor"}],
    })
    planejado = planejamento.aplicar_planejamento(projeto, {"prioridade": "Alta", "progresso_manual": 25})
    validacao = validar_projeto(projeto)
    referencia = {
        "commit": commit, "projeto": projeto, "base": asdict(base), "q_a_10_m": q.q_N_m2 / 1000,
        "limite": asdict(base_tecnica.limite_do_topo(base, 1)),
        "roteiro": [asdict(estado) for estado in roteiro.situacoes(projeto)],
        "prontidao": validacao["prontidao"], "severidades": validacao["contagens"],
        "integridade": integridade_tecnica.integridade_do_projeto(projeto)["contagem"],
        "transicoes": avaliar_todas_transicoes(projeto, validacao=validacao),
        "carteira": planejamento.linha_da_carteira(planejado, resumir_projeto(planejado)),
        "diferencas": comparar_documentos({"codigo": "G-001"}, {"codigo": "G-002"}),
        "modelo_externo": externo["registros_tecnicos"][0]["resultados"],
    }
    arquivo = DESTINO.parent / "projeto_documentos.json"
    arquivo.write_text(json.dumps(referencia, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    print(f"Referências de projeto e documentos: {arquivo}")


def _referencias_de_bibliotecas(commit: str) -> None:
    from dataclasses import asdict

    from core import material_catalog, materials_registry, project_assistant, section_catalog, standards_library
    from core import unit_converter

    nome_perfil = "W 310 x 32,7"
    perfil = section_catalog.obter(nome_perfil)
    material = next(m for m in material_catalog.listar_cadastrados().values() if m.criterio)
    temperatura = {"categoria": "Temperatura", "origem": "°F", "destino": "°C", "valor": 212}
    converter = (temperatura["valor"], temperatura["categoria"], temperatura["origem"], temperatura["destino"])
    argumentos = (project_assistant.OBJETIVOS[3], project_assistant.DADOS_DISPONIVEIS[0], project_assistant.COMPONENTES[0])
    rastreabilidade = {
        "nome": "A36 do lote 18", "familia": "Aço carbono", "condicao": "Laminado",
        "forma_produto": "Chapa", "propriedades": {"Sy_MPa": 250.0, "Sut_MPa": 400.0},
        "origem_tipo": "Certificado do lote / MTR", "fonte": "Fornecedor",
        "documento": "MTR-18", "lote": "18", "data_verificacao": "2025-02-10",
        "responsavel_verificacao": "Controle de materiais",
    }
    rastreado = materials_registry.criar_material_projeto(**rastreabilidade)
    avaliacao = {chave: valor for chave, valor in rastreado["avaliacao"].items() if chave != "avaliado_em"}
    catalogo = standards_library.carregar_catalogo()
    referencia = {
        "commit": commit, "perfil": asdict(perfil.perfil), "origem_perfil": perfil.origem,
        "material": material.como_dicionario(), "total_normas": len(catalogo), "norma": catalogo[0],
        "temperatura": temperatura, "temperatura_convertida": unit_converter.converter(*converter),
        "equivalencias": unit_converter.conversoes_da_categoria(*converter[:3]),
        "assistente": {"objetivo": argumentos[0], "dados_disponiveis": argumentos[1], "componente": argumentos[2]},
        "rota": asdict(project_assistant.recomendar_rota(*argumentos)),
        "sequencia": project_assistant.sequencia_recomendada(*argumentos),
        "material_de_projeto": rastreabilidade, "avaliacao_do_material": avaliacao,
    }
    alvo = DESTINO.parent / "bibliotecas.json"
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências de Bibliotecas: {alvo}")


def _referencias_de_acoes(commit: str) -> None:
    from dataclasses import asdict

    from core import cargas_esqueleto as ce
    from core import guarda_corpo_do_modelo as gm
    from core import leitura_do_modelo as ld
    from core import load_cases as lc
    from core import piso_do_modelo as pm
    from core import plano_de_cargas as pc
    from core import vento_edificio as ve
    from core import vento_estrutura_aberta as va
    from core import vento_por_barras as vpb
    from core import vento_portico as vp
    from tests.test_cargas_pelo_modelo import piso_6x3

    e = ce.EntradaEsqueleto()
    r = ce.calcular(e)
    modelo = piso_6x3()
    leitura = pm.ler(modelo, "Y")
    escolha = pm.escolha_inicial(leitura, None, sc_do_piso=5., sc_da_escada=5.)
    distribuicao = pm.distribuir(modelo, leitura, escolha)
    guarda_corpo = gm.EscolhaDoGuardaCorpo()
    bordas = gm.bordas_do_projeto(modelo, "Y", guarda_corpo)
    pesos = gm.pesos_nas_vigas(bordas.marcados(), guarda_corpo.peso_kN_m)
    g, p = va.GeometriaAberta(), va.ParametrosVento()
    aberto = va.calcular_vento_aberto(g, p)
    barras = (vpb.BarraAoVento("B1", (0., 0., 0.), (0., 0., 4.), .25, .15),)
    por_barras = vpb.calcular(vpb.EntradaPorBarras(barras, p))
    edificio = ve.EntradaEdificio(40., 30., 15., 6., theta_graus=10.)
    ed = ve.calcular_edificacao(edificio)
    casos_portico = vp.casos_do_portico(ed)
    plano = ce.aplicar_no_plano(r, pc.PlanoDeCargas())
    casos = [
        lc.criar_caso_carga(nome="Peso", codigo="G", caso_id="g", cargas={"Fz_kN": -10.}),
        lc.criar_caso_carga(nome="Vento", codigo="W", caso_id="w", cargas={"Fx_kN": 8.}),
    ]
    combinacoes = [
        lc.criar_combinacao_carga(
            nome="ELU", combinacao_id="elu", fatores={"g": 1.25, "w": 1.4}, tipo="Resistência / ELU",
        ),
    ]
    referencia = {
        "commit": commit,
        "esqueleto": {"entrada": asdict(e), "resumo": ce.resumo_numerico(r), "cargas": ce.linhas_por_barra(r)},
        "piso": {
            "modelo": ld.para_dicionario(modelo), "conferencia": pm.conferencia(leitura, escolha, distribuicao),
            "peso_do_guarda_corpo_kN": sum(peso.total_kN for peso in pesos),
        },
        "aberto": {
            "geometria": asdict(g), "vento": asdict(p),
            "forcas": {d: aberto.direcao(d).total_kN for d in ("X", "Y")},
        },
        "por_barras": {"barras": [asdict(b) for b in barras], "total": por_barras.governante.total_kN},
        "edificio": {
            "entrada": asdict(edificio), "q": {str(a): v.q_kN_m2 for a, v in ed.vento_por_alpha.items()},
            "pressoes": ve.tabela_de_pressoes(ed.casos[0]),
            "reacoes": vp.tabela_compacta_do_portico(casos_portico),
        },
        "plano": {
            "acoes": list(plano.codigos), "fator_peso_proprio": plano.fator_peso_proprio,
            "combinacoes": [asdict(c) for c in pc.combinacoes(plano)],
        },
        "casos": {"casos_carga": casos, "combinacoes_carga": combinacoes, "envelope": lc.calcular_envelope(casos, combinacoes)},
    }
    alvo = DESTINO.parent / "cargas_e_vento.json"
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências de Cargas e vento: {alvo}")


def _referencias_de_modelo(commit: str) -> None:
    from core import apoios_do_modelo as am
    from core import colunas_do_modelo as cdm
    from core import esforcos_modelo as em
    from core import leitura_do_modelo as ld
    from core import lista_de_material as lm
    from core import load_combinations as comb
    from core import nomes_das_barras as nb
    from core import plano_de_cargas as pc
    from core import reacoes_nas_bases as rb
    from core import robot, robot_entrada
    from core import sensores_do_modelo as sm
    from tests import portico_3d_teste01 as portico
    from tests.test_lista_de_material import CSV_DA_MACRO
    from tests.test_nucleo_esforcos_ponta_a_ponta import montar
    from tests.test_sensores_do_modelo import plano_com, quadro_sintetico

    dados, apoios, geometria = montar(casos=("PP", "SC"), b2=1.0)
    plano = portico.plano()
    plano_gravado = pc.para_dicionario(plano)
    plano_gravado.pop("atualizado_em", None)
    for acao in plano_gravado["acoes"]:
        acao.pop("atualizado_em", None)
    g = ld.para_dicionario(geometria)
    fontes = {
        "esforcos_do_modelo": em.para_dicionario(dados),
        "apoios_do_modelo": am.para_dicionario(apoios),
        "geometria_do_modelo": g, "plano_de_cargas": plano_gravado,
    }
    reacoes = rb.do_projeto(fontes)
    nomes = nb.sugerir(geometria, "Y")
    colunas, _ = cdm.verificar_colunas(dados, geometria, plano, [comb.ELU_NORMAL])
    arquivos_robot = ("nos", "barras", "casos", "combinacoes", "esforcos_5p", "reacoes")
    pasta_robot = Path("tests/fixtures/robot_2027")
    tabelas = {n + ".txt": (pasta_robot / (n + ".txt")).read_text(encoding="utf-8") for n in arquivos_robot}
    remessa = robot_entrada.analisar([t for n, txt in tabelas.items() for t in robot.ler_tabelas(n, txt.encode())])
    robot_orig = robot.importar(remessa.selecoes(), robot.Unidades(), "Pórtico Robot", "A")
    quadro_csv = quadro_sintetico(plano_com("PP", "SC"))
    quadro = sm.ler_quadro(quadro_csv)
    sensores = sm.analisar(quadro)
    itens, _ = lm.ler_lista_de_corte(CSV_DA_MACRO, "corte.csv")
    resumo = lm.resumir(lm.ListaDeMaterial(itens=tuple(itens)))
    referencia = {
        "commit_original": commit,
        "solidworks": {
            "arquivos": {
                "portico_esqueleto.csv": portico.csv_esqueleto().decode("cp1252"),
                "fixacoes.csv": portico.csv_fixacoes().decode("cp1252"),
                **{f"{caso}-{tipo}.csv": gerar(caso).decode("cp1252")
                   for caso in ("PP", "SC")
                   for tipo, gerar in (("forcas", portico.csv_forcas), ("apoios", portico.csv_apoios),
                                       ("reacoes", portico.csv_reacoes))},
            },
            "plano": fontes["plano_de_cargas"],
            "envoltoria": em.linhas_da_envoltoria(dados, em.envoltoria(dados, plano, [comb.ELU_NORMAL])),
            "reacoes": rb.linhas(reacoes, plano),
            "nomes": nomes.trocas, "barras": len(dados.membros),
            "colunas": cdm.linhas_da_tabela(colunas),
        },
        "robot": {"arquivos": tabelas, "barras": len(robot_orig["barras"]),
                  "reacoes": rb.linhas(rb.montar_do_robot(robot_orig))},
        "sensores": {"csv": quadro_csv.decode("cp1252"), "linhas": sm.linhas_do_resumo(sensores)},
        "materiais": {"csv": CSV_DA_MACRO.decode("cp1252"), "linhas": lm.linhas_da_tabela(resumo)},
    }
    alvo = DESTINO.parent / "modelo_estrutural.json"
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências de Modelo estrutural: {alvo}")


def _referencias_de_ligacoes_metalicas(commit: str) -> None:
    from core import (
        base_de_pilar, bolt_design, bolted_joint_check, contraventamento_chapa,
        contraventamento_dimensionamento, contraventamento_ligacao, emenda_pilar,
        ligacao_barra_parafusada, ligacao_chapa_de_cabeca, ligacao_contorno,
        ligacao_rigida, ligacoes, ligacoes_soldadas, nos_tubulares, verificacao,
        verificacao_modulo,
    )

    def guardar(linhas):
        return verificacao.linhas_para_registro(linhas)

    ligacoes_solicitadas = {
        "chapa_simples": ligacoes.EntradaChapaSimples(), "cantoneira_dupla": ligacoes.EntradaCantoneiraDupla(),
        "barra_parafusada": ligacao_barra_parafusada.EntradaBarraParafusada(),
        "chapa_cabeca": ligacao_chapa_de_cabeca.EntradaChapaDeCabeca(),
        "perfil_frio": ligacoes.EntradaPerfilFrio(), "solda": ligacoes.EntradaSolda(),
        "barra_soldada": ligacoes_soldadas.EntradaBarraSoldada(),
        "chapa_apoio": ligacoes_soldadas.EntradaChapaNoApoio(), "contorno": ligacao_contorno.EntradaPerfilNoContorno(),
    }
    emenda = emenda_pilar.calcular(emenda_pilar.EntradaEmenda())
    rigida = ligacao_rigida.calcular(ligacao_rigida.EntradaRigida())
    no = nos_tubulares.calcular(nos_tubulares.EntradaNo())
    perfil = contraventamento_chapa.PerfilDoNo("Perfil I", 400., 8., 13., 180., 24., 345., 1_070_000., 189_000_000.)
    contraventamento = contraventamento_ligacao.EntradaLigacao(perfil, perfil)
    rosca = bolt_design.obter_rosca("M16")
    classe = bolt_design.obter_classe("8.8", rosca.diametro_mm)
    junta = bolt_design.avaliar_junta(
        rosca, classe, 4, 50., 30_000., 10_000., 0., 0., .75, .2, .2, .05, .25, True, .2, 1,
        10., 18., 30., 370., 250.,
    )
    verificacoes = {
        "ligacoes_estruturais": {modo: guardar(ligacoes.calcular(e).verificacoes)
                                 for modo, e in ligacoes_solicitadas.items()},
        "projeto_parafusos": {
            "mecanico": guardar(bolt_design.diagnostico_junta(junta, rosca, classe, .25, 1.5)),
            "estrutural": guardar(bolted_joint_check.verificar_ligacao(bolted_joint_check.EntradaLigacao()).verificacoes),
        },
        "emenda_pilar": {"verificar": guardar([*emenda.mesa, *emenda.alma, *emenda.disposicoes])},
        "ligacao_rigida": {"verificar": guardar(verificacao_modulo.decisivas(rigida.grupos))},
        "nos_tubulares": {"verificar": guardar(verificacao_modulo.decisivas(no.grupos))},
        "ligacao_contraventamento": {
            "verificar": guardar(contraventamento_ligacao.calcular_ligacao(contraventamento).verificacoes),
            "dimensionar": guardar(contraventamento_dimensionamento.dimensionar_ligacao(contraventamento).resultado.verificacoes),
        },
        "placa_de_base": {"verificar": guardar(base_de_pilar.calcular(base_de_pilar.EntradaBase()).verificacoes)},
    }
    alvo = DESTINO.parent / "ligacoes_metalicas.json"
    alvo.write_text(json.dumps({"commit_original": commit, "verificacoes": verificacoes},
                               ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências de Ligações e bases: {alvo}")


def _referencias_de_fadiga_incendio(commit: str) -> None:
    from dataclasses import replace

    from core import fadiga_estrutural as fe
    from core import incendio as inc
    from core import record_charts as graficos
    from core import verificacao, verificacao_modulo as vm

    casos = {}
    for nome, entrada in (("fadiga_padrao", {}), ("fadiga_n_total", {"ciclos_informados": 100_000.})):
        e = replace(fe.EntradaFadiga(), **entrada)
        r = fe.calcular(e)
        grafico = fe.registro(r)["resultados"]["grafico_fadiga"]
        casos[nome] = {
            "ferramenta": "fadiga_estrutural", "entrada": entrada,
            "linhas": verificacao.linhas_para_registro(vm.decisivas(r.grupos)),
            "tabela": "steel.ciclos", "grandezas": {"steel.vidaUtil": e.N, "f_y (MPa)": r.fy},
            "graficos": len(graficos.grafico_da_fadiga(grafico)),
        }
    for nome, entrada in (
        ("pilar_protegido", {}),
        ("viga_sem_protecao", {"elemento": inc.VIGA, "protecao": "Sem proteção"}),
        ("temperatura_informada", {"elemento": inc.TIRANTE, "temperatura_informada": 600.}),
    ):
        r = inc.calcular(replace(inc.EntradaIncendio(), **entrada))
        grafico = inc.registro(r)["resultados"]["grafico_incendio"]
        casos[nome] = {
            "ferramenta": "incendio", "entrada": entrada,
            "linhas": verificacao.linhas_para_registro(vm.decisivas(r.grupos)),
            "tabela": "steel.resistenciaFogo",
            "grandezas": {"steel.temperaturaAco": r.theta, "k_y,θ": r.ky, "k_E,θ": r.kE, "u/A (m⁻¹)": r.u_A},
            "graficos": len(graficos.graficos_do_incendio(grafico)),
        }
    alvo = DESTINO.parent / "fadiga_incendio.json"
    alvo.write_text(json.dumps({"commit_original": commit, "casos": casos}, ensure_ascii=False, indent=2)
                    + "\n", encoding="utf-8")
    print(f"Referências de Fadiga e incêndio: {alvo}")


def _referencias_de_maquinas(commit: str) -> None:
    from dataclasses import asdict

    from core import ajustes_e_tolerancias as at
    from core import cadeia_de_cotas as cc
    from core import elementos_base as eb
    from core.elementos_catalogo import CASOS

    def medidas(r: eb.Resultado) -> list[dict[str, Any]]:
        return [
            asdict(m) if not isinstance(m.valor, float) or math.isfinite(m.valor)
            else {**asdict(m), "valor": "∞" if m.valor > 0 else "−∞" if m.valor < 0 else None}
            for m in r.metricas
        ]

    pecas = {}
    entradas = [(id_, {}) for id_ in CASOS] + [
        ("parafuso_axial", {"forca_kN": 50}),
        ("viga_reacoes", {"l_m": 5}),
    ]
    for i, (id_, entrada) in enumerate(entradas):
        caso = CASOS[id_]
        try:
            r = eb.calcular_caso(caso, entrada)
        except ValueError as erro:
            pecas[f"{i}_{id_}"] = {"modo": id_, "entrada": entrada, "erro": str(erro)}
        else:
            pecas[f"{i}_{id_}"] = {
                "modo": id_, "entrada": entrada, "resumo": r.resumo,
                "status": r.status if r.verificacoes else "Calculado",
                "metricas": medidas(r), "graficos": len(r.graficos), "figuras": len(r.figuras),
            }

    ajustes = []
    for d, furo, eixo in ((18, "H7", "g6"), (18.001, "H7", "g6"),
                          (50, "H7", "k6"), (50, "H7", "s6"), (500, "H7", "h6")):
        a = at.ajuste(d, furo, eixo)
        ajustes.append({"entrada": {"diametro": d, "furo": furo, "eixo": eixo}, "tipo": a.tipo,
                        "folgas": [a.folga_minima, a.folga_maxima],
                        "zonas": [[z.inferior, z.superior] for z in (a.furo, a.eixo)]})

    a = at.ajuste(50, "H7", "s6")
    aperto = at.aperto(a, at.PADROES_DO_APERTO)
    melhor = at.melhor_que_segura(at.escolher(50, at.PADROES_DO_APERTO))
    c = cc.montar(cc.EXEMPLO, 0.05, 0.4)
    alvo = DESTINO.parent / "maquinas.json"
    alvo.write_text(json.dumps({
        "commit_original": commit, "pecas": pecas, "ajustes": ajustes,
        "aperto": medidas(aperto), "melhor": melhor.ajuste.nome if melhor else None,
        "cadeia": {"entrada": {"elos": cc.EXEMPLO, "minima": 0.05, "maxima": 0.4},
                   "valores": [c.nominal, c.pior_minima, c.pior_maxima, c.estatistica_minima,
                               c.estatistica_maxima, c.media, c.sigma],
                   "fora_abaixo": c.fora_abaixo(), "fora_acima": c.fora_acima()},
    }, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Referências de Elementos de máquinas: {alvo}")


def _referencias_de_analises(commit: str) -> None:
    """Executa os motores diretamente no checkout original."""
    from core import failure_criteria as fc
    from core import fatigue as fa
    from core import mohr_analysis as mo
    from core import sensitivity as se
    from core import size_effect as size
    from core import static_analysis as es

    estado = {"sigma_x_MPa": 110, "sigma_y_MPa": -30, "tau_xy_MPa": 45}
    x, y, tau = estado.values()
    vm = es.tensao_von_mises_plana(x, y, tau)
    s1, s2 = es.tensoes_principais_planas(x, y, tau)
    plano = mo.analisar_estado_plano(x, y, tau, 30)
    espacial = mo.analisar_estado_tridimensional(x, y, 20, tau, 16, -15)
    tracao = mo.tracao_em_plano(espacial.tensor, (1, 2, 3))
    fadigas = []
    for modelo, geo in (("norton", "nao_rotativo"), ("shigley", "perfil_i")):
        d = size.diametro_equivalente_por_area_95(
            size.area_95_circulo_nao_rotativo(25) if geo == "nao_rotativo"
            else size.area_95_perfil_i(50, 25, 8, "eixo 1-1")
        )
        Se0, _ = fa.se_linha(550, "aco")
        Se = fa.calcular_se(Se0, fa.fator_carregamento("flexao", modelo), fa.fator_tamanho(d, "flexao", modelo),
                            fa.fator_superficie(550, "usinado_ou_estirado_a_frio", material="aco"),
                            fa.fator_temperatura_na_unidade(20, "c", modelo), fa.fator_confiabilidade(99))
        Kf = fa.fator_concentracao_fadiga(1.7, .6)
        amplitude = fa.tensao_com_concentracao(120, Kf)
        equivalente = fa.tensao_alternada_equivalente_goodman(amplitude, 50, 550)
        a, b = fa.parametros_curva_sn(fa.resistencia_em_1e3_ciclos(550, "flexao", modelo), Se, 1e6, 1e3)
        fadigas.append({"entrada": {"modelo": modelo, "geometria": geo, "entalhe": "manual",
                                    "sigma_a_nominal_MPa": 120, "Kt": 1.7, "q": .6},
                        "dados": {"diametro_mm": d, "Se": Se, "Kf": Kf, "sigma_a_eq": equivalente,
                                  "n_goodman": fa.fator_seguranca_goodman(amplitude, 50, Se, 550),
                                  "ciclos_estimados": fa.ciclos_para_S(equivalente, a, b)}})
    sensibilidades = []
    for modelo_id in ("seguranca_vm", "goodman"):
        modelo = se.obter_modelo(modelo_id)
        entrada = {c.chave: c.padrao for c in modelo.entradas}
        incerteza = {c: {"incerteza_percentual": 10., "distribuicao": "Uniforme"} for c in entrada}
        criterio = {"ativo": True, "operador": ">=", "limite": 1.5}
        oat = se.analisar_oat(modelo_id, entrada, variacao_percentual=10)
        mc = se.analisar_monte_carlo(modelo_id, entrada, incerteza, amostras=400, semente=246, criterio=criterio)
        sensibilidades.append({"entrada": {"modelo_id": modelo_id, "amostras": 400, "semente": 246,
                                           "criterio": criterio},
                               "dados": {"nominal": oat["saida_nominal"], **{k: mc[k] for k in (
                                   "media", "p05", "p50", "p95", "probabilidade_nao_atendimento_pct",
                               )}}, "ranking": [r["variavel"] for r in oat["ranking"]]})
    dados = {
        "commit_original": commit,
        "estatica": {"entrada": estado, "dados": {"von_mises_MPa": vm, "sigma_1_MPa": s1, "sigma_2_MPa": s2,
                    "fator_escoamento": es.fator_seguranca_escoamento(vm, 250)}},
        "mohr": {"entrada": {**estado, "theta": 30, "Sy_MPa": 250},
                 "dados": {"centro": plano.centro, "raio": plano.raio, "von_mises_MPa": plano.von_mises},
                 "fator": fc.fator_seguranca_tresca(plano.tensoes_principais_3d, 250),
                 "sigma_x_linha": plano.transformacao.sigma_x_linha},
        "mohr_3d": {"entrada": {**estado, "estado": "espacial", "sigma_z_MPa": 20, "tau_xz_MPa": 16,
                                "tau_yz_MPa": -15, "normal": [1, 2, 3]},
                    "dados": {"von_mises_MPa": espacial.von_mises, "I1": espacial.I1, "J2": espacial.J2,
                              "sigma_normal": tracao.sigma_normal, "tau_resultante": tracao.tau_resultante}},
        "fadiga": fadigas, "sensibilidade": sensibilidades,
    }
    alvo = DESTINO.parent / "analises.json"
    alvo.write_text(json.dumps(dados, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Referências de Análises avançadas: {alvo}")


# Casos de Vigas de piso: cada um passa por um ramo da página original (critério Anglo, mesa
# travada, equipamento na mesa, apoio pela mesa, vibração, famílias U e HP, outra norma e um caso
# que nenhum perfil da família atende).
CASOS_DE_VIGA_DE_PISO: dict[str, dict[str, Any]] = {
    "padrao": {},
    "anglo_secundaria": {
        "anglo": True, "tipo": "Viga de piso secundária", "vao_m": 6.0, "largura_influencia_m": 1.5,
        "linear_extra_kN_m": 0.5, "perfil": "W 310 x 32,7",
    },
    "mesa_travada": {"vao_m": 5.0, "lb_m": 1.0, "perfil": "W 250 x 17,9", "aco": "ASTM A36"},
    "equipamento_na_mesa": {
        "anglo": True, "perfil": "W 310 x 38,7", "vao_m": 5.5, "concentrada_kN": 20.0,
        "base_equipamento_mm": 200.0, "mesa_travada_contra_giro": True, "apoio_na_mesa": True,
        "comprimento_apoio_mm": 120.0,
    },
    "vibracao_pular": {
        "perfil": "W 360 x 44,6", "vao_m": 7.0, "largura_influencia_m": 2.0,
        "uso_vibracao": "Pessoas pulam ou dançam (academia, salão)", "flecha_apoio_mm": 3.0,
    },
    "manutencao": {"uso_vibracao": "Só acesso eventual de manutenção", "sc_kN_m2": 2.5, "pe_kN_m2": 0.3},
    "canal_u": {"perfil": 'U 6" x 12,20', "vao_m": 2.5, "largura_influencia_m": 0.6, "sc_kN_m2": 3.0},
    "estaca_hp_2008": {"perfil": "HP 250 x 62,0", "vao_m": 8.0, "norma": "NBR8800_2008", "anglo": True},
    "aisc": {"perfil": "W 200 x 22,5", "norma": "AISC360_16_LRFD", "vao_m": 4.5, "sc_kN_m2": 7.5},
    "nao_atende": {"perfil": 'U 3" x 6,10', "vao_m": 12.0, "largura_influencia_m": 3.0, "sc_kN_m2": 10.0},
}

ENTRADAS_INVALIDAS_DE_VIGA_DE_PISO: dict[str, dict[str, Any]] = {
    "vao_curto": {"vao_m": 0.1},
    "perfil_desconhecido": {"perfil": "W 999 x 1,0"},
    "trecho_maior_que_o_vao": {"vao_m": 3.0, "lb_m": 4.0},
    "carga_negativa": {"sc_kN_m2": -1.0, "concentrada_kN": -2.0},
    "flecha_do_apoio": {"flecha_apoio_mm": 600.0},
}


def _referencias_de_viga_de_piso(commit: str) -> None:
    """Vigas de piso (EM-001): o motor, a figura, o registro e as listas da página original."""
    from dataclasses import asdict

    from core import column_buckling as cbk
    from core import section_catalog as sc
    from core import viga_de_piso as vp
    from core.contraventamento_barras import ACOS
    from core.verificacao import csv_verificacoes

    # As mesmas listas que app_pages/viga_de_piso.py oferece.
    familias = ("W (mesa larga)", "U (canal laminado)", "I duplamente simétrico", "HP (perfil de estaca)")
    perfis = [n for n, p in sc.listar_perfis().items() if p.familia in familias]
    volateis = {"id", "criado_em", "atualizado_em"}
    casos = {}
    for nome, mudancas in CASOS_DE_VIGA_DE_PISO.items():
        entrada = vp.EntradaVigaDePiso(**mudancas)
        assert not vp.validar(entrada), (nome, vp.validar(entrada))
        r = vp.calcular(entrada)
        mais_leve = vp.perfil_mais_leve(entrada)
        registro = vp.registro_viga(r)
        casos[nome] = {
            "entrada": asdict(entrada),
            "status": r.status,
            "aproveitamento_maximo": r.aproveitamento_maximo,
            "resultado": {
                chave: valor for chave, valor in asdict(r).items() if chave not in ("entrada", "verificacoes")
            },
            "verificacoes": [asdict(v) for v in r.verificacoes],
            "csv": csv_verificacoes(list(r.verificacoes)).decode("utf-8-sig"),
            "mais_leve": None if mais_leve is None else {
                "perfil": mais_leve[0], "massa_kg_m": sc.obter_perfil(mais_leve[0]).massa_kg_m,
                "aproveitamento_maximo": mais_leve[1].aproveitamento_maximo, "status": mais_leve[1].status,
            },
            # O desenho da página é o mesmo do registro (resultados.figuras_2d), com a legenda.
            "registro": {chave: valor for chave, valor in registro.items() if chave not in volateis},
        }
    invalidas = {
        nome: {"mudancas": mudancas, "erros": vp.validar(vp.EntradaVigaDePiso(**mudancas))}
        for nome, mudancas in ENTRADAS_INVALIDAS_DE_VIGA_DE_PISO.items()
    }
    referencia = {
        "commit": commit,
        "pagina": {
            "perfis": perfis, "acos": list(ACOS), "aco_padrao": "ASTM A572 Gr 50", "tipos": list(vp.TIPOS),
            "normas": list(cbk.NORMAS), "rotulos_das_normas": dict(cbk.NORMAS_ROTULOS),
            "norma_padrao": "NBR8800_2024", "usos_de_vibracao": list(vp.USOS_VIBRACAO),
            "padrao": asdict(vp.EntradaVigaDePiso()),
        },
        "casos": _json(casos),
        "invalidas": invalidas,
    }
    alvo = DESTINO.parent / "metalica" / "viga_de_piso.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Referências de Vigas de piso: {alvo}")


def _casos_de_flambagem(ui: Any, cb: Any, pc: Any, material: str) -> dict[str, dict[str, Any]]:
    """Flambagem de colunas: o estado da sessão da página original (as chaves ``col_*``), um caso
    por ramo — cada tipo de seção, os travamentos, a barra composta, a mão-francesa, as duas formas
    de informar a carga, a flexão com C_b, o M_Rd informado, as espessuras da Anglo e as três
    normas. Os casos de aceite são os de ``tests/test_flambagem_pagina.py`` do original."""
    polegada, ksi = 25.4, 6.894757
    espessura = 0.465 * polegada
    area, raio = 13.5 * polegada**2, 3.04 * polegada
    mao_francesa = {
        "col_tipo_secao": ui.SEC_I, "col_L": 3000.0, "col_modo_carga": ui.MODO_CALCULO, "col_nsd": 100.0,
        "col_mf_incluir": True, "col_mf_gamma": "Já é de cálculo (γ = 1,00)", "col_mf_eixo": "x",
        "col_mf_e_x": 0.0,
    }
    composta = {"col_tipo_secao": ui.SEC_COMPOSTA, "col_norma": "NBR8800_2024", "col_L": 3000.0}
    balanco = {
        "col_tipo_secao": ui.SEC_I, "col_L": 3000.0, "col_modo_carga": ui.MODO_CALCULO, "col_nsd": 100.0,
        "col_apoio_x": "Engastada-livre (em balanço)",
    }

    def trava(altura: float | None, x: bool = True, y: bool = True, que: str = "") -> dict[str, Any]:
        return {"Altura da base (mm)": altura, "Trava L_x": x, "Trava L_y": y, "O que trava": que}

    return {
        "padrao": {},
        "hss_design_guide_29": {
            "col_norma": "AISC360_16_LRFD", "col_tipo_secao": ui.SEC_GENERICA, "col_gen_A": area,
            "col_gen_Ix": area * raio**2, "col_gen_Iy": area * raio**2, "col_gen_torcao": False,
            "col_gen_npar": 1, "col_par_tipo_1": "AA · grupo 1 — parede de tubo retangular",
            "col_par_b_1": 14.2 * espessura, "col_par_t_1": espessura, "col_par_n_1": 4,
            "col_confirma": True, "col_fy_manual": 46 * ksi, "col_E": 29_000 * ksi,
            "col_L": 24 * 12 * polegada, "col_modo_carga": ui.MODO_CALCULO, "col_nsd": 1000.0,
        },
        "u_idealizado_todos_os_modos": {
            "col_tipo_secao": ui.SEC_U, "col_mesmo_L": False, "col_Lx": 3000.0, "col_Ly": 1500.0,
            "col_kz_ativar": True, "col_Kz": 1.0, "col_Lz": 3000.0,
        },
        "interacao_biaxial": {
            "col_tipo_secao": ui.SEC_GENERICA, "col_gen_A": 5_000.0, "col_gen_Ix": 1e8, "col_gen_Iy": 1e8,
            "col_gen_torcao": False, "col_confirma": True, "col_L": 1000.0,
            "col_modo_carga": ui.MODO_CALCULO, "col_nsd": 300.0, "col_Mx": 50.0, "col_My": 40.0,
            "col_mrd_x_ativar": True, "col_mrd_x": 100.0, "col_mrd_y_ativar": True, "col_mrd_y": 100.0,
        },
        "esbeltez_201": {"col_circ_d": 20.0, "col_L": 1005.0, "col_ng": 0.1, "col_nq": 0.0},
        "u_laminado_de_4_5_mm": {"col_tipo_secao": ui.SEC_U, "col_U_tw": 4.5},
        "tubo_circular_fino": {"col_tipo_secao": ui.SEC_TUBO_C, "col_tc_D": 200.0, "col_tc_t": 0.5},
        "area_e_raio_sem_confirmar": {"col_tipo_secao": ui.SEC_DIRETA},
        "area_e_raio_confirmada": {
            "col_tipo_secao": ui.SEC_DIRETA, "col_confirma": True, "col_direta_mesmo_raio": False,
            "col_direta_ry": 9.0, "col_direta_cx": 20.0, "col_direta_cy": 12.0, "col_Mx": 0.5,
        },
        "tubo_retangular_sem_mrd": {
            "col_tipo_secao": ui.SEC_TUBO_R, "col_tr_B": 200.0, "col_tr_H": 600.0, "col_tr_t": 3.0,
            "col_Mx": 2.0,
        },
        "tubo_retangular_mrd_informado": {
            "col_tipo_secao": ui.SEC_TUBO_R, "col_tr_B": 200.0, "col_tr_H": 600.0, "col_tr_t": 3.0,
            "col_Mx": 2.0, "col_mrd_x_ativar": True, "col_mrd_x": 30.0,
        },
        "nsd_acima_de_ne": {"col_modo_carga": ui.MODO_CALCULO, "col_nsd": 200.0, "col_Mx": 1.0},
        "formado_a_frio": {
            "col_tipo_secao": ui.SEC_CATALOGO, "col_perfil": "C ideal 100×50×17×2.65",
            "col_modo_carga": ui.MODO_CALCULO, "col_nsd": 5.0,
        },
        "catalogo_w_2025": {
            "col_tipo_secao": ui.SEC_CATALOGO, "col_perfil": "W 310 x 44,5", "col_norma": "NBR8800_2024",
            "col_L": 4000.0,
        },
        "catalogo_soldado_aisc": {
            "col_tipo_secao": ui.SEC_CATALOGO, "col_perfil": "W 250 x 32,7", "col_soldado": True,
            "col_norma": "AISC360_16_LRFD", "col_L": 3500.0, "col_Mx": 15.0,
        },
        "catalogo_padrao": {"col_tipo_secao": ui.SEC_CATALOGO},
        "i_biengastada_aisc": {
            "col_tipo_secao": ui.SEC_I, "col_apoio_x": "Biengastada", "col_apoio_y": "Biengastada",
            "col_norma": "AISC360_16_LRFD",
        },
        "mao_francesa_em_balanco": {**mao_francesa, "col_apoio_x": "Engastada-livre (em balanço)"},
        "mao_francesa_k_informado": {
            **mao_francesa, "col_apoio_x": ui.APOIO_MANUAL, "col_kx_manual": 1.0,
            "col_mf_vinculo": cb.VINCULOS_MAO_FRANCESA[2],
        },
        "mao_francesa_majorada": {
            "col_tipo_secao": ui.SEC_I, "col_L": 3000.0, "col_mf_incluir": True, "col_mf_forca": 12.0,
            "col_mf_angulo": 30.0, "col_mf_altura": 2500.0, "col_apoio_x": "Engastada-pino",
        },
        "mao_francesa_em_y_soma_v": {
            "col_tipo_secao": ui.SEC_I, "col_L": 3000.0, "col_mf_incluir": True, "col_mf_eixo": "y",
            "col_mf_e_y": 0.0, "col_mf_gamma": "Já é de cálculo (γ = 1,00)",
            "col_apoio_y": "Engastada-livre (em balanço)", "col_mf_somar_v": True,
        },
        "mao_francesa_acima_da_coluna": {
            "col_tipo_secao": ui.SEC_I, "col_L": 600.0, "col_mf_incluir": True, "col_mf_altura": 3000.0,
        },
        "balanco_com_desaprumo": balanco,
        "balanco_segunda_ordem": {**balanco, "col_segunda_ordem": True},
        "k_teorico_e_k_informado": {
            "col_tipo_secao": ui.SEC_I, "col_L": 3000.0, "col_apoio_x": "Biengastada",
            "col_k_recomendado": False, "col_apoio_y": ui.APOIO_MANUAL, "col_ky_manual": 2.0,
        },
        "flexao_cb_pelo_diagrama": {
            "col_tipo_secao": ui.SEC_I, "col_Mx": 40.0, "col_Lb": 6000.0, "col_cb_modo": ui.CB_DIAGRAMA,
            "col_cb_Mmax": 20.0, "col_cb_MA": 10.0, "col_cb_MB": 15.0, "col_cb_MC": 10.0,
        },
        "diagramas_e_excentricidades": {
            "col_tipo_secao": ui.SEC_I, "col_L": 2500.0, "col_modo_carga": ui.MODO_CALCULO,
            "col_nsd": 150.0, "col_Mx": 10.0, "col_diag_x": ui.DIAG_PONTAS, "col_razao_x": -0.5,
            "col_My": 3.0, "col_diag_y": ui.DIAG_TRANSVERSAL, "col_ex": 12.0, "col_ey": 6.0,
            "col_cb": 1.3,
        },
        "cargas_caracteristicas_outras_categorias": {
            "col_tipo_secao": ui.SEC_TUBO_C, "col_ng": 45.0, "col_cat_g": list(cb.COEFICIENTES_PERMANENTE)[0],
            "col_nq": 12.5, "col_cat_q": list(cb.COEFICIENTES_VARIAVEL)[0],
        },
        "retangular_macica": {"col_tipo_secao": ui.SEC_RET, "col_ret_b": 40.0, "col_ret_h": 90.0},
        "tubo_retangular": {"col_tipo_secao": ui.SEC_TUBO_R},
        "tubo_circular_2025": {"col_tipo_secao": ui.SEC_TUBO_C, "col_norma": "NBR8800_2024"},
        "i_soldado": {"col_tipo_secao": ui.SEC_I, "col_soldado_I": True},
        "u_soldado_2025": {"col_tipo_secao": ui.SEC_U, "col_soldado_U": True, "col_norma": "NBR8800_2024"},
        "generica_com_mesa_soldada": {
            "col_tipo_secao": ui.SEC_GENERICA, "col_gen_npar": 2,
            "col_par_tipo_1": "AL · grupo 5 — mesa de perfil soldado", "col_par_kc_1": 0.45,
            "col_par_tipo_2": "AA · grupo 2 — alma", "col_par_b_2": 280.0, "col_par_t_2": 6.3,
            "col_gen_torcao": False,
        },
        "generica_completa": {
            "col_tipo_secao": ui.SEC_GENERICA, "col_gen_nome": "Caixa soldada", "col_gen_A": 8000.0,
            "col_gen_Ix": 2.4e8, "col_gen_Iy": 9e7, "col_gen_J": 1.2e8, "col_gen_Wx": 1.2e6,
            "col_gen_Wy": 6e5, "col_gen_Zx": 1.4e6, "col_gen_Zy": 7e5, "col_gen_torcao": False,
            "col_gen_npar": 2, "col_par_tipo_1": "AA · grupo 1 — parede de tubo retangular",
            "col_par_b_1": 280.0, "col_par_t_1": 10.0, "col_par_n_1": 2,
            "col_par_tipo_2": "AA · grupo 2 — alma", "col_par_b_2": 180.0, "col_par_t_2": 10.0,
            "col_par_n_2": 2, "col_Mx": 30.0, "col_My": 8.0,
        },
        "generica_com_torcao": {
            "col_tipo_secao": ui.SEC_GENERICA, "col_gen_A": 3000.0, "col_gen_Ix": 2e7, "col_gen_Iy": 4e6,
            "col_gen_J": 6e4, "col_gen_Cw": 2e10, "col_gen_x0": 12.0, "col_gen_y0": -5.0,
            "col_gen_npar": 1, "col_par_tipo_1": "AL · grupo 3 — aba de cantoneira", "col_par_b_1": 60.0,
            "col_par_t_1": 6.0, "col_par_n_1": 2,
        },
        "composta_em_t": composta,
        "composta_pontas_aperto_normal": {**composta, "col_cmp_pontas": pc.LIGACAO_APERTO_NORMAL},
        "composta_espacadores_de_menos": {
            **composta, "col_L": 9000.0, "col_cmp_auto": False, "col_cmp_n": 2, "col_mesmo_L": False,
            "col_Lx": 2000.0, "col_Ly": 2000.0,
        },
        "composta_em_cruz": {**composta, "col_cmp_arranjo": pc.ARRANJO_2L_CRUZ},
        "composta_abas_desiguais": {**composta, "col_cmp_cantoneira": ui.CANTONEIRA_INFORMADA},
        "composta_2u_em_caixa": {**composta, "col_cmp_arranjo": pc.ARRANJO_2U_CAIXA},
        "composta_2u_costas_aisc": {
            **composta, "col_cmp_arranjo": pc.ARRANJO_2U_I, "col_cmp_u": 'U 6" x 12,20',
            "col_norma": "AISC360_16_LRFD", "col_cmp_s": 10.0, "col_cmp_ligacao": pc.LIGACAO_RIGIDA,
        },
        "composta_nbr_2008": {**composta, "col_norma": "NBR8800_2008"},
        "composta_quantidade_informada": {
            **composta, "col_cmp_auto": False, "col_cmp_n": 5, "col_cmp_cantoneira": 'L 2" × 3/16"',
        },
        "travamentos_padrao": {"col_tipo_secao": ui.SEC_I, "col_L": 4000.0, "col_trav_ativar": True},
        "travamentos_em_balanco": {
            "col_tipo_secao": ui.SEC_I, "col_L": 6000.0, "col_trav_ativar": True,
            "col_apoio_x": "Engastada-livre (em balanço)", "col_modo_carga": ui.MODO_CALCULO,
            "col_nsd": 150.0, "col_trav_linhas": [
                trava(1500.0, que="viga de piso"), trava(3000.0, y=False, que="escora"),
                trava(7000.0, que="acima do topo"), trava(2500.0, x=False, y=False), trava(None),
            ],
        },
        "travamentos_com_mao_francesa": {
            "col_tipo_secao": ui.SEC_I, "col_L": 5000.0, "col_trav_ativar": True,
            "col_trav_linhas": [trava(2000.0), trava(3500.0, x=False)], "col_mf_incluir": True,
            "col_mf_altura": 3000.0, "col_k_recomendado": False, "col_apoio_y": "Engastada-pino",
            "col_Lb": 1200.0,
        },
        "anglo_outras_partes": {
            "col_tipo_secao": ui.SEC_I, "col_esp_chapa": 6.3, "col_esp_cantoneira": 4.0,
            "col_esp_placa": 12.5,
        },
        "material_do_catalogo": {"col_material_escolha": f"catalogo::{material}", "col_tipo_secao": ui.SEC_I},
        "desenhos_girados": {**composta, "col_ver_desenhos": True, "col_giro": 90, "col_mf_incluir": True},
        "torcao_propria": {"col_tipo_secao": ui.SEC_U, "col_kz_ativar": True, "col_Kz": 0.7},
    }


def _erros_de_flambagem(ui: Any) -> dict[str, dict[str, Any]]:
    """Os casos em que a página para com um erro (``st.error`` e ``st.stop``) antes da conta."""
    return {
        "tubo_impossivel": {"col_tipo_secao": ui.SEC_TUBO_C, "col_tc_D": 20.0, "col_tc_t": 12.0},
        "composta_com_espessura_impossivel": {
            "col_tipo_secao": ui.SEC_COMPOSTA, "col_cmp_cantoneira": ui.CANTONEIRA_INFORMADA,
            "col_cmp_t": 60.0,
        },
        "i_com_mesas_maiores_que_a_altura": {"col_tipo_secao": ui.SEC_I, "col_I_d": 20.0},
        "tubo_retangular_impossivel": {"col_tipo_secao": ui.SEC_TUBO_R, "col_tr_B": 8.0, "col_tr_t": 5.0},
    }


def _referencias_de_flambagem_colunas(origem: Path, commit: str) -> None:
    """Flambagem de colunas (EM-002): a página original rodada de verdade (AppTest), caso a caso.

    A página monta a entrada do motor a partir de muitos campos (seção, travamentos, K, mão-francesa,
    espaçadores, cargas): a referência guarda o que cada formulário devolveu, a entrada, o resultado,
    o registro técnico com o contexto, o CSV, o texto do Word, as figuras (sha256 do PNG) e o que a
    tela mostrou (métricas, erros, avisos e tabelas).
    """
    import hashlib
    from dataclasses import asdict, is_dataclass
    from io import BytesIO
    from zipfile import ZipFile

    from streamlit.testing.v1 import AppTest

    from components import column_ui as ui
    from core import atualizacao_de_codigo
    from core import cantoneiras as ct
    from core import column_buckling as cb
    from core import material_catalog as mat
    from core import perfis_compostos as pc
    from core import section_catalog as sc
    from core.column_design import ESPESSURA_MIN_ANGLO
    from core.coluna_word import gerar_word_coluna
    from core.desenho_da_coluna import coluna_para_o_registro, figura_da_coluna
    from core.desenho_da_secao import figura_da_secao
    from core.record_charts import imagens_flambagem
    from core.verificacao import csv_verificacoes

    atualizacao_de_codigo.registrar_codigo_atual()

    def sha(png: bytes) -> str:
        return hashlib.sha256(png).hexdigest()

    def dados(valor: Any) -> Any:
        return _json(asdict(valor)) if is_dataclass(valor) else _json(valor)

    def eixo_travado(eixo: Any) -> Any:
        if eixo is None:
            return None
        return {
            "eixo": eixo.eixo, "alturas_mm": list(eixo.alturas_mm),
            "indice_que_governa": eixo.indice_que_governa, "maior_trecho_mm": eixo.maior_trecho_mm,
            "trechos": [
                {**asdict(t), "comprimento_mm": t.comprimento_mm, "kl_mm": t.kl_mm} for t in eixo.trechos
            ],
        }

    capturado: dict[str, Any] = {}

    def espiar(nome: str) -> None:
        funcao = getattr(ui, nome)

        def espia(*args: Any, **kwargs: Any) -> Any:
            valor = funcao(*args, **kwargs)
            capturado.setdefault(nome, valor)
            return valor

        setattr(ui, nome, espia)

    for nome in (
        "formulario_material", "formulario_secao", "formulario_comprimentos", "formulario_ligacoes",
        "formulario_esforcos", "formulario_mao_francesa", "formulario_anglo", "montar_entrada",
    ):
        espiar(nome)
    documento_word = ui._documento_word

    def documento(entrada: Any, resultado: Any, contexto: Any, equacoes: Any, giro: float = 0.0,
                  coluna_em_pe: Any = None) -> None:  # fmt: skip
        capturado["documento"] = (entrada, resultado, contexto, equacoes, giro, coluna_em_pe)
        documento_word(entrada, resultado, contexto, equacoes, giro, coluna_em_pe)

    ui._documento_word = documento
    registro_coluna = cb.registro_coluna

    def registro(entrada: Any, resultado: Any, **kwargs: Any) -> Any:
        valor = registro_coluna(entrada, resultado, **kwargs)
        if kwargs.get("contexto") is not None and "registro" not in capturado:
            capturado["registro"] = valor
            capturado["registro_kwargs"] = kwargs
        return valor

    cb.registro_coluna = registro

    def rodar(estado: Mapping[str, Any]) -> Any:
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=240)
        at.run()
        at.switch_page("app_pages/flambagem_colunas.py")
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        capturado.clear()
        at.run()
        if at.exception:
            raise SystemExit(f"A página quebrou: {[str(e.value) for e in at.exception]}")
        return at

    def tela(at: Any) -> dict[str, Any]:
        fora = "**Fora do escopo deste cálculo:**"
        return {
            "metricas": [[m.label, m.value] for m in at.metric],
            "erros": [e.value for e in at.error],
            "avisos": [w.value for w in at.warning if not w.value.startswith(fora)],
            "infos": [i.value for i in at.info],
            # A tabela de verificações já vai inteira em "verificacoes".
            "tabelas": [{"colunas": [str(c) for c in d.value.columns], "linhas": _json(d.value)}
                        for d in at.dataframe if "Verificação" not in d.value.columns],  # fmt: skip
        }

    def texto_do_word(conteudo: bytes) -> str:
        with ZipFile(BytesIO(conteudo)) as zip_:
            return re.sub(r"<[^>]+>", "", zip_.read("word/document.xml").decode("utf-8"))

    # O CSV e o texto do Word vão inteiros nestes casos; nos outros, o sha256 do texto.
    inteiros = {
        "padrao", "hss_design_guide_29", "interacao_biaxial", "tubo_circular_fino", "generica_completa",
        "composta_em_t", "mao_francesa_em_balanco", "travamentos_em_balanco", "material_do_catalogo",
        "desenhos_girados",
    }

    def inteiro_ou_hash(nome: str, texto: str) -> str:
        return texto if nome in inteiros else hashlib.sha256(texto.encode("utf-8")).hexdigest()

    nomes_de_materiais = mat.listar_nomes()
    material = next(n for n in nomes_de_materiais if (mat.obter_material(n).get("Sy_MPa") or 0) > 0)
    volateis = {"id", "criado_em", "atualizado_em"}
    casos: dict[str, Any] = {}
    for nome, estado in _casos_de_flambagem(ui, cb, pc, material).items():
        at = rodar(estado)
        entrada, resultado, contexto, equacoes, giro, coluna = capturado["documento"]
        assert capturado["montar_entrada"] is entrada, nome
        comprimentos = capturado["formulario_comprimentos"]
        ligacoes = capturado["formulario_ligacoes"]
        cargas, flexao = capturado["formulario_esforcos"]
        secao = capturado["formulario_secao"]
        sem_contexto = cb.registro_coluna(entrada, resultado)
        curvas = (
            [] if resultado.compressao is None
            else imagens_flambagem(sem_contexto["entradas"], sem_contexto["resultados"])
        )
        casos[nome] = {
            "estado": _json(estado),
            "material": dados(capturado["formulario_material"]),
            "secao": {**dados(secao), "secao": dados(secao.secao)},
            "comprimentos": {
                **{k: _json(v) for k, v in asdict(comprimentos).items() if k not in ("trechos_x", "trechos_y")},
                "trechos_x": eixo_travado(comprimentos.trechos_x),
                "trechos_y": eixo_travado(comprimentos.trechos_y),
                "k_pela_coluna_continua": list(comprimentos.k_pela_coluna_continua),
            },
            "ligacoes": None if ligacoes is None else {
                "ligacoes": dados(ligacoes.ligacoes),
                "avaliacao": {
                    **dados(ligacoes.avaliacao),
                    **{p: _json(getattr(ligacoes.avaliacao, p)) for p in (
                        "atende_o_limite", "tem_quantidade_minima", "pede_pontas_rigidas", "posicoes_mm",
                        "formula_da_reducao",
                    )},
                },
            },
            "cargas": dados(cargas),
            "flexao": dados(flexao),
            "mao_francesa": dados(capturado["formulario_mao_francesa"]),
            "espessuras": _json(capturado["formulario_anglo"]),
            "anglo": _json(cb.categoria_espessura_anglo(secao.secao, secao.soldado)),
            "giro": giro,
            "coluna_em_pe": _json(coluna_para_o_registro(coluna, giro_da_secao=giro)),
            "entrada": dados(entrada),
            "resultado": {
                k: _json(v) for k, v in asdict(resultado).items() if k not in ("entrada", "verificacoes")
            },
            "verificacoes": [dados(v) for v in resultado.verificacoes],
            "contexto": _json(contexto),
            "equacoes": _json(equacoes),
            "registro": {k: _json(v) for k, v in capturado["registro"].items() if k not in volateis},
            "materiais_ids": _json(capturado["registro_kwargs"].get("materiais_ids", [])),
            "csv": inteiro_ou_hash(nome, csv_verificacoes(resultado.verificacoes).decode("utf-8-sig")),
            "word": inteiro_ou_hash(nome, texto_do_word(gerar_word_coluna(
                entrada, resultado, contexto=contexto, equacoes_de_carga=equacoes, projeto=None,
                giro_da_secao=giro, coluna_em_pe=coluna,
            ))),
            "comparacao": _json(cb.comparar_normas(entrada)),
            "figuras": {
                "secao": sha(figura_da_secao(entrada.secao, giro_graus=giro).png),
                "coluna": sha(figura_da_coluna(coluna).png),
                "curvas": [[f.titulo, f.legenda, sha(f.png)] for f in curvas],
            },
            "tela": tela(at),
        }
        print(f"  {nome}: {resultado.status_geral}")
    erros = {}
    for nome, estado in _erros_de_flambagem(ui).items():
        at = rodar(estado)
        assert "documento" not in capturado, nome
        erros[nome] = {"estado": _json(estado), "erros": [e.value for e in at.error]}
        print(f"  {nome}: {erros[nome]['erros']}")

    perfis = sc.listar_perfis()
    referencia = {
        "commit": commit,
        "pagina": {
            "tipos_de_secao": list(ui.TIPOS_SECAO), "tipo_padrao": ui.SEC_CIRC,
            "perfis": list(perfis), "perfis_u": cb.nomes_de_perfis_U(perfis),
            "cantoneiras": [*ct.CATALOGO_CANTONEIRAS, ui.CANTONEIRA_INFORMADA],
            "cantoneira_padrao": ui.CANTONEIRA_PADRAO, "arranjos": list(pc.ARRANJOS),
            "arranjos_de_cantoneira": list(pc.ARRANJOS_DE_CANTONEIRA), "ligacoes": list(pc.LIGACOES),
            "pontas": [pc.LIGACAO_RIGIDA, pc.LIGACAO_APERTO_NORMAL],
            "espacadores_minimos": pc.ESPACADORES_MINIMOS,
            "paredes": {rotulo: list(par) for rotulo, par in ui.PAREDES.items()},
            "apoios": [*cb.CONDICOES_APOIO, ui.APOIO_MANUAL], "k_teorico": dict(cb.CONDICOES_APOIO),
            "k_recomendado": dict(cb.CONDICOES_APOIO_RECOMENDADAS),
            "apoios_deslocaveis": list(cb.APOIOS_DESLOCAVEIS),
            "vinculos_mao_francesa": list(cb.VINCULOS_MAO_FRANCESA),
            "vinculo_do_apoio": {a: cb.vinculo_do_apoio(a) for a in cb.CONDICOES_APOIO},
            "majoracao_mao_francesa": {"Já é de cálculo (γ = 1,00)": 1.0, **cb.COEFICIENTES_VARIAVEL},
            "coeficientes_permanente": dict(cb.COEFICIENTES_PERMANENTE),
            "coeficientes_variavel": dict(cb.COEFICIENTES_VARIAVEL),
            "modos_de_carga": [ui.MODO_CARACTERISTICO, ui.MODO_CALCULO],
            "diagramas": list(ui.DIAGRAMAS), "modos_de_cb": [ui.CB_INFORMAR, ui.CB_DIAGRAMA],
            "normas": list(cb.NORMAS), "rotulos_das_normas": dict(cb.NORMAS_ROTULOS),
            "gamma_a1": cb.GAMMA_A1,
            "materiais": {
                n: {"Sy_MPa": mat.obter_material(n).get("Sy_MPa"),
                    "observacao": mat.obter_material(n).get("observacao")}
                for n in nomes_de_materiais
            },  # fmt: skip
            "fora_do_escopo": list(cb.FORA_DO_ESCOPO), "regras_b1": list(cb.REGRAS_B1),
            "explicacao_flt": dict(cb.EXPLICACAO_FLT), "regras_composta": list(cb.REGRAS_COMPOSTA),
            "espessuras_anglo": {
                categoria: [rotulo, ESPESSURA_MIN_ANGLO[categoria]]
                for categoria, rotulo in cb.ROTULOS_ESPESSURA_ANGLO.items()
            },
            "conferidos_nbr8800_2008": list(cb.CONFERIDOS_NBR8800_2008),
        },
        "casos": casos,
        "erros": erros,
    }
    alvo = DESTINO.parent / "metalica" / "flambagem_colunas.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências de Flambagem de colunas: {alvo}")


def _referencias_de_rede_de_tubos(origem: Path, commit: str) -> None:
    """Rede de tubos (FL-002): a página original rodada (AppTest) caso a caso, mais o dia com
    tanques de nível variável pelo motor (a tabela dos tanques é um ``data_editor``, que o AppTest
    não preenche), montado como a página monta.
    """
    import hashlib
    from dataclasses import replace

    from streamlit.testing.v1 import AppTest

    from components import animacao_ui, prancheta_rede_ui, project_tools
    from core import atualizacao_de_codigo
    from core import montador_fluidos as fl
    from core import rede_de_tubos as rt
    from core import rede_no_tempo as rnt

    atualizacao_de_codigo.registrar_codigo_atual()
    capturado: dict[str, Any] = {}
    prancheta = prancheta_rede_ui.prancheta_da_rede
    tocador = animacao_ui.tocador
    registrar = project_tools.botao_registrar_calculo
    csv_da_rede = rt.csv_da_rede

    def espia_prancheta(dados: Any, **kwargs: Any) -> Any:
        capturado["marcas"] = dados.get("marcas")
        return prancheta(dados, **kwargs)

    def espia_tocador(cena: Any, **kwargs: Any) -> Any:
        capturado["cena"] = cena
        return tocador(cena, **kwargs)

    def espia_registro(registro: Any, **kwargs: Any) -> Any:
        capturado.setdefault("registros", {})[kwargs.get("key")] = registro
        return registrar(registro, **kwargs)

    def espia_csv(r: Any) -> bytes:
        valor = csv_da_rede(r)
        capturado["csv"] = valor.decode("utf-8-sig")
        return valor

    prancheta_rede_ui.prancheta_da_rede = espia_prancheta
    animacao_ui.tocador = espia_tocador
    project_tools.botao_registrar_calculo = espia_registro
    rt.csv_da_rede = espia_csv
    volateis = {"id", "criado_em", "atualizado_em"}

    def rodar(estado: Mapping[str, Any]) -> Any:
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=240)
        at.run()
        at.switch_page("app_pages/rede_de_tubos.py")
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        capturado.clear()
        at.run()
        if at.exception:
            raise SystemExit(f"A página quebrou: {[str(e.value) for e in at.exception]}")
        return at

    def tela(at: Any) -> dict[str, Any]:
        cena = capturado.get("cena")
        return {
            "metricas": [[m.label, m.value] for m in at.metric],
            "erros": [e.value for e in at.error],
            "sucessos": [s.value for s in at.success],
            "avisos": [w.value for w in at.warning],
            "infos": [i.value for i in at.info],
            "tabelas": [{"colunas": [str(c) for c in d.value.columns], "linhas": _json(d.value)} for d in at.dataframe],
            "marcas": _json(capturado.get("marcas")),
            "csv": capturado.get("csv"),
            "registros": {
                chave: {k: v for k, v in _json(r).items() if k not in volateis}
                for chave, r in (capturado.get("registros") or {}).items()
            },
            "cena": None if cena is None else _json(cena),
        }

    exemplo = rt.exemplo_desenhado()
    com_bomba = rt.exemplo_desenhado()
    com_bomba["trechos"][6].update(bomba=12.0, k=4.5, material=rt.OUTRO_MATERIAL, rugosidade=0.5)
    com_bomba["trechos"][1].update(material=list(fl.RUGOSIDADES)[3])
    material_sem_rugosidade = rt.exemplo_desenhado()
    material_sem_rugosidade["trechos"][1].update(material=rt.OUTRO_MATERIAL)
    sem_reservatorio = {"nos": [n for n in exemplo["nos"] if n["tipo"] != rt.RESERVATORIO],
                        "trechos": [t for t in exemplo["trechos"] if t["de"] not in ("n1", "n2")]}
    tubo_sem_diametro = rt.exemplo_desenhado()
    tubo_sem_diametro["trechos"][2]["diametro"] = 0.0
    no_solto = rt.exemplo_desenhado()
    no_solto["nos"].append({"id": "n7", "nome": "E", "tipo": rt.CONSUMO, "x": 1200.0, "y": 300.0,
                            "cota": 5.0, "nivel": None, "retirada": 2.0})
    casos: dict[str, dict[str, Any]] = {
        "padrao": {},
        "agua_quente_e_limites": {"rede_fluido": "Água a 60 °C", "rede_p_min": 25.0, "rede_v_max": 1.5,
                                  "rede_v_min": 0.3, "rede_p_max": 30.0},
        "fluido_informado": {"rede_fluido": fl.INFORMAR, "rede_rho": 870.0, "rede_mu": 0.012},
        "bomba_e_pecas": {"rede_dados": com_bomba},
        "material_sem_rugosidade": {"rede_dados": material_sem_rugosidade},
        "padrao_de_exemplo_no_dia": {"rede_padrao": list(rnt.PADRAO_DE_EXEMPLO), "rede_dia_passo": 15,
                                     "rede_dia_horas": 30.0},
        "vazio": {"rede_dados": {"nos": [], "trechos": []}},
        "sem_reservatorio": {"rede_dados": sem_reservatorio},
        "tubo_sem_diametro": {"rede_dados": tubo_sem_diametro},
        "no_solto": {"rede_dados": no_solto},
        "padrao_negativo": {"rede_padrao": [1.0] * 23 + [-1.0]},
    }
    saida: dict[str, Any] = {}
    for nome, estado in casos.items():
        estado = dict(estado)
        if "rede_dados" in estado:
            estado.update(rede_versao=0, rede_tabela_rev=0)
        at = rodar(estado)
        saida[nome] = {"estado": _json(estado), "tela": tela(at)}
        print(f"Rede de tubos · {nome}")

    # O dia com tanques: a mesma montagem da página (nível de agora, NA − 4 e NA + 1).
    nos, trechos, _ = rt.rede_do_desenho(exemplo, fl.RUGOSIDADES)
    fluido = rt.Fluido("Água a 20 °C", *fl.FLUIDOS_TIPICOS["Água a 20 °C"][:2])
    limites = rt.Limites(10.0, 40.0, 3.0, 0.0)
    tanques_dia = {}
    for nome, tanques, padrao in (
        ("r1_variavel", [rnt.TanqueDaRede("R1", 100.0, 42.0, 47.0)], rnt.PADRAO_DE_EXEMPLO),
        ("dois_tanques_pequenos", [rnt.TanqueDaRede("R1", 20.0, 42.0, 47.0),
                                   rnt.TanqueDaRede("R2", 15.0, 40.0, 45.0)], rnt.PADRAO_DE_EXEMPLO),
        ("tanque_que_esvazia", [rnt.TanqueDaRede("R1", 2.0, 45.5, 47.0)], rnt.PADRAO_PLANO),
    ):
        try:
            d = rnt.simular(tuple(nos), tuple(trechos), fluido, limites, tuple(tanques), tuple(padrao), 24.0, 10.0)
        except rnt.ErroDaSimulacao as erro:
            tanques_dia[nome] = {"falha": str(erro)}
            continue
        pior, veloz = d.pior_pressao(), d.maior_velocidade()
        registro = rnt.registro(d, padrao, 24.0, 10.0)
        tanques_dia[nome] = {
            "tanques": [[t.no, t.area_m2, t.nivel_min_m, t.nivel_max_m] for t in tanques],
            "padrao": list(padrao), "evento": d.evento, "status": d.status,
            "pior": _json(pior), "veloz": _json(veloz),
            "nivel_no_fim": float(d.niveis[-1, 0]),
            "verificacoes": _json([v.__dict__ for v in d.verificacoes]),
            "cena_sha256": hashlib.sha256(json.dumps(_json(rnt.cena_da_rede(exemplo, d)), sort_keys=True).encode()).hexdigest(),
            "registro": {k: v for k, v in _json(registro).items() if k not in volateis},
        }
    erros_do_dia = {
        "tanque_que_nao_e_reservatorio": rnt.problemas(nos, [rnt.TanqueDaRede("A", 10.0, 1.0, 2.0)], [1.0] * 24, 24.0, 10.0),
        "minimo_acima_do_maximo": rnt.problemas(nos, [rnt.TanqueDaRede("R1", 10.0, 50.0, 47.0)], [1.0] * 24, 24.0, 10.0),
        "nivel_fora": rnt.problemas(nos, [rnt.TanqueDaRede("R1", 10.0, 47.0, 49.0)], [1.0] * 24, 24.0, 10.0),
        "area_zero": rnt.problemas(nos, [rnt.TanqueDaRede("R1", 0.0, 42.0, 47.0)], [1.0] * 24, 24.0, 10.0),
    }
    del replace
    referencia = {
        "commit": commit,
        "pagina": {
            "exemplo": exemplo, "fluidos": _json(fl.FLUIDOS_TIPICOS), "rugosidades": _json(fl.RUGOSIDADES),
            "padrao_de_exemplo": list(rnt.PADRAO_DE_EXEMPLO), "padrao_plano": list(rnt.PADRAO_PLANO),
        },
        "casos": saida, "tanques": tanques_dia, "erros_do_dia": erros_do_dia,
    }
    alvo = DESTINO.parent / "fluidos" / "rede_de_tubos.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências da Rede de tubos: {alvo}")


def _referencias_de_circuito_fechado(origem: Path, commit: str) -> None:
    """Circuito fechado (TE-003): a página original rodada (AppTest) caso a caso. O perfil do dia é
    um ``data_editor`` que o AppTest não preenche: com o dia ligado, vale o perfil que a página põe
    (o ar de projeto em toda hora e a carga 1)."""
    import copy

    from streamlit.testing.v1 import AppTest

    from components import animacao_ui, prancheta_circuito_ui, project_tools
    from core import atualizacao_de_codigo
    from core import circuito as ci
    from core import circuito_cenas as cc

    atualizacao_de_codigo.registrar_codigo_atual()
    capturado: dict[str, Any] = {}
    prancheta = prancheta_circuito_ui.prancheta_do_circuito
    tocador = animacao_ui.tocador
    registrar = project_tools.botao_registrar_calculo
    premissas = cc.premissas

    def espia_prancheta(dados: Any, **kwargs: Any) -> Any:
        capturado["marcas"] = dados.get("marcas")
        return prancheta(dados, **kwargs)

    def espia_tocador(cena: Any, **kwargs: Any) -> Any:
        capturado["cena"] = cena
        return tocador(cena, **kwargs)

    def espia_registro(registro: Any, **kwargs: Any) -> Any:
        capturado["registro"] = registro
        return registrar(registro, **kwargs)

    def espia_premissas(r: Any) -> Any:
        capturado["premissas"] = premissas(r)
        return capturado["premissas"]

    prancheta_circuito_ui.prancheta_do_circuito = espia_prancheta
    animacao_ui.tocador = espia_tocador
    project_tools.botao_registrar_calculo = espia_registro
    cc.premissas = espia_premissas
    volateis = {"id", "criado_em", "atualizado_em"}

    def rodar(estado: Mapping[str, Any]) -> Any:
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=300)
        at.run()
        at.switch_page("app_pages/circuito_fechado.py")
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        capturado.clear()
        at.run()
        if at.exception:
            raise SystemExit(f"A página quebrou: {[str(e.value) for e in at.exception]}")
        return at

    def tela(at: Any) -> dict[str, Any]:
        registro = capturado.get("registro")
        return {
            "metricas": [[m.label, m.value] for m in at.metric],
            "erros": [e.value for e in at.error],
            "sucessos": [s.value for s in at.success],
            "avisos": [w.value for w in at.warning],
            "tabelas": [{"colunas": [str(c) for c in d.value.columns], "linhas": _json(d.value)} for d in at.dataframe],
            "marcas": _json(capturado.get("marcas")),
            "cena": _json(capturado.get("cena")),
            "premissas": capturado.get("premissas"),
            "registro": None if registro is None else {k: v for k, v in _json(registro).items() if k not in volateis},
        }

    def mudar(**por_id: dict[str, Any]) -> dict[str, Any]:
        d = copy.deepcopy(ci.exemplo_desenhado())
        for item in [*d["nos"], *d["trechos"]]:
            item.update(por_id.get(item["id"], {}))
        return d

    vazio_de_bomba = ci.exemplo_desenhado()
    vazio_de_bomba["trechos"] = [t for t in vazio_de_bomba["trechos"] if t["tipo"] != ci.BOMBA]
    casos: dict[str, dict[str, Any]] = {
        "padrao": {},
        "glicol_e_ar_quente": {"circ_fluido": list(ci.FLUIDOS)[2], "circ_t_ar": 38.0},
        "duracao_informada": {"circ_dur_modo": "Informar (h)", "circ_dur": 0.5},
        "dia_constante": {"circ_dia": True},
        "pressao_minima_alta": {"circ_pmin": 2.0, "circ_vmax": 1.5},
        "liga_desliga_e_tubo_que_perde_calor": {"circ_dados": mudar(
            t10={"controle": ci.LIGA_DESLIGA, "t_ajuste": 33.0},
            t2={"perde_calor": True, "isolamento_mm": 0.0, "comprimento": 40.0},
        )},
        "chiller_no_lugar_do_dry_cooler": {"circ_dados": mudar(t10={
            "tipo": ci.CHILLER, "nome": "Chiller", "capacidade_kW": 70.0, "t_ajuste": 20.0, "cop": 3.2,
            "volume_L": 30.0, "dp_kPa": 30.0, "q_nominal_m3h": 12.0,
        })},
        "bomba_desligada": {"circ_dados": mudar(t1={"ligada": False})},
        "sem_bomba": {"circ_dados": vazio_de_bomba},
        "tubo_sem_diametro": {"circ_dados": mudar(t3={"diametro_mm": 0.0})},
        "vazio": {"circ_dados": {"nos": [], "trechos": []}},
    }
    saida: dict[str, Any] = {}
    for nome, estado in casos.items():
        estado = dict(estado)
        if "circ_dados" in estado:
            estado.update(circ_versao=0, circ_tabela_rev=0)
        at = rodar(estado)
        saida[nome] = {"estado": _json(estado), "tela": tela(at)}
        print(f"Circuito fechado · {nome}")
    referencia = {"commit": commit, "pagina": {"exemplo": ci.exemplo_desenhado(), "fluidos": list(ci.FLUIDOS)},
                  "casos": saida}
    alvo = DESTINO.parent / "termica" / "circuito_fechado.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências do Circuito fechado: {alvo}")


def _referencias_de_calor_no_tempo(origem: Path, commit: str) -> None:
    """Calor no tempo (TE-004): a página original rodada (AppTest) caso a caso, as duas abas. A
    seção desenhada vem do esboço de um modelo (as partes que a página Desenhar seção deixaria)."""
    from streamlit.testing.v1 import AppTest

    from components import animacao_ui, desenhar_secao_ui, project_tools
    from core import atualizacao_de_codigo
    from core import calor_na_secao as cs
    from core import calor_no_tempo as ct
    from core import esboco as eb
    from core import esboco_regioes as er
    from core import secao_desenhada as sd

    atualizacao_de_codigo.registrar_codigo_atual()
    capturado: dict[str, Any] = {}
    tocador = animacao_ui.tocador
    registrar = project_tools.botao_registrar_calculo
    hipoteses_peca, hipoteses_secao = ct.hipoteses, cs.hipoteses

    def espia_tocador(cena: Any, *, key: str, **kwargs: Any) -> Any:
        capturado[f"cena_{key}"] = cena
        return tocador(cena, key=key, **kwargs)

    def espia_registro(registro: Any, *, key: str, **kwargs: Any) -> Any:
        capturado[f"registro_{key}"] = registro
        return registrar(registro, key=key, **kwargs)

    def espia_hip_peca(r: Any) -> Any:
        capturado["hipoteses_peca"] = hipoteses_peca(r)
        return capturado["hipoteses_peca"]

    def espia_hip_secao(r: Any) -> Any:
        capturado["hipoteses_secao"] = hipoteses_secao(r)
        return capturado["hipoteses_secao"]

    animacao_ui.tocador = espia_tocador
    project_tools.botao_registrar_calculo = espia_registro
    ct.hipoteses = espia_hip_peca
    cs.hipoteses = espia_hip_secao
    volateis = {"id", "criado_em", "atualizado_em"}

    def aba(at: Any, i: int, chave: str) -> dict[str, Any]:
        t = at.tabs[i]
        registro = capturado.get(f"registro_registrar_calor_{chave}")
        return {
            "metricas": [[m.label, m.value] for m in t.metric],
            "erros": [e.value for e in t.error],
            "avisos": [w.value for w in t.warning],
            "infos": [x.value for x in t.info],
            "legendas": [c.value for c in t.caption],
            "tabelas": [{"colunas": [str(c) for c in d.value.columns], "linhas": _json(d.value)} for d in t.dataframe],
            "selects": {s.key: {"opcoes": list(s.options), "valor": s.value} for s in t.selectbox if s.key},
            "cena": _json(capturado.get("cena_cnt_tocador" if chave == "peca" else "cena_cns_tocador")),
            "hipoteses": capturado.get(f"hipoteses_{chave}"),
            "registro": None if registro is None else {k: v for k, v in _json(registro).items() if k not in volateis},
        }

    def esboco_do_modelo(modelo_id: str, medidas: dict[str, float]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        esboco = dict(eb.esboco_das_partes(sd.partes_do_modelo(modelo_id, medidas)).como_dicionario())
        regioes = er.Regioes(eb.Sistema(eb.esboco_de_dicionario(esboco)))
        return esboco, [p.como_dicionario() for p in regioes.partes(regioes.q_base)]

    esboco_i, partes_i = esboco_do_modelo("i", {"d": 200.0, "bf": 100.0, "tf": 10.0, "tw": 6.0})
    casos: dict[str, tuple[str, dict[str, Any]]] = {
        "padrao": ("peca", {}),
        "parede": ("peca", {"cnt_forma": "Parede plana"}),
        "tubo_oco": ("peca", {"cnt_di": 60.0}),
        "esfera_com_alvo_e_prazo": ("peca", {"cnt_forma": "Esfera", "cnt_alvo": 100.0, "cnt_ponto": "Centro",
                                             "cnt_prazo": 10.0}),
        "alvo_que_nao_chega": ("peca", {"cnt_alvo": 400.0, "cnt_ponto": "Superfície"}),
        "material_informado": ("peca", {"cnt_material": "Informar", "cnt_k": 1.2, "cnt_rho": 2300.0, "cnt_cp": 880.0}),
        "temperatura_e_fluxo_na_parede": ("peca", {
            "cnt_forma": "Parede plana", "cnt_fa_tipo": "Temperatura fixa na face",
            "cnt_fb_tipo": "Fluxo de calor que entra",
        }),
        "duracao_informada": ("peca", {"cnt_modo": "Informar o tempo", "cnt_dur": 5.0, "cnt_dur_u": "h"}),
        "peca_isolada": ("peca", {"cnt_fb_tipo": "Isolada"}),
        "esquenta_por_igual": ("peca", {"cnt_d": 10.0, "cnt_fb_h": 10.0, "cnt_material": list(ct.MATERIAIS)[5]}),
        "secao_padrao": ("secao", {}),
        "secao_barra_sem_furo": ("secao", {"cns_origem": "Barra redonda"}),
        "secao_com_alvo_e_ar": ("secao", {"cns_alvo": 100.0, "cns_furo_h": 500.0, "cns_fora_tipo": "Isolada"}),
        "secao_desenhada": ("secao", {"cns_origem": "A seção desenhada na página Desenhar seção",
                                      desenhar_secao_ui.PARTES_ESBOCO: partes_i}),
        "secao_medida_invalida": ("secao", {"cns_m_tubo_circ_t": 90.0}),
    }
    saida: dict[str, Any] = {}
    for nome, (qual, estado) in casos.items():
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=300)
        at.run()
        at.switch_page("app_pages/calor_no_tempo.py")
        if desenhar_secao_ui.PARTES_ESBOCO in estado:
            at.session_state[desenhar_secao_ui.PARTES_ESBOCO] = estado[desenhar_secao_ui.PARTES_ESBOCO]
            at.run()
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        capturado.clear()
        at.run()
        if at.exception:
            raise SystemExit(f"A página quebrou em {nome}: {[str(e.value) for e in at.exception]}")
        guardado = {k: v for k, v in estado.items() if k != desenhar_secao_ui.PARTES_ESBOCO}
        if nome == "secao_desenhada":
            guardado["esboco"] = esboco_i
        saida[nome] = {"aba": qual, "estado": _json(guardado),
                       "tela": aba(at, 0 if qual == "peca" else 1, qual)}
        print(f"Calor no tempo · {nome}")
    referencia = {"commit": commit, "pagina": {"materiais": list(ct.MATERIAIS)}, "casos": saida}
    alvo = DESTINO.parent / "termica" / "calor_no_tempo.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências do Calor no tempo: {alvo}")


def _referencias_de_tanques_e_linhas(origem: Path, commit: str) -> None:
    """Tanques e linhas no tempo (FL-003): a página original rodada (AppTest), as quatro abas."""
    from streamlit.testing.v1 import AppTest

    from components import animacao_ui, project_tools
    from core import atualizacao_de_codigo
    from core import linha_no_tempo as ln
    from core import tanque_no_tempo as tq

    atualizacao_de_codigo.registrar_codigo_atual()
    capturado: dict[str, Any] = {}
    tocador = animacao_ui.tocador
    registrar = project_tools.botao_registrar_calculo

    def espia_tocador(cena: Any, *, key: str, **kwargs: Any) -> Any:
        capturado[f"cena_{key}"] = cena
        return tocador(cena, key=key, **kwargs)

    def espia_registro(registro: Any, *, key: str, **kwargs: Any) -> Any:
        capturado[f"registro_{key}"] = registro
        return registrar(registro, key=key, **kwargs)

    def espiar(modulo: Any, nome: str) -> None:
        original = getattr(modulo, nome)

        def espia(r: Any) -> Any:
            capturado[nome] = original(r)
            return capturado[nome]

        setattr(modulo, nome, espia)

    animacao_ui.tocador = espia_tocador
    project_tools.botao_registrar_calculo = espia_registro
    for modulo, nome in ((tq, "hipoteses_do_nivel"), (tq, "hipoteses_dos_vasos"), (tq, "hipoteses_termicas"),
                         (ln, "hipoteses_da_partida"), (ln, "hipoteses_do_tubo")):
        espiar(modulo, nome)
    volateis = {"id", "criado_em", "atualizado_em"}
    #: aba: índice da aba, tocador, botão de registro e as hipóteses.
    abas = {
        "nivel": (0, "tqn_tocador", "registrar_tanque_nivel", "hipoteses_do_nivel"),
        "vasos": (0, "tqn_vasos_tocador", "registrar_vasos", "hipoteses_dos_vasos"),
        "termico": (1, "tqt_tocador", "registrar_tanque_termico", "hipoteses_termicas"),
        "partida": (2, "lnp_tocador", "registrar_partida_linha", "hipoteses_da_partida"),
        "tubo": (3, "lnt_tocador", "registrar_tubo_aquecendo", "hipoteses_do_tubo"),
    }

    def aba(at: Any, qual: str) -> dict[str, Any]:
        i, cena, botao, hipoteses = abas[qual]
        t = at.tabs[i]
        registro = capturado.get(f"registro_{botao}")
        return {
            "metricas": [[m.label, m.value] for m in t.metric],
            "erros": [e.value for e in t.error],
            "avisos": [w.value for w in t.warning],
            "legendas": [c.value for c in t.caption],
            "tabelas": [{"colunas": [str(c) for c in d.value.columns], "linhas": _json(d.value)} for d in t.dataframe],
            "cena": _json(capturado.get(f"cena_{cena}")),
            "hipoteses": capturado.get(hipoteses),
            "registro": None if registro is None else {k: v for k, v in _json(registro).items() if k not in volateis},
        }

    vasos = "Tubo para outro tanque (vasos comunicantes)"
    casos: dict[str, tuple[str, dict[str, Any]]] = {
        "nivel_padrao": ("nivel", {}),
        "retangular_com_entrada": ("nivel", {"tqn_forma": "Retangular", "tqn_qe": 2.0}),
        "horizontal_com_tubo": ("nivel", {"tqn_forma": "Cilíndrico horizontal", "tqn_saida": "Tubo saindo do fundo",
                                          "tqn_mat": "Aço galvanizado"}),
        "bomba_com_alvo": ("nivel", {"tqn_saida": "Bomba de vazão fixa", "tqn_alvo": 1.0}),
        "so_enche": ("nivel", {"tqn_saida": "Nenhuma (só enche)", "tqn_qe": 5.0}),
        "alvo_que_nao_chega": ("nivel", {"tqn_qe": 3.0, "tqn_alvo": 0.2}),
        "nivel_acima_da_altura": ("nivel", {"tqn_h0": 5.0}),
        "vasos": ("vasos", {"tqn_saida": vasos}),
        "vasos_com_cota": ("vasos", {"tqn_saida": vasos, "tqn_z2": 1.0, "tqn_n2": 0.5, "tqn_modo": "Informar o tempo",
                                     "tqn_dur": 10.0}),
        "termico_padrao": ("termico", {}),
        "serpentina_com_alvo": ("termico", {"tqt_aq": "Serpentina ou camisa", "tqt_alvo": 80.0}),
        "liquido_informado_e_vazao": ("termico", {"tqt_liq": "Informar", "tqt_aq": "Nenhum", "tqt_m": 0.1, "tqt_te": 50.0}),
        "termico_duracao_informada": ("termico", {"tqt_modo": "Informar o tempo", "tqt_dur": 2.0, "tqt_dur_u": "h"}),
        "partida_padrao": ("partida", {}),
        "ligar_a_bomba": ("partida", {"lnp_evento": "Ligar a bomba"}),
        "valvula_com_bomba": ("partida", {"lnp_bomba_valvula": True, "lnp_z": 5.0}),
        "subida_sem_bomba": ("partida", {"lnp_z": -5.0, "lnp_l": 50.0}),
        "tubo_padrao": ("tubo", {}),
        "tubo_com_alvo_e_prazo": ("tubo", {"lnt_alvo": 50.0, "lnt_prazo": 5.0}),
        "tubo_alvo_acima_do_regime": ("tubo", {"lnt_alvo": 59.5}),
        "tubo_isolado": ("tubo", {"lnt_iso": 20.0, "lnt_mat": "Cobre puro"}),
    }
    saida: dict[str, Any] = {}
    for nome, (qual, estado) in casos.items():
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=300)
        at.run()
        at.switch_page("app_pages/tanques_e_linhas.py")
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        capturado.clear()
        at.run()
        if at.exception:
            raise SystemExit(f"A página quebrou em {nome}: {[str(e.value) for e in at.exception]}")
        saida[nome] = {"aba": qual, "estado": _json(estado), "tela": aba(at, qual)}
        print(f"Tanques e linhas · {nome}")
    referencia = {"commit": commit, "casos": saida}
    alvo = DESTINO.parent / "fluidos" / "tanques_e_linhas.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps(referencia, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Referências de Tanques e linhas: {alvo}")


def _referencias_de_pagina_padrao(
    origem: Path, commit: str, pagina: str, destino: str, casos: dict[str, dict[str, Any]]
) -> None:
    """Uma página do molde ``components/pagina_padrao`` rodada no original (AppTest): os campos
    pela ``session_state``; da tela, as métricas, a frase, os avisos, as tabelas, os erros, os
    desenhos (os ``Desenho2D`` que vão ao ``svg_da_cena``), as barras do gráfico e o registro."""
    from streamlit.testing.v1 import AppTest

    from components import cena_3d_svg, pagina_padrao, project_tools
    from core import atualizacao_de_codigo, graficos_memorial
    from core import cena_3d as c3

    atualizacao_de_codigo.registrar_codigo_atual()
    capturado: dict[str, Any] = {}
    svg_original = cena_3d_svg.svg_da_cena
    registrar = pagina_padrao.botao_registrar_calculo
    grafico = graficos_memorial.grafico_das_verificacoes

    def espia_svg(desenho: Any) -> Any:
        capturado.setdefault("desenhos", []).append(c3.desenho_para_dicionario(desenho))
        return svg_original(desenho)

    def espia_registro(registro: Any, **kwargs: Any) -> Any:
        capturado["registro"] = registro
        return registrar(registro, **kwargs)

    def espia_grafico(itens: Any, **kwargs: Any) -> Any:
        capturado["grafico"] = [list(i) for i in itens]
        return grafico(itens, **kwargs)

    cena_3d_svg.svg_da_cena = espia_svg
    if pagina == "escada_marinheiro":
        project_tools.botao_registrar_calculo = espia_registro
    pagina_padrao.botao_registrar_calculo = espia_registro
    graficos_memorial.grafico_das_verificacoes = espia_grafico
    volateis = {"id", "criado_em", "atualizado_em"}
    saida: dict[str, Any] = {}
    for nome, estado in casos.items():
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=300)
        at.run()
        at.switch_page(f"app_pages/{pagina}.py")
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        capturado.clear()
        at.run()
        if at.exception:
            raise SystemExit(f"A página quebrou em {nome}: {[str(e.value) for e in at.exception]}")
        registro = capturado.get("registro")
        saida[nome] = {"estado": _json(estado), "tela": {
            "metricas": [[m.label, m.value] for m in at.metric],
            "erros": [e.value for e in at.error],
            "avisos": [w.value for w in at.warning],
            "sucessos": [s.value for s in at.success],
            "markdown": [m.value for m in at.markdown],
            "tabelas": [{"colunas": [str(c) for c in d.value.columns], "linhas": _json(d.value)} for d in at.dataframe],
            "desenhos": _json(capturado.get("desenhos", [])),
            "grafico": _json(capturado.get("grafico")),
            "registro": None if registro is None else {k: v for k, v in _json(registro).items() if k not in volateis},
        }}
        print(f"{pagina} · {nome}")
    alvo = DESTINO.parent / "metalica" / f"{destino}.json"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(json.dumps({"commit": commit, "pagina": pagina, "casos": saida}, ensure_ascii=False, indent=1) + "\n",
                    encoding="utf-8")
    print(f"Referências de {pagina}: {alvo}")


CASOS_DA_CONTENCAO: dict[str, dict[str, Any]] = {
    "padrao": {},
    "pilar": {"cl_caso": "Pilar ou barra comprimida (translação)"},
    "pilar_varias_barras_e_lq": {"cl_caso": "Pilar ou barra comprimida (translação)", "cl_barras": 3, "cl_n": 4,
                                 "cl_L_q": 3000.0, "cl_N_Sd": 1500.0},
    "translacao_inflexao_tirante": {"cl_curvatura_reversa": True, "cl_trabalho": "Só tração (tirante, barra redonda)",
                                    "cl_angulo": 30.0, "cl_k_ligacao": 5.0, "cl_aco_br": "ASTM A572 Gr 50"},
    "translacao_barra_fraca": {"cl_A_br": 60.0, "cl_r_br": 2.0, "cl_L_br": 4000.0, "cl_M_Sd": 600.0},
    "torcao_nodal": {"cl_caso": "Viga — contenção de torção (nodal)"},
    "torcao_beta_informado_sem_enrijecedor": {"cl_caso": "Viga — contenção de torção (nodal)",
                                              "cl_beta_tipo": "Rigidez à rotação informada", "cl_beta": 200.0,
                                              "cl_t_st": 0.0, "cl_par_de_enrijecedores": False},
    "torcao_curvatura_simples": {"cl_caso": "Viga — contenção de torção (nodal)",
                                 "cl_beta_tipo": "Viga transversal em curvatura simples (β = 2·E·I/S)", "cl_Cb": 1.3},
    "torcao_continua": {"cl_caso": "Viga — contenção de torção contínua", "cl_beta": 2000.0},
    "perfil_i_laminado": {"cl_familia": "I laminado"},
    "w_outra_bitola_e_campos_escondidos": {"cl_perfil_W": "W 530 x 72,0", "cl_n": 7, "cl_beta": 1.0, "cl_t_st": 0.0,
                                           "cl_N_Sd": 5000.0, "cl_Cb": 2.5},
    "torcao_informada_com_transversal_escondida": {"cl_caso": "Viga — contenção de torção (nodal)",
                                                   "cl_beta_tipo": "Rigidez à rotação informada", "cl_I_transversal": 1.0,
                                                   "cl_A_br": 1.0, "cl_M_Rd_ligacao": 3.0},
    "soldado": {"cl_familia": "Soldado (informar)", "cl_d": 600.0, "cl_bf": 250.0, "cl_tf": 16.0, "cl_tw": 8.0},
    "soldado_impossivel": {"cl_familia": "Soldado (informar)", "cl_d": 20.0, "cl_tf": 12.5},
}


def _referencias_do_botao_da_contencao(origem: Path, commit: str) -> None:
    """Flambagem de colunas → "Verificar a barra de travamento": o que o botão deixa na sessão
    (as chaves ``cl_*``) para a Contenção lateral, nos casos com travamentos da referência da coluna."""
    from streamlit.testing.v1 import AppTest

    from components import column_ui as ui
    from core import atualizacao_de_codigo
    from core import column_buckling as cb
    from core import material_catalog as mat
    from core import perfis_compostos as pc

    atualizacao_de_codigo.registrar_codigo_atual()
    material = next(n for n in mat.listar_nomes() if (mat.obter_material(n).get("Sy_MPa") or 0) > 0)
    saida: dict[str, Any] = {}
    for nome, estado in _casos_de_flambagem(ui, cb, pc, material).items():
        at = AppTest.from_file(str(origem / "app.py"), default_timeout=240)
        at.run()
        at.switch_page("app_pages/flambagem_colunas.py")
        for chave, valor in estado.items():
            at.session_state[chave] = valor
        at.run()
        botoes = [b for b in at.button if b.key == "col_ir_contencao"]
        if not botoes:
            continue
        botoes[0].click()
        at.run()
        saida[nome] = {k: at.session_state[k] for k in ("cl_caso", "cl_N_Sd", "cl_L_b", "cl_n")}
        print(f"botão da contenção · {nome}")
    alvo = DESTINO.parent / "metalica" / "botao_da_contencao.json"
    alvo.write_text(json.dumps({"commit": commit, "casos": _json(saida)}, ensure_ascii=False, indent=1) + "\n",
                    encoding="utf-8")
    print(f"Referências do botão: {alvo}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--origem", type=Path, required=True)
    parser.add_argument("--modelo", action="append", default=[], help="só estes modelos")
    parser.add_argument("--editor-formula", action="store_true", help="só as edições de fórmula")
    parser.add_argument("--editor-eixo", action="store_true", help="só as edições do eixo")
    parser.add_argument("--casos-de-carga", action="store_true", help="só a edição de casos")
    parser.add_argument("--explorar", action="store_true", help="só as curvas da aba Explorar")
    parser.add_argument("--buscas", action="store_true", help="só a busca em faixas e no catálogo")
    parser.add_argument("--comparacao", action="store_true", help="só a comparação de montagens")
    parser.add_argument("--conjuntos", action="store_true", help="só as operações de conjuntos")
    parser.add_argument("--relatorios", action="store_true", help="só os relatórios Word e Excel")
    parser.add_argument("--historico", action="store_true", help="só as mensagens de Desfazer e Refazer")
    parser.add_argument("--analise-desenho", action="store_true", help="só as marcas da Análise sobre desenho")
    parser.add_argument("--secoes", action="store_true", help="só os modelos de Desenhar seção")
    parser.add_argument("--secoes-tela", action="store_true", help="só as funções da tela de seção")
    parser.add_argument("--secoes-memorial", action="store_true", help="só o Word e o PNG da seção")
    parser.add_argument("--secoes-teste", action="store_true", help="só o Testar o desenho da seção")
    parser.add_argument("--secoes-tensoes", action="store_true", help="só as tensões da seção")
    parser.add_argument("--secoes-entradas", action="store_true", help="só catálogo, DXF e salvar da seção")
    parser.add_argument("--projeto-documentos", action="store_true", help="só os fluxos de projeto e documentos")
    parser.add_argument("--bibliotecas", action="store_true", help="só as ferramentas de bibliotecas")
    parser.add_argument("--cargas-e-vento", action="store_true", help="só o módulo Cargas e vento")
    parser.add_argument("--modelo-estrutural", action="store_true", help="só o módulo Modelo estrutural")
    parser.add_argument("--ligacoes-metalicas", action="store_true", help="só Ligações e bases")
    parser.add_argument("--fadiga-incendio", action="store_true", help="só Fadiga e incêndio")
    parser.add_argument("--maquinas", action="store_true", help="só Elementos de máquinas")
    parser.add_argument("--analises", action="store_true", help="só Análises avançadas")
    parser.add_argument("--viga-de-piso", action="store_true", help="só Vigas de piso (Estrutura metálica)")
    parser.add_argument("--rede-de-tubos", action="store_true", help="só Rede de tubos (página rodada)")
    parser.add_argument("--botao-da-contencao", action="store_true", help="só o botão da coluna para a Contenção lateral")
    parser.add_argument("--barras-e-vigas", action="store_true", help="páginas de vigas do molde padrão")
    parser.add_argument("--contencao-lateral", action="store_true", help="só Contenção lateral (página rodada)")
    parser.add_argument("--tanques-e-linhas", action="store_true", help="só Tanques e linhas (página rodada)")
    parser.add_argument("--calor-no-tempo", action="store_true", help="só Calor no tempo (página rodada)")
    parser.add_argument("--circuito-fechado", action="store_true", help="só Circuito fechado (página rodada)")
    parser.add_argument("--flambagem-colunas", action="store_true", help="só Flambagem de colunas (página rodada)")
    parser.add_argument(
        "--parte", choices=("solidos", "fluidos", "termico", "processos"), default="solidos",
        help="a parte do Montador dos modelos (fluidos, térmico e processos vão para montador_<parte>)",
    )
    args = parser.parse_args(argv)
    origem = args.origem.resolve()

    temporaria = Path(tempfile.mkdtemp(prefix="gbenger-referencias-"))
    os.environ["MECANICA_TOOLKIT_DB"] = str(temporaria / "projetos.sqlite3")
    for variavel in list(os.environ):
        if variavel.startswith("MECANICA_TOOLKIT_GITHUB") or variavel == "MECANICA_TOOLKIT_SENHA":
            del os.environ[variavel]
    os.chdir(origem)
    sys.path.insert(0, str(origem))

    if args.analises:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_analises(commit)
        return 0

    if args.maquinas:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_maquinas(commit)
        return 0

    if args.fadiga_incendio:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_fadiga_incendio(commit)
        return 0

    if args.ligacoes_metalicas:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_ligacoes_metalicas(commit)
        return 0

    if args.modelo_estrutural:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_modelo(commit)
        return 0

    if args.cargas_e_vento:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_acoes(commit)
        return 0

    if args.rede_de_tubos:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_rede_de_tubos(origem, commit)
        return 0

    if args.botao_da_contencao:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_do_botao_da_contencao(origem, commit)
        return 0

    if args.barras_e_vigas:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        variacoes = {
            "forcas_localizadas": {"fl_comprimento_destravado": 3600.0},
            "monovia": {"mo_capacidade": 40.0},
            "viga_mista": {"vmx_L": 6700.0},
            "aberturas_alma": {"ab_q": 45.0},
            "tercas": {"tc_L": 3600.0},
        }
        for pagina, variacao in variacoes.items():
            _referencias_de_pagina_padrao(origem, commit, pagina, pagina, {"padrao": {}, "variacao": variacao})
        _referencias_de_pagina_padrao(origem, commit, "escada_marinheiro", "escada_marinheiro", {
            "padrao": {},
            "lances_e_arcos": {"em_altura": 12.0, "em_lances": 2,
                "em_tipo_gaiola": "Arcos próximos com barra de sustentação (13.1 b)"},
            "sem_gaiola": {"em_altura": 3.0, "em_gaiola": False},
        })
        return 0
    if args.contencao_lateral:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_pagina_padrao(origem, commit, "contencao_lateral", "contencao_lateral", CASOS_DA_CONTENCAO)
        return 0

    if args.tanques_e_linhas:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_tanques_e_linhas(origem, commit)
        return 0

    if args.calor_no_tempo:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_calor_no_tempo(origem, commit)
        return 0

    if args.circuito_fechado:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_circuito_fechado(origem, commit)
        return 0

    if args.flambagem_colunas:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_flambagem_colunas(origem, commit)
        return 0

    if args.viga_de_piso:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_viga_de_piso(commit)
        return 0

    if args.bibliotecas:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_bibliotecas(commit)
        return 0

    if args.projeto_documentos:
        commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
        _referencias_de_projeto(commit)
        return 0

    from streamlit.testing.v1 import AppTest

    from components import montador_ui as mu
    from core import atualizacao_de_codigo
    from core import montador_registro as rg
    from core.montador_modelos import PARTE_SOLIDOS as p

    # Como o conftest.py do original: sem isto, o app.py trataria os módulos já importados aqui
    # como velhos e os reimportaria (core/atualizacao_de_codigo.py), e a página e as funções
    # passariam a usar duas cópias das mesmas classes do núcleo.
    atualizacao_de_codigo.registrar_codigo_atual()

    commit = os.popen(f'git -C "{origem}" rev-parse HEAD').read().strip()
    if args.editor_formula:
        _editor_de_formula(mu, commit)
        return 0
    if args.editor_eixo:
        _editor_de_eixo(mu, commit)
        return 0
    if args.casos_de_carga:
        _casos_de_carga(mu, commit)
        return 0
    if args.explorar:
        _curvas_de_exploracao(mu, commit)
        return 0
    if args.buscas:
        _referencias_de_busca(mu, commit)
        return 0
    if args.comparacao:
        _referencias_de_comparacao(mu, commit)
        return 0
    if args.conjuntos:
        _referencias_de_conjuntos(mu, commit)
        return 0
    if args.relatorios:
        _referencias_dos_relatorios(mu, commit)
        return 0
    if args.historico:
        _referencias_do_historico(mu, commit)
        return 0
    if args.analise_desenho:
        _referencias_de_analise(commit)
        return 0
    if args.secoes:
        _referencias_das_secoes(commit)
        return 0
    if args.secoes_tela:
        _referencias_da_tela_de_secoes(commit)
        return 0
    if args.secoes_memorial:
        _referencias_do_memorial_de_secao(commit)
        return 0
    if args.secoes_teste:
        _referencias_do_teste_de_secao(commit)
        return 0
    if args.secoes_tensoes:
        _referencias_das_tensoes_de_secao(commit)
        return 0
    if args.secoes_entradas:
        _referencias_das_entradas_de_secao(commit)
        return 0
    from core import montador_modelos as mm

    p = {"solidos": p, "fluidos": mm.PARTE_FLUIDOS, "termico": mm.PARTE_TERMICA,
         "processos": mm.PARTE_PROCESSOS}[args.parte]
    destino = DESTINO if args.parte == "solidos" else DESTINO.parent / f"montador_{args.parte}"
    destino.mkdir(parents=True, exist_ok=True)
    EXEMPLOS.mkdir(parents=True, exist_ok=True)
    nomes = args.modelo or [m.nome for m in p.modelos]

    at = AppTest.from_file(str(origem / "app.py"), default_timeout=240)
    at.run()
    at.switch_page(f"app_pages/{p.modulo_id}.py").run()
    if at.exception:
        raise SystemExit(f"A página do Montador não abriu: {[str(e.value) for e in at.exception]}")
    for nome in nomes:
        if at.session_state[p.k("modelo_atual")] != nome:
            at.selectbox(key=p.k("modelo")).set_value(nome).run()
        if at.exception:
            raise SystemExit(f"{nome}: {[str(e.value) for e in at.exception]}")
        pagina = _da_pagina(at, p.prefixo)
        streamlit_original = mu.st
        try:
            funcoes = _das_funcoes(mu, pagina["estado"], p)
        finally:
            mu.st = streamlit_original
        referencia = {
            "formato": "gbenger-studio/referencia-montador/v1",
            "origem": {"repositorio": "fologyia/engenering", "commit": commit},
            "parte": p.prefixo,
            "modelo": nome,
            "pagina": pagina,
            "funcoes": funcoes,
        }
        slug = _slug(nome)
        (destino / f"{slug}.json").write_text(
            json.dumps(referencia, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
        if args.parte == "solidos":
            (EXEMPLOS / f"{slug}.montagem.json").write_bytes(rg.em_json(funcoes["documento"]))
        resposta = funcoes.get("texto_da_resposta") or funcoes["situacao"]["titulo"]
        print(f"{nome}: {resposta}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
