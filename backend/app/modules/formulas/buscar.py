"""Converte as buscas do núcleo para o fluxo da aba Explorar."""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from typing import Any

from app.modules.formulas import sessao
from app.schemas import buscas as s
from core import montador as mt
from core import montador_busca as bs
from core import montador_catalogo as cat
from core import montador_grandezas as g
from core.montador_grandezas import Grandeza, Unidades
from core.montador_modelos import Parte

_CENTROS = {
    g.MEDIDA: 100.0,
    g.COMPRIMENTO: 1000.0,
    g.FORCA: 1e4,
    g.MOMENTO: 1e6,
    g.TENSAO: 250.0,
    g.DIAMETRO: 0.1,
    g.VAZAO: 0.01,
    g.ALTURA: 10.0,
    g.PRESSAO: 1e5,
    g.VELOCIDADE: 2.0,
    g.POTENCIA: 1e4,
}


def _rotulo(letra: Grandeza, u: Unidades) -> str:
    unidade = u.rotulo(letra.dimensao)
    return f"{letra.texto} ({unidade})" if unidade else str(letra.texto)


def _faixa_inicial(letra: Grandeza, centro: float, u: Unidades) -> s.LetraDeBusca:
    dim = letra.dimensao
    de = float(f"{u.da_base(dim, centro / 4):.3g}")
    ate = float(f"{u.da_base(dim, centro * 3):.3g}")
    passo = (ate - de) / 30
    if letra.faixa is not None:
        inicio, fim, intervalo = letra.faixa
        de = float(f"{u.da_base(dim, inicio):.3g}")
        ate = float(f"{u.da_base(dim, fim):.3g}")
        passo = intervalo / u.fator(dim)
    return s.LetraDeBusca(
        chave=letra.chave,
        texto=letra.texto,
        nome=letra.nome,
        unidade=u.rotulo(dim),
        de=de,
        ate=ate,
        passo=float(f"{passo:.3g}"),
    )


def _incognitas(conta: mt.Montagem, chaves: Sequence[str]) -> dict[str, Grandeza]:
    opcoes = {letra.chave: letra for letra in sessao.opcoes_de_alvo(conta)}
    if len(set(chaves)) != len(chaves) or not set(chaves) <= opcoes.keys():
        raise ValueError("Escolha incógnitas distintas entre as letras da montagem.")
    return opcoes


def opcoes(
    p: Parte,
    estado: dict[str, Any],
    escolhas: Sequence[str],
) -> s.OpcoesDeBusca:
    _, _, conta, alvo, _ = sessao.preparar_conta(p, estado)
    u = sessao.unidades_do_estado(p, estado)
    chaves = escolhas or ([alvo] if alvo is not None else [])
    letras = _incognitas(conta, chaves)
    valores = estado["valores"]
    resposta = None
    if alvo is not None and conta.condicoes and valores.get(alvo) is None:
        try:
            resposta = mt.isolar(conta, alvo, valores).valor
        except ValueError:
            pass  # a busca também funciona com mais de uma letra em aberto
    return s.OpcoesDeBusca(
        alvo=alvo,
        letras=[
            _faixa_inicial(
                i,
                valores.get(k)
                or (resposta if k == alvo else None)
                or _CENTROS.get(i.dimensao, 1.0),
                u,
            )
            for k, i in letras.items()
        ],
        objetivos=[o.rotulo for o in bs.objetivos(conta, chaves)] if chaves else [],
        fontes=[
            s.FonteDeCatalogo(no=f.no, rotulo=f.rotulo, familias=list(f.familias))
            for f in cat.fontes(conta)
        ]
        if conta.condicoes
        else [],
    )


def _faixa_na_base(f: s.FaixaNaTela, letra: Grandeza, u: Unidades) -> bs.Faixa:
    dim = letra.dimensao
    de, ate = u.para_base(dim, f.de), u.para_base(dim, f.ate)
    passo = f.passo * u.fator(dim)
    if not all(map(math.isfinite, (de, ate, passo))) or not 0 < de < ate or passo <= 0:
        raise ValueError(f"Em {letra.texto}, a faixa precisa subir, com valores acima de zero.")
    # O núcleo monta cada vetor para contar as combinações. Recuse faixas enormes
    # antes dessa alocação, com o mesmo limite da busca.
    if (ate - de) / passo >= bs.MAX_COMBINACOES:
        raise ValueError(f"Em {letra.texto}, a faixa ultrapassa 250.000 valores. Aumente o passo.")
    return bs.Faixa(f.chave, de, ate, passo)


def _finito(x: float | None) -> float | None:
    return x if x is not None and math.isfinite(x) else None


def _candidato(
    c: bs.Candidato,
    letras: Mapping[str, Grandeza],
    u: Unidades,
) -> s.CandidatoDaGrade:
    return s.CandidatoDaGrade(
        valores={_rotulo(letras[k], u): u.da_base(letras[k].dimensao, v) for k, v in c.valores},
        uso=_finito(c.uso),
        area=_finito(c.area),
        manda=c.manda,
    )


def _mapa(
    busca: bs.Busca,
    letras: Mapping[str, Grandeza],
    u: Unidades,
) -> s.MapaDaBusca | None:
    if not busca.mapa or busca.convergido is None:
        return None
    escolhidas = [letras[f.chave] for f in busca.faixas]
    primeira = escolhidas[0]

    def converter_x(valor: float) -> float:
        return float(u.da_base(primeira.dimensao, valor))

    x = converter_x(busca.convergido.valor(primeira.chave))
    if len(escolhidas) == 1:
        return s.MapaDaBusca(
            x=_rotulo(primeira, u),
            y="Uso do limite (1 é o limite)",
            pontos=[
                [converter_x(a), min(uso, 3.0)] for a, uso in busca.mapa if not math.isnan(uso)
            ],
            convergencia=[x, busca.convergido.uso],
        )
    segunda = escolhidas[1]

    def converter_y(valor: float) -> float:
        return float(u.da_base(segunda.dimensao, valor))

    terceira = escolhidas[2] if len(escolhidas) == 3 else None
    return s.MapaDaBusca(
        x=_rotulo(primeira, u),
        y=_rotulo(segunda, u),
        pontos=[
            [converter_x(a), converter_y(b), uso] for a, b, uso in busca.mapa if math.isfinite(uso)
        ],
        convergencia=[x, converter_y(busca.convergido.valor(segunda.chave))],
        terceira=(
            f"{terceira.texto} = {sessao.com_unidade(busca.convergido.valor(terceira.chave), terceira, u)}"
            if terceira is not None
            else None
        ),
    )


def _linha(item: cat.Linha) -> s.LinhaDoCatalogo:
    return s.LinhaDoCatalogo(
        nome=item.peca.nome,
        massa=_finito(item.peca.massa),
        uso=_finito(item.uso),
        manda=item.manda,
        passa=item.passa,
    )


def executar(
    p: Parte,
    pedido: s.PedidoDeBusca,
    estado: dict[str, Any],
    progresso: Callable[[str], None],
) -> s.ResultadoDaBusca:
    _, _, conta, _, _ = sessao.preparar_conta(p, estado)
    if not conta.condicoes:
        raise ValueError("Monte ao menos uma condição para iniciar a busca.")
    u = sessao.unidades_do_estado(p, estado)
    if isinstance(pedido, s.PedidoDeFaixas):
        chaves = [f.chave for f in pedido.faixas]
        letras = _incognitas(conta, chaves)
        objetivo = next(
            (o for o in bs.objetivos(conta, chaves) if o.rotulo == pedido.objetivo), None
        )
        if objetivo is None:
            raise ValueError("Escolha um objetivo disponível para estas incógnitas.")
        faixas = [_faixa_na_base(f, letras[f.chave], u) for f in pedido.faixas]
        valores = {k: v for k, v in estado["valores"].items() if v is not None and k not in chaves}
        progresso("Testando a grade e refinando a resposta")
        busca = bs.procurar(conta, faixas, objetivo, valores)
        progresso("Organizando as combinações e o mapa")
        return s.ResultadoDeFaixas(
            testadas=busca.testadas,
            aprovadas=busca.aprovadas,
            convergido=_candidato(busca.convergido, letras, u) if busca.convergido else None,
            grade=[_candidato(c, letras, u) for c in busca.melhores_da_grade],
            rodadas=[
                s.RodadaDaBusca(
                    numero=r.numero,
                    meia_largura=r.meia_largura,
                    uso=_finito(r.uso),
                    area=_finito(r.area),
                )
                for r in busca.rodadas
            ],
            alertas=[
                *busca.alertas,
                *(
                    f"{letras[k].texto} encostou na borda da faixa. Amplie a faixa para verificar "
                    "se a resposta melhora."
                    for k in busca.na_borda
                ),
            ],
            mapa=_mapa(busca, letras, u),
        )
    fonte = next((f for f in cat.fontes(conta) if f.no == pedido.no), None)
    if fonte is None or not set(pedido.familias) <= set(fonte.familias):
        raise ValueError("Escolha um bloco e famílias disponíveis no catálogo da montagem.")
    progresso("Testando as peças comerciais")
    teste = cat.testar(conta, fonte, estado["valores"], pedido.familias)
    progresso("Classificando as peças")
    return s.ResultadoDeCatalogo(
        testadas=teste.testadas,
        aprovadas=teste.aprovadas,
        melhor=_linha(teste.melhor) if teste.melhor else None,
        linhas=[_linha(l) for l in teste.linhas[:12]],
        pecas_aprovadas=list(dict.fromkeys(l.peca.nome for l in teste.linhas if l.passa)),
        alertas=list(teste.alertas),
    )


def adotar_peca(p: Parte, estado: dict[str, Any], no: str, nome: str) -> None:
    _, _, conta, alvo, _ = sessao.preparar_conta(p, estado)
    fonte = next((f for f in cat.fontes(conta) if f.no == no), None)
    peca = next((i for i in fonte.pecas if i.nome == nome), None) if fonte else None
    if peca is None:
        raise ValueError("Esta peça não está disponível no catálogo do bloco.")
    for chave, valor in peca.valores:
        if chave == alvo:
            estado["adotado"] = valor
        else:
            estado["valores"][chave] = valor
            estado["origens"][chave] = f"Catálogo: {peca.nome}"
