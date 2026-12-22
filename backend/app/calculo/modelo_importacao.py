"""Lê as remessas do SolidWorks e do Robot com os leitores do original."""

from collections.abc import Mapping, Sequence
from dataclasses import asdict, replace
from typing import Any, cast

from app.schemas.modelo import ConferenciaRobot
from core import apoios_do_modelo as apoios
from core import cargas_aplicadas, robot, robot_entrada
from core import esforcos_modelo as em
from core import gerenciador_solidworks as gs
from core import leitura_do_modelo as ld
from core import lista_de_material as lm
from core import malha_do_modelo as mm
from core import nomes_das_barras as nb
from core import plano_de_cargas as pc
from core import sensores_do_modelo as sm

Remessa = Sequence[tuple[str, bytes]]


def macro_solidworks(tipo: str) -> tuple[str, bytes]:
    if tipo == "casos":
        return "exportar_casos_de_carga.bas", cast(bytes, gs.macro_dos_casos_de_carga())
    return "exportar_lista_de_corte.bas", cast(bytes, lm.macro_da_lista_de_corte())


def robot_ler(arquivos: Remessa, forcar: Mapping[str, str]) -> Any:
    tabelas = [t for nome, dados in arquivos for t in robot.ler_tabelas(nome, dados)]
    return robot_entrada.analisar(tabelas, forcar)


def conferencia_robot(remessa: Any) -> ConferenciaRobot:
    return ConferenciaRobot(
        completa=remessa.completa, decimal_virgula=remessa.decimal_virgula,
        tabelas=[asdict(i) for i in remessa.conferencia],
        alternativas={
            tipo: [r.tabela.nome for r in lista if not r.extremos]
            for tipo, lista in remessa.alternativas.items()
        },
        avisos=list(remessa.avisos),
        unidades={
            "comprimento": list(robot.COMPRIMENTOS), "posicao": list(robot.POSICOES),
            "forca_esforco": list(robot.FORCAS), "momento_esforco": list(robot.MOMENTOS),
            "forca_reacao": list(robot.FORCAS), "momento_reacao": list(robot.MOMENTOS),
        },
    )


def importar_robot(
    projeto: Mapping[str, Any], remessa: Any, nome: str, revisao: str, unidades: Mapping[str, Any],
) -> dict[str, Any]:
    if not remessa.completa:
        faltas = ", ".join(i.rotulo for i in remessa.conferencia if i.estado in ("FALTA", "RECUSADA"))
        raise ValueError(f"Complete a remessa do Robot com estas tabelas — {faltas}.")
    anterior = robot.modelo_do_projeto(projeto)
    unidades = {"decimal_virgula": remessa.decimal_virgula, **unidades}
    proximidade = robot_entrada.proxima_revisao(anterior.get("revisao", "")) if anterior else "A"
    novo = robot.importar(
        remessa.selecoes(), robot.Unidades(**unidades), nome or anterior.get("nome") or "Modelo do Robot",
        revisao or proximidade, anterior=anterior,
    )
    return {robot.CAMPO: novo, robot.CAMPO_ORIGEM: robot.ROBOT}


def importar_solidworks(
    projeto: Mapping[str, Any], arquivos: Remessa, caso: str = "",
) -> tuple[dict[str, Any], list[str]]:
    esforcos = em.esforcos_do_projeto(projeto)
    plano = pc.plano_do_projeto(projeto)
    codigos = tuple(dict.fromkeys([*plano.codigos, *esforcos.casos, *pc.CODIGOS_POR_NOME]))
    vinculos = apoios.do_projeto(projeto)
    formato = em.formato_do_lote(conteudo for _, conteudo in arquivos)
    lidos, malhas, reacoes = [], [], []
    avisos: list[str] = []
    novos: dict[str, Any] = {}
    sensores = sm.quadro_do_projeto(projeto)
    for nome, conteudo in arquivos:
        try:
            tipo = apoios.tipo_do_arquivo(conteudo)
            if tipo == apoios.TIPO_APOIOS:
                vinculos = apoios.com_caso(vinculos, apoios.ler_apoios(conteudo, nome, virgula_decimal=formato), caso)
            elif tipo == apoios.TIPO_FIXACOES:
                vinculos = apoios.com_fixacoes(vinculos, apoios.ler_fixacoes(conteudo, nome, virgula_decimal=formato))
            elif mm.e_arquivo_da_malha(conteudo):
                malhas.append(mm.ler_malha(conteudo, nome))
            elif ld.tipo_do_arquivo(conteudo) == ld.TIPO_ESQUELETO or nome.lower().endswith(".json"):
                g = ld.ler_esqueleto(conteudo, nome)
                novos["geometria_do_modelo"] = ld.para_dicionario(g)
                if g.eixo_vertical and "eixo_modelo_studio" not in projeto and not esforcos.casos:
                    esforcos = replace(esforcos, eixo_vertical=g.eixo_vertical)
            elif ld.tipo_do_arquivo(conteudo) == ld.TIPO_LISTA_DE_CORTE:
                lista, da_lista = importar_tabela(projeto, "lista", nome, conteudo, "mm")
                novos.update(lista)
                avisos.extend(da_lista)
            elif gs.e_quadro_dos_sensores(conteudo):
                sensores = sm.manter_ajustes(sm.ler_quadro(conteudo, nome), sensores)
                novos[sm.CAMPO_DO_PROJETO] = sm.para_dicionario(sensores)
            elif gs.e_do_gerenciador(conteudo):
                gs.ler(conteudo)
                novos[cargas_aplicadas.CAMPO_DO_PROJETO] = cargas_aplicadas.para_dicionario(nome, conteudo)
            else:
                lidos.append(em.ler_arquivo(conteudo, nome, virgula_decimal=formato))
        except ValueError as erro:
            raise ValueError(f"{nome} — {erro}") from erro

    forcas_recebidas: dict[str, str] = {}
    for arquivo in lidos:
        codigo = caso or em.caso_do_arquivo_sugerido(arquivo, codigos) or arquivo.caso_de_carga or arquivo.estudo
        if not codigo or not codigo.strip():
            raise ValueError(f"Informe o código do caso para {arquivo.nome_arquivo}.")
        codigo = codigo.strip()
        avisos.extend(arquivo.avisos)
        if arquivo.tipo == em.TIPO_VIGAS:
            usada = forcas_recebidas.setdefault(codigo, arquivo.assinatura)
            if usada != arquivo.assinatura:
                raise ValueError(f"Há dois arquivos de esforços para {codigo}. Envie cada caso com seu código.")
            esforcos = em.com_caso(esforcos, em.caso_do_arquivo(arquivo, codigo))
        elif arquivo.tipo == em.TIPO_REACOES:
            reacoes.append((codigo, arquivo))
        else:
            tensoes = dict(novos.get("tensoes_solidworks_studio") or projeto.get("tensoes_solidworks_studio") or {})
            tensoes[codigo] = asdict(arquivo)
            novos["tensoes_solidworks_studio"] = tensoes
    for codigo, arquivo in reacoes:
        if arquivo.reacoes is None:
            raise ValueError(f"O arquivo {arquivo.nome_arquivo} está sem reações.")
        esforcos = em.com_reacoes(esforcos, codigo, arquivo.reacoes, arquivo.nome_arquivo)
    for malha in malhas:
        if not mm.conferir(malha, esforcos).serve:
            raise ValueError(f"A malha {malha.arquivo} não contém elementos dos esforços importados.")
        anterior = mm.malha_do_projeto({**projeto, **novos})
        novos[mm.CAMPO_DO_PROJETO] = mm.para_dicionario(mm.juntar(anterior, mm.so_das_vigas(malha, esforcos)))
    esforcos = replace(esforcos, eixo_vertical=projeto.get("eixo_modelo_studio", esforcos.eixo_vertical))
    novos["esforcos_do_modelo"] = em.para_dicionario(esforcos, preservar_precisao=True)
    novos["apoios_do_modelo"] = apoios.para_dicionario(vinculos)
    return novos, avisos


def importar_tabela(
    projeto: Mapping[str, Any], tipo: str, nome: str, dados: bytes, unidade: str,
) -> tuple[dict[str, Any], list[str]]:
    if tipo == "sensores":
        quadro = sm.manter_ajustes(sm.ler_quadro(dados, nome), sm.quadro_do_projeto(projeto))
        return {sm.CAMPO_DO_PROJETO: sm.para_dicionario(quadro)}, []
    if tipo == "lista":
        itens, avisos = lm.ler_lista_de_corte(dados, nome, unidade=unidade)
        lista = lm.com_itens(lm.lista_do_projeto(projeto), itens)
        return {"lista_de_material": lm.para_dicionario(lista), "arquivo_lista_studio": nome}, avisos
    relatorio = nb.ler_relatorio_da_macro(dados, nome)
    campos = nb.campos_do_projeto(
        projeto, nb.escolhas_do_projeto(projeto), nb.renomeacoes_do_relatorio(relatorio), asdict(relatorio),
    )
    return cast(dict[str, Any], campos), list(relatorio.avisos)
