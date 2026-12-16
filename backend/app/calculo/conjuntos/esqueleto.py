"""Retira um plano vertical do esqueleto de referência, com Z para cima e sem hipóteses de contorno."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Mapping
from typing import Any, Literal

from app.calculo import nucleo
from app.schemas import barras as b
from app.schemas import portico as p
from core import (
    cena_do_modelo,
    esforcos_modelo,
    leitura_do_modelo,
    robot,
    section_catalog,
    vento_por_barras,
)
from core import figuras_do_modelo as fm


def _geometria_do_solidworks(projeto: Mapping[str, Any]) -> fm.Estrutura:
    geometria = leitura_do_modelo.geometria_do_projeto(projeto)
    dados = esforcos_modelo.esforcos_do_projeto(projeto)
    vinculos = cena_do_modelo.Nomes.do_projeto(geometria, dados).do_simulation
    perfis = leitura_do_modelo.perfis_do_esqueleto(geometria)
    barras: list[fm.Barra] = []
    for corpo in cena_do_modelo._corpos(geometria).values():
        cfg = dados.membros.get(vinculos.get(corpo.nome, ""))
        perfil = (cfg.perfil if cfg else "") or perfis.get(corpo.nome, ("", ""))[0]
        inicio = vento_por_barras.para_a_planta(corpo.inicio, dados.eixo_vertical)
        fim = vento_por_barras.para_a_planta(corpo.fim, dados.eixo_vertical)
        barras.append(fm.Barra(str(len(barras) + 1), inicio, fim, corpo.descricao, perfil, "", nome=corpo.nome))
    return fm.Estrutura(tuple(barras), nome=geometria.arquivo)


def extrair(
    projeto: Mapping[str, Any], documento: str, versao: int,
    plano: p.EixosDoEsqueleto | None, cota_mm: float | None,
) -> p.EsqueletoParaPortico:
    do_robot = robot.ativo(projeto)
    origem = robot.modelo_do_projeto(projeto) if do_robot else {}
    programa: Literal["Robot", "SolidWorks"] = "Robot" if do_robot else "SolidWorks"
    estrutura = fm.da_estrutura_do_robot(origem) if do_robot else _geometria_do_solidworks(projeto)
    if estrutura is None or not estrutura.barras:
        raise ValueError("Importe primeiro um esqueleto com barras em Modelo estrutural.")

    planos: dict[tuple[p.EixosDoEsqueleto, float], list[fm.Barra]] = defaultdict(list)
    coordenadas = {}
    for barra in estrutura.barras:
        a = tuple(round(x * 1000, 6) for x in barra.inicio)
        z = tuple(round(x * 1000, 6) for x in barra.fim)
        if a == z or not all(math.isfinite(x) for x in (*a, *z)):
            continue
        coordenadas[barra.numero] = (a, z)
        if a[1] == z[1]:
            planos["XZ", a[1]].append(barra)
        if a[0] == z[0]:
            planos["YZ", a[0]].append(barra)

    resposta = p.EsqueletoParaPortico(
        remessa=estrutura.nome, versao=versao, programa=programa, total_barras=len(estrutura.barras),
        planos=[p.PlanoDoEsqueleto(plano=eixos, cota_mm=cota, barras=len(barras))
                for (eixos, cota), barras in sorted(planos.items(), key=lambda item: (-len(item[1]), item[0]))],
    )
    if plano is None or cota_mm is None:
        return resposta
    selecionadas = planos.get((plano, cota_mm))
    if not selecionadas:
        raise ValueError("O plano escolhido não contém barras.")

    with nucleo.TRAVA:
        nucleo.preparar()
        catalogo = section_catalog.listar_perfis()
    indice = 0 if plano == "XZ" else 1
    nos: dict[object, p.No] = {}
    pecas = []
    for barra in selecionadas:
        pontos = coordenadas[barra.numero]
        chaves = origem["barras"][barra.numero]["nos"] if do_robot else pontos
        ids = []
        for chave, ponto in zip(chaves, pontos, strict=True):
            if chave not in nos:
                nos[chave] = p.No(id=f"N{len(nos) + 1}", x=ponto[indice], y=ponto[2])
            ids.append(nos[chave].id)
        perfil = b.SecaoDaViga(tipo="perfil", perfil=barra.perfil) if barra.perfil in catalogo else None
        nome = barra.nome or barra.numero
        if perfil is None and barra.secao and barra.secao != "—":
            nome += f" · {barra.secao}"
        pecas.append(p.Peca(id=f"B{barra.numero}", nome=nome, no_i=ids[0], no_j=ids[1], forma=perfil))
    resposta.portico = p.Portico(
        nos=list(nos.values()), pecas=pecas,
        origem_esqueleto=p.OrigemDoEsqueleto(documento=documento, versao=versao, programa=programa,
                                           plano=plano, cota_mm=cota_mm),
    )
    return resposta
