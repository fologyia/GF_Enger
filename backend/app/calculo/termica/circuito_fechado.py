"""Circuito fechado (TE-003): a página ``app_pages/circuito_fechado.py`` do original sem o Streamlit.

A página monta o circuito com ``circuito_do_desenho``, confere com ``problemas``, calcula com
``circuito_cenas.calcular`` (hidráulica, regime e o tempo) e mostra as métricas, o tocador, as
tabelas, as verificações e as hipóteses. Aqui cada passo é o mesmo, na mesma ordem.
"""

from __future__ import annotations

import json
from collections import OrderedDict
from collections.abc import Mapping
from threading import Lock
from typing import Any, cast

from app.calculo.capacidades import REGISTRO
from app.calculo.fluidos.rede_de_tubos import _sem_nan
from app.calculo.metalica.comum import linha_de_verificacao
from app.schemas import fluidos as sf
from app.schemas import termica as s
from core import circuito as ci
from core import circuito_cenas as cc
from core import circuito_termico as cte
from core import montador_fluidos as fl
from core.animacao import tempo_em_texto, unidade_de_tempo
from core.technical_records import normalizar_registro_tecnico

CAPACIDADE = "termica.circuito_fechado"
MATERIAIS = list(fl.RUGOSIDADES)
CONTROLES = {"Sempre ligado": ci.SEMPRE, "Liga e desliga": ci.LIGA_DESLIGA, "Proporcional": ci.PROPORCIONAL}
#: Os campos do painel por tipo, como ``CAMPOS`` da página.
CAMPOS: dict[str, list[tuple[str, str, str]]] = {
    ci.TUBO: [
        ("diametro_mm", "Diâmetro interno (mm)", "%.1f"), ("material", "Material", "material"),
        ("comprimento", "Comprimento real (m)", "comprimento"), ("k_local", "ΣK das peças", "%.2f"),
        ("perde_calor", "Perde calor para o ar", "liga"), ("isolamento_mm", "Isolamento (mm)", "%.1f"),
        ("k_isolamento", "k do isolamento (W/(m·K))", "%.4f"), ("h_externo", "h de fora (W/(m²·K))", "%.1f"),
    ],
    ci.BOMBA: [
        ("h0_m", "Altura com vazão zero (m)", "%.2f"), ("qmax_m3h", "Vazão com altura zero (m³/h)", "%.2f"),
        ("rendimento", "Rendimento (0 a 1)", "%.2f"), ("npsh_requerido_m", "NPSH pedido (m)", "%.2f"),
        ("ligada", "Ligada", "liga"),
    ],
    ci.FONTE: [
        ("potencia_kW", "Potência (kW)", "%.2f"), ("t_maxima", "Temperatura máxima de saída (°C)", "%.1f"),
        ("massa_kg", "Massa do equipamento (kg)", "%.1f"), ("calor_especifico_massa", "c da massa (J/(kg·K))", "%.0f"),
        ("volume_L", "Fluido dentro (L)", "%.1f"), ("dp_kPa", "Perda de carga (kPa)", "%.1f"),
        ("q_nominal_m3h", "Na vazão de (m³/h)", "%.2f"),
    ],
    ci.DRY_COOLER: [
        ("q_catalogo_kW", "Capacidade do catálogo (kW)", "%.2f"),
        ("t_entrada_catalogo", "Líquido entrando, catálogo (°C)", "%.1f"),
        ("t_ar_catalogo", "Ar entrando, catálogo (°C)", "%.1f"),
        ("vazao_liquido_catalogo_m3h", "Vazão de líquido, catálogo (m³/h)", "%.2f"),
        ("vazao_ar_catalogo_m3h", "Vazão de ar, catálogo (m³/h)", "%.0f"),
        ("potencia_ventilador_kW", "Ventiladores (kW)", "%.2f"), ("controle", "Controle do ventilador", "controle"),
        ("t_ajuste", "Saída ajustada (°C)", "%.1f"), ("volume_L", "Fluido dentro (L)", "%.1f"),
        ("dp_kPa", "Perda de carga (kPa)", "%.1f"), ("q_nominal_m3h", "Na vazão de (m³/h)", "%.2f"),
    ],
    ci.CHILLER: [
        ("capacidade_kW", "Capacidade (kW)", "%.2f"), ("t_ajuste", "Saída ajustada (°C)", "%.1f"), ("cop", "COP", "%.2f"),
        ("volume_L", "Fluido dentro (L)", "%.1f"), ("dp_kPa", "Perda de carga (kPa)", "%.1f"),
        ("q_nominal_m3h", "Na vazão de (m³/h)", "%.2f"),
    ],
    ci.VALVULA: [("k_local", "K da válvula", "%.2f"), ("diametro_mm", "Diâmetro (mm)", "%.1f")],
    ci.FILTRO: [
        ("dp_kPa", "Perda de carga (kPa)", "%.1f"), ("q_nominal_m3h", "Na vazão de (m³/h)", "%.2f"),
        ("volume_L", "Fluido dentro (L)", "%.1f"),
    ],
    ci.TANQUE: [
        ("volume_L", "Volume (L)", "%.0f"), ("ua_W_K", "UA para o ar (W/K)", "%.2f"),
        ("diametro_mm", "Diâmetro da ligação (mm)", "%.1f"),
    ],
}
CAMPOS_DO_VASO = [
    ("vaso_volume_L", "Volume do vaso (L)", "%.1f"), ("vaso_precarga_bar", "Pré-carga (bar)", "%.2f"),
    ("vaso_enchimento_bar", "Enchimento a frio (bar)", "%.2f"), ("vaso_maxima_bar", "Pressão máxima (bar)", "%.2f"),
]
_PADROES = ci.Elemento("", "", ci.TUBO, "", "")


def _campos(lista: list[tuple[str, str, str]]) -> list[s.CampoDoCircuito]:
    return [s.CampoDoCircuito(campo=c, rotulo=r, formato=f) for c, r, f in lista]


def catalogo() -> s.CatalogoDoCircuito:
    exemplo = s.DesenhoDoCircuito.model_validate(ci.exemplo_desenhado())
    nomes = {c for lista in CAMPOS.values() for c, _, _ in lista}
    return s.CatalogoDoCircuito(
        fluidos=list(ci.FLUIDOS), materiais=MATERIAIS, tipos=dict(ci.NOMES), tubo=ci.TUBO, controles=CONTROLES,
        campos={tipo: _campos(lista) for tipo, lista in CAMPOS.items()}, campos_do_vaso=_campos(CAMPOS_DO_VASO),
        padroes={n: getattr(_PADROES, n, None) for n in sorted(nomes)},
        exemplo=exemplo, padrao=s.EntradaDoCircuito(desenho=exemplo),
    )


def _condicoes(e: s.EntradaDoCircuito) -> cte.Condicoes:
    ar: tuple[float, ...] = ()
    carga: tuple[float, ...] = ()
    if e.dia:
        ar = tuple(float(e.t_ar) if v is None else float(v) for v in e.perfil_ar)
        carga = tuple(0.0 if v is None else float(v) for v in e.perfil_carga)
    return cte.Condicoes(
        t_ar=float(e.t_ar), t_inicial=float(e.t_inicial), perfil_ar=ar, perfil_carga=carga,
        pressao_minima_bar=float(e.p_min), velocidade_maxima=float(e.v_max),
    )


def _desenho(e: s.EntradaDoCircuito) -> dict[str, Any]:
    return {"nos": [dict(n) for n in e.desenho.nos], "trechos": [dict(t) for t in e.desenho.trechos]}


#: Como o ``st.cache_data(max_entries=4)`` da página: a conta leva alguns segundos.
_CACHE: OrderedDict[str, cc.Resultado] = OrderedDict()
_TRAVA = Lock()


def _calcular(e: s.EntradaDoCircuito) -> tuple[dict[str, Any], list[str], cc.Resultado | None, str]:
    dados = _desenho(e)
    circuito = ci.circuito_do_desenho(dados, fl.RUGOSIDADES, str(e.fluido))
    erros = ci.problemas(circuito)
    if erros:
        return dados, erros, None, ""
    duracao = None if e.automatico else 3600.0 * float(e.horas)
    chave = json.dumps([dados, e.fluido, e.model_dump(mode="json", exclude={"desenho"}), duracao], sort_keys=True, default=str)
    with _TRAVA:
        if chave in _CACHE:
            _CACHE.move_to_end(chave)
            return dados, [], _CACHE[chave], ""
    try:
        r = cc.calcular(circuito, _condicoes(e), duracao)
    except (ci.ErroDoCircuito, cte.ErroTermico) as erro:
        return dados, [], None, str(erro)
    with _TRAVA:
        _CACHE[chave] = r
        while len(_CACHE) > 4:
            _CACHE.popitem(last=False)
    return dados, [], r, ""


def calcular(e: s.EntradaDoCircuito) -> s.ResultadoDoCircuito:
    dados, erros, r, falha = _calcular(e)
    saida = s.ResultadoDoCircuito(
        comprimentos={
            str(t.get("id")): ci.comprimento_desenhado(dados, t)
            for t in dados["trechos"] if (t.get("tipo") or ci.TUBO) == ci.TUBO
        },
        erros=erros, falha=falha,
    )
    if r is None:
        return saida
    bombas = [x for x in r.circuito.elementos if x.tipo == ci.BOMBA and x.ligada]
    fontes = [x for x in r.circuito.elementos if x.tipo == ci.FONTE and x.id in r.regime.saidas]
    quente = max(fontes, key=lambda x: r.regime.saidas[x.id]) if fontes else None
    tempo = r.tempo
    return saida.model_copy(update={
        "status": r.status,
        "vazao_bomba_m3h": sum(abs(r.hidraulica.vazoes[x.id]) for x in bombas) * 3600.0,
        "saida_mais_quente": None if quente is None else {"nome": quente.nome, "valor": r.regime.saidas[quente.id]},
        "tem_vaso": bool(tempo is not None and tempo.vaso),
        "vaso_bar": max(v.pressao_bar for v in tempo.vaso) if tempo is not None and tempo.vaso else None,
        "estabiliza": None if tempo is None or tempo.estabiliza is None
        else tempo_em_texto(tempo.estabiliza, unidade_de_tempo(tempo.duracao)),
        "avisos": [*r.hidraulica.avisos, *r.regime.avisos, *(tempo.avisos if tempo else ())],
        "cena": None if tempo is None else _sem_nan(cc.cena_do_circuito(r)),
        "elementos": sf.Tabela(colunas=list(cc.COLUNAS_ELEMENTOS), linhas=cast(Any, cc.linhas_dos_elementos(r))),
        "pontos": sf.Tabela(colunas=list(cc.COLUNAS_PONTOS), linhas=cast(Any, cc.linhas_dos_pontos(r))),
        "verificacoes": [linha_de_verificacao(v) for v in r.verificacoes],
        "premissas": list(cc.premissas(r)),
        "marcas": _sem_nan(cc.marcas_para_o_desenho(r)),
        "por_ponto": {
            n: s.PontoCalculado(pressao_bar=r.hidraulica.pressao_bar(n), temperatura=r.regime.temperaturas.get(n))
            for n in r.hidraulica.pressoes
        },
        "por_elemento": {
            x.id: s.ElementoCalculado(
                vazao_m3h=abs(r.hidraulica.vazoes.get(x.id, 0.0)) * 3600.0,
                entrada=r.regime.entradas.get(x.id), saida=r.regime.saidas.get(x.id),
            )
            for x in r.circuito.elementos
        },
    })


def resumo(e: s.EntradaDoCircuito) -> s.ResumoDoCircuito:
    _, _, r, _ = _calcular(e)
    return s.ResumoDoCircuito(pontos=len(e.desenho.nos), trechos=len(e.desenho.trechos), status=None if r is None else r.status)


def registrar(dados: Mapping[str, Any]) -> dict[str, Any]:
    """O "Registrar o circuito no projeto ativo" da página, com a capacidade que fez a conta."""
    _, erros, r, falha = _calcular(s.EntradaDoCircuito.model_validate(dados))
    if r is None:
        raise ValueError(falha or (erros[0] if erros else "O circuito não tem resultado: complete o desenho."))
    registro = cc.registro(r)
    capacidade = REGISTRO[CAPACIDADE]
    registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))
