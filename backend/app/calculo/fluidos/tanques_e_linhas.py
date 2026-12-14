"""Tanques e linhas no tempo (FL-003): a página ``app_pages/tanques_e_linhas.py`` sem o Streamlit.

As quatro abas: o nível do tanque (e os vasos comunicantes), a temperatura do tanque, a partida
da linha e a água quente chegando num tubo frio, com as contas de ``core.tanque_no_tempo`` e
``core.linha_no_tempo`` e as cenas e os registros de ``core.fluidos_cenas``. As métricas saem como
a página as escreve (``rotulo``/``texto``) e com o que as forma, para a tela em outro idioma.
"""

from __future__ import annotations

import json
from collections import OrderedDict
from collections.abc import Callable, Mapping
from threading import Lock
from typing import Any, cast

import numpy as np

from app.calculo.capacidades import REGISTRO
from app.calculo.fluidos.rede_de_tubos import _sem_nan
from app.calculo.metalica.comum import linha_de_verificacao
from app.schemas import tanques as s
from app.schemas.termica import MetricaDoCalor, TempoDoCalor
from core import calor_no_tempo as ct
from core import fluidos_cenas as fc
from core import linha_no_tempo as ln
from core import montador_fluidos as fl
from core import tanque_no_tempo as tq
from core.animacao import tempo_em_texto, unidade_de_tempo
from core.technical_records import normalizar_registro_tecnico

CAPACIDADES = {
    "nivel": "fluidos.tanque_nivel", "vasos": "fluidos.vasos_comunicantes", "termico": "fluidos.tanque_termico",
    "partida": "fluidos.partida_da_linha", "tubo": "fluidos.tubo_aquecendo",
}
UNIDADES = {"s": 1.0, "min": 60.0, "h": 3600.0}
_N = tq._n


def catalogo() -> s.CatalogoDeTanques:
    return s.CatalogoDeTanques(
        fluidos=list(fl.FLUIDOS_TIPICOS), materiais_tubo=list(fl.RUGOSIDADES), materiais_parede=list(ct.MATERIAIS),
        padrao=s.EntradaDeTanques(),
    )


def _duracao(t: TempoDoCalor) -> float | None:
    return None if t.automatico else float(t.duracao) * UNIDADES[t.unidade]


def _fluido(nome: str) -> tuple[float, float]:
    rho, mu, _ = fl.FLUIDOS_TIPICOS.get(nome, fl.FLUIDOS_TIPICOS[next(iter(fl.FLUIDOS_TIPICOS))])
    return float(rho), float(mu)


def _rugosidade(nome: str) -> float:
    return float(fl.RUGOSIDADES.get(nome, fl.RUGOSIDADES[next(iter(fl.RUGOSIDADES))])) * 1000.0


_CACHE: OrderedDict[str, Any] = OrderedDict()
_TRAVA = Lock()


def _em_cache(chave: str, conta: Callable[[], Any]) -> Any:
    """Como o ``st.cache_data(max_entries=6)`` de cada conta da página."""
    with _TRAVA:
        if chave in _CACHE:
            _CACHE.move_to_end(chave)
            return _CACHE[chave]
    valor = conta()
    with _TRAVA:
        _CACHE[chave] = valor
        while len(_CACHE) > 12:
            _CACHE.popitem(last=False)
    return valor


def _m(chave: str, rotulo: str, texto: str, **outros: Any) -> MetricaDoCalor:
    return MetricaDoCalor(chave=chave, rotulo=rotulo, texto=texto, **outros)


def _quando(chave: str, rotulo: str, valor: float | None, u: Any, *, vazio: str, codigo: str, **outros: Any) -> MetricaDoCalor:
    if valor is None:
        return _m(chave, rotulo, vazio, codigo=codigo, **outros)
    return _m(chave, rotulo, tempo_em_texto(valor, u), **outros)


# ---------------------------------------------------------------------------------------------
# Nível e vasos comunicantes
# ---------------------------------------------------------------------------------------------
def _saida(e: s.EntradaDoNivel) -> tq.Saida:
    if e.saida == tq.ORIFICIO:
        return tq.Saida(tq.ORIFICIO, diametro_mm=float(e.furo_mm), cd=float(e.cd))
    if e.saida in (tq.TUBO, "vasos"):
        rho, mu = _fluido(e.fluido)
        return tq.Saida(
            e.saida, diametro_mm=float(e.tubo_mm), comprimento_m=float(e.tubo_m), rugosidade_mm=_rugosidade(e.material),
            k_local=float(e.k_local), desnivel_m=0.0 if e.saida == "vasos" else float(e.desnivel_m),
            massa_especifica=rho, viscosidade=mu,
        )
    if e.saida == tq.BOMBA:
        return tq.Saida(tq.BOMBA, vazao_bomba_L_s=float(e.vazao_bomba_L_s))
    return tq.Saida(tq.SEM_SAIDA)


def _tanque(e: s.EntradaDoNivel, saida: tq.Saida | None) -> tq.Tanque:
    forma = e.forma
    altura = float(e.altura_m) if forma != tq.HORIZONTAL else 0.0
    diametro = float(e.diametro_m) if forma in (tq.VERTICAL, tq.HORIZONTAL) else 0.0
    comprimento = float(e.comprimento_m) if forma in (tq.RETANGULAR, tq.HORIZONTAL) else 0.0
    largura = float(e.largura_m) if forma == tq.RETANGULAR else 0.0
    if saida is None:
        return tq.Tanque(forma, altura, diametro, comprimento, largura, float(e.nivel_m), float(e.entrada_L_s))
    return tq.Tanque(forma, altura, diametro, comprimento, largura, float(e.nivel_m), float(e.entrada_L_s), saida)


def _vasos(e: s.EntradaDoNivel) -> tq.Vasos:
    segundo = tq.Tanque(tq.VERTICAL, float(e.altura2_m), float(e.diametro2_m), nivel_inicial_m=float(e.nivel2_m))
    return tq.Vasos(_tanque(e, None), segundo, float(e.cota2_m), _saida(e))


def _conta_do_nivel(e: s.EntradaDoNivel) -> tuple[list[str], Any]:
    duracao = _duracao(e.tempo)
    if e.saida == "vasos":
        vasos = _vasos(e)
        erros = tq.problemas_dos_vasos(vasos)
        if erros:
            return erros, None
        conta: Callable[[], Any] = lambda: tq.calcular_vasos(vasos, duracao)  # noqa: E731
        chave = json.dumps(["vasos", repr(vasos), duracao])
    else:
        tanque = _tanque(e, _saida(e))
        erros = tq.problemas_do_nivel(tanque)
        if erros:
            return erros, None
        conta = lambda: tq.calcular_nivel(tanque, duracao)  # noqa: E731
        chave = json.dumps(["nivel", repr(tanque), duracao])
    try:
        return [], _em_cache(chave, conta)
    except tq.ErroDoTanque as erro:
        return [str(erro)], None


def _nivel(e: s.EntradaDoNivel) -> s.ResultadoDeTanques:
    erros, r = _conta_do_nivel(e)
    vasos = e.saida == "vasos"
    if r is None:
        return s.ResultadoDeTanques(erros=erros, vasos=vasos)
    u = unidade_de_tempo(r.duracao)
    if vasos:
        metricas = [
            _m("equaliza_vasos", "Equaliza em", tempo_em_texto(r.duracao, u))
            if r.evento == "equalizou" else _m("equaliza_vasos", "Equaliza em", "não equaliza", codigo="nao_equaliza"),
            _m("nivel_igual", "Nível igual (cota)",
               "—" if r.superficie_de_equilibrio is None else f"{_N(r.superficie_de_equilibrio, 3)} m"),
            _m("diferenca0", "Diferença no começo", f"{_N(abs(float(r.diferenca[0])), 3)} m"),
            _m("vazao_max", "Maior vazão", f"{_N(float(np.max(np.abs(r.vazao))), 2)} L/s"),
        ]
        return s.ResultadoDeTanques(
            calculado=True, vasos=True, metricas=metricas, avisos=list(r.avisos), cena=_sem_nan(fc.cena_dos_vasos(r)),
            hipoteses=list(tq.hipoteses_dos_vasos(r)),
        )
    alvo = e.tempo.alvo
    rotulo = {"vazio": "Esvazia em", "cheio": "Transborda em", "estavel": "Estabiliza em"}.get(r.evento, "Tempo mostrado")
    metricas = [
        _m(f"evento_{r.evento}" if r.evento in ("vazio", "cheio", "estavel") else "tempo_mostrado", rotulo,
           tempo_em_texto(r.duracao, u)),
        _m("nivel_fim", "Nível no fim", f"{_N(float(r.niveis[-1]), 3)} m"),
        _m("equilibrio_nivel", "Nível de equilíbrio", "—" if r.nivel_de_equilibrio is None else f"{_N(r.nivel_de_equilibrio, 3)} m"),
    ]
    if alvo is not None:
        metricas.append(_quando("alvo_nivel", f"Nível a {_N(float(alvo), 2)} m", r.tempo_para(float(alvo)), u,
                                vazio="não chega", codigo="nao_chega", alvo=float(alvo)))
    else:
        metricas.append(_m("saida_max", "Maior saída", f"{_N(float(r.saida.max()), 2)} L/s"))
    return s.ResultadoDeTanques(
        calculado=True, metricas=metricas, avisos=list(r.avisos),
        cena=_sem_nan(fc.cena_do_nivel(r, None if alvo is None else float(alvo))), hipoteses=list(tq.hipoteses_do_nivel(r)),
    )


# ---------------------------------------------------------------------------------------------
# Temperatura do tanque
# ---------------------------------------------------------------------------------------------
def _propriedades(e: s.EntradaTermica) -> tuple[float, float]:
    if e.agua:
        rho, cp = tq.propriedades_da_agua(min(max(float(e.t_inicial), 0.5), 99.0))
        return float(rho), float(cp)
    return float(e.rho), float(e.cp)


def _tanque_termico(e: s.EntradaTermica) -> tq.TanqueTermico:
    rho, cp = _propriedades(e)
    tipo = e.aquecimento
    return tq.TanqueTermico(
        float(e.volume_m3), rho, cp, float(e.t_inicial), tipo,
        float(e.potencia_kW) if tipo == tq.POTENCIA else 0.0,
        float(e.ua_serpentina) if tipo == tq.SERPENTINA else 0.0,
        float(e.t_serpentina) if tipo == tq.SERPENTINA else 0.0,
        float(e.ua_parede), float(e.t_ar), float(e.vazao_kg_s), float(e.t_entrada), agua=e.agua,
        termostato=None if tipo == tq.NENHUM or e.termostato is None else float(e.termostato),
    )


def _conta_termica(e: s.EntradaTermica) -> tuple[list[str], Any, tq.TanqueTermico]:
    tanque = _tanque_termico(e)
    erros = tq.problemas_termicos(tanque)
    if erros:
        return erros, None, tanque
    duracao = _duracao(e.tempo)
    try:
        return [], _em_cache(json.dumps(["termico", repr(tanque), duracao]), lambda: tq.calcular_termico(tanque, duracao)), tanque
    except tq.ErroDoTanque as erro:
        return [str(erro)], None, tanque


def _termico(e: s.EntradaTermica) -> s.ResultadoDeTanques:
    agua = None
    if e.agua:
        rho, cp = _propriedades(e)
        agua = s.AguaNaTemperatura(rho=rho, cp=cp, t=float(e.t_inicial))
    erros, r, tanque = _conta_termica(e)
    if r is None:
        return s.ResultadoDeTanques(erros=erros, agua=agua)
    u = unidade_de_tempo(r.duracao)
    alvo = e.tempo.alvo
    metricas = [_m("t_fim", "Temperatura no fim", f"{_N(float(r.temperaturas[-1]), 1)} °C")]
    if r.tempo_do_termostato is not None and tanque.termostato is not None:
        metricas.append(_m("termostato", "Termostato segura em", f"{_N(tanque.termostato, 1)} °C"))
    else:
        metricas.append(_m("equilibrio_t", "Equilíbrio", "—" if r.t_equilibrio is None else f"{_N(r.t_equilibrio, 1)} °C"))
    metricas.append(_m("tau", "Constante de tempo", "—" if r.tau is None else tempo_em_texto(r.tau)))
    if alvo is not None:
        metricas.append(_quando("alvo_t", f"Líquido a {_N(float(alvo), 1)} °C", r.tempo_para(float(alvo)), u,
                                vazio="não chega", codigo="nao_chega", alvo=float(alvo)))
    metricas.append(_quando("estabiliza", "Estabiliza em", r.tempo_para_estabilizar, u,
                            vazio="depois do tempo mostrado", codigo="depois"))
    return s.ResultadoDeTanques(
        calculado=True, metricas=metricas, avisos=list(r.avisos), agua=agua,
        cena=_sem_nan(fc.cena_termica(r, None if alvo is None else float(alvo))), hipoteses=list(tq.hipoteses_termicas(r)),
    )


# ---------------------------------------------------------------------------------------------
# Partida da linha
# ---------------------------------------------------------------------------------------------
def _linha(e: s.EntradaDaPartida) -> ln.Linha:
    rho, mu = _fluido(e.fluido)
    com_bomba = e.com_bomba.get(e.evento, e.evento == ln.BOMBA)
    h0, qmax = (float(e.h0_m), float(e.qmax_L_s)) if com_bomba else (0.0, 0.0)
    return ln.Linha(
        float(e.comprimento_m), float(e.diametro_mm), _rugosidade(e.material), float(e.k_local), float(e.desnivel_m),
        rho, mu, e.evento, float(e.t_manobra), float(e.k_valvula), h0, qmax, float(e.celeridade),
    )


def _conta_da_partida(e: s.EntradaDaPartida) -> tuple[list[str], Any]:
    linha = _linha(e)
    erros = ln.problemas_da_partida(linha)
    if erros:
        return erros, None
    duracao = _duracao(e.tempo)
    try:
        return [], _em_cache(json.dumps(["partida", repr(linha), duracao]), lambda: ln.calcular_partida(linha, duracao))
    except ln.ErroDaLinha as erro:
        return [str(erro)], None


def _partida(e: s.EntradaDaPartida) -> s.ResultadoDeTanques:
    erros, r = _conta_da_partida(e)
    if r is None:
        return s.ResultadoDeTanques(erros=erros)
    u = unidade_de_tempo(r.duracao)
    t95, t99 = r.tempo_para(0.95), r.tempo_para(0.99)
    metricas = [
        _m("q_final", "Vazão de regime", f"{_N(r.vazao_final, 2)} L/s"),
        _m("t95", "Chega a 95 %", "—" if t95 is None else tempo_em_texto(t95, u)),
        _m("t99", "Chega a 99 %", "—" if t99 is None else tempo_em_texto(t99, u)),
        _m("onda", "Ida e volta da onda", f"{_N(r.tempo_da_onda, 2)} s"),
    ]
    return s.ResultadoDeTanques(
        calculado=True, metricas=metricas, avisos=list(r.avisos), cena=_sem_nan(fc.cena_da_partida(r)),
        hipoteses=list(ln.hipoteses_da_partida(r)),
    )


# ---------------------------------------------------------------------------------------------
# Água quente chegando
# ---------------------------------------------------------------------------------------------
def _tubo_do_motor(e: s.EntradaDoTubo) -> ln.TuboAquecendo:
    material = ct.MATERIAIS.get(e.material, next(iter(ct.MATERIAIS.values())))
    return ln.TuboAquecendo(
        float(e.comprimento_m), float(e.diametro_mm), float(e.parede_mm), material, float(e.isolamento_mm),
        float(e.k_isolamento), float(e.h_externo), float(e.t_ar), float(e.vazao_L_s), float(e.t_inicial), float(e.t_entrada),
    )


def _conta_do_tubo(e: s.EntradaDoTubo) -> tuple[list[str], Any]:
    tubo = _tubo_do_motor(e)
    erros = ln.problemas_do_tubo(tubo)
    if erros:
        return erros, None
    duracao = _duracao(e.tempo)
    try:
        return [], _em_cache(json.dumps(["tubo", repr(tubo), duracao]), lambda: ln.calcular_tubo(tubo, duracao))
    except ln.ErroDaLinha as erro:
        return [str(erro)], None


def _prazo(e: s.EntradaDoTubo) -> float | None:
    if e.tempo.alvo is None or e.prazo is None or e.prazo <= 0:
        return None
    return float(e.prazo) * UNIDADES[e.prazo_unidade]


def _tubo(e: s.EntradaDoTubo) -> s.ResultadoDeTanques:
    erros, r = _conta_do_tubo(e)
    if r is None:
        return s.ResultadoDeTanques(erros=erros)
    u = unidade_de_tempo(r.duracao)
    alvo = e.tempo.alvo
    metricas = [
        _m("transito", "Água atravessa em", tempo_em_texto(float(e.comprimento_m) / r.velocidade)),
        _m("permanente", "Saída em regime", f"{_N(r.saida_permanente, 1)} °C"),
    ]
    nao_chega = None
    if alvo is not None:
        ta = r.tempo_para(float(alvo))
        metricas.append(_quando("alvo_saida", f"Saída a {_N(float(alvo), 1)} °C", ta, u, vazio="não chega",
                                codigo="nao_chega", alvo=float(alvo)))
        volume = r.volume_ate(float(alvo))
        metricas.append(_m("volume", "Água que sai antes", "—" if volume is None else f"{_N(volume, 1)} L"))
        if ta is None and float(alvo) > r.saida_permanente and e.t_entrada > e.t_inicial:
            nao_chega = s.NaoChegaNoTubo(alvo=float(alvo), permanente=float(r.saida_permanente))
    metricas.append(_quando("estabiliza_saida", "Saída estabiliza em", r.tempo_para_estabilizar(), u,
                            vazio="depois do tempo mostrado", codigo="depois"))
    alvo_ = None if alvo is None else float(alvo)
    return s.ResultadoDeTanques(
        calculado=True, metricas=metricas, avisos=list(r.avisos), nao_chega=nao_chega,
        cena=_sem_nan(fc.cena_do_tubo(r, alvo_)),
        verificacoes=[linha_de_verificacao(v) for v in fc.verificacoes_do_tubo(r, alvo_, _prazo(e))],
        hipoteses=list(ln.hipoteses_do_tubo(r)),
    )


def calcular(e: s.EntradaDeTanques) -> s.ResultadoDeTanques:
    return {"nivel": lambda: _nivel(e.nivel), "termico": lambda: _termico(e.termico),
            "partida": lambda: _partida(e.partida), "tubo": lambda: _tubo(e.tubo)}[e.aba]()


def resumo(e: s.EntradaDeTanques) -> s.ResumoDeTanques:
    return s.ResumoDeTanques(aba=e.aba, calculado=calcular(e).calculado)


def registrar(dados: Mapping[str, Any]) -> dict[str, Any]:
    """O "Registrar no projeto ativo" da aba gravada, com a capacidade que fez a conta."""
    e = s.EntradaDeTanques.model_validate(dados)
    if e.aba == "nivel":
        erros, r = _conta_do_nivel(e.nivel)
        qual = "vasos" if e.nivel.saida == "vasos" else "nivel"
        alvo = e.nivel.tempo.alvo
        registro = None if r is None else (
            fc.registro_dos_vasos(r) if qual == "vasos" else fc.registro_do_nivel(r, None if alvo is None else float(alvo))
        )
    elif e.aba == "termico":
        erros, r, _ = _conta_termica(e.termico)
        qual, alvo = "termico", e.termico.tempo.alvo
        registro = None if r is None else fc.registro_termico(r, None if alvo is None else float(alvo))
    elif e.aba == "partida":
        erros, r = _conta_da_partida(e.partida)
        qual = "partida"
        registro = None if r is None else fc.registro_da_partida(r)
    else:
        erros, r = _conta_do_tubo(e.tubo)
        qual, alvo = "tubo", e.tubo.tempo.alvo
        registro = None if r is None else fc.registro_do_tubo(r, None if alvo is None else float(alvo), _prazo(e.tubo))
    if registro is None:
        raise ValueError(erros[0] if erros else "A aba gravada não tem resultado.")
    capacidade = REGISTRO[CAPACIDADES[qual]]
    registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))
