"""Rede de tubos (FL-002): a página ``app_pages/rede_de_tubos.py`` do original sem o Streamlit.

A página monta a rede com ``rede_do_desenho``, confere com ``problemas``, resolve com ``resolver`` e
mostra métricas, tabelas, verificações e as marcas na prancheta; "Ao longo do dia" simula com
``rede_no_tempo.simular``. Aqui cada passo é o mesmo, na mesma ordem, e o resultado vai para a tela.
"""

from __future__ import annotations

import math
from collections import OrderedDict
from collections.abc import Mapping
from threading import Lock
from typing import Any, cast

from app.calculo.capacidades import REGISTRO
from app.calculo.metalica.comum import linha_de_verificacao
from app.schemas import fluidos as s
from core import montador_fluidos as fl
from core import rede_de_tubos as rt
from core import rede_no_tempo as rnt
from core.technical_records import normalizar_registro_tecnico

CAPACIDADE_REDE = "fluidos.rede_de_tubos"
CAPACIDADE_DIA = "fluidos.rede_no_tempo"
MATERIAIS = [*fl.RUGOSIDADES, rt.OUTRO_MATERIAL]
PASSOS = [5, 10, 15, 30, 60]


def catalogo() -> s.CatalogoDaRede:
    exemplo = rt.exemplo_desenhado()
    return s.CatalogoDaRede(
        fluidos=[s.FluidoTipico(nome=n, rho=v[0], mu=v[1]) for n, v in fl.FLUIDOS_TIPICOS.items()],
        informar=fl.INFORMAR, materiais=MATERIAIS, outro_material=rt.OUTRO_MATERIAL,
        rugosidades=dict(fl.RUGOSIDADES), reservatorio=rt.RESERVATORIO, consumo=rt.CONSUMO,
        passos=PASSOS, padrao_de_exemplo=list(rnt.PADRAO_DE_EXEMPLO), padrao_plano=list(rnt.PADRAO_PLANO),
        exemplo=s.DesenhoDaRede.model_validate(exemplo),
        padrao=s.EntradaDaRede(desenho=s.DesenhoDaRede.model_validate(exemplo)),
    )


def _fluido(e: s.EntradaDaRede) -> rt.Fluido:
    if e.fluido == fl.INFORMAR or e.fluido not in fl.FLUIDOS_TIPICOS:
        return rt.Fluido(e.fluido, float(e.rho), float(e.mu))
    rho, mu, _ = fl.FLUIDOS_TIPICOS[e.fluido]
    return rt.Fluido(e.fluido, float(rho), float(mu))


def _limites(e: s.EntradaDaRede) -> rt.Limites:
    return rt.Limites(float(e.p_min), float(e.p_max), float(e.v_max), float(e.v_min))


def _desenho(e: s.EntradaDaRede) -> dict[str, Any]:
    return {"nos": [dict(n) for n in e.desenho.nos], "trechos": [dict(t) for t in e.desenho.trechos]}


def tabela_de_tanques(e: s.EntradaDaRede, nos: list[rt.No]) -> list[s.TanqueDoDia]:
    """A tabela da página: uma linha por reservatório, com o que o usuário mudou por cima."""
    mudados = {t.reservatorio: t for t in e.tanques}
    linhas = []
    for n in nos:
        if not n.reservatorio:
            continue
        padrao = s.TanqueDoDia(
            reservatorio=n.nome, variavel=False, area=100.0,
            minimo=round(n.carga_fixa_m - 4.0, 2), maximo=round(n.carga_fixa_m + 1.0, 2),
        )
        linhas.append(mudados[n.nome].model_copy(update={"reservatorio": n.nome}) if n.nome in mudados else padrao)
    return linhas


def _montar(e: s.EntradaDaRede) -> tuple[dict[str, Any], list[rt.No], list[rt.Trecho], list[str]]:
    dados = _desenho(e)
    nos, trechos, faltas = rt.rede_do_desenho(dados, fl.RUGOSIDADES)
    erros = [*faltas, *rt.problemas(nos, trechos)] if nos else []
    return dados, nos, trechos, erros


def _resolver(e: s.EntradaDaRede) -> tuple[dict[str, Any], list[rt.No], list[rt.Trecho], list[str], rt.ResultadoDaRede | None, str]:
    dados, nos, trechos, erros = _montar(e)
    resultado: rt.ResultadoDaRede | None = None
    falha = ""
    if nos and trechos and not erros:
        try:
            resultado = rt.resolver(nos, trechos, _fluido(e), _limites(e))
        except rt.ErroDaRede as erro:
            falha = str(erro)
    return dados, nos, trechos, erros, resultado, falha


def calcular(e: s.EntradaDaRede) -> s.ResultadoDaRede:
    dados, nos, trechos, erros, r, falha = _resolver(e)
    saida = s.ResultadoDaRede(
        comprimentos={str(t.get("id")): rt.comprimento_desenhado(dados, t) for t in dados["trechos"]},
        tanques=tabela_de_tanques(e, nos), vazia=not nos or not trechos, erros=erros, falha=falha,
    )
    if r is None:
        return saida
    consumo = [n for n in r.nos if not n.reservatorio]
    menor = min(consumo, key=lambda n: n.pressao_m, default=None)
    maior = max(r.trechos, key=lambda t: t.velocidade)
    return saida.model_copy(update={
        "status": r.status, "consumo_L_s": r.consumo_L_s,
        "menor_pressao": None if menor is None else s.Ponto(nome=menor.nome, valor=menor.pressao_m),
        "maior_velocidade": s.Ponto(nome=maior.nome, valor=maior.velocidade),
        "malhas_m": rt.soma_nas_malhas(trechos, r), "avisos": list(r.avisos),
        "trechos": s.Tabela(colunas=list(rt.COLUNAS_TRECHOS), linhas=cast(Any, rt.linhas_dos_trechos(r))),
        "nos": s.Tabela(colunas=list(rt.COLUNAS_NOS), linhas=cast(Any, rt.linhas_dos_nos(r))),
        "verificacoes": [linha_de_verificacao(v) for v in r.verificacoes],
        "marcas": rt.marcas_para_o_desenho(dados, r),
        "por_no": {n.nome: s.NoCalculado(carga_m=n.carga_m, pressao_m=n.pressao_m, pressao_kPa=n.pressao_kPa) for n in r.nos},
        "por_trecho": {t.nome: s.TrechoCalculado(
            sentido=t.sentido, vazao_L_s=t.vazao_L_s, velocidade=t.velocidade, perda_m=t.perda_m, regime=t.regime,
        ) for t in r.trechos},
    })


def csv(e: s.EntradaDaRede) -> bytes:
    *_, r, falha = _resolver(e)
    if r is None:
        raise ValueError(falha or "A rede não tem resultado: complete o desenho.")
    return cast(bytes, rt.csv_da_rede(r))


# ---------------------------------------------------------------------------------------------
# Ao longo do dia
# ---------------------------------------------------------------------------------------------

#: Como o ``st.cache_data(max_entries=4)`` da página: a simulação leva alguns segundos.
_CACHE: OrderedDict[tuple[Any, ...], rnt.ResultadoNoTempo] = OrderedDict()
_TRAVA = Lock()


def _padrao(e: s.EntradaDaRede) -> tuple[float, ...]:
    return tuple(float(v) if v is not None and v == v else 0.0 for v in e.padrao)


def _tanques(e: s.EntradaDaRede, nos: list[rt.No]) -> tuple[rnt.TanqueDaRede, ...]:
    return tuple(
        rnt.TanqueDaRede(t.reservatorio, float(t.area or 0.0), float(t.minimo or 0.0), float(t.maximo or 0.0))
        for t in tabela_de_tanques(e, nos) if t.variavel
    )


def _simular(
    nos: list[rt.No], trechos: list[rt.Trecho], fluido: rt.Fluido, limites: rt.Limites,
    tanques: tuple[rnt.TanqueDaRede, ...], padrao: tuple[float, ...], horas: float, passo: float,
) -> rnt.ResultadoNoTempo:
    chave = (tuple(nos), tuple(trechos), fluido, limites, tanques, padrao, horas, passo)
    with _TRAVA:
        if chave in _CACHE:
            _CACHE.move_to_end(chave)
            return _CACHE[chave]
    dia = rnt.simular(tuple(nos), tuple(trechos), fluido, limites, tanques, padrao, horas, passo)
    with _TRAVA:
        _CACHE[chave] = dia
        while len(_CACHE) > 4:
            _CACHE.popitem(last=False)
    return dia


def _dia(e: s.EntradaDaRede) -> tuple[dict[str, Any], list[str], str, rnt.ResultadoNoTempo | None]:
    """A seção "Ao longo do dia": só existe com a rede resolvida (a página para antes)."""
    dados, nos, trechos, _, r, _ = _resolver(e)
    if r is None:
        return dados, [], "", None
    tanques = _tanques(e, nos)
    padrao = _padrao(e)
    erros = rnt.problemas(nos, tanques, padrao, float(e.horas), float(e.passo))
    if erros:
        return dados, erros, "", None
    try:
        return dados, [], "", _simular(nos, trechos, _fluido(e), _limites(e), tanques, padrao, float(e.horas), float(e.passo))
    except rnt.ErroDaSimulacao as erro:
        return dados, [], str(erro), None


def dia(e: s.EntradaDaRede) -> s.ResultadoDoDia:
    dados, erros, falha, d = _dia(e)
    if d is None:
        return s.ResultadoDoDia(erros=erros, falha=falha)
    pior = d.pior_pressao()
    veloz = d.maior_velocidade()
    return s.ResultadoDoDia(
        erros=[], evento=d.evento, status=d.status,
        menor_pressao=None if pior is None else s.Instante(nome=pior[0], valor=pior[1], hora=rnt.hora_em_texto(pior[2])),
        maior_velocidade=s.Instante(nome=veloz[0], valor=veloz[1], hora=rnt.hora_em_texto(veloz[2])),
        tanque_no_fim=s.Ponto(nome=d.tanques[0].no, valor=float(d.niveis[-1, 0])) if d.tanques else None,
        cena=_sem_nan(rnt.cena_da_rede(dados, d)),
        verificacoes=[linha_de_verificacao(v) for v in d.verificacoes],
    )


def _sem_nan(valor: Any) -> Any:
    """A cena vai como JSON: um NaN vira ``null`` (o tocador já trata a falta de valor)."""
    if isinstance(valor, float):
        return None if math.isnan(valor) or math.isinf(valor) else valor
    if isinstance(valor, Mapping):
        return {k: _sem_nan(v) for k, v in valor.items()}
    if isinstance(valor, list | tuple):
        return [_sem_nan(v) for v in valor]
    return valor


# ---------------------------------------------------------------------------------------------
# Projeto: o resumo da lista e os registros
# ---------------------------------------------------------------------------------------------


def resumo(e: s.EntradaDaRede) -> s.ResumoDaRede:
    *_, r, _ = _resolver(e)
    return s.ResumoDaRede(nos=len(e.desenho.nos), trechos=len(e.desenho.trechos), status=None if r is None else r.status)


def _com_capacidade(registro: dict[str, Any], capacidade_id: str) -> dict[str, Any]:
    capacidade = REGISTRO[capacidade_id]
    registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))


def registrar(dados: Mapping[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """Os dois botões "Registrar" da página: a rede e, quando a simulação roda, o dia."""
    e = s.EntradaDaRede.model_validate(dados)
    _, nos, trechos, erros, r, falha = _resolver(e)
    if r is None:
        raise ValueError(falha or (erros[0] if erros else "A rede não tem resultado: complete o desenho."))
    registros = [("rede_de_tubos", _com_capacidade(rt.registro_da_rede(nos, trechos, r), CAPACIDADE_REDE))]
    _, _, _, d = _dia(e)
    if d is not None:
        registros.append(("rede_no_tempo", _com_capacidade(
            rnt.registro(d, _padrao(e), float(e.horas), float(e.passo)), CAPACIDADE_DIA,
        )))
    return registros
