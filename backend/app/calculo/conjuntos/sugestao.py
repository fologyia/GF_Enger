"""Que seção faz a peça passar (U ≤ 1).

As opções são da mesma família da seção de hoje: os perfis do catálogo da mesma família (W, U, tubo…) ou, na
forma por medidas, a mesma forma maior, na mesma proporção. Primeiro, uma estimativa com os esforços de hoje
(exata no isostático): a tensão e o cisalhamento com a seção nova, a flecha na razão das inércias, a flambagem
com o mesmo comprimento efetivo, a flambagem lateral com os mesmos trechos e o momento de segunda ordem de hoje. As que passam na estimativa, da mais
leve para a mais pesada, são conferidas resolvendo o pórtico de novo com elas: no hiperestático os esforços
mudam com a rigidez, e o peso próprio muda com a área.

O U é o mesmo da tela: o maior entre tensão, flecha, cisalhamento, flambagem, flambagem lateral e normal com
momento, no pior caso (ou na pior combinação, quando há combinações).
"""

from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import dataclass
from itertools import product

from app.calculo import estrutura, nucleo
from app.calculo.conjuntos import lateral as lt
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
        extra = estrutura.propriedades(nova, material)[0].complemento
        saida.append(_Candidata(nova, nome, massa, vf.do_nucleo(secao, mat, extra)))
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
    #: Os trechos destravados da peça em cada resultado, na mesma ordem.
    trechos: list[list[lt.Trecho]]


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
        secao = vf.do_nucleo(*estrutura.do_nucleo(peca.forma, peca.material), estrutura.propriedades(peca.forma, peca.material)[0].complemento)
    except estrutura.ErroDaPeca as erro:
        return str(erro)
    if not secao.sy:
        return "O material da peça não tem Sy: sem a resistência, não há o que sugerir."
    casos = _resultados(resultado)
    proprios = [r for caso in casos for r in caso.pecas if r.peca == peca.id and not r.secao_padrao]
    pior = _pior(_partes(r, secao, portico.limite_flecha, soltas, r.verificacoes) for r in proprios)
    if pior is None:
        return "A peça ainda não tem verificação."
    fora = lt.fora_do_plano(portico, peca)
    trechos = [lt.trechos(portico, peca, fora, {r.peca: r for r in caso.pecas}) for caso in casos
               if any(r.peca == peca.id and not r.secao_padrao for r in caso.pecas)]
    return _Estado(pior[0], pior[1], proprios, secao, trechos)


def _estimar(atual: _Estado, nova: vf.SecaoVerificada, fora: lt.ForaDoPlano, limite: float, soltas: tuple[bool, bool]) -> float:
    """O U com a seção nova e os esforços de hoje."""
    grupos = []
    for r, trechos in zip(atual.resultados, atual.trechos, strict=True):
        n, _ = vf.compressao(r)
        flamb = next((v for v in r.verificacoes if v.tipo == "flambagem"), None)
        nm = next((v for v in r.verificacoes if v.tipo == "normal_e_momento"), None)
        kl = vf.comprimento_no_plano(atual.secao, flamb.fator_do_conjunto if flamb else None, n, r.comprimento, fora.k)
        segunda = (nm.solicitante, nm.s) if nm and nm.solicitante is not None else None
        outras = vf.verificar(r, nova, fora, segunda_ordem=segunda, kl_plano=kl, trechos=trechos)
        # a tensão de hoje vem dos pontos com a seção nova; a flecha cai na razão das inércias
        grupos.append(_partes(r, nova, limite, soltas, outras, escala_da_flecha=atual.secao.inercia / nova.inercia))
    pior = _pior(iter(grupos))
    return pior[0] if pior else math.inf


def sugerir(pedido: p.PedidoDeSugestao) -> p.SugestaoDeSecao:
    portico = pedido.portico
    peca = next((pc for pc in portico.pecas if pc.id == pedido.peca), None)
    if peca is None:
        return p.SugestaoDeSecao(peca=pedido.peca, aviso="A peça não está no desenho.")
    soltas = lt.pontas_soltas(portico, peca)
    atual = _estado(portico, peca, soltas)
    if isinstance(atual, str):
        return p.SugestaoDeSecao(peca=peca.id, aviso=atual)
    assert peca.forma is not None
    candidatas, origem, aviso = _candidatas(peca.forma, peca.material)
    resposta = p.SugestaoDeSecao(peca=peca.id, u=atual.u, governa=atual.governa, origem=origem, aviso=aviso)  # type: ignore[arg-type]
    if not candidatas:
        return resposta
    limite, fora = portico.limite_flecha, lt.fora_do_plano(portico, peca)
    estimadas = [(c, _estimar(atual, c.secao, fora, limite, soltas)) for c in candidatas if c.forma != peca.forma]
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


def _avaliar_portico(portico: p.Portico, perfis: dict[str, str]) -> p.AlternativaDePerfis:
    resultado = estrutura.resolver(portico)
    if not resultado.casos or any(item.grave for item in resultado.pendencias):
        raise ValueError(next((item.mensagem for item in resultado.pendencias), "O pórtico não tem solução."))

    secoes = estrutura.secoes_verificadas(estrutura.preparar(portico)[0])
    pecas = {peca.id: peca for peca in portico.pecas}
    propriedades = {prop.peca: prop for prop in resultado.propriedades}
    primeira = resultado.casos[0]
    massa = 0.0
    pontas = {}
    for barra in primeira.pecas:
        peca = pecas[barra.peca]
        secao = secoes.get(peca.id)
        prop = propriedades.get(peca.id)
        if (barra.secao_padrao or not secao or not secao.sy or not secao.w
                or not prop or not prop.material or prop.material.densidade_kg_m3 <= 0):
            raise ValueError(f"Defina seção, resistência e densidade para {peca.nome or peca.id}.")
        massa += secao.area * barra.comprimento * prop.material.densidade_kg_m3 * 1e-9
        pontas[peca.id] = lt.pontas_soltas(portico, peca)

    governantes: list[tuple[float, str, str, str]] = []
    deslocamento = 0.0
    for caso in _resultados(resultado):
        deslocamento = max(deslocamento, max((abs(v[0]) for v in caso.deslocamentos.values()), default=0.0))
        for barra in caso.pecas:
            governantes.extend(
                (u, barra.peca, caso.caso, criterio)
                for u, criterio in _partes(barra, secoes[barra.peca], portico.limite_flecha,
                                            pontas[barra.peca], barra.verificacoes)
            )
        governantes.extend((uso.uso, uso.alvo, caso.caso, uso.tipo) for uso in caso.usos)
    u, alvo, caso_governante, criterio = max(governantes, key=lambda linha: linha[0])
    if not all(math.isfinite(x) for x in (u, deslocamento, massa)):
        raise ValueError("A alternativa retorna um resultado indeterminado.")
    return p.AlternativaDePerfis(perfis=perfis, massa_kg=massa, atende=u <= 1, utilizacao=u,
                                 alvo=alvo, caso=caso_governante, criterio=criterio, deslocamento_horizontal_mm=deslocamento)


def dimensionar(pedido: p.PedidoDeDimensionamento) -> p.DimensionamentoDePerfis:
    """Busca nas combinações informadas, resolvendo o pórtico inteiro a cada troca."""
    portico = pedido.portico
    if not portico.cargas and not portico.peso_proprio:
        raise ValueError("Informe as cargas ou ative o peso próprio antes de dimensionar.")
    if (len(portico.pecas) > 100 or len(portico.nos) > 120
            or len(portico.casos) + len(portico.combinacoes) > 24):
        raise ValueError("A busca por grupos admite até 100 barras, 120 nós e 24 casos e combinações.")
    if any(isinstance(carga, p.Torque) for carga in portico.cargas):
        raise ValueError("O dimensionamento por grupos usa as verificações do pórtico plano. Retire o torque.")
    nomes = [grupo.nome.strip() for grupo in pedido.grupos]
    if not all(nomes) or len(set(nomes)) != len(nomes):
        raise ValueError("Informe nomes distintos para os grupos.")
    ids = [id_ for grupo in pedido.grupos for id_ in grupo.pecas]
    pecas = {pc.id: pc for pc in portico.pecas}
    if not set(ids) <= pecas.keys() or len(set(ids)) != len(ids):
        raise ValueError("Cada barra selecionada deve pertencer a um único grupo e existir no pórtico.")

    from core import section_catalog

    with nucleo.TRAVA:
        nucleo.preparar()
        catalogo = section_catalog.listar_perfis()
    opcoes = [list(dict.fromkeys(nome.strip() for nome in grupo.perfis)) for grupo in pedido.grupos]
    if any(perfil not in catalogo or catalogo[perfil].familia.casefold().startswith("personalizado")
           for perfis in opcoes for perfil in perfis):
        raise ValueError("Selecione perfis comerciais do catálogo.")
    total = math.prod(map(len, opcoes))
    if total > 64:
        raise ValueError("Escolha até 64 combinações de perfis entre os grupos.")

    atual = _avaliar_portico(portico, {})
    alternativas = []
    for escolhas in product(*opcoes):
        trocas = {id_: perfil for grupo, perfil in zip(pedido.grupos, escolhas, strict=True) for id_ in grupo.pecas}
        novas_pecas = [
            pc.model_copy(update={"forma": b.SecaoDaViga(tipo="perfil", perfil=trocas[pc.id],
                                                       eixo=pc.forma.eixo if pc.forma else "x")})
            if pc.id in trocas else pc for pc in portico.pecas
        ]
        try:
            alternativas.append(_avaliar_portico(portico.model_copy(update={"pecas": novas_pecas}), trocas))
        except ValueError:
            continue
    alternativas.sort(key=lambda alvo: (not alvo.atende, alvo.massa_kg, alvo.utilizacao))
    return p.DimensionamentoDePerfis(atual=atual, alternativas=alternativas, total_testadas=total,
                                     sem_solucao=total - len(alternativas))
