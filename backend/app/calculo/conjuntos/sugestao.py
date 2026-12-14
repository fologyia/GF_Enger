"""Que seção faz a peça passar (U ≤ 1).

As opções são da mesma família da seção de hoje: os perfis do catálogo da mesma família (W, U, tubo…) ou, na
forma por medidas, a mesma forma maior, na mesma proporção. Primeiro, uma estimativa com os esforços de hoje
(exata no isostático): a tensão e o cisalhamento com a seção nova, a flecha na razão das inércias, a flambagem
com o mesmo comprimento efetivo e o momento de segunda ordem de hoje. As que passam na estimativa, da mais
leve para a mais pesada, são conferidas resolvendo o pórtico de novo com elas: no hiperestático os esforços
mudam com a rigidez, e o peso próprio muda com a área.

O U é o mesmo da tela: o maior entre tensão, flecha, cisalhamento, flambagem e normal com momento, no pior
caso (ou na pior combinação, quando há combinações).
"""

from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import dataclass

from app.calculo import estrutura, nucleo
from app.calculo.conjuntos import verificacoes as vf
from app.schemas import barras as b
from app.schemas import portico as p

#: Quantas opções devolver e quantas vezes, no máximo, resolver o pórtico de novo para conferir.
OPCOES = 3
CONFERENCIAS = 6
#: Fatores de aumento das medidas na forma por medidas.
FATORES = [1.0 + 0.05 * k for k in range(1, 61)]


@dataclass(frozen=True)
class _Candidata:
    forma: b.SecaoDaViga
    nome: str
    massa_kg_m: float | None
    secao: vf.SecaoVerificada


# ----------------------------------------------------------------------------- U da peça (o mesmo da tela)


def flecha_verificada(pontos: list[p.PontoDoDiagrama], comprimento: float, soltas: tuple[bool, bool]) -> tuple[float, float]:
    """A flecha que se verifica (mm) e o vão de referência (mm): a relativa à corda entre as pontas ou, no
    balanço, a relativa à ponta presa, com vão 2L. A mesma regra da tela (lib/utilizacao.ts)."""
    if len(pontos) < 2 or comprimento <= 0:
        return 0.0, comprimento
    v0, v1 = pontos[0].flecha, pontos[-1].flecha
    if soltas[0] != soltas[1]:
        presa = v0 if soltas[1] else v1
        return max(abs(pt.flecha - presa) for pt in pontos), 2 * comprimento
    return max(abs(pt.flecha - (v0 + (v1 - v0) * pt.s / comprimento)) for pt in pontos), comprimento


def _partes(
    r: p.ResultadoDaPeca, sec: vf.SecaoVerificada, limite: float, soltas: tuple[bool, bool],
    outras: list[p.VerificacaoDaPeca], escala_da_flecha: float = 1.0,
) -> list[tuple[float, str]]:
    partes: list[tuple[float, str]] = []
    if sec.sy and sec.w:
        sigma = max(abs(pt.N) / sec.area + abs(pt.M) / sec.w for pt in r.pontos)
        partes.append((sigma / sec.sy, "tensao"))
    delta, vao = flecha_verificada(r.pontos, r.comprimento, soltas)
    if vao > 0:
        partes.append((delta * escala_da_flecha / (vao / limite), "flecha"))
    partes += [(v.u, v.tipo) for v in outras]
    return partes


def _resultados(resultado: p.ResultadoDoPortico) -> list[p.ResultadoDoCaso]:
    return resultado.combinacoes or resultado.casos


def _pior(partes: Iterator[list[tuple[float, str]]]) -> tuple[float, str] | None:
    todas = [x for grupo in partes for x in grupo]
    return max(todas, key=lambda x: x[0]) if todas else None


# ----------------------------------------------------------------------------- candidatas


def _texto(x: float) -> str:
    return f"{x:.1f}".rstrip("0").rstrip(".").replace(".", ",")


def _uso(u: float) -> str:
    return f"{u:.2f}".replace(".", ",") if math.isfinite(u) else "∞"


def _acima(x: float, fina: bool = False) -> float:
    """Arredonda para cima numa medida de comprar: 0,5 mm nas espessuras finas, 1 mm até 50, 5 mm acima."""
    passo = (0.5 if x < 10 else 1.0) if fina else (1.0 if x < 50 else 5.0)
    return math.ceil(x / passo - 1e-9) * passo


def _maior(forma: b.SecaoDaViga, f: float) -> tuple[list[float], str] | None:
    m = forma.medidas
    if forma.tipo == "retangular" and len(m) >= 2:
        nova = [_acima(f * m[0]), _acima(f * m[1])]
        return nova, f"Retangular {_texto(nova[0])} × {_texto(nova[1])}"
    if forma.tipo == "circular" and len(m) >= 1:
        nova = [_acima(f * m[0])]
        return nova, f"Circular ⌀{_texto(nova[0])}"
    if forma.tipo == "tubo" and len(m) >= 2:
        externo, parede = _acima(f * m[0]), _acima(f * (m[0] - m[1]) / 2, fina=True)
        if externo - 2 * parede <= 0:
            return None
        return [externo, externo - 2 * parede], f"Tubo ⌀{_texto(externo)} × {_texto(parede)}"
    if forma.tipo == "tubo_retangular" and len(m) >= 3:
        nova = [_acima(f * m[0]), _acima(f * m[1]), _acima(f * m[2], fina=True)]
        return nova, f"Tubo retangular {_texto(nova[0])} × {_texto(nova[1])} × {_texto(nova[2])}"
    if forma.tipo == "perfil_i" and len(m) >= 4:
        nova = [_acima(f * m[0]), _acima(f * m[1]), _acima(f * m[2], fina=True), _acima(f * m[3], fina=True)]
        return nova, f"Perfil I {_texto(nova[0])} × {_texto(nova[1])} (alma {_texto(nova[2])}, mesa {_texto(nova[3])})"
    return None


def _do_catalogo(forma: b.SecaoDaViga) -> tuple[list[tuple[b.SecaoDaViga, str, float | None]], str, str]:
    from core import section_catalog as catalogo

    with nucleo.TRAVA:
        nucleo.preparar()
        perfis = catalogo.listar_perfis()
    atual = perfis.get(forma.perfil)
    if atual is None:
        return [], "", f"O perfil {forma.perfil} não está no catálogo."
    familia = atual.familia
    if familia.casefold().startswith("personalizado"):
        return [], "", "A seção é desenhada: aumente as medidas dela na Seção."
    nomes = sorted((nome for nome, x in perfis.items() if x.familia == familia), key=lambda n: perfis[n].massa_kg_m)
    curta = familia.split("(")[0].strip()
    return (
        [(forma.model_copy(update={"perfil": nome}), nome, perfis[nome].massa_kg_m) for nome in nomes],
        f"perfis {curta} do catálogo", "",
    )


def _candidatas(forma: b.SecaoDaViga, material: b.MaterialDaViga | None) -> tuple[list[_Candidata], str, str]:
    """As seções da mesma família, da mais leve para a mais pesada; a origem delas e, sem nenhuma, o porquê."""
    if forma.tipo == "perfil":
        cruas, origem, aviso = _do_catalogo(forma)
    elif forma.tipo == "texto":
        return [], "", "A seção está escrita à mão: escolha um perfil ou uma forma por medidas para ver sugestões."
    else:
        cruas, vistas = [], set()
        for f in FATORES:
            maior = _maior(forma, f)
            if maior is None or tuple(maior[0]) in vistas:
                continue
            vistas.add(tuple(maior[0]))
            cruas.append((forma.model_copy(update={"medidas": maior[0]}), maior[1], None))
        origem, aviso = "a mesma forma, maior (mesma proporção)", ""
    saida: list[_Candidata] = []
    for nova, nome, massa in cruas:
        try:
            secao, mat = estrutura.do_nucleo(nova, material)
        except estrutura.ErroDaPeca:
            continue
        if massa is None:
            massa = secao.area_mm2 * 1e-6 * mat.densidade_kg_m3
        saida.append(_Candidata(nova, nome, massa, vf.do_nucleo(secao, mat)))
    saida.sort(key=lambda c: (c.massa_kg_m or 0.0, c.secao.area))
    return saida, origem, aviso


# ----------------------------------------------------------------------------- a sugestão


@dataclass
class _Estado:
    """O pórtico resolvido com uma seção na peça: o U dela e o que a estimativa das outras pede."""

    u: float
    governa: str
    resultados: list[p.ResultadoDaPeca]
    secao: vf.SecaoVerificada


def _com_forma(portico: p.Portico, peca: str, forma: b.SecaoDaViga) -> p.Portico:
    pecas = [pc.model_copy(update={"forma": forma}) if pc.id == peca else pc for pc in portico.pecas]
    return portico.model_copy(update={"pecas": pecas})


def _estado(portico: p.Portico, peca: p.Peca, soltas: tuple[bool, bool]) -> _Estado | str:
    """Resolve o pórtico e mede a peça; o texto do problema quando não dá."""
    resultado = estrutura.resolver(portico)
    if not resultado.casos:
        return "Resolva a estrutura primeiro: " + (resultado.pendencias[0].mensagem if resultado.pendencias else "ela não fica de pé.")
    if peca.forma is None:
        return "A peça não tem forma: escolha um perfil ou as medidas dela para ver sugestões."
    try:
        secao = vf.do_nucleo(*estrutura.do_nucleo(peca.forma, peca.material))
    except estrutura.ErroDaPeca as erro:
        return str(erro)
    if not secao.sy:
        return "O material da peça não tem Sy: sem a resistência, não há o que sugerir."
    proprios = [r for caso in _resultados(resultado) for r in caso.pecas if r.peca == peca.id and not r.secao_padrao]
    pior = _pior(_partes(r, secao, portico.limite_flecha, soltas, r.verificacoes) for r in proprios)
    if pior is None:
        return "A peça ainda não tem verificação."
    return _Estado(pior[0], pior[1], proprios, secao)


def _estimar(atual: _Estado, nova: vf.SecaoVerificada, k_fora: float, limite: float, soltas: tuple[bool, bool]) -> float:
    """O U com a seção nova e os esforços de hoje."""
    grupos = []
    for r in atual.resultados:
        n, _ = vf.compressao(r)
        flamb = next((v for v in r.verificacoes if v.tipo == "flambagem"), None)
        nm = next((v for v in r.verificacoes if v.tipo == "normal_e_momento"), None)
        kl = vf.comprimento_no_plano(atual.secao, flamb.fator_do_conjunto if flamb else None, n, r.comprimento, k_fora)
        segunda = (nm.solicitante, nm.s) if nm and nm.solicitante is not None else None
        outras = vf.verificar(r, nova, k_fora, segunda_ordem=segunda, kl_plano=kl)
        # a tensão de hoje vem dos pontos com a seção nova; a flecha cai na razão das inércias
        grupos.append(_partes(r, nova, limite, soltas, outras, escala_da_flecha=atual.secao.inercia / nova.inercia))
    pior = _pior(iter(grupos))
    return pior[0] if pior else math.inf


def sugerir(pedido: p.PedidoDeSugestao) -> p.SugestaoDeSecao:
    portico = pedido.portico
    peca = next((pc for pc in portico.pecas if pc.id == pedido.peca), None)
    if peca is None:
        return p.SugestaoDeSecao(peca=pedido.peca, aviso="A peça não está no desenho.")
    soltas = vf.pontas_soltas(portico, peca)
    k_fora = vf.k_fora_do_plano(portico, peca)
    atual = _estado(portico, peca, soltas)
    if isinstance(atual, str):
        return p.SugestaoDeSecao(peca=peca.id, aviso=atual)
    assert peca.forma is not None
    candidatas, origem, aviso = _candidatas(peca.forma, peca.material)
    resposta = p.SugestaoDeSecao(peca=peca.id, u=atual.u, governa=atual.governa, origem=origem, aviso=aviso)  # type: ignore[arg-type]
    if not candidatas:
        return resposta
    limite = portico.limite_flecha
    estimadas = [(c, _estimar(atual, c.secao, k_fora, limite, soltas)) for c in candidatas if c.forma != peca.forma]
    passam = [c for c, u in estimadas if u <= 1.0]
    conferidas = 0
    for c in passam:
        if len(resposta.opcoes) >= OPCOES or conferidas >= CONFERENCIAS:
            break
        conferidas += 1
        nova = _estado(_com_forma(portico, peca.id, c.forma), peca.model_copy(update={"forma": c.forma}), soltas)
        if isinstance(nova, str) or nova.u > 1.0:
            continue
        resposta.opcoes.append(p.OpcaoDeSecao(
            forma=c.forma, nome=c.nome, u=nova.u, governa=nova.governa,  # type: ignore[arg-type]
            massa_kg_m=c.massa_kg_m, area_mm2=c.secao.area,
        ))
    if not resposta.opcoes and not resposta.aviso:
        if not passam:
            maior = max(estimadas, key=lambda x: x[0].secao.inercia, default=None)
            resposta.aviso = (
                f"Nenhuma seção desta família passa: a maior ({maior[0].nome}) fica com U ≈ {_uso(maior[1])}."
                if maior else "Não há outras seções desta família."
            )
        else:
            resposta.aviso = "As seções que passavam na estimativa não passaram com o pórtico resolvido de novo."
    return resposta
