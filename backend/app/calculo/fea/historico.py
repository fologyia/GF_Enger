"""O que muda de uma etapa para a outra: cada peça ao longo da carga, a subida e os ciclos de carga e alívio."""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np

from app.calculo.fea import campos, verificacoes
from app.calculo.fea.leitura import COMPONENTES_DA_DEFORMACAO, Tabela, Vetor
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Campo, Conteudo

_TENSOR = ("tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_txz", "tensao_tyz")
#: Acima disso a curva de deformação-vida não vale mais como baixo ciclo.
VIDA_MAXIMA = 1e6
#: Acréscimo de deformação abaixo disso é arredondamento da solução.
SOMA_MINIMA = 2e-4
#: Grandezas calculadas dos ciclos.
DOS_CICLOS = ("regime", "deformacao_somada", "deformacao_volta")
ELASTICO, ACOMODOU, ALTERNA, ACUMULA = range(4)
REGIMES = ("sempre elástico", "acomodou", "escoa nos dois sentidos", "soma deformação")


def da_peca(t: Tabela, nomes: list[str] | None) -> Vetor:
    """Máscara dos pontos das peças. ``None``, ou arquivo sem componente, vale para todos."""
    if nomes is None or not any(t.componentes):
        return np.ones(len(t.ids), dtype=bool)
    quais = [i for i, n in enumerate(t.componentes) if n in nomes]
    return np.isin(t.componente, quais)  # type: ignore[return-value]


def _pior(c: Campo | None, nomes: list[str] | None) -> float | None:
    if c is None or not (m := da_peca(c.tabela, nomes)).any():
        return None
    return float(np.abs(c.valores[m]).max())


def pecas(rodada: s.Rodada, material: s.Material, conteudo: Conteudo) -> list[s.PecaLida]:
    """Uma linha por peça. Sem peças conhecidas, o modelo inteiro conta como uma só, sem nome."""
    entradas: list[tuple[str, s.Material, bool, bool, list[str] | None]] = [(p.nome, p.material, p.elastica, p.verificar, [p.nome]) for p in rodada.pecas]
    entradas = entradas or [("", material, False, True, None)]
    etapas = conteudo.etapas()
    dados = {e.etapa: e for e in rodada.etapas}
    nao_linear = rodada.analise == "nao_linear"
    saida = []
    for nome, m, elastica, verificar, filtro in entradas:
        lida = s.PecaLida(nome=nome, material=m.nome, fy_MPa=m.fy_MPa, elastica=elastica, verificada=verificar, n=0, etapas=etapas,
                          tensao_MPa=[], deformacao_pct=[], deslocamento_mm=[], plastica_min_pct=[], plastica_max_pct=[])
        crescente = True
        for e in etapas:
            vm, total, plastica = (conteudo.campo(g, e) for g in ("tensao_vm", "deformacao_total", "deformacao_plastica"))
            crescente = crescente and not (e in dados and dados[e].fase == "alivio")
            sigma, eps, ep = _pior(vm, filtro), _pior(total, filtro), _pior(plastica, filtro)
            lida.n = max(lida.n, int(da_peca(vm.tabela, filtro).sum()) if vm is not None else 0)
            lida.tensao_MPa.append(sigma)
            lida.deformacao_pct.append(None if eps is None else 100 * eps)
            lida.deslocamento_mm.append(_deslocamento(conteudo, e, filtro))
            minimo, maximo = (None, None) if not nao_linear or elastica else limites_da_plastica(m, sigma, eps, crescente=crescente)
            if eps is not None and sigma is not None and m.fy_MPa and sigma < 0.95 * m.fy_MPa and eps <= 1.2 * sigma / verificacoes.razao_teorica(m):
                # Abaixo do fy e com a deformação que a lei elástica dá: não sobrou plástica de nenhuma etapa anterior.
                minimo = maximo = 0.0
            if ep is not None:
                minimo = maximo = ep
                lida.plastica_lida = True
            lida.plastica_min_pct.append(None if minimo is None else 100 * minimo)
            lida.plastica_max_pct.append(None if maximo is None else 100 * maximo)
        if nao_linear and m.fy_MPa:
            lida.carga_do_escoamento, lida.escoou_antes = _inicio(lida, dados, m.fy_MPa)
        saida.append(lida)
    return saida


def limites_da_plastica(m: s.Material, sigma: float | None, eps: float | None, *, crescente: bool) -> tuple[float | None, float | None]:
    """Entre quais valores está a deformação plástica, pela total e pela tensão.

    A total é a soma da elástica com a plástica, e a elástica equivalente vale σvM/(3G). Pela desigualdade
    triangular, εp fica entre ESTRN − σvM/(3G) e ESTRN + σvM/(3G). Com carga só crescente, não passa da total.
    """
    if eps is None:
        return None, None
    if sigma is None:
        return 0.0, eps if crescente else None
    elastica = sigma / verificacoes.razao_teorica(m)
    return max(0.0, eps - elastica), eps if crescente else eps + elastica


def _deslocamento(conteudo: Conteudo, etapa: int | None, filtro: list[str] | None) -> float | None:
    if (c := conteudo.campo("ures", etapa)) is not None:
        return _pior(c, filtro)
    valores = [v for g in ("ux", "uy", "uz") if (v := _pior(conteudo.campo(g, etapa), filtro)) is not None]
    return max(valores, default=None)


def _subida(dados: dict[int | None, s.Etapa], etapas: list[int | None]) -> list[int | None]:
    """Etapas da primeira subida da carga, até o primeiro pico."""
    saida: list[int | None] = []
    anterior = 0.0
    for e in etapas:
        carga = dados[e].carga if e in dados else None
        if carga is None or dados[e].fase == "alivio" or abs(carga) < anterior:
            break
        if abs(carga) > 0:
            saida.append(e)
        anterior = abs(carga)
    return saida


def _inicio(p: s.PecaLida, dados: dict[int | None, s.Etapa], fy: float) -> tuple[float | None, bool]:
    """Carga em que a peça começa a escoar na primeira subida, pela última etapa ainda elástica."""
    ultima: tuple[float, float] | None = None
    for e in _subida(dados, p.etapas):
        sigma, carga = p.tensao_MPa[p.etapas.index(e)], abs(dados[e].carga or 0.0)
        if sigma is None:
            continue
        if sigma >= fy:
            return (carga, True) if ultima is None else (min(carga, ultima[0] * fy / ultima[1]), False)
        if sigma > 0:
            ultima = (carga, sigma)
    return None, False


def rigidez(p: s.PecaLida, rodada: s.Rodada) -> tuple[float, float, float] | None:
    """Rigidez no começo e no fim da primeira subida (carga por mm) e a carga do fim."""
    dados = {e.etapa: e for e in rodada.etapas}
    pontos = [(0.0, 0.0)]
    for e in _subida(dados, p.etapas):
        u = p.deslocamento_mm[p.etapas.index(e)]
        if u is not None and u > pontos[-1][1]:
            pontos.append((abs(dados[e].carga or 0.0), u))
    if len(pontos) < 4:
        return None
    (a, b), (c, d) = pontos[1], pontos[-2]
    e_, f = pontos[-1]
    return (a / b, (e_ - c) / (f - d), e_) if b > 0 and f > d else None


def peca_dos_ciclos(lidas: list[s.PecaLida]) -> s.PecaLida | None:
    """A peça verificada que mais se deforma; sem deformação nos arquivos, a de maior tensão contra o fy."""
    uteis = [p for p in lidas if p.verificada and not p.elastica]

    def nota(p: s.PecaLida) -> tuple[float, float]:
        sigma = max((x for x in p.tensao_MPa if x is not None), default=0.0)
        return max((x for x in p.deformacao_pct if x is not None), default=-1.0), sigma / (p.fy_MPa or 1.0)

    return max(uteis, key=nota, default=None)


def _pares(rodada: s.Rodada, etapas: list[int | None], faltam: list[float]) -> list[tuple[s.Etapa, s.Etapa | None]]:
    """Cada pico de carga com o alívio que vem depois dele."""
    com = [e for e in rodada.etapas if e.etapa in etapas and e.carga is not None]
    saida: list[tuple[s.Etapa, s.Etapa | None]] = []
    i = 0
    while i < len(com):
        fim = i
        while fim + 1 < len(com) and com[fim + 1].fase == "carga":
            fim += 1
        if com[i].fase == "alivio":
            i += 1
            continue
        pico = max(com[i:fim + 1], key=lambda e: abs(e.carga or 0.0))
        depois = fim + 1
        while depois < len(com) and com[depois].fase == "alivio":
            depois += 1
        alivios = com[fim + 1:depois]
        ate = alivios[-1].tempo_s if alivios else None
        if pico.tempo_s is not None and any(pico.tempo_s < t and (ate is None or t < ate) for t in faltam):
            # A carga ainda virou entre as duas etapas: a primeira não é o pico do alívio que vem depois.
            i = depois
            continue
        saida.append((pico, min(reversed(alivios), key=lambda e: abs(e.carga or 0.0)) if alivios else None))
        i = depois
    return saida


def _diferenca(conteudo: Conteudo, nomes: tuple[str, ...], a: int | None, b: int | None, filtro: list[str] | None) -> Vetor | None:
    """Tensor da etapa ``a`` menos o da ``b``, nos pontos que estão nas duas."""
    colunas = []
    for g in nomes:
        ca, cb = conteudo.campo(g, a), conteudo.campo(g, b)
        if ca is None or cb is None:
            return None
        _, i, j = np.intersect1d(ca.tabela.ids, cb.tabela.ids, return_indices=True)
        m = da_peca(ca.tabela, filtro)[i]
        colunas.append(ca.valores[i][m] - cb.valores[j][m])
    return np.column_stack(colunas) if len(colunas[0]) else None


def von_mises(t: Vetor) -> Vetor:
    """Equivalente de von Mises de um tensor [xx, yy, zz, xy, xz, yz]."""
    x, y, z, a, b, c = t.T
    return np.sqrt(((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 3 * (a**2 + b**2 + c**2))  # type: ignore[no-any-return]


def deformacao_equivalente(t: Vetor) -> Vetor:
    """ESTRN de um tensor [EPSX, EPSY, EPSZ, GMXY, GMXZ, GMYZ], com as distorções de engenharia."""
    x, y, z, a, b, c = t.T
    m = (x + y + z) / 3
    return 2 * np.sqrt((((x - m) ** 2 + (y - m) ** 2 + (z - m) ** 2) / 2 + (a**2 + b**2 + c**2) / 4) / 3)  # type: ignore[no-any-return]


def vida(m: s.Material, faixa: float) -> float | None:
    """Ciclos até a trinca pela lei uniforme de Bäumel e Seeger para aço, com a faixa de deformação ``faixa``."""
    if not m.fu_MPa or faixa <= 0:
        return None
    razao = m.fu_MPa / m.E_MPa
    psi = 1.0 if razao <= 0.003 else max(1.375 - 125 * razao, 0.1)
    amplitude = faixa / 2

    def resiste(n: float) -> float:
        return float(1.5 * razao * (2 * n) ** -0.087 + 0.59 * psi * (2 * n) ** -0.58)

    baixo, alto = 0.5, VIDA_MAXIMA
    if resiste(alto) >= amplitude:
        return VIDA_MAXIMA
    if resiste(baixo) <= amplitude:
        return baixo
    for _ in range(60):
        meio = (baixo * alto) ** 0.5
        baixo, alto = (meio, alto) if resiste(meio) > amplitude else (baixo, meio)
    return baixo


def ciclos(rodada: s.Rodada, conteudo: Conteudo, p: s.PecaLida, m: s.Material) -> list[s.CicloDoEstudo]:
    """Medidas de cada par pico e alívio na peça que mais deforma."""
    faltam = picos_que_faltam(rodada, conteudo.solver)
    filtro = [p.nome] if p.nome else None
    onde = {e: i for i, e in enumerate(p.etapas)}
    saida = []
    for pico, alivio in _pares(rodada, p.etapas, faltam):
        if pico.etapa is None or not pico.carga:
            continue
        i = onde[pico.etapa]
        c = s.CicloDoEstudo(pico=pico.etapa, alivio=alivio.etapa if alivio else None, carga_do_pico=pico.carga,
                            carga_do_alivio=alivio.carga if alivio else None, deformacao_no_pico_pct=p.deformacao_pct[i],
                            deslocamento_no_pico_mm=p.deslocamento_mm[i])
        if alivio is not None:
            j = onde[alivio.etapa]
            c.tensao_residual_MPa, c.deformacao_residual_pct, c.deslocamento_residual_mm = p.tensao_MPa[j], p.deformacao_pct[j], p.deslocamento_mm[j]
            if (d := _diferenca(conteudo, _TENSOR, pico.etapa, alivio.etapa, filtro)) is not None:
                c.faixa_de_tensao_MPa = float(von_mises(d).max())
            if (d := _diferenca(conteudo, COMPONENTES_DA_DEFORMACAO, pico.etapa, alivio.etapa, filtro)) is not None:
                faixa = float(deformacao_equivalente(d).max())
                c.faixa_de_deformacao_pct, c.vida_em_ciclos = 100 * faixa, vida(m, faixa)
            _no_ponto(c, conteudo, filtro)
        saida.append(c)
    return saida


def _tensores(conteudo: Conteudo, etapas: list[int | None]) -> tuple[Tabela, list[Vetor]] | None:
    """Tensor de deformação de cada etapa nos elementos que estão em todas, na ordem da última."""
    lidos = [[conteudo.campo(g, e) for g in COMPONENTES_DA_DEFORMACAO] for e in etapas]
    if any(c is None for passo in lidos for c in passo):
        return None
    tabelas = [passo[0].tabela for passo in lidos if passo[0] is not None]
    ids = tabelas[0].ids
    for t in tabelas[1:]:
        ids = np.intersect1d(ids, t.ids)
    if not len(ids):
        return None
    saida = []
    for passo, t in zip(lidos, tabelas, strict=True):
        ordem = np.argsort(t.ids)
        i = ordem[np.searchsorted(t.ids, ids, sorter=ordem)]
        saida.append(np.column_stack([c.valores[i] for c in passo if c is not None]))
    t = tabelas[-1]
    return Tabela(t.ids[i], t.xyz[i], {}, t.componentes, t.componente[i], t.local), saida


def _no_ponto(c: s.CicloDoEstudo, conteudo: Conteudo, filtro: list[str] | None) -> None:
    """No elemento mais deformado no pico, separa o que voltou no alívio do que ficou."""
    if (lido := _tensores(conteudo, [c.pico, c.alivio])) is None:
        return
    t, (pico, alivio) = lido
    if not (m := da_peca(t, filtro)).any():
        return
    total = np.where(m, deformacao_equivalente(pico), -1.0)
    i = int(np.argmax(total))
    c.ponto, c.ponto_no_pico_pct = int(t.ids[i]), 100 * float(total[i])
    c.ponto_voltou_pct = 100 * float(deformacao_equivalente((pico - alivio)[[i]])[0])
    c.ponto_ficou_pct = 100 * float(deformacao_equivalente(alivio[[i]])[0])


def derivados(rodada: s.Rodada, material: s.Material, conteudo: Conteudo) -> tuple[dict[str, Campo], s.RegimeDosCiclos | None]:
    """Regime de cada elemento ao repetir a mesma carga, com o que volta e o que se soma.

    Compara o último par de ciclos seguidos com o mesmo pico. Se a segunda subida foi elástica, o segundo pico e o segundo
    alívio repetem o primeiro; o que muda é deformação plástica nova. Ponto que volta mais que 2·fy/(3G) escoou no alívio.
    """
    from app.calculo.fea.analise import Campo

    if rodada.analise != "nao_linear":
        return {}, None
    pares = [(a, b) for a, b in _pares(rodada, conteudo.etapas(), picos_que_faltam(rodada, conteudo.solver)) if b is not None and a.carga]
    iguais = [(x, y) for x, y in zip(pares[:-1], pares[1:], strict=True) if abs((x[0].carga or 0) - (y[0].carga or 0)) <= 0.01 * abs(x[0].carga or 0)]
    if not iguais:
        return {}, None
    (p1, a1), (p2, a2) = iguais[-1]
    if p1.etapa is None or p2.etapa is None or a1.etapa is None or a2.etapa is None:
        return {}, None
    ate = [e for e in conteudo.etapas() if e is not None and e <= a2.etapa and conteudo.campo(COMPONENTES_DA_DEFORMACAO[0], e) is not None]
    if (lido := _tensores(conteudo, [*(e for e in ate if e != a2.etapa), a2.etapa])) is None:
        return {}, None
    t, tensores = lido
    de = dict(zip(ate, tensores, strict=True))
    if not {p1.etapa, a1.etapa, p2.etapa} <= de.keys():
        return {}, None
    maior = np.max([deformacao_equivalente(x) for x in tensores], axis=0)
    volta = deformacao_equivalente(de[p2.etapa] - de[a2.etapa])
    faixa = np.maximum(volta, deformacao_equivalente(de[p2.etapa] - de[a1.etapa]))
    somada = np.maximum(deformacao_equivalente(de[p2.etapa] - de[p1.etapa]), deformacao_equivalente(de[a2.etapa] - de[a1.etapa]))
    regime = np.zeros(len(t.ids))
    linhas = []
    entradas: list[tuple[str, s.Material, bool, bool]] = [(p.nome, p.material, p.elastica, p.verificar) for p in rodada.pecas] or [("", material, False, True)]
    for nome, m, elastica, verificar in entradas:
        dela = da_peca(t, [nome] if nome else None)
        if elastica or not m.fy_MPa or not dela.any():
            continue
        limite = m.fy_MPa / verificacoes.razao_teorica(m)
        escoou = maior > limite
        qual = np.where(~escoou, ELASTICO, np.where(somada > 1.001 * SOMA_MINIMA, ACUMULA, np.where(faixa > 2.2 * limite, ALTERNA, ACOMODOU)))
        regime[dela] = qual[dela]
        if verificar:
            parte = 100 * np.bincount(qual[dela], minlength=4) / dela.sum()
            linhas.append(s.RegimeDaPeca(nome=nome, n=int(dela.sum()), elastico_pct=parte[0], acomodou_pct=parte[1], alterna_pct=parte[2],
                                         acumula_pct=parte[3], somada_max_pct=100 * float(np.max(somada[dela], initial=0.0, where=escoou[dela]))))
    if not linhas:
        return {}, None
    fonte = conteudo.campo(COMPONENTES_DA_DEFORMACAO[0], a2.etapa)
    prontos = {g: Campo(g, a2.etapa, a2.tempo_s, t, v, fonte.arquivos if fonte else [], fonte.sha if fonte else "") for g, v in zip(DOS_CICLOS, (regime, somada, volta), strict=True)}
    return prontos, s.RegimeDosCiclos(picos=(p1.etapa, p2.etapa), alivios=(a1.etapa, a2.etapa), carga=p2.carga or 0.0, pecas=linhas)


def picos_que_faltam(rodada: s.Rodada, solver: s.DadosDoSolver) -> list[float]:
    """Instantes da curva de tempo da carga que não têm etapa exportada."""
    tempos = [e.tempo_s for e in rodada.etapas if e.tempo_s is not None]
    if not tempos:
        return []
    pedidos = sorted({t for c in solver.cargas for t, _ in c.curva[1:] if len(c.curva) > 2})
    folga = 0.02 * max(max(pedidos, default=0.0), 1e-9)
    return [t for t in pedidos if min(abs(t - x) for x in tempos) > folga]


def maior_pico_que_falta(rodada: s.Rodada, solver: s.DadosDoSolver) -> float | None:
    """Parte da carga (1 = 100 %) no maior pico da curva, se ele não foi exportado e passa do que veio."""
    from app.calculo.fea.entrada import carga_principal, multiplicador

    c = carga_principal(solver.cargas)
    faltam = picos_que_faltam(rodada, solver)
    if c is None or not faltam:
        return None
    vieram = max((abs(multiplicador(c.curva, e.tempo_s)[0]) for e in rodada.etapas if e.tempo_s is not None), default=0.0)
    maior = max((abs(y) for t, y in c.curva if t in faltam), default=0.0)
    return maior if maior > 1.01 * vieram else None


def faces_por_peca(t: Tabela, faces: list[campos.Face], minimo: int = 12) -> list[campos.Face]:
    """Separa as faces por peça e junta os retalhos de cada uma numa só entrada."""
    varias = sum(bool(c) for c in t.componentes) >= 2
    if not varias and len(faces) <= 60:
        return faces
    prontas: list[campos.Face] = []
    for k, nome in enumerate(t.componentes):
        da_vez, sobras = [], []
        peca, fim = (nome, f"@{nome}") if varias else ("", "")
        for f in faces:
            i = f.indices[t.componente[f.indices] == k]
            if not len(i):
                continue
            if f.tipo == "plana" and len(i) >= minimo:
                da_vez.append(campos.Face(f.id + fim, f.tipo, i, f.normal, f.posicao, f.area if len(i) == len(f.indices) else None, peca))
            else:
                sobras.append(i)
        if sobras:
            da_vez.append(campos.Face("curva" + fim, "curva", np.concatenate(sobras), peca=peca))
        prontas += da_vez
    return sorted(prontas, key=lambda f: -len(f.indices))
