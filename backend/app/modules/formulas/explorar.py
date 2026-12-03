"""Adapta ao Studio a sensibilidade e os gráficos da aba Explorar do original."""

from __future__ import annotations

from collections.abc import Mapping

from app.modules.formulas.sessao import com_unidade
from app.schemas import montador as s
from core import montador as mt
from core import montador_sensibilidade as ms
from core.montador_grandezas import Grandeza, Unidades

LIMITE_DE_CURVAS = 8


def _eixo(letra: Grandeza, u: Unidades) -> str:
    rotulo = u.rotulo(letra.dimensao)
    return f"{letra.texto} ({rotulo})" if rotulo else str(letra.texto)


def _grafico_de_uso(
    resposta: mt.Resposta, valores: Mapping[str, float], u: Unidades
) -> tuple[s.GraficoDeExploracao | None, bool]:
    linhas = mt.curvas(resposta, valores)
    if not linhas:
        return None, False
    perto = sorted(resposta.conferencia, key=lambda l: l.uso, reverse=True)
    limitadas = len(perto) > LIMITE_DE_CURVAS
    mostradas = {l.nome for l in perto[:LIMITE_DE_CURVAS]} if limitadas else None
    dimensao = resposta.alvo.dimensao
    series: dict[str, list[tuple[float, float]]] = {}
    for condicao, x, uso in linhas:
        if mostradas is None or condicao in mostradas:
            series.setdefault(condicao, []).append((u.da_base(dimensao, x), uso))
    return s.GraficoDeExploracao(
        x=_eixo(resposta.alvo, u),
        y="Uso do limite (1 é o limite)",
        series=[s.SerieDeExploracao(nome=k, pontos=v) for k, v in series.items()],
    ), limitadas


def dados(
    montagem: mt.Montagem,
    resposta: mt.Resposta,
    valores: Mapping[str, float],
    u: Unidades,
    escolha: str | None,
) -> s.Exploracao:
    resultado = s.Exploracao(alvo=resposta.alvo.texto)
    if resposta.valor is None:
        return resultado
    conta = resposta.montagem or montagem
    desenhar = resposta.sentido != mt.IGUAL
    opcoes = {
        item.chave: item
        for item in conta.grandezas
        if desenhar
        and item.chave != resposta.alvo.chave
        and item.chave in conta.essenciais
        and valores.get(item.chave)
    }
    if escolha is not None:
        if escolha not in opcoes:
            raise ValueError("Escolha uma letra com valor preenchido que participe da resposta.")
        outra = opcoes[escolha]
        linhas = mt.varrer(conta, resposta.alvo.chave, valores, escolha)
        if linhas:
            resultado.varredura = s.GraficoDeExploracao(
                x=_eixo(outra, u),
                y=_eixo(resposta.alvo, u),
                series=[
                    s.SerieDeExploracao(
                        nome=resposta.alvo.texto,
                        pontos=[
                            (u.da_base(outra.dimensao, x), u.da_base(resposta.alvo.dimensao, y))
                            for x, y in linhas
                        ],
                    )
                ],
            )
        return resultado
    # A conta já inclui os casos de carga atuais. Não se reutiliza o antigo cache por grafo.
    for peso in ms.pesos(resposta):
        if peso.quase_nada:
            resultado.quase_nada.append(peso.grandeza.texto)
        else:
            resultado.pesos.append(
                s.PesoNaResposta(
                    letra=peso.grandeza.texto,
                    nome=peso.grandeza.nome,
                    valor=com_unidade(peso.valor, peso.grandeza, u),
                    sobe=peso.sobe,
                    desce=peso.desce,
                    manda_depois=peso.manda_depois,
                )
            )
    if desenhar:
        resultado.uso, resultado.curvas_limitadas = _grafico_de_uso(resposta, valores, u)
        resultado.letras = [
            s.EntradaDeVarredura(chave=k, nome=i.nome, texto=i.texto) for k, i in opcoes.items()
        ]
    return resultado
