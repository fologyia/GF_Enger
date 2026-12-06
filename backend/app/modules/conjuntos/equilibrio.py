"""Equilíbrio determinado de um conjunto no plano (Adendo A, P2).

Cada instância é um corpo com três equações (ΣFx, ΣFy e ΣMz em torno da origem global). Cada
interface dá uma incógnita por grau transferido no plano (ux, uy, rz), nos eixos do referencial
dela: é o esforço que o lado ``b`` (ou o solo) faz sobre o lado ``a``; o lado ``b`` recebe o
mesmo com o sinal trocado (ação e reação).

O sistema A·x = b é linear: cada fonte se resolve sozinha com fator 1 e os casos somam as
soluções. A parte de uma fonte ligada a um parâmetro variável (λ) sai como coeficiente.

- Posto de A menor que o número de incógnitas: hiperestático, a distribuição depende da rigidez
  (P4). Estado ``indeterminado``.
- Resíduo de A·x − b acima da tolerância: falta apoio ou há mecanismo; diz qual instância não
  fecha o equilíbrio. Estado ``indeterminado``.
"""

from __future__ import annotations

from collections import defaultdict, deque
from collections.abc import Mapping, Sequence

import numpy as np

from app.modules.conjuntos import fisica, validacao
from app.schemas import conjuntos as c

G = c.GrauDeLiberdade
NO_PLANO = (G.ux, G.uy, G.rz)
UNIDADE = {G.ux: "N", G.uy: "N", G.rz: "N·mm"}
_EIXO = {G.ux: (1.0, 0.0, 0.0), G.uy: (0.0, 1.0, 0.0), G.rz: (0.0, 0.0, 1.0)}


def _ponto_da_porta(
    conjunto: c.Conjunto, refs: Mapping[str, c.Referencial], lado: c.LadoDaInterface
) -> fisica.V:
    inst = next(i for i in conjunto.instancias if i.id == lado.instancia)
    porta = next(p for p in inst.portas if p.id == lado.porta)
    return fisica.ponto_no_global(refs, porta.ponto.coordenadas, porta.ponto.referencial)


def resolver(
    pedido: c.PedidoDeSolucao, biblioteca: validacao.Biblioteca | None = None
) -> c.ResultadoDoConjunto:
    conjunto = pedido.conjunto
    if pedido.revisao_de_entrada != conjunto.revisao:
        return c.ResultadoDoConjunto(
            revisao=conjunto.revisao,
            estado=c.EstadoDoResultado.desatualizado,
            avisos=[
                f"O pedido é da revisão {pedido.revisao_de_entrada}; o conjunto está na {conjunto.revisao}."
            ],
        )
    conferencia = validacao.conferir(
        conjunto, biblioteca if biblioteca is not None else _biblioteca_do_conjunto(conjunto)
    )
    # O equilíbrio não usa os modelos das peças: subfluxo ausente só pesa nos critérios (P3).
    erros = [d for d in conferencia.diagnosticos if d.nivel == "erro"]
    bloqueiam = [d for d in erros if d.codigo != "subfluxo"]
    if bloqueiam:
        return c.ResultadoDoConjunto(
            revisao=conjunto.revisao,
            estado=c.EstadoDoResultado.incompativel,
            avisos=[f"{d.onde}: {d.texto}" for d in bloqueiam],
        )

    refs = {r.id: r for r in conjunto.referenciais}
    corpos = [i.id for i in conjunto.instancias]
    linha_do_corpo = {id_: 3 * k for k, id_ in enumerate(corpos)}
    avisos: list[str] = [
        f"{d.onde}: {d.texto} Os critérios dele não poderão ser verificados."
        for d in erros
        if d.codigo == "subfluxo"
    ]

    # Colunas: (interface, grau), com a ação no lado a e a reação no lado b.
    colunas: list[tuple[c.Interface, c.GrauDeLiberdade]] = []
    a = np.zeros((3 * len(corpos), 0))
    blocos = []
    for itf in conjunto.interfaces:
        graus = itf.graus()  # uz, rx e ry ficam de fora: na P2 o problema é plano
        p = _ponto_da_porta(conjunto, refs, itf.a)
        for grau in NO_PLANO:
            if grau not in graus:
                continue
            direcao = fisica.vetor_no_global(refs, _EIXO[grau], itf.referencial)
            coluna = np.zeros(3 * len(corpos))
            for corpo, sinal in (
                (itf.a.instancia, 1.0),
                (itf.b.instancia if itf.b else None, -1.0),
            ):
                if corpo is None:
                    continue
                k = linha_do_corpo[corpo]
                if grau == G.rz:
                    coluna[k + 2] += sinal * direcao[2]
                else:
                    f = (sinal * direcao[0], sinal * direcao[1], 0.0)
                    momento = fisica.transportar((0.0, 0.0, 0.0), f, p, (0.0, 0.0, 0.0))
                    coluna[k] += f[0]
                    coluna[k + 1] += f[1]
                    coluna[k + 2] += momento[2]
            colunas.append((itf, grau))
            blocos.append(coluna)
    if blocos:
        a = np.column_stack(blocos)

    # Lado direito de cada fonte com fator 1: menos a ação dela no corpo.
    direitos: dict[str, np.ndarray] = {}
    for fonte in conjunto.fontes:
        rhs = np.zeros(3 * len(corpos))
        if fonte.tipo not in (c.TipoDeFonte.forca, c.TipoDeFonte.momento):
            avisos.append(
                f"{fonte.id}: ações de {fonte.tipo} entram na resolução numa fase seguinte."
            )
            direitos[fonte.id] = rhs
            continue
        forca, momento = fisica.resultante(conjunto, [(fonte, 1.0)])
        if abs(forca[2]) > 1e-12 or abs(momento[0]) > 1e-12 or abs(momento[1]) > 1e-12:
            avisos.append(f"{fonte.id}: a parte fora do plano xy não entra na P2.")
        k = linha_do_corpo[fonte.instancia]
        rhs[k : k + 3] = (-forca[0], -forca[1], -momento[2])
        direitos[fonte.id] = rhs

    n = len(colunas)
    posto = int(np.linalg.matrix_rank(a)) if n else 0
    if n and posto < n:
        return c.ResultadoDoConjunto(
            revisao=conjunto.revisao,
            estado=c.EstadoDoResultado.indeterminado,
            avisos=avisos,
            faltam=[
                f"O conjunto é hiperestático: {n} incógnitas de interface e só {posto} independentes. "
                "A distribuição depende da rigidez das peças e interfaces (P4)."
            ],
        )

    escala = max([float(np.abs(r).max()) for r in direitos.values()] + [1.0])
    tolerancia = max(pedido.tolerancia * escala, 1e-9)
    solucoes: dict[str, np.ndarray] = {}
    sem_equilibrio: set[str] = set()
    for id_, rhs in direitos.items():
        x = np.linalg.lstsq(a, rhs, rcond=None)[0] if n else np.zeros(0)
        residuo = (a @ x if n else np.zeros_like(rhs)) - rhs
        for corpo, k in linha_do_corpo.items():
            if np.abs(residuo[k : k + 3]).max() > tolerancia:
                sem_equilibrio.add(corpo)
        solucoes[id_] = x
    if sem_equilibrio:
        return c.ResultadoDoConjunto(
            revisao=conjunto.revisao,
            estado=c.EstadoDoResultado.indeterminado,
            avisos=avisos,
            faltam=[
                f"Sem equilíbrio em {', '.join(sorted(sem_equilibrio))}: falta apoio ou interface "
                "que segure o movimento (mecanismo)."
            ],
        )

    parametros = {
        p.id: p
        for p in [*conjunto.parametros, *(q for i in conjunto.instancias for q in i.parametros)]
    }
    fontes = {f.id: f for f in conjunto.fontes}
    casos = [k for k in conjunto.casos if not pedido.casos or k.id in pedido.casos]
    reacoes: list[c.Reacao] = []
    equilibrio: dict[str, dict[str, float]] = {}
    caminhos: dict[str, list[list[str]]] = {}
    for caso in casos:
        if not caso.parcelas:
            avisos.append(f"{caso.id}: caso sem carga, reações nulas.")
        fixo = np.zeros(n)
        por_parametro: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(n))
        rhs_total = np.zeros(3 * len(corpos))
        completo = True
        for parcela in caso.parcelas:
            fonte = fontes[parcela.fonte]
            x = solucoes[fonte.id] * parcela.fator
            if fonte.variavel is None:
                fixo += x
                rhs_total += direitos[fonte.id] * parcela.fator
            else:
                por_parametro[fonte.variavel] += x
                variavel = parametros[fonte.variavel]
                if variavel.valor is None:
                    completo = False
                else:
                    rhs_total += direitos[fonte.id] * parcela.fator * variavel.valor.na_base()
        total = fixo.copy()
        if completo:
            for id_, x in por_parametro.items():
                valor = parametros[id_].valor
                assert valor is not None
                total += x * valor.na_base()
        for j, (itf, grau) in enumerate(colunas):
            reacoes.append(
                c.Reacao(
                    interface=itf.id,
                    caso=caso.id,
                    grau=grau,
                    unidade=UNIDADE[grau],
                    valor=_limpo(total[j], escala) if completo else None,
                    fixo=_limpo(fixo[j], escala),
                    coeficientes={p: _limpo(x[j], escala) for p, x in por_parametro.items()},
                )
            )
        if completo:
            residuo = (a @ total if n else np.zeros_like(rhs_total)) - rhs_total
            equilibrio[caso.id] = {
                **{
                    corpo: float(np.abs(residuo[k : k + 3]).max())
                    for corpo, k in linha_do_corpo.items()
                },
                "conjunto": float(np.abs(residuo.reshape(-1, 3).sum(axis=0)).max())
                if len(corpos)
                else 0.0,
            }
        # Para o caminho vale a combinação com λ = 1 quando λ é incógnita: o caminho não depende dele.
        intensidade = fixo + sum(por_parametro.values(), np.zeros(n))
        caminhos[caso.id] = _caminhos(
            conjunto,
            colunas,
            intensidade,
            [fontes[p.fonte].instancia for p in caso.parcelas],
            max(tolerancia, 1e-9 * float(np.abs(intensidade).max(initial=0.0))),
        )
    return c.ResultadoDoConjunto(
        revisao=conjunto.revisao,
        estado=c.EstadoDoResultado.valido,
        reacoes=reacoes,
        equilibrio=equilibrio,
        caminho=caminhos,
        avisos=avisos,
        tolerancia=tolerancia,
        faltam=["Verificação dos critérios ao longo da trajetória (P3)."]
        if conjunto.criterios
        else [],
    )


def _limpo(valor: float, escala: float) -> float:
    """Zera o resto numérico (1e-9 num sistema de 1e4) e corta o ruído das últimas casas."""
    if abs(valor) <= 1e-10 * escala:
        return 0.0
    return float(f"{valor:.12g}")


def _caminhos(
    conjunto: c.Conjunto,
    colunas: Sequence[tuple[c.Interface, c.GrauDeLiberdade]],
    x: np.ndarray,
    carregadas: Sequence[str],
    tolerancia: float,
) -> list[list[str]]:
    """De cada instância carregada até o solo, pelas interfaces que levam esforço."""
    vizinhos: dict[str, list[tuple[str, str]]] = defaultdict(list)
    com_esforco = {
        itf.id for (itf, _), valor in zip(colunas, x, strict=True) if abs(valor) > tolerancia
    }
    for itf in conjunto.interfaces:
        if itf.id not in com_esforco:
            continue
        outro = itf.b.instancia if itf.b else "solo"
        vizinhos[itf.a.instancia].append((itf.id, outro))
        if itf.b:
            vizinhos[itf.b.instancia].append((itf.id, itf.a.instancia))
    saida: list[list[str]] = []
    for inicio in dict.fromkeys(carregadas):
        # Busca em largura: um caminho por interface com o solo alcançada.
        fila: deque[list[str]] = deque([[inicio]])
        visitados = {inicio}
        while fila:
            caminho = fila.popleft()
            for itf_id, outro in vizinhos[caminho[-1]]:
                if outro == "solo":
                    saida.append([*caminho, itf_id, "solo"])
                elif outro not in visitados:
                    visitados.add(outro)
                    fila.append([*caminho, itf_id, outro])
    return saida


def _biblioteca_do_conjunto(conjunto: c.Conjunto) -> dict[tuple[str, str], list[int]]:
    """Sem banco: aceita as versões que o conjunto usa (a API passa a biblioteca de verdade)."""
    usadas: dict[tuple[str, str], list[int]] = defaultdict(list)
    for inst in conjunto.instancias:
        definicoes = [m.subfluxo for m in inst.modelos] + (
            [inst.definicao] if inst.definicao else []
        )
        for d in definicoes:
            usadas[(d.dominio, d.nome)].append(d.versao)
    return usadas
