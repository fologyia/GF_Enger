"""Desenhar seção: a parte de conta da tela, extraída de ``components/desenhar_secao_ui.py``.

Origem: ``fologyia/engenering@7d2e5b2``. Cada função leva no docstring a função de origem. O que a
tela guardava em ``st.session_state`` (o esboço, as partes, os problemas) chega aqui como
argumento; o que ela desenhava (cartões, tabelas) volta como dados com o mesmo conteúdo.

Os números vêm de dois motores do núcleo, e a resposta diz qual gerou cada valor:

* **exato** (``core/esboco_regioes.py``, teorema de Green nos contornos): área, centroide e
  inércias — o que a página usava em "Testar o desenho" e o Montador usa;
* **malha** (``core/secao_desenhada.py``): os cartões, a tabela de propriedades, J, Cw, centro de
  cisalhamento — o que a página mostrava nos cartões e gravava no catálogo.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from functools import lru_cache
from typing import Any

import numpy as np

from core import esboco as eb
from core import esboco_regioes as er
from core import secao_desenhada as sd
from core import secao_relatorio as sr

MOTOR_EXATO = "exato"
MOTOR_MALHA = "malha"


def esboco_vazio() -> dict[str, Any]:
    """``_esboco_vazio`` (linha 97)."""
    return dict(eb.Esboco({eb.ORIGEM: (0.0, 0.0)}).como_dicionario())


def derivar_partes(esboco: Mapping[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """``_derivar_partes`` (linha 111): as partes e os problemas que saem do esboço."""
    partes: list[dict[str, Any]] = []
    problemas: list[dict[str, Any]] = []
    try:
        lido = eb.esboco_de_dicionario(esboco)
        regioes = er.Regioes(eb.Sistema(lido))
        for problema in regioes.problemas:
            if problema.tipo == "vazio" and not lido.curvas:
                continue
            problemas.append({"mensagem": problema.mensagem, "onde": problema.onde})
        if regioes.ok:
            partes = [p.como_dicionario() for p in regioes.partes(regioes.q_base)]
    except (eb.ErroDeEsboco, er.ErroDeRegiao, sd.ErroDeSecao, ValueError) as erro:
        problemas.append({"mensagem": str(erro), "onde": None})
    return partes, problemas


def medidas(modelo: sd.Modelo, valores: Mapping[str, float] | None = None) -> dict[str, float]:
    """``_medidas`` (linha 147): o valor digitado de cada medida, ou o padrão do modelo."""
    valores = valores or {}
    return {m.chave: float(valores.get(m.chave, m.padrao)) for m in modelo.medidas}


def esboco_do_modelo(modelo_id: str, valores: Mapping[str, float] | None = None) -> dict[str, Any]:
    """``_aplicar_modelo`` (linha 154): o esboço de um modelo pronto com as medidas dadas.

    Levanta ``sd.ErroDeSecao`` com a mensagem que a tela mostrava (``ERRO_MODELO``).
    """
    modelo = sd.MODELOS_POR_ID.get(modelo_id)
    if modelo is None:
        raise sd.ErroDeSecao(f"Modelo de seção desconhecido: {modelo_id}.")
    partes = sd.partes_do_modelo(modelo.id, medidas(modelo, valores))
    return dict(eb.esboco_das_partes(partes).como_dicionario())


def impressao(partes: Sequence[Mapping[str, Any]]) -> str:
    """``_impressao`` (linha 343)."""
    return json.dumps(list(partes), sort_keys=True)


@lru_cache(maxsize=64)
def analisar(impressao_: str) -> sd.Analise:
    """``_analisar`` (linha 348), com o mesmo cache por impressão das partes."""
    return sd.analisar(sd.partes_de_lista(json.loads(impressao_)))


def numero(valor: float, casas: int = 1) -> str:
    """``_numero`` (linha 359): 1.234,5."""
    return f"{valor:,.{casas}f}".replace(",", "§").replace(".", ",").replace("§", ".")


def marcas(analise: sd.Analise | None) -> dict[str, Any] | None:
    """``_marcas`` (linha 394): o centro de gravidade, o de cisalhamento e os eixos no desenho."""
    if analise is None:
        return None
    p = analise.prop
    tamanho = max(p.largura, p.altura)
    return {
        "xc": p.xc,
        "yc": p.yc,
        "xs": p.xc + p.x_s,
        "ys": p.yc + p.y_s,
        "angulo": p.angulo,
        "girado": p.eixos_girados,
        "mostrar_cc": p.pedacos == 1 and float(abs(p.x_s) + abs(p.y_s)) > 0.01 * tamanho,
    }


def quadro(analise: sd.Analise, forma: sd.Forma) -> dict[str, Any]:
    """``_quadro`` (linha 410): o selo da forma, os oito cartões e os alertas."""
    p = analise.prop
    valores = (
        ("Área", numero(p.area / 100, 2), "cm²", "Área da figura final, sem contar sobreposições."),
        ("Massa", numero(p.massa(), 2), "kg/m", "Massa por metro, com aço de 7850 kg/m³."),
        ("Ix", numero(p.ix / 1e4), "cm⁴", "Inércia em torno do eixo horizontal que passa por G."),
        ("Iy", numero(p.iy / 1e4), "cm⁴", "Inércia em torno do eixo vertical que passa por G."),
        ("W em x", numero(p.wx / 1e3), "cm³", "Módulo elástico da fibra mais afastada de G."),
        ("Z em x", numero(p.zx / 1e3), "cm³", "Módulo plástico em torno do eixo horizontal."),
        ("J", numero(p.j / 1e4, 2), "cm⁴", "Constante de torção de Saint-Venant."),
        ("r mínimo", numero(p.r_min, 1), "mm", "Raio de giração do eixo principal mais fraco."),
    )
    return {
        "forma": {
            "nome": forma.nome,
            "familia": forma.familia,
            "reconhecida": forma.familia != sd.FAMILIA_LIVRE,
        },
        "cartoes": [
            {"rotulo": r, "valor": v, "unidade": u, "ajuda": a, "motor": MOTOR_MALHA}
            for r, v, u, a in valores
        ],
        "alertas": list(sd.alertas_da_secao(analise, forma)),
    }


def tabela(partes: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """``_tabela`` (linha 513): as partes que saem do esboço."""
    return [sr.linha_da_parte(p) for p in partes]


def propriedades(analise: sd.Analise) -> list[dict[str, Any]]:
    """``_propriedades`` (linha 521): a tabela de todas as propriedades, com o valor formatado."""
    linhas = sr.linhas_de_propriedades(analise.prop, 7850.0)
    return [
        {**linha, "Valor": numero(float(linha["Valor"]), 2), "motor": MOTOR_MALHA}
        for linha in linhas
    ]


LEGENDA_DAS_PROPRIEDADES = (
    "Área, inércias e módulos saem da figura final. J, Cw e o centro de cisalhamento saem de "
    "elementos finitos sobre a função de empenamento. Conferidos contra soluções exatas: J com "
    "erro abaixo de 0,5 % em retângulos, barras e tubos."
)


def exatas(esboco: Mapping[str, Any]) -> dict[str, float] | None:
    """As propriedades do motor exato (contornos), como "Testar o desenho" e o Montador as leem."""
    try:
        regioes = er.Regioes(eb.Sistema(eb.esboco_de_dicionario(esboco)))
    except (eb.ErroDeEsboco, er.ErroDeRegiao, ValueError):
        return None
    if not regioes.ok:
        return None
    integrais = regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas
    nomes = ("area", "xc", "yc", "ix", "iy", "ixy", "i1", "i2")
    return {n: float(getattr(integrais, n)[0]) for n in nomes if hasattr(integrais, n)}


def avaliar(esboco: Mapping[str, Any]) -> dict[str, Any]:
    """Uma rodada da tela (``tela``, linha 866), sem desenhar: partes, problemas e propriedades."""
    partes, problemas = derivar_partes(esboco)
    analise: sd.Analise | None = None
    falha = ""
    try:
        if partes:
            analise = analisar(impressao(partes))
    except sd.ErroDeSecao as erro:
        falha = str(erro)
    resultado: dict[str, Any] = {
        "partes": partes,
        "problemas": problemas,
        "tabela": tabela(partes),
        "falha": falha,
        "marcas": marcas(analise),
        "quadro": None,
        "propriedades": [],
        "legenda": LEGENDA_DAS_PROPRIEDADES,
        "exatas": exatas(esboco) if partes else None,
        "pedacos": None,
    }
    if analise is not None:
        resultado["quadro"] = quadro(analise, sd.reconhecer(analise.partes))
        resultado["propriedades"] = propriedades(analise)
        resultado["pedacos"] = analise.prop.pedacos
    return resultado


def modelos() -> list[dict[str, Any]]:
    """Os modelos prontos da lista "Começar de um modelo", com as medidas de cada um."""
    return [
        {
            "id": m.id,
            "nome": m.nome,
            "medidas": [
                {"chave": x.chave, "rotulo": x.rotulo, "ajuda": x.ajuda, "padrao": x.padrao}
                for x in m.medidas
            ],
        }
        for m in sd.MODELOS
    ]
