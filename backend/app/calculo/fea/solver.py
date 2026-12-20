"""Medidas tiradas das forças e dos deslocamentos: apoios, contato, abertura entre faces e círculo de Mohr."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from typing import TYPE_CHECKING

import numpy as np
from scipy.spatial import cKDTree

from app.calculo.fea import campos
from app.calculo.fea.leitura import DadosDoEstudo, Vetor
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Campo, Conteudo

#: Unidade da carga → quantas dela cabem em 1 N. Só força: o momento da reação é em torno da origem.
_FORCA = {"n": 1.0, "kn": 1e-3, "mn": 1e-6, "kgf": 1 / 9.80665, "tf": 1 / 9806.65, "lbf": 1 / 4.4482216153}
_MOMENTO = {"n·m": 1.0, "n.m": 1.0, "nm": 1.0, "kn·m": 1e-3, "kn.m": 1e-3, "knm": 1e-3, "kgf·m": 1 / 9.80665, "kgf.m": 1 / 9.80665}


def apoios(etapa: int | None, linhas: Vetor, quantos: int = 24) -> list[s.ApoioDoEstudo]:
    """Junta os nós com reação que se tocam. Cada grupo é um apoio, com a força que passa por ele."""
    xyz, f = linhas[:, :3], linhas[:, 3:6]
    if len(xyz) > 1:
        perto = np.asarray(cKDTree(xyz).query(xyz, 2)[0])[:, 1]
        raio = 3 * float(np.median(perto)) + 1e-6
        grupos = campos.grupos(xyz, raio)
    else:
        grupos = [np.array([0])]
    total = sum(float(np.linalg.norm(f[g].sum(axis=0))) for g in grupos) or 1.0
    saida = []
    for g in grupos:
        soma = f[g].sum(axis=0)
        modulo = np.linalg.norm(f[g], axis=1)
        centro = (xyz[g] * modulo[:, None]).sum(axis=0) / max(float(modulo.sum()), 1e-12)
        saida.append(s.ApoioDoEstudo(etapa=etapa, n=len(g), centro=campos.ponto(centro), forca_N=campos.ponto(soma),
                             forca_total_N=float(np.linalg.norm(soma)), parte_pct=100 * float(np.linalg.norm(soma)) / total))
    return sorted(saida, key=lambda a: -a.forca_total_N)[:quantos]


def resumir(lidos: Sequence[DadosDoEstudo], etapa_unica: bool) -> s.DadosDoSolver:
    """Forças de todos os arquivos de dados da rodada. Estudo sem etapas chama a única de "1" na macro."""
    def da(etapa: int | None) -> int | None:
        return None if etapa_unica else etapa

    saida = s.DadosDoSolver()
    for x in lidos:
        saida.reacoes += [r.model_copy(update={"etapa": da(r.etapa)}) for r in x.reacoes]
        saida.conectores += [c.model_copy(update={"etapa": da(c.etapa)}) for c in x.conectores]
        saida.contatos += [c.model_copy(update={"etapa": da(c.etapa)}) for c in x.contatos]
        for etapa, linhas in x.por_no.items():
            saida.apoios += apoios(da(etapa), linhas)
        saida.cargas += x.cargas
        saida.vinculos += x.vinculos
        saida.interacoes += x.interacoes
        saida.qualidade, saida.opcoes = x.qualidade or saida.qualidade, x.opcoes or saida.opcoes
        _reacao_na_carga(saida, x, da)
    for qual in {c.etapa for c in saida.contatos}:
        desta = [c for c in saida.contatos if c.etapa == qual]
        soma = sum(c.normal_N for c in desta)
        for c in desta:
            c.parte_pct = 100 * c.normal_N / soma if soma else 0.0
    saida.reacoes.sort(key=lambda r: -1 if r.etapa is None else r.etapa)
    return saida


def _reacao_na_carga(saida: s.DadosDoSolver, x: DadosDoEstudo, da: Callable[[int | None], int | None]) -> None:
    """Reação na direção da carga, quando o estudo tem uma carga só: em torno do eixo, se ela é torque."""
    uteis = [c for c in x.cargas if c.tipo != "pressao"]
    if len(uteis) != 1 or (c := uteis[0]).direcao is None or c.tipo not in {"torque", "forca"}:
        return
    d = np.array(c.direcao) / np.linalg.norm(c.direcao)
    # Face cilíndrica sem trava circunferencial não segura torque: a reação radial dela só traria ruído de malha.
    soltas = {p for v in x.vinculos if v.tipo == "face cilíndrica" and v.imposto_mm[1:2] == [None] for p in v.pecas.split(", ")}
    soltas -= {p for v in x.vinculos if v.tipo != "face cilíndrica" or v.imposto_mm[1:2] != [None] for p in v.pecas.split(", ")}
    for etapa, todas in x.por_no.items():
        donas = x.pecas_dos_nos.get(etapa, [])
        seguram = np.array([p not in soltas for p in donas]) if len(donas) == len(todas) else np.ones(len(todas), dtype=bool)
        linhas = todas[seguram]
        r = next((r for r in saida.reacoes if r.etapa == da(etapa)), None)
        if r is None:
            continue
        if c.tipo == "forca":
            r.na_carga = abs(float(np.array(r.forca_N) @ d))
        elif c.ponto is not None:
            r.na_carga = abs(float(np.cross(linhas[:, :3] - np.array(c.ponto), linhas[:, 3:6]).sum(axis=0) @ d)) / 1000


def reacao_na_unidade(dados: s.DadosDoSolver, etapa: int | None, unidade: str) -> float | None:
    """Reação na direção da carga ou, sem ela, a resultante do modelo. Só o momento sem eixo conhecido fica para o usuário."""
    fator = _FORCA.get(unidade.strip().lower())
    r = next((x for x in dados.reacoes if x.etapa == etapa), None)
    if r is not None and r.na_carga is not None:
        torque = _MOMENTO.get(unidade.strip().lower().replace(" ", ""))
        if (f := torque if any(c.tipo == "torque" for c in dados.cargas) else fator) is not None:
            return r.na_carga * f
    return r.forca_total_N * fator if r is not None and fator else None


def deslocamento(conteudo: Conteudo, etapa: int | None) -> tuple[Campo, Vetor] | None:
    """UX, UY e UZ da etapa nos mesmos nós, numa matriz só."""
    partes = [c for g in ("ux", "uy", "uz") if (c := conteudo.campo(g, etapa)) is not None and c.tabela.local == "no"]
    if len(partes) < 3:
        return None
    base = partes[0]
    colunas = [base.valores]
    for c in partes[1:]:
        if np.array_equal(c.tabela.ids, base.tabela.ids):
            colunas.append(c.valores)
            continue
        onde = {int(n): i for i, n in enumerate(c.tabela.ids)}
        if not all(int(n) in onde for n in base.tabela.ids):
            return None
        colunas.append(c.valores[[onde[int(n)] for n in base.tabela.ids]])
    return base, np.column_stack(colunas)


def aberturas(conteudo: Conteudo, xyz_ids: Sequence[int], faces: list[campos.Face], lidas: list[s.FaceLida], quantas: int = 6) -> list[s.AberturaEntreFaces]:
    """Quanto muda a distância entre cada par de faces planas frente a frente, em cada etapa com UX, UY e UZ."""
    por_etapa = [(e, d) for e in conteudo.etapas() if (d := deslocamento(conteudo, e)) is not None]
    if not por_etapa:
        return []
    ids = np.asarray(xyz_ids, dtype=np.int64)
    nos_da_face = {f.id: ids[f.indices] for f in faces}
    saida = []
    for a, b in campos.pares_de_planos(lidas):
        if a.id.partition("@")[2] != b.id.partition("@")[2]:
            continue  # entre peças diferentes a distância é folga de montagem
        if a.id not in nos_da_face or b.id not in nos_da_face:
            continue
        n = np.array(a.normal)
        vao = float((np.array(b.centro) - np.array(a.centro)) @ n)
        n = n if vao >= 0 else -n
        etapas, valores = [], []
        for etapa, (campo, u) in por_etapa:
            em_a, em_b = (np.isin(campo.tabela.ids, nos_da_face[f.id]) for f in (a, b))
            if em_a.sum() < 3 or em_b.sum() < 3:
                continue
            etapas.append(etapa)
            valores.append(float((u[em_b] @ n).mean() - (u[em_a] @ n).mean()))
        if etapas:
            saida.append(s.AberturaEntreFaces(nome=f"{a.nome} a {b.nome}", distancia_mm=abs(vao), etapas=etapas, variacao_mm=valores))
    return sorted(saida, key=lambda x: -max(abs(v) for v in x.variacao_mm))[:quantas]


def mohr(conteudo: Conteudo, vm: Campo) -> s.EstadoNoPonto | None:
    """Estado de tensão no nó de maior von Mises, pelo tensor; sem ele, pelas principais P1, P2 e P3."""
    i = int(np.argmax(vm.valores))
    no = int(vm.tabela.ids[i])

    def no_ponto(grandeza: str) -> float | None:
        c = conteudo.campo(grandeza, vm.etapa)
        if c is None or c.tabela.local != "no":
            return None
        onde = np.flatnonzero(c.tabela.ids == no)
        return float(c.valores[onde[0]]) if len(onde) else None

    tensor = {g: no_ponto(f"tensao_{g}") for g in ("sx", "sy", "sz", "txy", "tyz", "txz")}
    completo = {g: v for g, v in tensor.items() if v is not None}
    if len(completo) == 6:
        t = completo
        matriz = np.array([[t["sx"], t["txy"], t["txz"]], [t["txy"], t["sy"], t["tyz"]], [t["txz"], t["tyz"], t["sz"]]])
        p3, p2, p1 = (float(v) for v in np.linalg.eigvalsh(matriz))
    else:
        principais = [no_ponto(f"tensao_p{k}") for k in (1, 2, 3)]
        achadas = [v for v in principais if v is not None]
        if len(achadas) < 3:
            return None
        p1, p2, p3 = sorted(achadas, reverse=True)
    equivalente = float(np.sqrt(((p1 - p2) ** 2 + (p2 - p3) ** 2 + (p3 - p1) ** 2) / 2))
    maior = max(abs(p1), abs(p3))
    estado = "tracao" if p1 == maior and -p3 < 0.2 * maior else "compressao" if -p3 == maior and p1 < 0.2 * maior else "misto"
    return s.EstadoNoPonto(no=no, ponto=campos.ponto(vm.tabela.xyz[i]), p1=p1, p2=p2, p3=p3, von_mises=equivalente,
                  von_mises_do_arquivo=float(vm.valores[i]), cisalhamento_maximo=(p1 - p3) / 2,
                  triaxialidade=(p1 + p2 + p3) / 3 / equivalente if equivalente > 1e-9 else None,
                  estado=estado, **(completo if len(completo) == 6 else {}))  # type: ignore[arg-type]
