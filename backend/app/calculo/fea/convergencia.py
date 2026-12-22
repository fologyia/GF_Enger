"""Convergência de malha: extrapolação de Richardson e índice de convergência (GCI) em três ou mais malhas.

Segue o procedimento de Celik et al. (2008), "Procedure for Estimation and Reporting of Uncertainty Due to
Discretization in CFD Applications", J. Fluids Eng. 130(7), 078001, com h o tamanho do elemento. A conta é
feita numa região (esfera em volta de um ponto), com o máximo e a média dos nós dela: o máximo que cresce a
cada refino enquanto a média se acomoda é a assinatura de uma singularidade, e não de uma concentração real.
"""

from __future__ import annotations

import math
from typing import TYPE_CHECKING, Literal

import numpy as np
from scipy.spatial import cKDTree

from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Campo

#: Fator de segurança do GCI para três malhas (Roache, adotado por Celik et al.).
FS_DO_GCI = 1.25
#: Razão de refino mínima recomendada por Celik et al.; abaixo dela o ruído da malha pesa mais que o refino.
RAZAO_RECOMENDADA = 1.3
REFERENCIA = ("Celik, I. B. et al. (2008), Procedure for estimation and reporting of uncertainty due to discretization in CFD "
              "applications, J. Fluids Eng. 130(7) 078001 (extrapolação de Richardson e GCI)")


def na_regiao(campo: Campo, ponto: s.Ponto, raio_mm: float) -> tuple[float, float, int] | None:
    """Máximo e média dos nós dentro da esfera; sem nenhum dentro, o nó mais próximo."""
    xyz, valores = campo.tabela.xyz, campo.valores
    if not len(valores):
        return None
    arvore = cKDTree(xyz)
    dentro = arvore.query_ball_point(np.asarray(ponto, dtype=float), raio_mm)
    if not dentro:
        _, i = arvore.query(np.asarray(ponto, dtype=float))
        unico = float(valores[int(i)])
        return unico, unico, 1
    v = valores[np.asarray(dentro, dtype=np.int64)]
    return float(v.max()), float(v.mean()), len(dentro)


def _ordem(e21: float, e32: float, r21: float, r32: float) -> float | None:
    """Ordem aparente p pela iteração de ponto fixo de Celik et al. (eq. 3a a 3c)."""
    sinal = math.copysign(1.0, e32 / e21)
    razao = abs(e32 / e21)
    p = abs(math.log(razao)) / math.log(r21)
    for _ in range(200):
        try:
            q = math.log((r21**p - sinal) / (r32**p - sinal))
        except (ValueError, ZeroDivisionError, OverflowError):
            return None
        novo = abs(math.log(razao) + q) / math.log(r21)
        if abs(novo - p) < 1e-10:
            p = novo
            break
        p = novo
    return p if math.isfinite(p) and 0 < p < 20 else None


def richardson(h: list[float], f: list[float], tolerancia_pct: float) -> s.ResultadoDaConvergencia:
    """h e f da malha mais fina para a mais grossa (h1 < h2 < h3); usa as três mais finas."""
    (h1, h2, h3), (f1, f2, f3) = h[:3], f[:3]
    r21, r32 = h2 / h1, h3 / h2
    e21, e32 = f2 - f1, f3 - f2
    saida = s.ResultadoDaConvergencia(h_mm=h, valores=f, razoes=[r21, r32])
    avisos = []
    if min(r21, r32) < RAZAO_RECOMENDADA:
        avisos.append(f"Razão de refino {num(min(r21, r32), 2)}, abaixo de {num(RAZAO_RECOMENDADA, 1)}: a diferença entre as malhas "
                      "pode ser mais ruído que refino.")
    escala = max(abs(f1), 1e-12)
    if abs(e21) <= 1e-9 * escala and abs(e32) <= 1e-9 * escala:
        saida.comportamento, saida.extrapolado, saida.gci_fino_pct = "monotona", f1, 0.0
        saida.texto = "As três malhas dão o mesmo valor."
    elif abs(e32) <= 1e-12 * escala or e21 / e32 >= 1:
        saida.comportamento = "diverge"
        saida.texto = (f"O valor muda mais entre as duas malhas finas ({pct(100 * abs(e21) / escala, 1)}) do que entre as grossas "
                       f"({pct(100 * abs(e32) / escala, 1)}): ele não converge com o refino.")
    elif e21 / e32 < 0:
        saida.comportamento = "oscilante"
        faixa = 50 * (max(f[:3]) - min(f[:3])) / escala
        saida.gci_fino_pct = faixa
        saida.texto = (f"O valor sobe e desce com o refino; a incerteza fica em ±{pct(faixa, 1)}, metade da faixa entre as três "
                       "malhas.")
    else:
        p = _ordem(e21, e32, r21, r32)
        saida.comportamento = "monotona"
        if p is None:
            saida.texto = "A convergência é monotônica, mas a ordem aparente não se estabiliza."
        else:
            saida.ordem_p = p
            saida.extrapolado = (r21**p * f1 - f2) / (r21**p - 1)
            erro21 = abs((f1 - f2) / escala)
            saida.gci_fino_pct = 100 * FS_DO_GCI * erro21 / (r21**p - 1)
            gci32 = 100 * FS_DO_GCI * abs((f2 - f3) / max(abs(f2), 1e-12)) / (r32**p - 1)
            saida.assintotico = gci32 / (r21**p * saida.gci_fino_pct) if saida.gci_fino_pct else None
            saida.texto = (f"Ordem aparente p = {num(p, 2)}; valor extrapolado (h → 0) {num(saida.extrapolado, 1)}; "
                           f"GCI da malha fina {pct(saida.gci_fino_pct, 2)}.")
            if saida.assintotico is not None and not 0.8 <= saida.assintotico <= 1.25:
                avisos.append(f"As malhas ainda não estão na faixa assintótica (razão {num(saida.assintotico, 2)}, o ideal é perto de 1): "
                              "o GCI é só uma indicação.")
    saida.atende = saida.comportamento != "diverge" and saida.gci_fino_pct is not None and saida.gci_fino_pct <= tolerancia_pct
    saida.avisos = avisos
    return saida


def regioes(estudo: s.EstudoFea, principal: s.ResultadoDaRodada) -> list[s.RegiaoDeMalha]:
    """As regiões pedidas; sem nenhuma, uma esfera em volta do pico da rodada principal."""
    if estudo.regioes_de_malha:
        return [x if x.ponto is not None else x.model_copy(update={"ponto": principal.pico.ponto if principal.pico else None})
                for x in estudo.regioes_de_malha if x.ponto is not None or principal.pico is not None]
    if principal.pico is None:
        return []
    return [s.RegiaoDeMalha(nome="Pico", ponto=principal.pico.ponto, raio_mm=estudo.criterios.raio_do_pico_mm)]


def avaliar(estudo: s.EstudoFea, malhas: list[tuple[s.LinhaDeComparacao, Campo | None]], principal: s.ResultadoDaRodada,
            ) -> s.ConvergenciaDaMalha:
    """Valores de cada região em cada malha comparável e, com três ou mais, Richardson e GCI."""
    tol = estudo.criterios.tolerancia_entre_malhas_pct
    validas: list[tuple[s.LinhaDeComparacao, Campo]] = sorted(
        [(x, c) for x, c in malhas if x.tamanho_do_elemento_mm and c is not None], key=lambda m: m[0].tamanho_do_elemento_mm or 0)
    saida = s.ConvergenciaDaMalha(
        malhas=[s.MalhaComparada(chave=x.chave, nome=x.nome, h_mm=x.tamanho_do_elemento_mm or 0, n=x.n) for x, _ in validas])
    if any(x.carga is None for x, _ in validas):
        saida.avisos.append("Nenhuma das rodadas informa a carga: a comparação supõe que é a mesma em todas.")
    if len(malhas) > len(validas):
        saida.avisos.append("Rodadas comparáveis sem o tamanho do elemento ficaram de fora: informe-o em cada rodada.")
    if len({round(x.tamanho_do_elemento_mm or 0, 9) for x, _ in validas}) < len(validas):
        saida.avisos.append("Duas rodadas têm o mesmo tamanho de elemento: a conta usa a primeira de cada tamanho.")
        unicas: dict[float, tuple[s.LinhaDeComparacao, Campo]] = {}
        for x, c in validas:
            unicas.setdefault(round(x.tamanho_do_elemento_mm or 0, 9), (x, c))
        validas = list(unicas.values())
        saida.malhas = [m for m in saida.malhas if any(m.chave == x.chave for x, _ in validas)]
    for regiao in regioes(estudo, principal):
        assert regiao.ponto is not None
        medidas = [na_regiao(c, regiao.ponto, regiao.raio_mm) for _, c in validas]
        if any(m is None for m in medidas):
            continue
        h = [x.tamanho_do_elemento_mm or 0 for x, _ in validas]
        quais: tuple[tuple[Literal["maximo", "media"], int], ...] = (("maximo", 0), ("media", 1))
        for qual, i in quais:
            f = [m[i] for m in medidas if m is not None]
            base = s.ResultadoDaConvergencia(regiao=regiao.nome or "Região", grandeza=qual, ponto=regiao.ponto, raio_mm=regiao.raio_mm,
                                             h_mm=h, valores=f, nos=[m[2] for m in medidas if m is not None])
            if len(f) >= 3:
                conta = richardson(h, f, tol)
                base = base.model_copy(update=conta.model_dump(exclude={"regiao", "grandeza", "ponto", "raio_mm", "nos"}))
            else:
                base.texto = "São precisas três malhas comparáveis para estimar a convergência."
            saida.resultados.append(base)
    return saida


def verificar(conv: s.ConvergenciaDaMalha | None, tolerancia_pct: float) -> s.VerificacaoFea:
    """Decide pelo máximo de cada região; a média diz se o problema é uma singularidade."""
    titulo, equacao = "Convergência de malha", "GCI fino = 1,25 · |(f₁ − f₂)/f₁| / (r₂₁ᵖ − 1) ≤ tolerância"
    maximos = [x for x in (conv.resultados if conv else []) if x.grandeza == "maximo"]
    if not conv or len(conv.malhas) < 3 or not maximos or all(x.comportamento == "insuficiente" for x in maximos):
        n = len(conv.malhas) if conv else 0
        return s.VerificacaoFea(codigo="convergencia", titulo=titulo, status="NOT_EVALUATED", obrigatoria=False, equacao=equacao,
                                texto=f"Há {n} malha(s) comparável(is) com o tamanho do elemento informado; são precisas três, com razão "
                                      f"de refino de pelo menos {num(RAZAO_RECOMENDADA, 1)} entre elas.", referencia=REFERENCIA)
    medias = {x.regiao: x for x in (conv.resultados if conv else []) if x.grandeza == "media"}
    falhas = [x for x in maximos if not x.atende]
    pior = max(maximos, key=lambda x: float("inf") if x.gci_fino_pct is None else x.gci_fino_pct)
    textos = []
    for x in falhas:
        media = medias.get(x.regiao)
        if x.comportamento == "diverge":
            if media is not None and media.atende:
                textos.append(f"{x.regiao}: o máximo não converge, mas a média na esfera de {num(x.raio_mm, 1)} mm converge "
                              f"(GCI {pct(media.gci_fino_pct or 0, 2)}): é uma singularidade. O valor de pico não serve para verificar; "
                              "use a média da região ou a linearização na espessura.")
            else:
                textos.append(f"{x.regiao}: o máximo não converge. Pode ser singularidade (canto vivo, apoio pontual, contato) ou "
                              "malha ainda grossa demais.")
        else:
            textos.append(f"{x.regiao}: GCI de {pct(x.gci_fino_pct or 0, 2)}, acima de {pct(tolerancia_pct, 1)}. Refine mais a malha ali.")
    status: s.Status = "FAIL" if falhas else "PASS"
    return s.VerificacaoFea(
        codigo="convergencia", titulo=titulo, status=status, obrigatoria=False, equacao=equacao,
        demanda=pior.gci_fino_pct, capacidade=tolerancia_pct, unidade="%",
        utilizacao=(pior.gci_fino_pct / tolerancia_pct) if pior.gci_fino_pct is not None and pior.comportamento != "diverge" else None,
        substituicao="; ".join(f"{x.regiao}: {x.texto}" for x in maximos),
        texto=" ".join(textos) or f"O máximo de cada região converge, com GCI até {pct(tolerancia_pct, 1)}.", referencia=REFERENCIA)
