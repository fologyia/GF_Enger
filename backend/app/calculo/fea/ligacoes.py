"""O que o estudo manda para outras ferramentas: o ponto crítico para a Análise de fadiga e os parafusos para as Juntas.

Fadiga: com pico e alívio exportados, a tensão alternada e a média saem do tensor em cada ponto,
σa = vM(σ_pico − σ_alívio)/2 e σm = vM((σ_pico + σ_alívio)/2), e o ponto escolhido é o de maior tensão alternada
equivalente de Goodman, σa/(1 − σm/Sut). Sem o alívio, a carga vai de zero ao pico (R = 0): σa = σm = σmáx/2.
A média em von Mises não tem sinal; uma média de compressão entra como tração, a favor da segurança.
Com um estudo de fadiga do SolidWorks, vai o ponto de menor vida dele, com o ciclo do evento e a tensão que o estudo usa:
a Análise de fadiga é a conferência à mão, e as duas contas precisam ser do mesmo caso, mesmo sem os pontos da curva S-N.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

import numpy as np

from app.calculo.fea import campos, historico
from app.calculo.fea.leitura import Vetor, simples
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Conteudo

_TENSOR = ("tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_txz", "tensao_tyz")
#: As Juntas aceitam até 40 casos de carga.
CASOS_MAXIMOS = 40
#: Diferença tolerada entre o ponto gravado na Análise de fadiga e o do estudo: 1 % ou 0,5 MPa.
TOLERANCIA = 0.01, 0.5


def _tensor(conteudo: Conteudo, etapa: int | None, nomes: list[str] | None) -> tuple[Vetor, Vetor, Vetor] | None:
    """Identificadores, posições e tensor [xx, yy, zz, xy, xz, yz] dos pontos das peças na etapa."""
    lidos = [conteudo.campo(g, etapa) for g in _TENSOR]
    if any(c is None for c in lidos):
        return None
    cs = [c for c in lidos if c is not None]
    ids = cs[0].tabela.ids[historico.da_peca(cs[0].tabela, nomes)]
    for c in cs[1:]:
        ids = np.intersect1d(ids, c.tabela.ids)
    if not len(ids):
        return None
    ids = np.unique(ids)
    colunas = []
    for c in cs:
        _, _, j = np.intersect1d(ids, c.tabela.ids, return_indices=True)
        colunas.append(c.valores[j])
    _, _, k = np.intersect1d(ids, cs[0].tabela.ids, return_indices=True)
    return ids, cs[0].tabela.xyz[k], np.column_stack(colunas)


def _em_comum(a: tuple[Vetor, Vetor, Vetor], b: tuple[Vetor, Vetor, Vetor]) -> tuple[Vetor, Vetor, Vetor, Vetor]:
    ids, i, j = np.intersect1d(a[0], b[0], return_indices=True)
    return ids, a[1][i], a[2][i], b[2][j]


def _equivalente(sa: Vetor, sm: Vetor, sut: float | None) -> Vetor:
    """Tensão alternada equivalente de Goodman; sem Sut, a própria alternada."""
    if not sut:
        return sa
    folga = 1 - sm / sut
    return np.where(folga > 0, sa / np.maximum(folga, 1e-12), np.inf)


def _da_peca(rodada: s.Rodada, m: s.Material) -> list[tuple[str, s.Material, list[str] | None]]:
    if not rodada.pecas:
        return [("", m, None)]
    return [(p.nome, p.material, [p.nome]) for p in rodada.pecas if p.verificar]


def para_fadiga(rodada: s.Rodada, conteudo: Conteudo, m: s.Material, etapa: int | None,
                ciclos: list[s.CicloDoEstudo], fy: float | None, fadigas: list[s.FadigaDoSolid] | None = None) -> list[s.PontoParaFadiga]:
    """O ponto de cada peça verificada que governa a fadiga, pelo tensor dos pares pico e alívio ou pelo pico."""
    pares = [(c.pico, c.alivio) for c in ciclos if c.alivio is not None]
    saida = []
    for nome, material, filtro in _da_peca(rodada, m):
        sut, sy = material.fu_MPa, material.fy_MPa or fy
        melhor: tuple[float, s.PontoParaFadiga] | None = None
        do_evento = next((f for f in fadigas or [] if f.ciclo and f.vida and f.vida.ponto and (not nome or f.vida.componente == nome)), None)
        if do_evento is not None and (c := do_evento.ciclo) and (v := do_evento.vida) and v.ponto:
            melhor = 0.0, s.PontoParaFadiga(
                peca=nome, no=v.no, ponto=v.ponto, metodo="evento", evento=c.evento, pico=None,
                sigma_a_MPa=c.sigma_a_MPa, sigma_m_MPa=c.sigma_m_MPa, sigma_max_MPa=c.sigma_a_MPa + abs(c.sigma_m_MPa),
                material=material.nome, Sut_MPa=sut, Sy_MPa=sy)
        for pico, alivio in pares if melhor is None else ():
            a, b = _tensor(conteudo, pico, filtro), _tensor(conteudo, alivio, filtro)
            if a is None or b is None:
                continue
            ids, xyz, tp, tv = _em_comum(a, b)
            if not len(ids):
                continue
            sa, sm = historico.von_mises(tp - tv) / 2, historico.von_mises((tp + tv) / 2)
            eq = _equivalente(sa, sm, sut)
            i = int(np.argmax(eq))
            if melhor is None or eq[i] > melhor[0]:
                melhor = float(eq[i]), s.PontoParaFadiga(
                    peca=nome, no=int(ids[i]), ponto=campos.ponto(xyz[i]), metodo="ciclo", pico=pico, alivio=alivio,
                    sigma_a_MPa=float(sa[i]), sigma_m_MPa=float(sm[i]), sigma_max_MPa=float(historico.von_mises(tp[i:i + 1])[0]),
                    material=material.nome, Sut_MPa=sut, Sy_MPa=sy)
        if melhor is None:
            vm = conteudo.campo("tensao_vm", etapa)
            if vm is not None and (mascara := historico.da_peca(vm.tabela, filtro)).any():
                ids, xyz, valores = vm.tabela.ids[mascara], vm.tabela.xyz[mascara], vm.valores[mascara]
            elif (t := _tensor(conteudo, etapa, filtro)) is not None:
                ids, xyz, valores = t[0], t[1], historico.von_mises(t[2])
            else:
                continue
            i = int(np.argmax(valores))
            maximo = float(valores[i])
            melhor = 0.0, s.PontoParaFadiga(
                peca=nome, no=int(ids[i]), ponto=campos.ponto(xyz[i]), metodo="pulsante", pico=etapa,
                sigma_a_MPa=maximo / 2, sigma_m_MPa=maximo / 2, sigma_max_MPa=maximo,
                material=material.nome, Sut_MPa=sut, Sy_MPa=sy)
        ponto = melhor[1]
        ponto.escoa = bool(sy and ponto.sigma_max_MPa > sy)
        saida.append(ponto)
    return saida


def _diametro(nome: str) -> float | None:
    achado = re.search(r"\bM\s?(\d+(?:[.,]\d+)?)", nome, re.IGNORECASE)
    return float(achado.group(1).replace(",", ".")) if achado else None


def para_juntas(solver: s.DadosDoSolver, ciclos: list[s.CicloDoEstudo]) -> list[s.ConectorParaJunta]:
    """Cada parafuso com os esforços dos picos; sem picos marcados, os de todas as etapas exportadas."""
    picos = {c.pico for c in ciclos}
    por_nome: dict[str, list[s.ConectorDoEstudo]] = {}
    for c in solver.conectores:
        if any(x in simples(c.nome) for x in ("pino", "pin ")):
            continue
        por_nome.setdefault(c.nome, []).append(c)
    saida = []
    for nome, lista in por_nome.items():
        casos = [c for c in lista if c.etapa in picos] or lista
        if len(casos) > CASOS_MAXIMOS:
            casos = sorted(casos, key=lambda c: -(abs(c.axial_N) + abs(c.cortante_N)))[:CASOS_MAXIMOS]
        casos = sorted(casos, key=lambda c: (c.etapa is None, c.etapa or 0))
        saida.append(s.ConectorParaJunta(nome=nome, diametro_mm=_diametro(nome), casos=casos))
    return saida


def mesmo_ponto(ligada: s.FadigaLigada, atual: s.PontoParaFadiga) -> bool:
    """Se o ponto gravado na Análise de fadiga ainda é o do estudo, dentro da tolerância."""
    relativa, absoluta = TOLERANCIA
    return all(abs(x - y) <= max(relativa * max(abs(x), abs(y)), absoluta)
               for x, y in ((ligada.sigma_a_MPa, atual.sigma_a_MPa), (ligada.sigma_m_MPa, atual.sigma_m_MPa)))
