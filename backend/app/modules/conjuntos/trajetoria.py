"""Solução global ao longo da trajetória (Adendo A, P3).

O equilíbrio é linear: cada reação é ``a + b·t``, onde ``t`` é a incógnita da trajetória (o λ que
multiplica as fontes correlacionadas, ou a intensidade de uma fonte livre) e os demais parâmetros
entram com o valor dado. Cada critério tem uma solicitação ``S`` e um limite ``R > 0``:

- força numa interface: ``S = |(a₁ + b₁t, a₂ + b₂t)|``, a resultante no plano;
- momento numa interface: ``S = |a + bt|``;
- momento máximo ao longo de uma peça reta com cargas pontuais: ``S = maxₖ |aₖ + bₖt|``, com os
  cortes logo antes e logo depois de cada carga (o diagrama é linear entre elas).

Todos esses ``S(t)`` são convexos em ``t``, então ``S ≤ R`` é um trecho (talvez vazio) da reta, e
cada trecho sai fechado (raiz de reta ou de parábola), sem iteração. A interseção dos trechos de
todos os critérios, casos e do domínio do parâmetro é o trecho admissível; o objetivo pega a
ponta de cima (máximo) ou a de baixo (mínimo). Governam os critérios cuja ponta coincide com a
solução, dentro da tolerância: pode haver mais de um.

Sem incógnita, o mesmo caminho dá a verificação nos valores dados: ``U = S/R`` por critério e caso.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from app.modules.conjuntos import fisica
from app.schemas import conjuntos as c

G = c.GrauDeLiberdade
INF = math.inf
#: Tolerância relativa para empate entre governantes e para o ruído das raízes.
EMPATE = 1e-7


@dataclass(frozen=True)
class Afim:
    """``a + b·t``."""

    a: float
    b: float = 0.0

    def em(self, t: float) -> float:
        return self.a + self.b * t

    def __add__(self, outro: Afim) -> Afim:
        return Afim(self.a + outro.a, self.b + outro.b)

    def vezes(self, k: float) -> Afim:
        return Afim(self.a * k, self.b * k)


Trecho = tuple[float, float] | None  # None: vazio


def _cruzar(x: Trecho, y: Trecho) -> Trecho:
    if x is None or y is None:
        return None
    de, ate = max(x[0], y[0]), min(x[1], y[1])
    folga = EMPATE * max(1.0, abs(de) if math.isfinite(de) else 1.0, abs(ate) if math.isfinite(ate) else 1.0)
    if de > ate + folga:
        return None
    return (de, max(de, ate))


def _trecho_do_modulo(f: Afim, r: float) -> Trecho:
    """``|a + bt| ≤ r``."""
    escala = max(abs(f.a), abs(f.b), r)
    if abs(f.b) <= 1e-12 * escala:
        return (-INF, INF) if abs(f.a) <= r * (1 + EMPATE) else None
    p, q = (-r - f.a) / f.b, (r - f.a) / f.b
    return (min(p, q), max(p, q))


def _trecho_da_norma(fx: Afim, fy: Afim, r: float) -> Trecho:
    """``(a₁ + b₁t)² + (a₂ + b₂t)² ≤ r²``: uma parábola com a boca para cima."""
    qa = fx.b**2 + fy.b**2
    qb = 2 * (fx.a * fx.b + fy.a * fy.b)
    qc = fx.a**2 + fy.a**2 - r * r
    escala = max(fx.a**2 + fy.a**2, r * r, 1e-300)
    if qa <= 1e-24 * escala:
        return (-INF, INF) if qc <= 2 * EMPATE * r * r else None
    disc = qb * qb - 4 * qa * qc
    if disc < 0:
        # Tangência por ruído numérico conta como um ponto só.
        if disc > -1e-9 * qb * qb:
            t = -qb / (2 * qa)
            return (t, t)
        return None
    raiz = math.sqrt(disc)
    # Forma estável das raízes.
    k = -0.5 * (qb + math.copysign(raiz, qb)) if qb else -0.5 * raiz
    t1 = k / qa
    t2 = qc / k if k else -t1
    return (min(t1, t2), max(t1, t2))


@dataclass
class Termos:
    """``S(t) = max`` dos termos; cada um é ``|f|`` ou a norma de ``(fx, fy)``."""

    modulos: list[Afim] = field(default_factory=list)
    normas: list[tuple[Afim, Afim]] = field(default_factory=list)

    def em(self, t: float) -> float:
        valores = [abs(f.em(t)) for f in self.modulos] + [math.hypot(x.em(t), y.em(t)) for x, y in self.normas]
        return max(valores, default=0.0)

    def trecho(self, r: float) -> Trecho:
        saida: Trecho = (-INF, INF)
        for f in self.modulos:
            saida = _cruzar(saida, _trecho_do_modulo(f, r))
        for x, y in self.normas:
            saida = _cruzar(saida, _trecho_da_norma(x, y, r))
        return saida


@dataclass
class Avaliacao:
    capacidade: c.Capacidade | None
    estado: c.EstadoDoResultado
    avisos: list[str]
    faltam: list[str]
    condicoes_ativas: list[c.CondicaoAtiva]


def _kn(valor: float, momento: bool) -> str:
    return f"{valor / (1e6 if momento else 1e3):.4g} {'kN·m' if momento else 'kN'}".replace(".", ",")


def _texto_afim(f: Afim, momento: bool, nome: str) -> str:
    a, b = f.a / (1e6 if momento else 1e3), f.b / (1e6 if momento else 1e3)
    partes = []
    if abs(a) > 1e-12:
        partes.append(f"{a:.4g}")
    if abs(b) > 1e-12:
        partes.append(f"{b:+.4g}·{nome}" if partes else f"{b:.4g}·{nome}")
    return (" ".join(partes) or "0").replace(".", ",") + (" kN·m" if momento else " kN")


def avaliar(
    pedido: c.PedidoDeSolucao, reacoes: Sequence[c.Reacao], casos: Sequence[c.CasoDeCarga]
) -> Avaliacao:
    conjunto = pedido.conjunto
    avisos: list[str] = []
    faltam: list[str] = []
    parametros = {p.id: p for p in [*conjunto.parametros, *(q for i in conjunto.instancias for q in i.parametros)]}
    criterios = [k for k in conjunto.criterios if k.solicitacao is not None and k.limite is not None]
    for k in conjunto.criterios:
        if k not in criterios:
            faltam.append(f"{k.id} ({k.condicao}): sem {'solicitação' if k.solicitacao is None else 'limite R'}.")
    if not criterios:
        return Avaliacao(None, c.EstadoDoResultado.valido, avisos, faltam, [])

    # A incógnita da trajetória.
    usadas = {f.variavel for f in conjunto.fontes if f.variavel}
    incognitas = [p.id for p in parametros.values() if p.incognita and p.id in usadas]
    trajetoria = pedido.trajetoria
    if trajetoria is None and len(incognitas) == 1:
        trajetoria = c.Trajetoria(parametro=incognitas[0])
    if trajetoria is None and len(incognitas) > 1:
        faltam.append(f"Várias incógnitas ({', '.join(incognitas)}): escolha a trajetória. "
                      "A região admissível de várias incógnitas é da P5.")
        return Avaliacao(None, c.EstadoDoResultado.indeterminado, avisos, faltam, [])
    t_id = trajetoria.parametro if trajetoria else None
    if t_id is not None and t_id not in parametros:
        faltam.append(f"A trajetória usa {t_id!r}, que não existe.")
        return Avaliacao(None, c.EstadoDoResultado.incompativel, avisos, faltam, [])
    sem_valor = [p for p in usadas if p != t_id and parametros[p].valor is None]
    if sem_valor:
        faltam.append(f"Sem valor para {', '.join(sorted(sem_valor))}.")
        return Avaliacao(None, c.EstadoDoResultado.indeterminado, avisos, faltam, [])
    valores = {p: parametros[p].valor.na_base() for p in usadas if p != t_id}  # type: ignore[union-attr]

    def afim(fixo: float, coeficientes: Mapping[str, float]) -> Afim:
        a = fixo + sum(v * valores[p] for p, v in coeficientes.items() if p != t_id)
        return Afim(a, coeficientes.get(t_id, 0.0) if t_id else 0.0)

    por_reacao = {(r.interface, r.caso, r.grau): afim(r.fixo, r.coeficientes) for r in reacoes}
    regiao_do_modelo = {(i.id, m.id): m.regiao for i in conjunto.instancias for m in i.modelos}
    nome_t = t_id or "t"

    # O domínio da incógnita: os limites do parâmetro, e t ≥ 0 quando não há mínimo dado.
    dominio: Trecho = (-INF, INF)
    if t_id is not None:
        p = parametros[t_id]
        dominio = (p.minimo.na_base() if p.minimo else 0.0, p.maximo.na_base() if p.maximo else INF)
        if dominio[0] > dominio[1]:
            dominio = None

    condicoes: list[c.LimiteDoCriterio] = []
    #: O trecho do próprio critério, sem o domínio: decide quem governa.
    pontas: dict[tuple[str, str], Trecho] = {}
    termos_de: dict[tuple[str, str], tuple[Termos, float]] = {}
    for caso in casos:
        for k in criterios:
            assert k.solicitacao is not None and k.limite is not None
            r = k.limite.na_base()
            momento = k.solicitacao.tipo != c.TipoDeSolicitacao.forca_na_interface
            termos, trilha = _termos(conjunto, k, caso, por_reacao, valores, t_id, nome_t, avisos)
            if termos is None:
                faltam.append(f"{k.id} no caso {caso.id}: {trilha[0]}")
                continue
            trecho = termos.trecho(r)
            no_dominio = _cruzar(dominio, trecho)
            termos_de[(k.id, caso.id)] = (termos, r)
            pontas[(k.id, caso.id)] = trecho
            trilha.append(f"R = {_kn(r, momento)} ({k.condicao}).")
            condicoes.append(c.LimiteDoCriterio(
                criterio=k.id, instancia=k.instancia,
                regiao=regiao_do_modelo.get((k.instancia, k.modelo)) if k.modelo else None,
                caso=caso.id, condicao=k.condicao, limite=r, solicitacao=None,
                unidade="N·mm" if momento else "N", utilizacao=None,
                de=_finito(no_dominio[0]) if no_dominio else None, ate=_finito(no_dominio[1]) if no_dominio else None,
                admissivel=no_dominio is not None, trilha=trilha,
            ))
            if no_dominio is None:
                avisos.append(f"{k.id} ({k.condicao}) não passa em nenhum valor admissível de {nome_t} no caso {caso.id}.")

    if t_id is None:
        # Verificação nos valores dados.
        for cond in condicoes:
            termos, r = termos_de[(cond.criterio, cond.caso)]
            s = termos.em(0.0)
            cond.solicitacao, cond.utilizacao = s, s / r
        pior = max((cond.utilizacao or 0.0 for cond in condicoes), default=0.0)
        for cond in condicoes:
            cond.ativo = (cond.utilizacao or 0.0) >= pior * (1 - EMPATE) and pior > 0
        estado = c.EstadoDoResultado.valido if pior <= 1 + EMPATE else c.EstadoDoResultado.sem_solucao_admissivel
        if pior > 1 + EMPATE:
            avisos.append(f"U máximo = {pior:.4g} > 1: os valores dados não atendem.")
        governantes = list(dict.fromkeys(cond.criterio for cond in condicoes if cond.ativo))
        cap = c.Capacidade(parametro=None, objetivo=None, valor=None, governantes=governantes, condicoes=condicoes,
                           fontes=_fontes(conjunto, valores, None, 0.0))
        return Avaliacao(cap, estado, avisos, faltam, _ativas(condicoes))

    assert trajetoria is not None
    total = dominio
    for termos, r in termos_de.values():
        total = _cruzar(total, termos.trecho(r))

    objetivo = trajetoria.objetivo
    if total is None:
        avisos.append(f"Nenhum valor de {nome_t} atende todos os critérios ao mesmo tempo.")
        cap = c.Capacidade(parametro=t_id, objetivo=objetivo, valor=None, condicoes=condicoes,
                           curvas=_curvas(termos_de, dominio[0] if dominio else 0.0, None))
        return Avaliacao(cap, c.EstadoDoResultado.sem_solucao_admissivel, avisos, faltam, [])

    valor = total[1] if objetivo == "maximo" else total[0]
    if not math.isfinite(valor):
        faltam.append(f"Nenhum critério limita {nome_t} {'por cima' if objetivo == 'maximo' else 'por baixo'}.")
        cap = c.Capacidade(parametro=t_id, objetivo=objetivo, valor=None, de=_finito(total[0]), ate=_finito(total[1]),
                           condicoes=condicoes)
        return Avaliacao(cap, c.EstadoDoResultado.indeterminado, avisos, faltam, [])

    folga = EMPATE * max(1.0, abs(valor)) * 10
    for cond in condicoes:
        termos, r = termos_de[(cond.criterio, cond.caso)]
        s = termos.em(valor)
        cond.solicitacao, cond.utilizacao = s, s / r
        proprio = pontas[(cond.criterio, cond.caso)]
        ponta = None if proprio is None else proprio[1] if objetivo == "maximo" else proprio[0]
        cond.ativo = ponta is not None and math.isfinite(ponta) and abs(ponta - valor) <= folga
        cond.trilha.append(f"Admissível: {_texto_trecho(cond.de, cond.ate, nome_t)}; em {nome_t} = {_num(valor)}, "
                           f"U = {_num(s / r)}.")
    governantes = list(dict.fromkeys(cond.criterio for cond in condicoes if cond.ativo))
    if not governantes and dominio and abs((dominio[1] if objetivo == "maximo" else dominio[0]) - valor) <= folga:
        avisos.append(f"Quem limita {nome_t} é o domínio do parâmetro ({_num(valor)}), não um critério.")
    cap = c.Capacidade(
        parametro=t_id, objetivo=objetivo, valor=valor, de=_finito(total[0]), ate=_finito(total[1]),
        governantes=governantes, condicoes=condicoes,
        curvas=_curvas(termos_de, dominio[0] if dominio else 0.0, valor),
        fontes=_fontes(conjunto, valores, t_id, valor),
    )
    return Avaliacao(cap, c.EstadoDoResultado.valido, avisos, faltam, _ativas(condicoes))


def _num(v: float) -> str:
    return f"{v:.4g}".replace(".", ",")


def _texto_trecho(de: float | None, ate: float | None, nome: str) -> str:
    if de is None and ate is None:
        return f"qualquer {nome}"
    if de is None:
        return f"{nome} ≤ {_num(ate)}"  # type: ignore[arg-type]
    if ate is None:
        return f"{nome} ≥ {_num(de)}"
    return f"{_num(de)} ≤ {nome} ≤ {_num(ate)}"


def _finito(v: float) -> float | None:
    return v if math.isfinite(v) else None


def _ativas(condicoes: Iterable[c.LimiteDoCriterio]) -> list[c.CondicaoAtiva]:
    return [c.CondicaoAtiva(instancia=k.instancia, regiao=k.regiao, caso=k.caso, criterio=k.criterio,
                            utilizacao=k.utilizacao) for k in condicoes if k.ativo]


def _curvas(termos_de: Mapping[tuple[str, str], tuple[Termos, float]], inicio: float, valor: float | None
            ) -> list[c.CurvaDeUtilizacao]:
    """U ao longo da trajetória, até 1,5 vez a solução (ou até onde o primeiro critério passa de 1,5)."""
    inicio = inicio if math.isfinite(inicio) else 0.0
    fim = 1.5 * valor if valor and valor > inicio else None
    if fim is None:
        fim = inicio + 1.0
    n = 61
    xs = [inicio + (fim - inicio) * j / (n - 1) for j in range(n)]
    return [c.CurvaDeUtilizacao(criterio=k, caso=caso, x=xs, u=[t.em(x) / r for x in xs])
            for (k, caso), (t, r) in termos_de.items()]


def _fontes(conjunto: c.Conjunto, valores: Mapping[str, float], t_id: str | None, t: float) -> dict[str, float]:
    """A intensidade de cada fonte na solução (N ou N·mm)."""
    saida = {}
    for f in conjunto.fontes:
        x, y, z = f.vetor.na_base()
        mult = 1.0 if f.variavel is None else t if f.variavel == t_id else valores.get(f.variavel, 1.0)
        saida[f.id] = math.sqrt(x * x + y * y + z * z) * mult
    return saida


# ------------------------------------------------------------------ solicitações


def _termos(
    conjunto: c.Conjunto, k: c.Criterio, caso: c.CasoDeCarga, por_reacao: Mapping[tuple[str, str, G], Afim],
    valores: Mapping[str, float], t_id: str | None, nome: str, avisos: list[str],
) -> tuple[Termos | None, list[str]]:
    pedido = k.solicitacao
    assert pedido is not None
    termos = Termos()
    if pedido.tipo == c.TipoDeSolicitacao.momento_maximo:
        return _momento_maximo(conjunto, k.instancia, caso, por_reacao, valores, t_id, nome)
    itf = pedido.interface or ""
    fx, fy, mz = (por_reacao.get((itf, caso.id, g)) for g in (G.ux, G.uy, G.rz))
    if pedido.tipo == c.TipoDeSolicitacao.forca_na_interface:
        if fx is None and fy is None:
            return None, [f"a interface {itf} não transfere força no plano."]
        if fx is not None and fy is not None:
            termos.normas.append((fx, fy))
            texto = f"√(({_texto_afim(fx, False, nome)})² + ({_texto_afim(fy, False, nome)})²)"
        else:
            termos.modulos.append(fx or fy)  # type: ignore[arg-type]
            texto = f"|{_texto_afim(fx or fy, False, nome)}|"  # type: ignore[arg-type]
        return termos, [f"S = força que passa por {itf} = {texto}."]
    if mz is None:
        return None, [f"a interface {itf} não transfere momento."]
    termos.modulos.append(mz)
    return termos, [f"S = momento que passa por {itf} = |{_texto_afim(mz, True, nome)}|."]


def _momento_maximo(
    conjunto: c.Conjunto, instancia: str, caso: c.CasoDeCarga, por_reacao: Mapping[tuple[str, str, G], Afim],
    valores: Mapping[str, float], t_id: str | None, nome: str,
) -> tuple[Termos | None, list[str]]:
    """|M| máximo numa peça reta: os cortes logo antes e depois de cada carga pontual."""
    refs = {r.id: r for r in conjunto.referenciais}
    inst = next(i for i in conjunto.instancias if i.id == instancia)
    pontos = [fisica.ponto_no_global(refs, p.ponto.coordenadas, p.ponto.referencial) for p in inst.portas]
    pares = [(a, b) for j, a in enumerate(pontos) for b in pontos[j + 1:]]
    if not pares:
        return None, [f"{instancia} precisa de duas portas para ter um eixo."]
    p0, p1 = max(pares, key=lambda ab: math.dist(ab[0], ab[1]))
    comp = math.dist(p0, p1)
    if comp < 1e-9:
        return None, [f"As portas de {instancia} coincidem: a peça não tem eixo."]
    e = ((p1[0] - p0[0]) / comp, (p1[1] - p0[1]) / comp)

    # Cargas pontuais sobre a peça: (s, ponto, Fx, Fy, Mz), cada uma afim em t.
    cargas: list[tuple[float, fisica.V, Afim, Afim, Afim]] = []
    zero = Afim(0.0)

    def pos(p: fisica.V) -> float:
        return (p[0] - p0[0]) * e[0] + (p[1] - p0[1]) * e[1]

    fontes = {f.id: f for f in conjunto.fontes}
    for parcela in caso.parcelas:
        f = fontes[parcela.fonte]
        if f.instancia != instancia:
            continue
        if f.tipo not in (c.TipoDeFonte.forca, c.TipoDeFonte.momento):
            return None, [f"a fonte {f.id} ({f.tipo}) ainda não entra no momento máximo."]
        v = fisica.vetor_no_global(refs, f.vetor.na_base(), f.vetor.referencial)
        mult = Afim(0.0, parcela.fator) if f.variavel and f.variavel == t_id else \
            Afim(parcela.fator * (valores[f.variavel] if f.variavel else 1.0))
        p = fisica.ponto_no_global(refs, f.ponto.coordenadas, f.ponto.referencial)
        if f.tipo == c.TipoDeFonte.forca:
            cargas.append((pos(p), p, mult.vezes(v[0]), mult.vezes(v[1]), zero))
        else:
            cargas.append((pos(p), p, zero, zero, mult.vezes(v[2])))
    for itf in conjunto.interfaces:
        lados = [(itf.a.instancia, 1.0), (itf.b.instancia if itf.b else None, -1.0)]
        for corpo, sinal in lados:
            if corpo != instancia:
                continue
            dona = next(i for i in conjunto.instancias if i.id == itf.a.instancia)
            porta = next(x for x in dona.portas if x.id == itf.a.porta)
            p = fisica.ponto_no_global(refs, porta.ponto.coordenadas, porta.ponto.referencial)
            fx, fy, mz = zero, zero, zero
            for g in (G.ux, G.uy):
                r = por_reacao.get((itf.id, caso.id, g))
                if r is not None:
                    d = fisica.vetor_no_global(refs, (1.0, 0.0, 0.0) if g == G.ux else (0.0, 1.0, 0.0), itf.referencial)
                    fx, fy = fx + r.vezes(sinal * d[0]), fy + r.vezes(sinal * d[1])
            r = por_reacao.get((itf.id, caso.id, G.rz))
            if r is not None:
                mz = r.vezes(sinal * fisica.vetor_no_global(refs, (0.0, 0.0, 1.0), itf.referencial)[2])
            cargas.append((pos(p), p, fx, fy, mz))

    termos = Termos()
    cortes = sorted({s for s, *_ in cargas})
    folga = 1e-9 * comp
    for s in cortes:
        corte = (p0[0] + e[0] * s, p0[1] + e[1] * s, 0.0)
        for incluir_o_ponto in (False, True):
            m = Afim(0.0)
            for si, p, fx, fy, mz in cargas:
                if si < s - folga or (incluir_o_ponto and si <= s + folga):
                    dx, dy = p[0] - corte[0], p[1] - corte[1]
                    m = m + fx.vezes(-dy) + fy.vezes(dx) + mz
            termos.modulos.append(m)
    return termos, [f"S = |M| máximo em {instancia}, nos cortes em s = "
                    f"{', '.join(_num(s) for s in cortes)} mm (cargas pontuais; M linear entre elas)."]
