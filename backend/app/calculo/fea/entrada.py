"""Encaixa os arquivos enviados no estudo: agrupa por modelo e estudo e liga o STL à rodada certa."""

from __future__ import annotations

import re

from app.calculo.fea import leitura, malha
from app.calculo.fea.analise import Carregar
from app.calculo.fea.leitura import simples
from app.calculo.fea.verificacoes import num
from app.schemas import resultados_fea as s


def _chave(existentes: set[str], modelo: str, estudo: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", simples(f"{modelo} {estudo}")).strip("-")[:32] or "rodada"
    chave, i = base, 2
    while chave in existentes:
        chave, i = f"{base}-{i}", i + 1
    return chave


def _rodada_do_stl(rodadas: list[s.Rodada], nome: str, sha: str, carregar: Carregar) -> s.Rodada | None:
    """O STL é da rodada com o mesmo nome de modelo ou daquela em que os nós caem sobre ele."""
    tronco = simples(re.sub(r"\.stl$", "", nome, flags=re.IGNORECASE))
    livres = [r for r in rodadas if r.stl is None] or rodadas
    for r in livres:
        modelo = simples(r.modelo)
        if modelo and (tronco == modelo or tronco.startswith(modelo + " ") or modelo in re.split(r"[-_ ]+", tronco)):
            return r
    if len(rodadas) == 1:
        return rodadas[0]
    superficie = malha.ler_stl(carregar(sha)[1])
    for r in livres:
        for a in r.arquivos:
            lido = leitura.ler_uma_vez(a.sha256, *carregar(a.sha256))
            if lido.tabela is not None and lido.tabela.local == "no" and malha.encaixa(superficie, lido.tabela.xyz) >= 0.9:
                return r
    return None


def preencher(estudo: s.EstudoFea, rodada: s.Rodada, dados: leitura.DadosDoEstudo | None, nome: str) -> tuple[s.EstudoFea, list[str]]:
    """Material e malha do arquivo de dados entram só onde o usuário não escreveu nada."""
    if dados is None:
        return estudo, []
    if dados.nos and not rodada.malha.strip():
        rodada.malha = f"{num(dados.nos, 0)} nós" + (f" e {num(dados.elementos, 0)} elementos" if dados.elementos else "")
    if dados.tamanho_mm and rodada.tamanho_do_elemento_mm is None:
        rodada.tamanho_do_elemento_mm = dados.tamanho_mm
    if estudo.material != s.Material() or not dados.materiais:
        return estudo, []
    if len(dados.materiais) == 1:
        return estudo.model_copy(update={"material": dados.materiais[0]}), []
    nomes = "; ".join(f"{m.nome} (fy = {num(m.fy_MPa, 0)} MPa)" if m.fy_MPa else m.nome for m in dados.materiais)
    return estudo, [f"{nome}: o estudo tem mais de um material: {nomes}. Preencha o da peça que você vai verificar."]


def juntar(estudo: s.EstudoFea, novos: list[s.ArquivoFea], carregar: Carregar) -> tuple[s.EstudoFea, list[str]]:
    """Estudo com os arquivos novos no lugar. O que o usuário já preencheu fica como está."""
    rodadas = [r.model_copy(deep=True) for r in estudo.rodadas]
    avisos: list[str] = []
    for m in novos:
        if m.tipo == "stl":
            continue
        alvo = next((r for r in rodadas if simples(r.modelo) == simples(m.modelo) and simples(r.estudo) == simples(m.estudo)), None)
        if alvo is None:
            alvo = s.Rodada(chave=_chave({r.chave for r in rodadas}, m.modelo, m.estudo), modelo=m.modelo, estudo=m.estudo,
                            nome=" · ".join(x for x in (m.modelo, m.estudo) if x), analise=m.analise or "nao_linear")
            rodadas.append(alvo)
        if m.tipo == "estudo":
            estudo, outros = preencher(estudo, alvo, leitura.ler_uma_vez(m.sha256, *carregar(m.sha256)).estudo, m.nome)
            avisos += outros
        if any(a.sha256 == m.sha256 for a in alvo.arquivos):
            avisos.append(f"{m.nome} já estava no estudo.")
            continue
        alvo.arquivos.append(s.ArquivoDoEstudo(sha256=m.sha256, nome=m.nome))
        if m.tipo != "estudo" and not any(e.etapa == m.etapa for e in alvo.etapas):
            alvo.etapas.append(s.Etapa(etapa=m.etapa, tempo_s=m.tempo_s))
            alvo.etapas.sort(key=lambda e: -1 if e.etapa is None else e.etapa)
    for m in novos:
        if m.tipo != "stl":
            continue
        dona = _rodada_do_stl(rodadas, m.nome, m.sha256, carregar) if rodadas else None
        if dona is None:
            avisos.append(f"{m.nome}: não achei de qual modelo é este STL. Envie antes os CSVs dele ou use o nome do modelo no arquivo.")
            continue
        dona.stl, dona.stl_nome = m.sha256, m.nome
    principal = estudo.principal if any(r.chave == estudo.principal for r in rodadas) else (rodadas[0].chave if rodadas else "")
    return estudo.model_copy(update={"rodadas": rodadas, "principal": principal}), avisos


def referencias(estudo: s.EstudoFea) -> dict[str, str]:
    """sha256 → nome de todo arquivo que o estudo usa."""
    usados = {a.sha256: a.nome for r in estudo.rodadas for a in r.arquivos}
    usados |= {r.stl: r.stl_nome or "modelo.stl" for r in estudo.rodadas if r.stl}
    return usados
