"""O conteúdo do memorial da estrutura desenhada, em blocos: o Word da página e o registro do projeto saem daqui.

As contas são refeitas pelos mesmos solucionadores da tela. A peça guarda A, I e W; o resto da seção (Q, t, J, C_w e
a inércia do outro eixo) vem do catálogo ou do desenho, na tela e aqui. Quando a tela não acha a fonte da seção e o
memorial acha, no documento do projeto, a verificação que só ele fez sai com essa diferença escrita. O que nem ele
pôde conferir entra no parecer: a peça não fica como "Atende" sem ressalva.

A tensão combinada (von Mises ao longo da altura) é uma conferência a mais: não é critério da tela, então o que
passa do limite sai como atenção, e não como reprovação.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from app.calculo import estrutura, secoes, vigas
from app.calculo.conjuntos import desenho, sugestao
from app.calculo.conjuntos import lateral as lt
from app.calculo.conjuntos import verificacoes as vf
from app.calculo.conjuntos.desenho import n
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao, SecaoUsada, levantar, propriedades
from app.calculo.quadros import quadro
from app.schemas import barras as b
from app.schemas import portico as p
from app.schemas import vigas as v
from core import geometria_da_secao as gs
from core import secao_desenhada as sd

Bloco = dict[str, Any]

#: Resultados (casos ou combinações) com diagramas; o que governa vem primeiro.
DIAGRAMAS = 6
#: Linhas de um quadro de resultados; acima disso ele traz só o que governa em cada peça.
LINHAS = 90
#: Peças com a memória de cálculo inteira. Com mais, só a que governa cada verificação.
PECAS_COM_MEMORIA = 3
#: Apoios distribuídos com a figura da reação, em cada resultado.
BASES_COM_FIGURA = 3

NOME_DO_ESTADO = {
    "vazio": "vazio", "isostatico": "isostático (as reações saem só do equilíbrio)",
    "hiperestatico": "hiperestático (resolvido pela rigidez das peças)", "mecanismo": "mecanismo (falta vínculo)",
    "invalido": "incompleto",
}
NOME_DO_APOIO = {"engaste": "engaste", "pino": "pino", "rolete": "rolete", "mola": "mola", "deslizante": "engaste deslizante"}
NOME_DA_LIGACAO = {"rigida": "rígida", "pino": "pino (articulada)", "parafuso": "parafusada (rígida)", "solda": "soldada (rígida)"}
DIRECAO = {"local": "perpendicular à peça", "global": "vertical", "axial": "ao longo da peça"}
TENSAO, FLECHA, CISALHAMENTO, FLAMBAGEM = "Tensão normal", "Flecha", "Cisalhamento", "Flambagem"
NORMAL_E_MOMENTO, COMBINADA, COM_TORQUE = "Normal com momento", "Tensão combinada", "Tensão combinada, com o torque"
CAPACIDADE, LATERAL = "Capacidade informada", "Flambagem lateral"
ORDEM = (TENSAO, FLECHA, CISALHAMENTO, FLAMBAGEM, LATERAL, NORMAL_E_MOMENTO, CAPACIDADE, COMBINADA, COM_TORQUE)
NOME_DA_NAO_CONFERIDA = {
    "resistencia": "resistência", "cisalhamento": "cisalhamento", "flambagem_fora_do_plano": "flambagem fora do plano",
    "flambagem_lateral": "flambagem lateral",
}


# --------------------------------------------------------------------------- blocos


def paragrafo(texto: str, *, com_o_proximo: bool = False) -> Bloco:
    return {"tipo": "paragrafo", "texto": texto, "manter_com_proximo": com_o_proximo}


def subtitulo(texto: str) -> Bloco:
    return {"tipo": "subtitulo", "texto": texto}


def nota(texto: str) -> Bloco:
    return {"tipo": "nota", "texto": texto}


def bullets(itens: Sequence[str]) -> list[Bloco]:
    return [{"tipo": "bullets", "itens": list(itens)}] if itens else []


def formula(texto: str) -> Bloco:
    return {"tipo": "formula", "texto": texto}


def imagem(figura: desenho.Figura) -> Bloco:
    return {"tipo": "imagem", "png": figura.png, "legenda": figura.legenda, "largura_pol": figura.largura_pol}


def tabela(legenda: str, colunas: Sequence[tuple[str, float]], linhas: Sequence[Sequence[Any]], fonte: float = 8.5) -> list[Bloco]:
    return [{"tipo": "tabela", **q} for q in quadro(legenda, colunas, linhas, fonte=fonte)]


# --------------------------------------------------------------------------- a conta


@dataclass
class Conta:
    """Uma verificação de uma peça (ou apoio) no pior caso, com a conta escrita."""

    nome: str
    peca: str
    onde: str
    solicitante: float
    resistente: float
    unidade: str
    u: float
    caso: str = ""
    s: float | None = None
    equacoes: list[str] = field(default_factory=list)
    texto: str = ""
    referencia: str = ""
    #: A página já mostra esta verificação para esta peça.
    na_tela: bool = True
    #: Conferência a mais: acima do limite é atenção, não reprovação.
    informativa: bool = False
    #: Os esforços no ponto (N, N·mm), para o mapa de tensões.
    esforcos: tuple[float, float, float] = (0.0, 0.0, 0.0)

    @property
    def passa(self) -> bool:
        return self.u <= 1.0 + 1e-9

    @property
    def situacao(self) -> str:
        return "Atende" if self.passa else "Atenção" if self.informativa else "Não atende"


@dataclass
class Calculo:
    """A estrutura resolvida, as seções dela e as verificações."""

    original: p.Portico
    #: Com a seção de cada peça completa e o peso próprio como carga.
    preparado: p.Portico
    resultado: p.ResultadoDoPortico
    secoes: list[SecaoUsada]
    contas: list[Conta]
    #: O maior U que a página mostra e o que governa nela.
    na_tela: tuple[float, str, str, str] | None
    avisos: list[str]
    #: Peças com seção e sem Sy (não há com o que comparar) e peças sem seção.
    sem_sy: list[str]
    sem_secao: list[str]
    #: A barra pelo núcleo de vigas, no resultado que governa.
    barra: tuple[str, v.ModeloDaViga, v.ResultadoDaViga] | None = None
    #: O que vale para a peça e não deu para conferir: "flambagem lateral de V1 (falta ...)".
    nao_conferidas: list[str] = field(default_factory=list)

    @property
    def resolvido(self) -> bool:
        return bool(self.resultado.casos)

    @property
    def resultados(self) -> list[p.ResultadoDoCaso]:
        """Os que se verificam: as combinações ou, sem elas, os casos."""
        return self.resultado.combinacoes or self.resultado.casos

    @property
    def nomes(self) -> dict[str, str]:
        return {pc.id: pc.nome or pc.id for pc in self.original.pecas}

    @property
    def governante(self) -> Conta | None:
        return max((c for c in self.contas if not c.informativa), key=lambda c: c.u, default=None)

    @property
    def veredito(self) -> tuple[str, str, str]:
        """O resultado, o tom do quadro e a leitura dele."""
        if not self.resolvido:
            return "Sem solução", "erro", "A estrutura não tem solução de equilíbrio: " + "; ".join(
                x.mensagem.rstrip(".") for x in self.resultado.pendencias) + "."
        governa = self.governante
        if governa is None:
            return "Sem verificação", "atencao", ("Os esforços e as reações valem, mas nenhuma peça tem seção com resistência "
                                                  "(Sy) para verificar.")
        leitura = f"Governa {_frase(governa)}, U = {uso(governa.u)}."
        falham = [c for c in self.contas if not c.passa and not c.informativa]
        atencao = [c for c in self.contas if not c.passa and c.informativa]
        if atencao:
            pior = max(atencao, key=lambda c: c.u)
            leitura += (f" A tensão combinada (von Mises) em {pior.onde} chega a {n(pior.solicitante)} MPa, "
                        f"{n(100 * (pior.u - 1), 2)} % acima do escoamento: conferir antes de aprovar.")
        faltam = [*self.sem_secao, *self.sem_sy]
        if faltam:
            leitura += f" Sem verificação de resistência: {', '.join(faltam)}."
        if self.nao_conferidas:
            leitura += f" Ficou sem conferir: {_lista(self.nao_conferidas, 4)}."
        if falham:
            return "Não atende", "erro", leitura
        if atencao:
            return "Atende, com atenção", "atencao", leitura
        return ("Atende, em parte", "atencao", leitura) if faltam or self.nao_conferidas else ("Atende", "ok", leitura)


def uso(u: float) -> str:
    """O U com duas casas; o que passa pouco de 1 ganha casas, para não aparecer "1,00" ao lado de "Não atende"."""
    if not math.isfinite(u):
        return "∞"
    casas = next((k for k in (2, 3, 4) if u <= 1 + 1e-9 or round(u, k) > 1), 5)
    return f"{u:.{casas}f}".replace(".", ",")


def _limpo(valor: float, referencia: float) -> float:
    """O resto numérico (até um milionésimo do maior da estrutura) vira zero."""
    return 0.0 if abs(valor) <= 1e-6 * abs(referencia) else valor


def _escalas(casos: Sequence[p.ResultadoDoCaso]) -> tuple[float, float]:
    """A maior força e o maior momento da estrutura (N, N·mm)."""
    pecas = [r for c in casos for r in c.pecas]
    reacoes = [r for c in casos for r in c.reacoes]
    pontos = [r for c in casos for d in c.distribuidas for r in d.concentradas]
    forca = max([abs(x) for r in pecas for x in (r.N_max, r.V_max)] + [abs(x) for r in reacoes for x in (r.rx, r.ry)]
                + [abs(x) for r in pontos for x in (r.f, r.ft)], default=0.0)
    momento = max([abs(r.M_max) for r in pecas] + [abs(r.mz) for r in reacoes] + [abs(r.mz) for r in pontos], default=0.0)
    return forca, momento


def _frase(c: Conta) -> str:
    return f"{c.nome[0].lower()}{c.nome[1:]} em {c.onde}"


def _onde(nome: str, caso: str, s: float | None) -> str:
    return f"{nome}, {caso}" + (f", s = {n(s)} mm" if s is not None else "")


def _pot(nmm: float) -> str:
    """Momento em N·mm para dentro da conta: 6,232·10^6."""
    return f"{n(nmm / 1e6)}·10^6"


def _da_equacao(u: float, resistente: str, s: float, r: float, letra: str) -> str:
    return f"U = {letra}/{resistente} = {n(s)}/{n(r)} = {uso(u)}"


def _tensao_normal(r: p.ResultadoDaPeca, sec: vf.SecaoVerificada, onde: tuple[str, str]) -> Conta | None:
    if not sec.sy or not sec.w or not r.pontos:
        return None
    area, w = sec.area, sec.w
    maior = max(abs(x.N) / area + abs(x.M) / w for x in r.pontos)
    # No apoio há dois cortantes no mesmo ponto, um de cada lado: fica o maior, que é o do mapa de tensões.
    ponto = max((x for x in r.pontos if abs(x.N) / area + abs(x.M) / w >= (1 - 1e-9) * maior), key=lambda x: abs(x.V))
    sn, sm = abs(ponto.N) / area, abs(ponto.M) / w
    sigma = sn + sm
    com_n, com_m = sn > 1e-6 * sec.sy, sm > 1e-6 * sec.sy
    letras = " + ".join([*(["|N|/A"] if com_n else []), *(["|M|/W"] if com_m or not com_n else [])])
    contas = " + ".join([*([f"{n(abs(ponto.N))}/{n(area)}"] if com_n else []),
                         *([f"{_pot(abs(ponto.M))}/{n(w)}"] if com_m or not com_n else [])])
    return Conta(
        TENSAO, r.peca, _onde(*onde, ponto.s), sigma, sec.sy, "MPa", sigma / sec.sy, onde[1], ponto.s,
        [f"σ = {letras} = {contas} = {n(sigma)} MPa", _da_equacao(sigma / sec.sy, "S_y", sigma, sec.sy, "σ")],
        "Maior tensão normal na fibra mais afastada, com N e M do mesmo ponto.", "Teoria de vigas", esforcos=(ponto.N, ponto.V, ponto.M),
    )


def _flecha(r: p.ResultadoDaPeca, limite: float, soltas: tuple[bool, bool], onde: tuple[str, str]) -> Conta | None:
    delta, vao = sugestao.flecha_verificada(r.pontos, r.comprimento, soltas)
    if vao <= 0:
        return None
    admissivel = vao / limite
    balanco = soltas[0] != soltas[1]
    vao_texto = f"2·{n(r.comprimento)}" if balanco else n(r.comprimento)
    return Conta(
        FLECHA, r.peca, _onde(*onde, None), delta, admissivel, "mm", delta / admissivel, onde[1], None,
        [f"δ_adm = {'2·L' if balanco else 'L'}/{n(limite)} = {vao_texto}/{n(limite)} = {n(admissivel)} mm",
         _da_equacao(delta / admissivel, "δ_adm", delta, admissivel, "δ")],
        "A flecha é a relativa à ponta presa, com vão 2L, porque a peça tem uma ponta livre." if balanco
        else "A flecha é a relativa à reta entre as duas pontas da peça.",
        f"Limite escolhido na página: L/{n(limite)}",
    )


def _cisalhamento(x: p.VerificacaoDaPeca, r: p.ResultadoDaPeca, sec: vf.SecaoVerificada, onde: tuple[str, str], na_tela: bool) -> Conta:
    cortante = max(abs(pt.V) for pt in r.pontos)
    # Com o cortante constante num trecho, a posição é o começo dele, e não um ponto qualquer.
    ponto = next(pt for pt in r.pontos if abs(pt.V) >= (1 - 1e-6) * cortante)
    tau, tau_r = x.solicitante or 0.0, x.resistente or 1.0
    conta = (f"τ = V·Q/(I·t) = {n(cortante)}·{n(sec.q)}/({n(sec.inercia)}·{n(sec.t)}) = {n(tau)} MPa"
             if sec.q > 0 and sec.t > 0 else f"τ = V/A_v = {n(cortante)}/{n(sec.av)} = {n(tau)} MPa")
    return Conta(
        CISALHAMENTO, r.peca, _onde(*onde, ponto.s), tau, tau_r, "MPa", x.u, onde[1], ponto.s,
        [conta, f"τ_R = S_y/√3 = {n(sec.sy or 0)}/√3 = {n(tau_r)} MPa", _da_equacao(x.u, "τ_R", tau, tau_r, "τ")],
        "Maior tensão de cisalhamento, na linha do centro de gravidade." if sec.q > 0 else "Cortante na área de cisalhamento da alma.",
        "Jourawski e escoamento de von Mises", na_tela=na_tela, esforcos=(ponto.N, ponto.V, ponto.M),
    )


def _flambagem(x: p.VerificacaoDaPeca, r: p.ResultadoDaPeca, sec: vf.SecaoVerificada, onde: tuple[str, str], na_tela: bool) -> Conta:
    fora = x.plano == "fora_do_plano"
    inercia = sec.inercia_fora if fora else sec.inercia
    kl, sy = x.comprimento_efetivo_mm or r.comprimento, sec.sy or 1.0
    raio = math.sqrt(inercia / sec.area)
    esbeltez = kl / raio
    resistente, comprime = x.resistente or 1.0, x.solicitante or 0.0
    if esbeltez >= math.sqrt(2 * math.pi**2 * sec.e / sy):
        conta = f"N_R = π²·E·A/λ² = π²·{n(sec.e)}·{n(sec.area)}/{n(esbeltez)}² = {n(resistente / 1e3)}·10^3 N"
        modo = "coluna longa, Euler"
    else:
        conta = (f"N_R = A·(S_y − (S_y·λ/(2·π))²/E) = {n(sec.area)}·({n(sy)} − ({n(sy)}·{n(esbeltez)}/(2·π))²/{n(sec.e)}) "
                 f"= {n(resistente / 1e3)}·10^3 N")
        modo = "coluna intermediária, Johnson"
    origem = ("entre os pontos que seguram a peça de lado" if fora else "da flambagem elástica do conjunto, com as normais deste resultado")
    return Conta(
        FLAMBAGEM, r.peca, _onde(*onde, x.s), comprime / 1e3, resistente / 1e3, "kN", x.u, onde[1], x.s,
        [f"λ = K·L/r = {n(kl)}/{n(raio)} = {n(esbeltez)}", conta,
         _da_equacao(x.u, "N_R", comprime / 1e3, resistente / 1e3, "N")],
        f"Flambagem {'fora do' if fora else 'no'} plano ({modo}), com o comprimento efetivo {origem}.",
        "Shigley, colunas de Euler e Johnson", na_tela=na_tela,
    )


def _flambagem_lateral(
    x: p.VerificacaoDaPeca, r: p.ResultadoDaPeca, sec: vf.SecaoVerificada, onde: tuple[str, str], na_tela: bool,
    pior: tuple[lt.Trecho, lt.Resistencia] | None,
) -> Conta | None:
    if pior is None or not sec.sy or not sec.w:
        return None
    t, q = pior
    raio = math.sqrt(sec.inercia_fora / sec.area)
    ny = math.pi**2 * sec.e * sec.inercia_fora / t.lb**2
    solida = sec.tipo == "retangular"
    equacoes = [
        f"r_y = √(I_y/A) = √({n(sec.inercia_fora)}/{n(sec.area)}) = {n(raio)} mm",
        (f"L_p = 0,13·r_y·E·√(J·A)/M_pl = 0,13·{n(raio)}·{n(sec.e)}·√({n(sec.j)}·{n(sec.area)})/({_pot(q.m_pl)}) = {n(q.lp)} mm"
         if sec.tipo in ("retangular", "caixao") else f"L_p = 1,76·r_y·√(E/S_y) = 1,76·{n(raio)}·√({n(sec.e)}/{n(sec.sy)}) = {n(q.lp)} mm"),
        f"M_r = {'' if solida else '0,7·'}S_y·W = {'' if solida else '0,7·'}{n(sec.sy)}·{n(sec.w)} = {n(q.m_elastico / 1e6)} kN·m; L_r = {n(q.lr)} mm",
    ]
    if q.regime == "elastico":
        assimetria = f"{n(q.beta / 2)} + " if q.beta else ""
        dentro = f"({n(q.beta / 2)})² + " if q.beta else ""
        equacoes += [
            f"P = π²·E·I_y/L_b² = π²·{n(sec.e)}·{n(sec.inercia_fora)}/{n(t.lb)}² = {n(ny / 1e3)} kN",
            (f"M_R = M_cr = C_b·P·[{'β/2 + ' if q.beta else ''}√({'(β/2)² + ' if q.beta else ''}C_w/I_y + G·J/P)] = {n(q.cb, 3)}·{n(ny / 1e3)}·10^3·"
             f"[{assimetria}√({dentro}{n(sec.cw / sec.inercia_fora)} + {n(sec.g * sec.j / ny)})] = {n(q.m_r / 1e6)} kN·m"),
        ]
    else:
        equacoes.append(
            f"M_R = C_b·[M_pl − (M_pl − M_r)·(L_b − L_p)/(L_r − L_p)] = {n(q.cb, 3)}·[{n(q.m_pl / 1e6)} − ({n(q.m_pl / 1e6)} − "
            f"{n(q.m_elastico / 1e6)})·({n(t.lb)} − {n(q.lp)})/({n(q.lr)} − {n(q.lp)})] = {n(q.m_r / 1e6)} kN·m")
    equacoes.append(_da_equacao(x.u, "M_R", t.m / 1e6, q.m_r / 1e6, "M"))
    return Conta(
        LATERAL, r.peca, _onde(*onde, x.s), t.m / 1e6, q.m_r / 1e6, "kN·m", x.u, onde[1], x.s, equacoes,
        f"O trecho sem travamento lateral tem L_b = {n(t.lb)} mm, e a flambagem é {'elástica' if q.regime == 'elastico' else 'inelástica'}. "
        f"C_b = {n(q.cb, 3)}" + (", pelo diagrama de momentos do trecho." if q.cb != 1 else "."),
        "NBR 8800:2008, 5.4.2 e Anexo G, sem coeficiente", na_tela=na_tela,
    )


def _normal_e_momento(x: p.VerificacaoDaPeca, r: p.ResultadoDaPeca, sec: vf.SecaoVerificada, onde: tuple[str, str], na_tela: bool) -> Conta:
    normal, momento = x.parcela_normal or 0.0, x.parcela_momento or 0.0
    reduzido = (x.resistente or 0.0) < (sec.w or 0.0) * (sec.sy or 0.0) * (1 - 1e-9)
    return Conta(
        NORMAL_E_MOMENTO, r.peca, _onde(*onde, x.s), x.u, 1.0, "", x.u, onde[1], x.s,
        [f"U_M = M/{'M_R' if reduzido else '(W·S_y)'} = {_pot(x.solicitante or 0)}/({_pot(x.resistente or 1)}) = {n(momento)}",
         f"U = N/N_R + U_M = {n(normal)} + {n(momento)} = {uso(x.u)}"],
        "M é o momento de segunda ordem" + (f", {n(x.amplificacao)} vezes o de primeira ordem." if x.amplificacao else ".")
        + (" M_R é o da flambagem lateral." if reduzido else ""),
        "Interação linear", na_tela=na_tela,
    )


def _mudanca_de_largura(faixas: gs.Faixas, i: int) -> str:
    """Se o ponto cai onde a seção muda de largura (a junção da alma com a mesa), diz de quanto para quanto."""
    perto = np.abs(faixas.y - faixas.y[i]) <= 1e-6 * (faixas.y_topo - faixas.y_base) * 2
    larguras = faixas.b[perto]
    if len(larguras) < 2 or larguras.min() <= 0 or larguras.max() / larguras.min() < 1.05:
        return ""
    return f", onde a largura passa de {n(float(larguras.max()))} para {n(float(larguras.min()))} mm"


def _combinada(
    pares: Sequence[tuple[p.ResultadoDoCaso, p.ResultadoDaPeca]], sec: vf.SecaoVerificada, analise: sd.Analise, nome: str,
) -> Conta | None:
    """O maior von Mises pela teoria de vigas: σ e τ no mesmo ponto da altura, em todas as posições da peça."""
    if not sec.sy or not sec.w:
        return None
    try:
        faixas = gs.faixas_da_secao(secoes.geometria_das_partes(analise))
    except ValueError:
        return None
    por_v = np.where(faixas.b > 0, np.abs(faixas.q) / (faixas.inercia * np.where(faixas.b > 0, faixas.b, 1.0)), 0.0)
    braco = np.abs(faixas.y) / sec.inercia
    melhor: tuple[float, int, str, p.PontoDoDiagrama] | None = None
    maior_sigma = 0.0
    for caso, r in pares:
        normal, momento, cortante = (np.array([abs(getattr(pt, g)) for pt in r.pontos]) for g in ("N", "M", "V"))
        sigma = normal[:, None] / sec.area + momento[:, None] * braco[None, :]
        mises = np.sqrt(sigma**2 + 3 * (cortante[:, None] * por_v[None, :]) ** 2)
        k, i = divmod(int(np.argmax(mises)), mises.shape[1])
        maior_sigma = max(maior_sigma, float(sigma.max()))
        if melhor is None or mises[k, i] > melhor[0]:
            melhor = (float(mises[k, i]), i, caso.caso, r.pontos[k])
    if melhor is None or melhor[0] <= 1.005 * maior_sigma:
        return None  # a fibra de fora já é o pior ponto: a tensão normal diz tudo
    vm, i, caso_, pt = melhor
    y, q, largura = abs(float(faixas.y[i])), abs(float(faixas.q[i])), float(faixas.b[i])
    sigma_, tau = abs(pt.N) / sec.area + abs(pt.M) * y / sec.inercia, abs(pt.V) * float(por_v[i])
    com_n = abs(pt.N) / sec.area > 1e-6 * sec.sy
    letras, conta = ("|N|/A + ", f"{n(abs(pt.N))}/{n(sec.area)} + ") if com_n else ("", "")
    return Conta(
        COMBINADA, pares[0][1].peca, _onde(nome, caso_, pt.s), vm, sec.sy, "MPa", vm / sec.sy, caso_, pt.s,
        [f"σ = {letras}|M|·y/I = {conta}{_pot(abs(pt.M))}·{n(y)}/{n(sec.inercia)} = {n(sigma_)} MPa",
         f"τ = V·Q/(I·b) = {n(abs(pt.V))}·{n(q)}/({n(faixas.inercia)}·{n(largura)}) = {n(tau)} MPa",
         f"σ_vM = √(σ² + 3·τ²) = √({n(sigma_)}² + 3·{n(tau)}²) = {n(vm)} MPa",
         _da_equacao(vm / sec.sy, "S_y", vm, sec.sy, "σ_vM")],
        f"Tensão normal e cisalhamento no mesmo ponto, a {n(y)} mm do centro de gravidade{_mudanca_de_largura(faixas, i)}. "
        "É uma conferência a mais: a página não faz esta verificação.",
        "Teoria de vigas e von Mises", na_tela=False, informativa=True, esforcos=(pt.N, pt.V, pt.M),
    )


def _contas_da_peca(
    portico: p.Portico, peca: p.Peca, pares: Sequence[tuple[p.ResultadoDoCaso, p.ResultadoDaPeca]], sec: vf.SecaoVerificada,
    limite: float, da_tela: set[str], analise: sd.Analise | None,
) -> list[Conta]:
    """O pior de cada verificação entre os resultados. ``da_tela``: as verificações que a página já faz nesta peça."""
    nome = peca.nome or peca.id
    soltas, fora = lt.pontas_soltas(portico, peca), lt.fora_do_plano(portico, peca)
    todas: list[Conta | None] = []
    for caso, r in pares:
        onde = (nome, caso.caso)
        todas += [_tensao_normal(r, sec, onde), _flecha(r, limite, soltas, onde)]
        for x in r.verificacoes:
            na_tela = x.tipo in da_tela
            if x.tipo == "cisalhamento":
                todas.append(_cisalhamento(x, r, sec, onde, na_tela))
            elif x.tipo == "flambagem":
                todas.append(_flambagem(x, r, sec, onde, na_tela))
            elif x.tipo == "flambagem_lateral":
                trechos = lt.trechos(portico, peca, fora, {q.peca: q for q in caso.pecas})
                todas.append(_flambagem_lateral(x, r, sec, onde, na_tela, vf.pior_lateral(sec, vf.resistencias_laterais(sec, trechos))))
            else:
                todas.append(_normal_e_momento(x, r, sec, onde, na_tela))
    if analise is not None:
        todas.append(_combinada(pares, sec, analise, nome))
    piores: dict[str, Conta] = {}
    for c in todas:
        if c is not None and (c.nome not in piores or c.u > piores[c.nome].u):
            piores[c.nome] = c
    return [piores[nome_] for nome_ in ORDEM if nome_ in piores]


def _capacidades(resultados: Sequence[p.ResultadoDoCaso]) -> list[Conta]:
    """O que os apoios e as ligações aguentam ("resiste a"), no pior resultado."""
    piores: dict[tuple[str, str], Conta] = {}
    for caso in resultados:
        for x in caso.usos:
            razoes = [(x.forca_N / 1e3, x.capacidade_forca_N / 1e3, "kN", "F") if x.capacidade_forca_N else None,
                      (abs(x.momento_Nmm) / 1e6, x.capacidade_momento_Nmm / 1e6, "kN·m", "M") if x.capacidade_momento_Nmm else None]
            pior = max((q for q in razoes if q), key=lambda q: q[0] / q[1], default=None)
            if pior is None:
                continue
            s, r, unidade, letra = pior
            alvo = f"{'apoio' if x.tipo == 'apoio' else 'ligação no nó'} {x.alvo}"
            chave = (x.tipo, x.alvo)
            if chave not in piores or x.uso > piores[chave].u:
                piores[chave] = Conta(
                    CAPACIDADE, "", f"{alvo}, {caso.caso}", s, r, unidade, x.uso, caso.caso, None,
                    [_da_equacao(x.uso, f"{letra}_R", s, r, letra)],
                    f"O que o {alvo} resiste foi informado na página.", "Valor informado",
                )
    return list(piores.values())


def _feitas_na_tela(resultado: p.ResultadoDoPortico) -> dict[str, set[str]]:
    """As verificações que a página faz em cada peça. A flambagem só conta inteira, com os dois planos."""
    saida: dict[str, set[str]] = {}
    for caso in resultado.combinacoes or resultado.casos:
        for r in caso.pecas:
            feitas = saida.setdefault(r.peca, set())
            feitas |= {x.tipo for x in r.verificacoes}
            if any(x.tipo == "flambagem_fora_do_plano" for x in r.nao_conferidas):
                feitas -= {"flambagem", "normal_e_momento"}
    return saida


def _sem_conferir(calculo: Calculo) -> list[str]:
    """O que vale para as peças e não deu para conferir: "flambagem lateral de V1 (falta ...)"."""
    achadas: dict[tuple[str, str], str] = {}
    for caso in calculo.resultados:
        for r in caso.pecas:
            for x in r.nao_conferidas:
                if x.tipo != "resistencia":  # a peça sem Sy já tem a frase dela
                    achadas.setdefault((x.tipo, calculo.nomes.get(r.peca, r.peca)), vf.o_que_falta(x))
    return [f"{NOME_DA_NAO_CONFERIDA[tipo]} de {nome} (falta {falta})" for (tipo, nome), falta in achadas.items()]


def _u_da_tela(portico: p.Portico, resultado: p.ResultadoDoPortico) -> tuple[float, str, str, str] | None:
    """O maior U da página: valor, verificação, peça (ou apoio) e caso."""
    if not resultado.casos:
        return None
    preparado, _ = estrutura.preparar(portico)
    secs = estrutura.secoes_verificadas(preparado)
    nomes = {"tensao": TENSAO, "flecha": FLECHA, "cisalhamento": CISALHAMENTO, "flambagem": FLAMBAGEM, "flambagem_lateral": LATERAL,
             "normal_e_momento": NORMAL_E_MOMENTO}
    melhor: tuple[float, str, str, str] | None = None
    pecas = {pc.id: pc for pc in portico.pecas}
    for caso in resultado.combinacoes or resultado.casos:
        candidatos = [
            (u, nomes[g], pecas[r.peca].nome or r.peca) for r in caso.pecas if r.peca in secs and not r.secao_padrao
            for u, g in sugestao._partes(r, secs[r.peca], portico.limite_flecha, lt.pontas_soltas(portico, pecas[r.peca]), r.verificacoes)
        ] + [(x.uso, CAPACIDADE, x.alvo) for x in caso.usos]
        for u, governa, onde in candidatos:
            if melhor is None or u > melhor[0]:
                melhor = (u, governa, onde, caso.caso)
    return melhor


def _barra(preparado: p.Portico, selecao: str) -> tuple[str, v.ModeloDaViga, v.ResultadoDaViga] | None:
    """A mesma barra pelo núcleo de vigas, no resultado pedido."""
    modelo, _ = estrutura.para_viga(preparado, selecao)
    if modelo is None:
        return None
    return selecao, modelo, vigas.resolver(modelo)


def _com_torque(calculo: Calculo, secs: Mapping[str, vf.SecaoVerificada]) -> Conta | None:
    """No eixo com torque, a tensão combinada do núcleo de vigas (o pórtico plano não tem torção)."""
    piores: list[Conta] = []
    if not any(isinstance(c, p.Torque) for c in calculo.original.cargas):
        return None
    sy = next((x.sy for x in secs.values() if x.sy), None)
    for caso in calculo.resultados:
        lida = _barra(calculo.preparado, caso.caso)
        if lida is None or lida[2].critica is None or not sy:
            continue
        c = lida[2].critica
        vm = c.von_mises_MPa
        onde = f"x = {n(c.x_m * 1000)} mm, {caso.caso}"
        piores.append(Conta(
            COM_TORQUE, "", onde, vm, sy, "MPa", vm / sy, caso.caso, c.x_m * 1000,
            [f"σ_vM = √(σ² + 3·τ²) = √({n(c.sigma_MPa)}² + 3·{n(c.tau_MPa)}²) = {n(vm)} MPa", _da_equacao(vm / sy, "S_y", vm, sy, "σ_vM")],
            f"Pelo núcleo de vigas, com a flexão, o cortante e o torque juntos ({c.ponto.lower()}).", "von Mises",
            na_tela=False, informativa=True,
        ))
    return max(piores, key=lambda c: c.u, default=None)


def calcular(portico: p.Portico, fontes: Mapping[str, FonteDeSecao] | None = None) -> Calculo:
    completo, usadas = levantar(portico, fontes or {})
    preparado, _ = estrutura.preparar(completo)
    resultado = estrutura.resolver(completo)
    if resultado.estado == "invalido" and completo != portico:
        # A seção completa não passou no interpretador: fica o que a página usa.
        completo, preparado, resultado = portico, estrutura.preparar(portico)[0], estrutura.resolver(portico)
    calculo = Calculo(
        portico, preparado, resultado, usadas, [], None, [a for x in usadas for a in x.avisos], [],
        [pc.nome or pc.id for pc in preparado.pecas if pc.secao is None],
    )
    if not resultado.casos:
        return calculo
    tela = estrutura.resolver(portico)
    calculo.na_tela = _u_da_tela(portico, tela)
    calculo.nao_conferidas = _sem_conferir(calculo)
    secs = estrutura.secoes_verificadas(preparado)
    da_tela = _feitas_na_tela(tela)
    da_peca = {pid: x for x in usadas for pid in x.pecas}
    for pc in preparado.pecas:
        if pc.id not in secs:
            continue
        if not secs[pc.id].sy:
            calculo.sem_sy.append(pc.nome or pc.id)
        pares = [(caso, r) for caso in calculo.resultados for r in caso.pecas if r.peca == pc.id and not r.secao_padrao]
        if pares:
            calculo.contas += _contas_da_peca(
                preparado, pc, pares, secs[pc.id], portico.limite_flecha, da_tela.get(pc.id, set()),
                da_peca[pc.id].analise if pc.id in da_peca else None,
            )
    calculo.contas += _capacidades(calculo.resultados)
    if resultado.reta:
        if torque := _com_torque(calculo, secs):
            calculo.contas = [c for c in calculo.contas if c.nome != COMBINADA] + [torque]
        calculo.barra = _barra(preparado, ordenados(calculo)[0].caso)
    return calculo


def ordenados(calculo: Calculo) -> list[p.ResultadoDoCaso]:
    """Os resultados, com os que governam alguma verificação primeiro."""
    peso: dict[str, float] = {}
    for c in calculo.contas:
        peso[c.caso] = max(peso.get(c.caso, 0.0), c.u)
    return sorted(calculo.resultados, key=lambda r: -peso.get(r.caso, 0.0))


# --------------------------------------------------------------------------- capítulos


def _plural(quantos: int, um: str, varios: str) -> str:
    return f"{quantos} {um if quantos == 1 else varios}"


def descricao(calculo: Calculo) -> str:
    po = calculo.original
    partes = [_plural(len(po.pecas), "peça", "peças")]
    if po.apoios or not po.apoios_distribuidos:
        partes.append(_plural(len(po.apoios), "apoio", "apoios"))
    if po.apoios_distribuidos:
        partes.append(_plural(len(po.apoios_distribuidos), "apoio distribuído", "apoios distribuídos"))
    texto = f"Estrutura plana com {', '.join(partes)} e {_plural(len(po.cargas), 'carga', 'cargas')}"
    if po.peso_proprio:
        texto += ", mais o peso próprio"
    if po.combinacoes:
        texto += f", verificada em {_plural(len(po.combinacoes), 'combinação', 'combinações')}"
    elif len(po.casos) > 1:
        texto += ", verificada com todos os casos somados"
    return texto + "."


def nome_do_material(m: b.MaterialUsado) -> str:
    return vigas.PRONTOS.get(m.nome, m.nome) or "Não informado"


def _materiais(calculo: Calculo) -> list[Bloco]:
    grupos: dict[tuple[str, ...], list[str]] = {}
    lidos = {x.peca: x.material for x in calculo.resultado.propriedades if x.material}
    for pc in calculo.preparado.pecas:
        m = lidos.get(pc.id)
        linha = ((nome_do_material(m), n(m.E_GPa), n(m.Sy_MPa) if m.Sy_MPa else "não informado", n(m.densidade_kg_m3), m.fonte)
                 if m else ("Não informado", n(pc.modulo_elasticidade_MPa / 1e3), "não informado", "", ""))
        grupos.setdefault(linha, []).append(pc.nome or pc.id)
    return tabela("Materiais", (("Material", 2.4), ("E (GPa)", 1), ("Sy (MPa)", 1.2), ("Densidade (kg/m³)", 1.4), ("Peças", 2.4)),
                  [(*linha[:4], _lista(pecas)) for linha, pecas in grupos.items()])


def _lista(nomes: Sequence[str], maximo: int = 12) -> str:
    return ", ".join(nomes) if len(nomes) <= maximo else f"{', '.join(nomes[:maximo])} e mais {len(nomes) - maximo}"


def _criterios(calculo: Calculo) -> list[Bloco]:
    nomes = {c.nome for c in calculo.contas}
    itens = [
        "Tensão normal: σ = |N|/A + |M|/W contra o escoamento Sy.",
        f"Flecha: relativa às pontas da peça, contra L/{n(calculo.original.limite_flecha)} (no balanço, 2L/{n(calculo.original.limite_flecha)}).",
    ]
    if CISALHAMENTO in nomes:
        itens.append("Cisalhamento: τ na linha do centro de gravidade contra Sy/√3.")
    if FLAMBAGEM in nomes:
        itens.append("Flambagem: a compressão contra a carga crítica de Euler (coluna longa) ou de Johnson (intermediária).")
    if LATERAL in nomes:
        itens.append("Flambagem lateral com torção: o momento contra o que o trecho sem travamento resiste (NBR 8800, Anexo G, sem coeficiente e "
                     "até o escoamento da fibra de fora). Só aparece nas peças em que ela reduz a resistência.")
    if NORMAL_E_MOMENTO in nomes:
        itens.append("Normal com momento: N/N_R + M/M_R, com o momento de segunda ordem. M_R é W·Sy ou o da flambagem lateral, o menor.")
    if CAPACIDADE in nomes:
        itens.append("Apoios e ligações: a força ou o momento contra o que se informou que eles resistem.")
    if nomes & {COMBINADA, COM_TORQUE}:
        itens.append("Tensão combinada: σ e τ no mesmo ponto, por von Mises, contra Sy. É uma conferência a mais; acima de 1 sai como atenção.")
    return [
        paragrafo("Cada verificação compara a solicitação com a resistência: U = S/R, e 1 é o limite. As resistências entram sem "
                  "coeficiente; a segurança vem dos fatores das combinações. O coeficiente que sobra é 1/U.", com_o_proximo=True),
        *bullets(itens),
    ]


def objeto(calculo: Calculo) -> list[Bloco]:
    return [paragrafo(descricao(calculo)), *_materiais(calculo), subtitulo("Critérios de verificação"), *_criterios(calculo)]


def _impede(a: p.Apoio) -> str:
    if a.tipo == "engaste":
        return "x, y e giro"
    if a.tipo == "pino":
        return "x e y"
    if a.tipo == "rolete":
        return {0.0: "y", 90.0: "x"}.get(a.angulo_graus % 180, f"perpendicular a {n(a.angulo_graus)}°")
    if a.tipo == "deslizante":
        return {0.0: "y e giro", 90.0: "x e giro"}.get(a.angulo_graus % 180, f"giro e perpendicular a {n(a.angulo_graus)}°")
    partes = [f"{k} = {n(valor)} {u}" for k, valor, u in (
        ("kx", a.kx_N_mm, "N/mm"), ("ky", a.ky_N_mm, "N/mm"), ("kr", a.kr_Nmm_rad, "N·mm/rad")) if valor]
    return "; ".join(partes) or "sem rigidez"


def _resiste(x: p.Resistencia | None) -> str:
    if x is None:
        return ""
    return "; ".join([*([f"{n(x.forca_N / 1e3)} kN"] if x.forca_N else []), *([f"{n(x.momento_Nmm / 1e6)} kN·m"] if x.momento_Nmm else [])])


def _trecho(peca: str, a: float, b: float | None, nomes: Mapping[str, str]) -> str:
    nome = nomes.get(peca, peca)
    if a == 0 and b is None:
        return f"toda a peça {nome}"
    return f"{nome}, de {n(a)} mm até {'o fim' if b is None else f'{n(b)} mm'}"


def _apoios_distribuidos(calculo: Calculo) -> list[Bloco]:
    lista = calculo.original.apoios_distribuidos
    if not lista:
        return []
    elasticos = [a for a in lista if not a.rigido]
    com_largura = any(a.largura_mm for a in elasticos)

    def rigidez(a: p.ApoioDistribuido) -> tuple[str, str]:
        if a.rigido:
            return "rígido", "desliza livre" if a.desliza else "rígido"
        return f"{n(a.k_N_mm2)} N/mm²" if a.k_N_mm2 else "livre", f"{n(a.kt_N_mm2)} N/mm²" if a.kt_N_mm2 else "desliza livre"

    blocos = tabela(
        "Apoios distribuídos (rigidez por milímetro de peça)" if elasticos else "Apoios distribuídos",
        (("Apoio", 0.8), ("Onde", 2.6), ("Perpendicular à peça", 1.7), ("Ao longo da peça", 1.7), ("Largura (mm)", 1)), [
            (a.id, _trecho(a.peca, a.a, a.b, calculo.nomes), *rigidez(a), n(a.largura_mm) if a.largura_mm and not a.rigido else "")
            for a in lista])
    if elasticos:
        blocos.append(nota(
            "A base é contínua e elástica (Winkler): em cada milímetro do trecho ela reage na proporção do que a peça se desloca ali. "
            "Para um calço de módulo E, largura b e altura h, a rigidez é E·b/h."
            + ("" if com_largura else " Sem a largura de contato, a pressão não é calculada.")))
    if len(elasticos) < len(lista):
        blocos.append(nota("No apoio rígido a peça não sai do lugar nem gira em todo o trecho: a parte livre dela trabalha como engastada na borda."))
    return blocos


def _carga(k: p.Carga, nomes: Mapping[str, str]) -> tuple[str, str]:
    """Onde a carga age e quanto ela vale."""
    if isinstance(k, p.Distribuida):
        wf = k.wi if k.wf is None else k.wf
        faixa = n(k.wi) if abs(wf - k.wi) <= 1e-12 * max(abs(k.wi), 1) else f"{n(k.wi)} a {n(wf)}"
        return _trecho(k.peca, k.a, k.b, nomes), f"{faixa} kN/m, {DIRECAO[k.direcao]}"
    onde = f"{nomes.get(k.peca, k.peca)}, s = {n(k.s)} mm" if k.peca else f"nó {getattr(k, 'no', '')}"
    if isinstance(k, p.Forca):
        eixos = ("ao longo da peça", "perpendicular") if k.direcao == "local" else ("Fx", "Fy")
        partes = [f"{eixo} = {n(f / 1e3)} kN" for eixo, f in zip(eixos, (k.fx, k.fy), strict=True) if f]
        if k.excentricidade_mm:
            partes.append(f"e = {n(k.excentricidade_mm)} mm")
        return onde, "; ".join(partes) or "0 kN"
    if isinstance(k, p.Torque):
        return onde, f"T = {n(k.t / 1e6)} kN·m, no eixo da peça"
    return onde, f"M = {n(k.mz / 1e6)} kN·m ({'anti-horário' if k.mz > 0 else 'horário'})"


def _comprimento(nos: Mapping[str, p.No], pc: p.Peca) -> float:
    return math.dist((nos[pc.no_i].x, nos[pc.no_i].y), (nos[pc.no_j].x, nos[pc.no_j].y))


def estrutura_desenhada(calculo: Calculo, reacoes: bool = True) -> list[Bloco]:
    po, preparado = calculo.original, calculo.preparado
    nos = {no.id: no for no in po.nos}
    unico = calculo.resultados[0] if reacoes and len(calculo.resultados) == 1 else None
    blocos: list[Bloco] = [paragrafo("Desenho da página, com x para a direita e y para cima.", com_o_proximo=True),
                           imagem(desenho.figura_da_estrutura(po, unico))]
    pontas = {(False, False): "", (True, False): "gira livre em i", (False, True): "gira livre em j", (True, True): "biela (gira nas duas)"}
    blocos += tabela("Peças", (("Peça", 1.8), ("Nós (i → j)", 1.3), ("L (mm)", 1), ("Seção", 2.8), ("Pontas", 1.6)), [
        (pc.nome or pc.id, f"{pc.no_i} → {pc.no_j}", n(_comprimento(nos, pc)), pc.secao.nome or "sem nome" if pc.secao else "sem seção",
         pontas[(pc.articulada_i, pc.articulada_j)]) for pc in preparado.pecas
    ])
    usados = {no for pc in po.pecas for no in (pc.no_i, pc.no_j)} | {a.no for a in po.apoios}
    chegam = {no: sum(no in (pc.no_i, pc.no_j) for pc in po.pecas) for no in usados}
    apoios = {a.no: a for a in po.apoios}
    blocos += tabela("Nós e apoios", (("Nó", 0.8), ("x (mm)", 1), ("y (mm)", 1), ("Ligação", 1.7), ("Apoio", 1.6), ("Impede", 1.8), ("Resiste a", 1.6)), [
        (no.id, n(no.x), n(no.y), NOME_DA_LIGACAO[no.ligacao] if chegam.get(no.id, 0) > 1 else "",
         f"{a.id}, {NOME_DO_APOIO[a.tipo]}" if (a := apoios.get(no.id)) else "", _impede(a) if a else "",
         _resiste(a.capacidade if a and a.capacidade else no.capacidade))
        for no in po.nos if no.id in usados
    ])
    blocos += _apoios_distribuidos(calculo)
    com_caso = len(po.casos) > 1
    linhas = [(k.id, k.caso if com_caso else "", *_carga(k, calculo.nomes)) for k in po.cargas]
    if po.peso_proprio:
        pesos = [k for k in preparado.cargas if k.id.startswith("pp:") and isinstance(k, p.Distribuida)]
        if pesos:
            valores = sorted({n(abs(k.wi)) for k in pesos})
            linhas.append(("Peso próprio", pesos[0].caso if com_caso else "", "todas as peças com seção", f"{' ou '.join(valores[:4])} kN/m, para baixo"))
    blocos += tabela("Cargas", (("Carga", 1.2), ("Caso", 1), ("Onde", 2.6), ("Valor", 3)), linhas)
    if po.combinacoes:
        blocos += tabela("Combinações", (("Combinação", 1.4), ("Fatores", 4)), [
            (cb.nome, " + ".join(f"{n(f)}·{caso}" for caso, f in cb.fatores.items() if f) or "nenhum caso") for cb in po.combinacoes])
    return blocos


def figura_da_secao(usada: SecaoUsada) -> desenho.Figura | None:
    if usada.analise is None:
        return None
    return desenho.figura_da_secao(usada.analise.partes, usada.analise.prop, usada.esboco if usada.eixo == "x" else None, eixo=usada.eixo)


def quadro_de_propriedades(usada: SecaoUsada, densidade: float) -> list[Bloco]:
    """As propriedades em duas colunas de grandeza e valor."""
    pares = [(nome, f"{valor} {unidade}") for nome, valor, unidade in propriedades(usada, densidade)]
    meio = (len(pares) + 1) // 2
    linhas = [(*pares[i], *(pares[i + meio] if i + meio < len(pares) else ("", ""))) for i in range(meio)]
    return tabela(f"Propriedades da seção {usada.nome}".rstrip(),
                  (("Grandeza", 2.4), ("Valor", 1.5), ("Grandeza ", 2.4), ("Valor ", 1.5)), linhas)


def _densidade(calculo: Calculo, usada: SecaoUsada) -> float:
    lidos = {x.peca: x.material for x in calculo.resultado.propriedades if x.material}
    m = lidos.get(usada.pecas[0]) if usada.pecas else None
    return m.densidade_kg_m3 if m else 7850.0


def secao(calculo: Calculo, usada: SecaoUsada) -> list[Bloco]:
    nomes = calculo.nomes
    texto = f"Origem: {usada.origem}. Usada em: {_lista([nomes[x] for x in usada.pecas])}."
    if usada.eixo == "y":
        texto += " A flexão no plano da estrutura é em torno do eixo y da seção: o desenho está girado um quarto de volta."
    blocos: list[Bloco] = [paragrafo(texto, com_o_proximo=True)]
    if figura := figura_da_secao(usada):
        blocos.append(imagem(figura))
        if usada.sem_raios:
            blocos.append(nota("O desenho do perfil laminado vai sem os raios de concordância; os valores do quadro são os do catálogo."))
    if usada.letras:
        blocos += tabela("Letras do desenho", (("Letra", 1), ("Valor", 1)), [(nome, n(valor)) for nome, valor in usada.letras])
    blocos += quadro_de_propriedades(usada, _densidade(calculo, usada))
    if usada.analise is not None and usada.analise.prop.pedacos > 1:
        blocos.append(nota(f"A seção tem {usada.analise.prop.pedacos} pedaços separados. Os valores supõem que eles trabalham juntos: "
                           "a ligação entre eles tem de ser dimensionada."))
    blocos += [nota(aviso) for aviso in [*usada.notas, *usada.avisos]]
    return blocos


def _resultante(portico: p.Portico, fatores: Mapping[str, float]) -> tuple[float, float]:
    """A soma das cargas aplicadas (N), com os fatores dos casos."""
    nos = {no.id: no for no in portico.nos}
    direcoes = {}
    for pc in portico.pecas:
        comp = _comprimento(nos, pc) or 1.0
        direcoes[pc.id] = ((nos[pc.no_j].x - nos[pc.no_i].x) / comp, (nos[pc.no_j].y - nos[pc.no_i].y) / comp, comp)
    fx = fy = 0.0
    for k in portico.cargas:
        f = fatores.get(k.caso, 0.0)
        if not f:
            continue
        if isinstance(k, p.Forca):
            if k.direcao == "local" and k.peca:
                c, s, _ = direcoes[k.peca]
                fx, fy = fx + f * (k.fx * c - k.fy * s), fy + f * (k.fx * s + k.fy * c)
            else:
                fx, fy = fx + f * k.fx, fy + f * k.fy
        elif isinstance(k, p.Distribuida):
            c, s, comp = direcoes[k.peca]
            total = f * (k.wi + (k.wi if k.wf is None else k.wf)) / 2 * ((comp if k.b is None else k.b) - k.a)
            dx, dy = {"local": (-s, c), "axial": (c, s)}.get(k.direcao, (0.0, 1.0))
            fx, fy = fx + total * dx, fy + total * dy
    return fx, fy


def _fatores(calculo: Calculo) -> dict[str, Mapping[str, float]]:
    casos: dict[str, Mapping[str, float]] = {c.caso: {c.caso: 1.0} for c in calculo.resultado.casos}
    casos.update({cb.nome: cb.fatores for cb in estrutura._combinacoes(calculo.preparado)})
    return casos


def quadro_de_reacoes(calculo: Calculo) -> list[Bloco]:
    todos = [*calculo.resultado.casos, *calculo.resultado.combinacoes]
    if sum(len(c.reacoes) for c in todos) > LINHAS:
        todos = calculo.resultados
    varios = len(todos) > 1
    forca, momento = _escalas(todos)

    def linha(caso: str, r: p.ReacaoDoApoio) -> tuple[str, ...]:
        return (caso, r.apoio, r.no, n(_limpo(r.rx, forca) / 1e3), n(_limpo(r.ry, forca) / 1e3), n(_limpo(r.mz, momento) / 1e6))

    linhas = [linha(c.caso if varios else "", r) for c in todos for r in c.reacoes]
    legenda = "Reações nos apoios (x para a direita, y para cima, M anti-horário)"
    colunas = (("Resultado", 1.6), ("Apoio", 1), ("Nó", 0.8), ("Rx (kN)", 1.2), ("Ry (kN)", 1.2), ("M (kN·m)", 1.2))
    if len(linhas) <= LINHAS:
        return tabela(legenda, colunas, linhas)
    extremos = []
    for apoio in dict.fromkeys(r.apoio for r in todos[0].reacoes):
        for grandeza in ("rx", "ry", "mz"):
            pares = [(c.caso, r) for c in todos for r in c.reacoes if r.apoio == apoio]
            for escolhe in (max, min):
                caso, r = escolhe(pares, key=lambda x: getattr(x[1], grandeza))
                extremos.append(linha(caso, r))
    return tabela(legenda + ": o maior e o menor de cada componente", colunas, list(dict.fromkeys(extremos)))


def quadro_das_distribuidas(calculo: Calculo) -> list[Bloco]:
    """A reação de cada apoio distribuído: a resultante, onde ela passa e a faixa por metro."""
    apoios = {a.id: a for a in calculo.original.apoios_distribuidos}
    if not apoios:
        return []
    todos = [*calculo.resultado.casos, *calculo.resultado.combinacoes]
    if len(todos) * len(apoios) > LINHAS:
        todos = ordenados(calculo)[: max(1, LINHAS // len(apoios))]
    forca, _ = _escalas(todos)
    com_largura = any(a.largura_mm and not a.rigido for a in apoios.values())
    linhas = []
    for c in todos:
        for d in c.distribuidas:
            largura = None if d.rigido else apoios[d.apoio].largura_mm
            pico = max(abs(d.q_max), abs(d.q_min))
            linhas.append((
                c.caso if len(todos) > 1 else "", d.apoio, n(_limpo(d.rx, forca) / 1e3), n(_limpo(d.ry, forca) / 1e3),
                "" if d.s_resultante is None else n(d.s_resultante), f"{n(_limpo(d.q_min, pico))} a {n(_limpo(d.q_max, pico))}",
                *((n(pico / largura) if largura else "",) if com_largura else ())))
    return [*tabela("Reações dos apoios distribuídos (a resultante e a reação por metro, perpendicular à peça)", (
        ("Resultado", 1.4), ("Apoio", 0.8), ("Rx (kN)", 1), ("Ry (kN)", 1), ("Passa em s (mm)", 1.2), ("Por metro (kN/m)", 1.6),
        *((("Pressão máx. (MPa)", 1.2),) if com_largura else ())), linhas),
        nota("Por metro, positivo empurra a peça para o lado esquerdo de quem vai do nó i para o nó j (para cima, na peça desenhada da "
             "esquerda para a direita)."), *_reacoes_em_pontos(todos)]


def _reacoes_em_pontos(todos: list[p.ResultadoDoCaso]) -> list[Bloco]:
    """Onde a reação dos apoios rígidos entra na peça: as bordas do trecho e o que está sobre ele."""
    if not any(d.rigido for c in todos for d in c.distribuidas):
        return []
    forca, momento = _escalas(todos)
    linhas = []
    for c in todos:
        for d in c.distribuidas:
            for r in d.concentradas:
                f, ft, mz = _limpo(r.f, forca), _limpo(r.ft, forca), _limpo(r.mz, momento)
                if f or ft or mz:
                    linhas.append((c.caso if len(todos) > 1 else "", d.apoio, n(r.s), n(f / 1e3), n(ft / 1e3), n(mz / 1e6)))
    cortadas = len(linhas) - LINHAS
    texto = ("No apoio rígido, a reação por metro do quadro anterior é só a da carga distribuída que está sobre o trecho. O resto entra em "
             "pontos: nas bordas e sob as cargas e ligações de dentro dele. Como o contato de verdade se espalha perto da borda, "
             "este modelo não dá a pressão.")
    if cortadas > 0:
        texto += f" Ficaram fora do quadro {cortadas} linhas."
    return [*tabela("Apoios distribuídos rígidos: as forças em pontos sobre a peça", (
        ("Resultado", 1.4), ("Apoio", 0.8), ("s (mm)", 1), ("Perpendicular (kN)", 1.4), ("Ao longo (kN)", 1.2), ("M (kN·m)", 1)),
        linhas[:LINHAS]), nota(texto)]


def quadro_de_esforcos(calculo: Calculo, peca: str | None = None) -> list[Bloco]:
    """O maior de cada esforço na peça, com o sinal, por resultado."""
    todos = [*calculo.resultado.casos, *calculo.resultado.combinacoes]
    if peca is None and sum(len(c.pecas) for c in todos) > LINHAS:
        todos = ordenados(calculo)[: max(1, LINHAS // max(len(calculo.original.pecas), 1))]
    varios = len(todos) > 1
    nomes = calculo.nomes
    forca, momento = _escalas(todos)
    linhas = [
        (c.caso if varios else "", nomes[r.peca], n(_limpo(r.N_max, forca) / 1e3), n(_limpo(r.V_max, forca) / 1e3),
         n(_limpo(r.M_max, momento) / 1e6),
         "—" if r.secao_padrao else n(r.flecha_max), "—" if r.sigma_max_MPa is None else n(r.sigma_max_MPa))
        for c in todos for r in c.pecas if peca is None or r.peca == peca
    ]
    return tabela("Maiores esforços de cada peça (N positivo é tração)",
                  (("Resultado", 1.4), ("Peça", 1.6), ("N (kN)", 1), ("V (kN)", 1), ("M (kN·m)", 1), ("Desloc. (mm)", 1.1), ("σ (MPa)", 1)), linhas)


def quadro_das_ligacoes(calculo: Calculo, peca: str | None = None) -> list[Bloco]:
    """O que cada nó faz sobre a peça, para dimensionar pino, parafuso e solda. Sem ``peca``, só os nós que ligam
    peças: no apoio de uma peça só, a força já está nas reações."""
    todos = [*calculo.resultado.casos, *calculo.resultado.combinacoes]

    def forcas(c: p.ResultadoDoCaso) -> list[tuple[str, p.ForcaNaPeca]]:
        quantas = Counter(f.no for r in c.pecas for f in r.forcas_nas_ligacoes)
        return [(r.peca, f) for r in c.pecas for f in r.forcas_nas_ligacoes
                if (r.peca == peca if peca else quantas[f.no] > 1)]

    por_resultado = max((len(forcas(c)) for c in todos), default=0)
    if por_resultado * len(todos) > LINHAS:
        todos = ordenados(calculo)[: max(1, LINHAS // por_resultado)]
    escala, giro = _escalas(todos)
    linhas = []
    for c in todos:
        for pid, f in forcas(c):
            fx, fy, mz = _limpo(f.fx, escala), _limpo(f.fy, escala), _limpo(f.mz, giro)
            if fx or fy or mz:
                linhas.append((c.caso if len(todos) > 1 else "", "" if peca else calculo.nomes[pid], f.no, n(f.s), n(fx / 1e3), n(fy / 1e3),
                               n(math.hypot(fx, fy) / 1e3), n(mz / 1e6)))
    return tabela("Forças das ligações sobre a peça (x para a direita, y para cima, M anti-horário)", (
        ("Resultado", 1.4), ("Peça", 1.4), ("Nó", 0.7), ("s (mm)", 0.9), ("Fx (kN)", 1), ("Fy (kN)", 1), ("F (kN)", 1), ("M (kN·m)", 1)), linhas)


def analise(calculo: Calculo) -> list[Bloco]:
    res = calculo.resultado
    blocos: list[Bloco] = [paragrafo(
        "Pórtico plano pelo método da rigidez direta: cada peça é uma barra reta com três movimentos por nó (dois deslocamentos e o "
        "giro). As cargas ao longo das peças vão para os nós por forças equivalentes, e N, V, M e a flecha saem dos deslocamentos."
    ), paragrafo(f"Estado: {NOME_DO_ESTADO.get(res.estado, res.estado)}" + (f", grau {res.grau}." if res.estado == "hiperestatico" else "."))]
    blocos += bullets([f"Pendência: {x.mensagem}" for x in res.pendencias])
    if not calculo.resolvido:
        return blocos
    if calculo.original.apoios or not calculo.original.apoios_distribuidos:
        blocos += quadro_de_reacoes(calculo)
    blocos += quadro_das_distribuidas(calculo)
    fatores = _fatores(calculo)
    somas = []
    for c in calculo.resultados[:DIAGRAMAS * 2]:
        fx, fy = _resultante(calculo.preparado, fatores[c.caso])
        rx = sum(r.rx for r in c.reacoes) + sum(r.rx for r in c.distribuidas)
        ry = sum(r.ry for r in c.reacoes) + sum(r.ry for r in c.distribuidas)
        maior = max(abs(fx), abs(fy), 1.0)
        fx, fy, rx, ry = (_limpo(x, maior) for x in (fx, fy, rx, ry))
        fecha = max(abs(fx + rx), abs(fy + ry)) <= 1e-6 * maior
        somas.append((c.caso if len(calculo.resultados) > 1 else "", n(fx / 1e3), n(rx / 1e3), n(fy / 1e3), n(ry / 1e3), "fecha" if fecha else "NÃO FECHA"))
    blocos += tabela("Equilíbrio: a soma das cargas com a soma das reações (kN)", (
        ("Resultado", 1.4), ("Cargas em x", 1.1), ("Reações em x", 1.1), ("Cargas em y", 1.1), ("Reações em y", 1.1), ("Soma", 1)), somas)
    blocos += quadro_de_esforcos(calculo)
    blocos += quadro_das_ligacoes(calculo)
    if res.governantes:
        unidade = {"N": ("kN", 1e3), "V": ("kN", 1e3), "M": ("kN·m", 1e6), "flecha": ("mm", 1.0)}
        blocos.append(subtitulo("Envoltória: quem governa"))
        blocos += tabela("O maior valor de cada esforço entre as combinações", (
            ("Esforço", 1), ("Valor", 1.4), ("Combinação", 1.6), ("Peça", 1.6), ("s (mm)", 1)), [
            (g.grandeza, f"{n(g.valor / unidade[g.grandeza][1])} {unidade[g.grandeza][0]}", g.combinacao, calculo.nomes.get(g.peca, g.peca), n(g.s))
            for g in res.governantes])
        blocos.append(nota("Cada esforço da envoltória vem da combinação que o governa: eles não acontecem juntos."))
    em_ordem = ordenados(calculo)
    for c in em_ordem[:DIAGRAMAS]:
        combinado = any(c.caso == x.caso for x in res.combinacoes)
        titulo = "Todas as cargas somadas" if c.caso == estrutura.TODAS else f"{'Combinação' if combinado else 'Caso'} {c.caso}"
        blocos += [subtitulo(titulo), imagem(desenho.figura_dos_diagramas(calculo.preparado, c))]
        blocos += [imagem(q) for _, q in figuras_das_distribuidas(calculo, c)]
    if len(em_ordem) > DIAGRAMAS:
        blocos.append(nota("Diagramas só dos resultados que governam. Sem figura: " + _lista([c.caso for c in em_ordem[DIAGRAMAS:]]) + "."))
    blocos += _barra_reta(calculo)
    return blocos


def figuras_das_distribuidas(calculo: Calculo, caso: p.ResultadoDoCaso) -> list[tuple[p.ReacaoDistribuida, desenho.Figura]]:
    """A curva da reação de cada apoio distribuído, nos primeiros."""
    return [(d, desenho.figura_da_reacao(d, calculo.nomes.get(d.peca, d.peca), caso.caso))
            for d in [x for x in caso.distribuidas if not x.rigido][:BASES_COM_FIGURA] if max(abs(d.q_max), abs(d.q_min)) > 0]


def _barra_reta(calculo: Calculo) -> list[Bloco]:
    """A segunda conta da barra reta, pelo núcleo do programa original."""
    if calculo.barra is None:
        return []
    caso, _, r = calculo.barra
    if r.erro:
        calculo.avisos.append(f"A conferência da barra pelo núcleo de vigas não saiu: {r.erro}")
        return []
    alvo = next(x for x in calculo.resultados if x.caso == caso)
    blocos: list[Bloco] = [subtitulo("Barra reta pelo núcleo do programa original"), paragrafo(
        f"A estrutura é uma barra reta: ela foi resolvida outra vez pelo núcleo de vigas do programa original, com {r.numero_elementos} "
        f"elementos, em {caso}. Os dois cálculos são independentes.", com_o_proximo=True)]
    maiores = {e.grandeza: abs(e.valor) for e in r.extremos}
    pares: list[tuple[str, float, float | None, str]] = []
    por_apoio = {x.apoio: x for x in r.reacoes}
    horizontal = desenho._reta_horizontal(calculo.preparado)
    for reacao in alvo.reacoes:
        if horizontal and reacao.apoio in por_apoio:
            pares.append((f"Ry em {reacao.apoio}", reacao.ry / 1e3, por_apoio[reacao.apoio].fy_kN, "kN"))
    pares += [("Maior |V|", max(abs(x.V_max) for x in alvo.pecas) / 1e3, maiores.get("cortante"), "kN"),
              ("Maior |M|", max(abs(x.M_max) for x in alvo.pecas) / 1e6, maiores.get("momento"), "kN·m")]
    blocos += tabela("Conferência entre os dois cálculos", (("Grandeza", 1.6), ("Pórtico plano", 1.4), ("Núcleo de vigas", 1.4)), [
        (nome, f"{n(a)} {u}", f"{n(q)} {u}") for nome, a, q, u in pares if q is not None])
    itens = []
    if any(x.mt_kNm for x in r.reacoes):
        itens.append("Reações ao torque: " + "; ".join(f"{x.apoio} = {n(x.mt_kNm)} kN·m" for x in r.reacoes if x.mt_kNm) + ".")
    if r.critica is not None and r.fator_seguranca is not None:
        c = r.critica
        itens.append(f"Seção mais solicitada: x = {n(c.x_m * 1000)} mm ({c.ponto.lower()}), com σ = {n(c.sigma_MPa)} MPa, τ = {n(c.tau_MPa)} MPa e "
                     f"von Mises = {n(c.von_mises_MPa)} MPa. Fator de segurança ao escoamento: {n(r.fator_seguranca, 3)}."
                     + (" Este núcleo olha só as fibras de fora e a linha do centro de gravidade; a tensão combinada nas outras alturas "
                        "está em Verificações." if any(x.nome == COMBINADA for x in calculo.contas) else ""))
    if r.fator_carga_critica is not None:
        itens.append(f"As cargas axiais podem crescer {n(r.fator_carga_critica, 3)} vezes até a flambagem no plano.")
    return [*blocos, *bullets([*itens, *(_do_nucleo(x) for x in r.avisos)])]


def _do_nucleo(aviso: str) -> str:
    """O aviso do núcleo de vigas sem o nome do comando do texto e com vírgula decimal."""
    return re.sub(r"(?<=\d)\.(?=\d)", ",", re.sub(r" \(comando `[^`]*`\)", "", aviso))


def quadro_das_contas(contas: Sequence[Conta], legenda: str) -> list[Bloco]:
    return tabela(legenda, (("Verificação", 1.8), ("Onde", 2.5), ("Solicitante", 1.2), ("Resistente", 1.2), ("U", 0.7), ("Situação", 1.1)), [
        (c.nome, c.onde, f"{n(c.solicitante)} {c.unidade}".strip(), f"{n(c.resistente)} {c.unidade}".strip(), uso(c.u), c.situacao) for c in contas])


def _nota_da_tela(calculo: Calculo) -> list[Bloco]:
    """O U da página ao lado do do memorial, quando eles não são o mesmo."""
    if calculo.na_tela is None:
        return []
    u, governa, onde, caso = calculo.na_tela
    texto = f"Na página, o maior U é {uso(u)} ({governa.lower()} em {onde}, {caso})."
    novas = sorted({c.nome.lower() for c in calculo.contas if not c.na_tela}, key=lambda x: x)
    if novas:
        texto += (f" O memorial confere também {' e '.join(novas) if len(novas) < 3 else ', '.join(novas[:-1]) + ' e ' + novas[-1]}, "
                  "que a página não mostra para estas peças.")
    return [nota(texto)]


def _escolhidas(calculo: Calculo) -> list[Conta]:
    """As contas escritas por inteiro: todas, em até três peças; com mais, a que governa cada verificação."""
    ordenadas = sorted(calculo.contas, key=lambda c: ORDEM.index(c.nome))
    if len(calculo.original.pecas) <= PECAS_COM_MEMORIA:
        return ordenadas
    piores: dict[str, Conta] = {}
    for c in ordenadas:
        if c.nome not in piores or c.u > piores[c.nome].u:
            piores[c.nome] = c
    return list(piores.values())


def verificacoes(calculo: Calculo) -> list[Bloco]:
    if not calculo.contas:
        return [paragrafo("Nenhuma peça tem seção com que comparar os esforços: não há verificação." if calculo.sem_secao
                          else "Não há verificação para estas peças.")]
    contas = calculo.contas
    blocos: list[Bloco] = []
    if len(contas) > LINHAS:
        por_peca: dict[str, Conta] = {}
        for c in contas:
            chave = c.peca or c.onde
            if chave not in por_peca or c.u > por_peca[chave].u:
                por_peca[chave] = c
        blocos += quadro_das_contas(sorted(por_peca.values(), key=lambda c: -c.u), "A verificação que governa cada peça")
    else:
        blocos += quadro_das_contas(contas, "Resumo das verificações, no pior resultado de cada uma")
    blocos += _nota_da_tela(calculo)
    if calculo.sem_sy:
        blocos.append(nota(f"Sem Sy no material, só a flecha é verificada: {_lista(calculo.sem_sy)}."))
    if calculo.sem_secao:
        blocos.append(nota(f"Peça sem seção não é verificada: {_lista(calculo.sem_secao)}."))
    escolhidas = _escolhidas(calculo)
    if len(escolhidas) < len(contas):
        blocos.append(paragrafo("A memória de cálculo a seguir é a da peça que governa cada verificação."))
    for c in escolhidas:
        blocos.append(subtitulo(f"{c.nome}: {c.onde}"))
        blocos.append(paragrafo(c.texto, com_o_proximo=True))
        blocos += [formula(q) for q in c.equacoes]
        tom = "ok" if c.passa else "atencao" if c.informativa else "erro"
        blocos.append({"tipo": "destaque", "rotulo": c.situacao, "tom": tom,
                       "texto": f"U = {uso(c.u)}: {n(c.solicitante)} {c.unidade} para {n(c.resistente)} {c.unidade}.".replace("  ", " ").replace(" .", ".")})
    for usada in calculo.secoes:
        blocos += mapa_da_secao(calculo, usada)
    return blocos


def ponto_critico(calculo: Calculo, usada: SecaoUsada) -> Conta | None:
    """Onde a seção trabalha mais: a combinada ou, sem ela, a tensão normal."""
    das_pecas = [c for c in calculo.contas if c.peca in usada.pecas and c.nome in (COMBINADA, TENSAO)]
    return max(das_pecas, key=lambda c: (c.u, c.nome == COMBINADA), default=None)


def _mapa(calculo: Calculo, usada: SecaoUsada) -> tuple[Conta, Any, sd.Analise] | None:
    """O mapa de tensões da seção desenhada no ponto crítico, pela malha da página de seções."""
    conta = ponto_critico(calculo, usada)
    if not usada.desenhada or usada.analise is None or conta is None:
        return None
    normal, cortante, momento = conta.esforcos
    partes = [q.como_dicionario() for q in usada.analise.partes]
    campos = None
    if cortante:
        try:
            campos = secoes.campos_de_cortante(secoes.impressao(partes))
        except sd.ErroDeSecao:
            cortante = 0.0
    try:
        return conta, sd.tensoes(usada.analise, normal / 1e3, momento / 1e6, 0.0, 0.0, 0.0, cortante / 1e3, campos=campos), usada.analise
    except sd.ErroDeSecao:
        return None


def figura_do_mapa(calculo: Calculo, usada: SecaoUsada) -> tuple[Conta, desenho.Figura] | None:
    lido = _mapa(calculo, usada)
    return (lido[0], desenho.figura_das_tensoes(lido[2], lido[1])) if lido else None


def mapa_da_secao(calculo: Calculo, usada: SecaoUsada) -> list[Bloco]:
    lido = _mapa(calculo, usada)
    if lido is None or usada.esboco is None:
        return []
    conta, mapa, analise_ = lido
    normal, cortante, momento = conta.esforcos
    blocos: list[Bloco] = [
        subtitulo(f"Tensões na seção {usada.nome}: {conta.onde}"),
        paragrafo(f"Com N = {n(normal / 1e3)} kN, V = {n(cortante / 1e3)} kN e M = {n(momento / 1e6)} kN·m, os do ponto mais solicitado. "
                  "O cortante passa pelo centro de cisalhamento.", com_o_proximo=True),
        imagem(desenho.figura_das_tensoes(analise_, mapa)),
    ]
    limite = conta.resistente
    if cortante and mapa.mises > 1.02 * conta.solicitante:
        blocos.append(nota(
            f"O mapa vem da malha da seção e chega a {n(mapa.mises)} MPa num ponto; a teoria de vigas, usada nas verificações, dá "
            f"{n(conta.solicitante)} MPa. A diferença é o pico no canto vivo, que é local e cresce com o refino da malha. Ele diminui com o "
            "raio ou o cordão de solda no canto" + (", e importa se a carga for cíclica (fadiga)." if mapa.mises > limite else ".")))
    pontos = secoes.nos_pontos_de_analise(usada.esboco, analise_, mapa) if usada.eixo == "x" else []
    blocos += tabela("Tensões nos pontos marcados no desenho", (
        ("Ponto", 1), ("x (mm)", 1), ("y (mm)", 1), ("σ (MPa)", 1), ("τ (MPa)", 1), ("von Mises (MPa)", 1.3)), [
        (q["Ponto"], *(n(float(q[k])) for k in ("x (mm)", "y (mm)", "σ (MPa)", "τ (MPa)", "von Mises (MPa)"))) for q in pontos])
    maior_v = max((abs(pt.V) for c in calculo.resultados for r in c.pecas if r.peca in usada.pecas for pt in r.pontos), default=0.0)
    juncoes = secoes.juncoes(analise_, 0.0, maior_v / 1e3) if maior_v else []
    if juncoes:
        blocos += tabela(f"Fluxo de cisalhamento nas junções, com V = {n(maior_v / 1e3)} kN", (
            ("Junção (altura no desenho)", 1.6), ("Largura (mm)", 1), ("q (kN/m)", 1)),
            [(q["Junção"], q["Largura (mm)"], q["q (kN/m)"]) for q in juncoes])
        blocos.append(nota("Se a seção for soldada, q é a força por metro que os cordões de cada junção levam. A solda não foi verificada aqui."))
    return blocos


def _travamentos(calculo: Calculo) -> list[str]:
    """O que segura as peças fora do plano: é o que manda na flambagem fora do plano e na lateral."""
    if not calculo.contas:
        return []
    saida = ["Fora do plano, cada peça é segura nas pontas em que chega um apoio ou outra peça de outra direção."]
    inteiras, partidas = [], []
    for pc in calculo.original.pecas:
        if pc.travada_a_cada_mm is None:
            continue
        nome = pc.nome or pc.id
        if pc.travada_a_cada_mm > 0:
            partidas.append(f"{nome} a cada {n(pc.travada_a_cada_mm)} mm")
        else:
            inteiras.append(nome)
    if partidas:
        saida.append(f"Travamentos laterais informados: {_lista(partidas)}. O travamento segura a mesa comprimida e impede a seção de girar.")
    if inteiras:
        saida.append(f"Com travamento lateral no comprimento todo: {_lista(inteiras)}.")
    if any(c.nome == LATERAL for c in calculo.contas):
        saida.append("Na flambagem lateral, as cargas entram no centro de cisalhamento. Carga apoiada numa mesa solta, acima dele, pede uma conta à parte.")
    return saida


def hipoteses(calculo: Calculo) -> tuple[list[str], list[str]]:
    """As hipóteses do cálculo e as limitações do resultado."""
    postas = [
        "Análise linear e elástica, no plano da estrutura.",
        "Barras retas de Euler-Bernoulli: a deformação por cortante não entra na flecha.",
        "Unidades de cálculo: N, mm e rad; os quadros mostram kN e kN·m.",
    ]
    if any(no.ligacao in ("parafuso", "solda") for no in calculo.original.nos):
        postas.append("Ligação parafusada ou soldada entra como rígida.")
    postas += _travamentos(calculo)
    if any(a.rigido for a in calculo.original.apoios_distribuidos):
        postas.append("Apoio distribuído rígido: a peça não se desloca nem gira no trecho, nos dois sentidos. Vale para peça bem presa "
                      "(soldada, parafusada ou encaixada) numa base muito mais rígida que ela; a que só encosta levanta, e isso não entra.")
    if any(not a.rigido for a in calculo.original.apoios_distribuidos):
        postas.append("Apoio distribuído: base elástica linear (Winkler), que reage perpendicular à peça e ao longo dela, nos dois "
                      "sentidos. O atrito e o descolamento da peça que só encosta não entram.")
        postas.append("As reações e os esforços dependem da rigidez informada para a base: vale conferir com ela maior e menor.")
    limites = [*dict.fromkeys([*calculo.avisos, *calculo.resultado.avisos])]
    if calculo.sem_secao:
        limites.append("Peça sem seção: as reações do isostático valem, mas flecha e tensão são só indicativas.")
    if not calculo.resolvido:
        limites.append("O conjunto desenhado não tem solução de equilíbrio: os resultados dele não entram.")
    limites += [f"Ficou sem conferir: {x}." for x in calculo.nao_conferidas]
    limites.append("Não entram aqui: as soldas e os parafusos, a flambagem local, a fadiga e a concentração de tensão.")
    if calculo.na_tela and any(isinstance(c, p.Torque) for c in calculo.original.cargas):
        limites.append("O torque só entra na tensão combinada, pelo núcleo de vigas.")
    return postas, limites


def capitulos(calculo: Calculo) -> list[tuple[str, list[Bloco]]]:
    """Os capítulos da estrutura desenhada, na ordem do documento."""
    varias = len(calculo.secoes) > 1
    das_secoes: list[Bloco] = []
    for usada in calculo.secoes:
        if varias:
            das_secoes.append(subtitulo(usada.nome or "Seção sem nome"))
        das_secoes += secao(calculo, usada)
    titulo = "Seções das peças" if varias else f"Seção {calculo.secoes[0].nome}".rstrip() if calculo.secoes else ""
    lista = [("Objeto e critérios", objeto(calculo)), ("Estrutura desenhada", estrutura_desenhada(calculo)), (titulo, das_secoes),
             ("Análise e esforços", analise(calculo))]
    if calculo.resolvido:
        lista.append(("Verificações", verificacoes(calculo)))
    return [(t, blocos) for t, blocos in lista if blocos]


def resumo(calculo: Calculo) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """Os quatro cartões da capa e as linhas do resumo executivo."""
    veredito = calculo.veredito[0]
    governa = calculo.governante
    cartoes = [{"rotulo": "Conclusão", "valor": veredito}]
    if governa is not None:
        cartoes.append({"rotulo": "Maior U", "valor": uso(governa.u)})
    maiores = [(abs(r.M_max), abs(r.V_max)) for c in calculo.resultados for r in c.pecas]
    if maiores:
        cartoes += [{"rotulo": "Maior momento", "valor": f"{n(max(m for m, _ in maiores) / 1e6)} kN·m"},
                    {"rotulo": "Maior cortante", "valor": f"{n(max(q for _, q in maiores) / 1e3)} kN"}]
    linhas = []
    for nome in ORDEM:
        pior = max((c for c in calculo.contas if c.nome == nome), key=lambda c: c.u, default=None)
        if pior is not None:
            valores = f"{n(pior.solicitante)} {pior.unidade} para {n(pior.resistente)} {pior.unidade}. " if pior.unidade else ""
            linhas.append({"item": nome, "valor": f"U = {uso(pior.u)} ({pior.situacao.lower()})", "leitura": f"{valores}{pior.onde}."})
    for usada in calculo.secoes[:4]:
        linhas.append({"item": "Seção", "valor": usada.nome or "sem nome",
                       "leitura": f"A = {n(usada.area)} mm²; I = {n(usada.inercia)} mm⁴" + (f"; W = {n(usada.w)} mm³" if usada.w else "") + f". {usada.origem[:1].upper()}{usada.origem[1:]}."})
    return cartoes[:4], linhas


def material_da_peca(calculo: Calculo, peca: str) -> b.MaterialUsado | None:
    return next((x.material for x in calculo.resultado.propriedades if x.peca == peca and x.material), None)
