"""Linearização da tensão numa linha que atravessa a espessura (ASME BPVC VIII-2, Anexo 5-A, por analogia).

Ao longo da linha, de comprimento t, o tensor de tensão σ(s) se separa em

    membrana  σm = (1/t) ∫ σ ds
    flexão    σb = (6/t²) ∫ σ (t/2 − s) ds
    pico      σp = σ − (σm + σb·(1 − 2s/t))

Da flexão fica só a parte no plano perpendicular à linha: as componentes que envolvem a direção da
linha ficam fora dela, como no anexo. Os três se comparam em von Mises. O tensor em cada
ponto vem dos nós em volta, por interpolação linear nos tetraedros; quando a linha passa longe dos nós
exportados, a conta não sai.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import cKDTree

from app.calculo.fea.leitura import Tabela, Vetor
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Conteudo

#: xx, yy, zz, xy, yz, xz: a ordem das colunas do tensor.
COMPONENTES = ("tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_tyz", "tensao_txz")
AMOSTRAS = 41
#: Abaixo disso, a linha passa longe demais dos nós para a conta valer.
COBERTURA_MINIMA_PCT = 90.0
REFERENCIA = "ASME BPVC VIII-2, Anexo 5-A (linearização), por analogia"
_FALTA_O_INTERIOR = ("Faltam nós no interior ao longo da linha. A macro grava o interior só onde a tensão passa de 70 % do máximo da peça: "
                     "rode-a de novo com I e o número da etapa (por exemplo, P;I34) para gravar todos os nós dessa etapa.")


def _matrizes(v: Vetor) -> Vetor:
    """[xx, yy, zz, xy, yz, xz] em matrizes 3 × 3."""
    xx, yy, zz, xy, yz, xz = v.T
    return np.stack([np.stack([xx, xy, xz], -1), np.stack([xy, yy, yz], -1), np.stack([xz, yz, zz], -1)], -2)


def von_mises(m: Vetor) -> Vetor:
    """Von Mises de matrizes 3 × 3, uma por linha."""
    d = m - np.trace(m, axis1=-2, axis2=-1)[..., None, None] * np.eye(3) / 3
    return np.sqrt(1.5 * np.einsum("...ij,...ij->...", d, d))  # type: ignore[no-any-return]


def tensores(conteudo: Conteudo, etapa: int | None) -> tuple[Tabela, Vetor] | None:
    """O tensor de tensão nos nós da etapa, na ordem dos nós do SX."""
    campos = [conteudo.campo(g, etapa) for g in COMPONENTES]
    if any(c is None or c.tabela.local != "no" for c in campos):
        return None
    base = campos[0].tabela  # type: ignore[union-attr]
    colunas = []
    for c in campos:
        assert c is not None
        if np.array_equal(c.tabela.ids, base.ids):
            colunas.append(c.valores)
            continue
        onde = {int(n): i for i, n in enumerate(c.tabela.ids)}
        if not all(int(n) in onde for n in base.ids):
            return None
        colunas.append(c.valores[[onde[int(n)] for n in base.ids]])
    return base, np.column_stack(colunas)


def _no_ponto(arvore: cKDTree, valores: Vetor, pontos: Vetor, alcance: float) -> tuple[Vetor, Vetor]:
    """Tensor em cada ponto, interpolado nos tetraedros dos nós vizinhos, e se há nó a menos de ``alcance``."""
    xyz = arvore.data
    perto, _ = arvore.query(pontos)
    coberto = perto <= alcance
    vizinhos = np.unique(np.concatenate([np.asarray(x, dtype=np.int64) for x in arvore.query_ball_point(pontos, 3 * alcance)] or [np.zeros(0, np.int64)]))
    saida = np.full((len(pontos), valores.shape[1]), np.nan)
    if len(vizinhos) >= 5:
        try:
            saida = LinearNDInterpolator(xyz[vizinhos], valores[vizinhos])(pontos)
        except Exception:  # noqa: BLE001 - nós coplanares: fica a média ponderada
            pass
    faltam = np.isnan(saida).any(axis=1)
    if faltam.any():
        d, i = arvore.query(pontos[faltam], k=min(6, len(xyz)))
        d, i = np.atleast_2d(d), np.atleast_2d(i)
        peso = 1 / np.maximum(d, 1e-9) ** 2
        saida[faltam] = np.einsum("pk,pkc->pc", peso, valores[i]) / peso.sum(axis=1)[:, None]
    return saida, coberto


def sem_conta(linha: s.LinhaNaEspessura, nome: str, etapa: int | None, motivo: str) -> s.Linearizacao:
    return s.Linearizacao(nome=nome, inicio=linha.inicio, fim=linha.fim, etapa=etapa, espessura_mm=0, cobertura_pct=0, nos=0,
                          avaliada=False, motivo=motivo)


def linearizar(linha: s.LinhaNaEspessura, nome: str, etapa: int | None, tabela: Tabela, tensor: Vetor) -> s.Linearizacao:
    ids = {int(n): i for i, n in enumerate(tabela.ids)}
    if linha.inicio not in ids or linha.fim not in ids:
        falta = linha.inicio if linha.inicio not in ids else linha.fim
        return sem_conta(linha, nome, etapa, f"O nó {falta} não está no arquivo de tensão da etapa {etapa}.")
    a, b = tabela.xyz[ids[linha.inicio]], tabela.xyz[ids[linha.fim]]
    t = float(np.linalg.norm(b - a))
    if t <= 0:
        return sem_conta(linha, nome, etapa, "Os dois nós estão no mesmo lugar.")
    # O tamanho global da malha não serve: perto da linha, o elemento é o dobro da distância entre nós vizinhos
    # (a malha do Simulation é quadrática, com nó no meio de cada aresta).
    arvore = cKDTree(tabela.xyz)
    _, perto = arvore.query(np.vstack([a, b, (a + b) / 2]), k=min(60, len(tabela.ids)))
    vizinho, _ = arvore.query(tabela.xyz[np.unique(perto)], k=2)
    alcance = max(4 * float(np.median(vizinho[:, 1])), t / 20)
    sv = np.linspace(0, t, AMOSTRAS)
    pontos = a + np.outer(sv / t, b - a)
    valores, coberto = _no_ponto(arvore, tensor, pontos, alcance)
    cobertura = 100 * float(coberto.mean())
    usados = len(set().union(*(set(x) for x in arvore.query_ball_point(pontos, alcance))))
    m = _matrizes(valores)
    total = von_mises(m)
    saida = s.Linearizacao(nome=nome, inicio=linha.inicio, fim=linha.fim, etapa=etapa, espessura_mm=t, cobertura_pct=cobertura, nos=usados, avaliada=cobertura >= COBERTURA_MINIMA_PCT,
                           s_mm=sv.tolist(), total_MPa=total.tolist())
    if not saida.avaliada:
        saida.motivo = f"Só {pct(cobertura, 0)} da linha tem nó a menos de {num(alcance, 1)} mm. {_FALTA_O_INTERIOR}"
        return saida
    membrana = np.asarray(np.trapezoid(m, sv, axis=0)) / t
    flexao = 6 / t**2 * np.asarray(np.trapezoid(m * (t / 2 - sv)[:, None, None], sv, axis=0))
    # Só a flexão no plano perpendicular à linha: o que envolve a direção da linha sai.
    n = (b - a) / t
    plano = np.eye(3) - np.outer(n, n)
    flexao = plano @ flexao @ plano
    linear = membrana + flexao * (1 - 2 * sv / t)[:, None, None]
    extremos = [0, -1]
    saida.linear_MPa = von_mises(linear).tolist()
    saida.membrana_MPa = float(von_mises(membrana))
    saida.flexao_MPa = float(von_mises(flexao))
    saida.membrana_flexao_MPa = float(von_mises(linear[extremos]).max())
    saida.pico_MPa = float(von_mises(m[extremos] - linear[extremos]).max())
    saida.total_max_MPa = float(total.max())
    return saida


def aplicar(estudo: s.EstudoFea, r: s.ResultadoDaRodada, conteudo: Conteudo) -> None:
    """Linearização de cada linha do estudo, na etapa dela ou na avaliada."""
    lidos: dict[int | None, tuple[Tabela, Vetor] | None] = {}
    for k, linha in enumerate(estudo.linhas):
        if not linha.inicio or not linha.fim or linha.inicio == linha.fim:
            continue
        etapa = linha.etapa if linha.etapa is not None else r.etapa_avaliada
        nome = linha.nome or f"Linha {k + 1}"
        if etapa not in lidos:
            lidos[etapa] = tensores(conteudo, etapa)
        if (dados := lidos[etapa]) is None:
            r.linearizacoes.append(sem_conta(linha, nome, etapa,
                                             f"A etapa {etapa} não tem as seis componentes da tensão (SX, SY, SZ, TXY, TYZ e TXZ) nos nós."))
            continue
        r.linearizacoes.append(linearizar(linha, nome, etapa, *dados))


def verificar(r: s.ResultadoDaRodada, fy: float | None, fs: float, nao_linear: bool) -> s.VerificacaoFea | None:
    """Membrana ≤ fy/FS e membrana mais flexão ≤ 1,5·fy/FS na pior linha. Informativa."""
    if not r.linearizacoes:
        return None
    titulo, equacao = "Linearização na espessura", "σm ≤ fy/FS; σm+b ≤ 1,5·fy/FS"
    feitas = [x for x in r.linearizacoes if x.avaliada and x.membrana_MPa is not None and x.membrana_flexao_MPa is not None]
    if not feitas:
        return s.VerificacaoFea(codigo="linearizacao", titulo=titulo, status="NOT_EVALUATED", obrigatoria=False, equacao=equacao,
                                referencia=REFERENCIA, texto=r.linearizacoes[0].motivo)
    if not fy:
        return s.VerificacaoFea(codigo="linearizacao", titulo=titulo, status="NOT_EVALUATED", obrigatoria=False, equacao=equacao,
                                referencia=REFERENCIA, texto="Informe o fy do material.")
    limite = fy / fs

    def uso(x: s.Linearizacao) -> float:
        return max((x.membrana_MPa or 0) / limite, (x.membrana_flexao_MPa or 0) / (1.5 * limite))

    pior = max(feitas, key=uso)
    taxa = uso(pior)
    texto = "Pico alto com membrana e flexão baixas indica concentração local, que não governa o colapso."
    if nao_linear:
        texto += " Na análise não linear a tensão já está redistribuída: a divisão só descreve a distribuição."
    return s.VerificacaoFea(
        codigo="linearizacao", titulo=titulo, status="PASS" if taxa <= 1 else "FAIL", obrigatoria=False, demanda=taxa, capacidade=1.0,
        utilizacao=taxa, equacao=equacao, referencia=REFERENCIA, texto=texto,
        substituicao=(f"{pior.nome} ({num(pior.espessura_mm, 1)} mm): σm = {num(pior.membrana_MPa, 1)} MPa contra {num(limite, 1)}; "
                      f"σm+b = {num(pior.membrana_flexao_MPa, 1)} MPa contra {num(1.5 * limite, 1)}; pico {num(pior.pico_MPa, 1)} MPa"))
