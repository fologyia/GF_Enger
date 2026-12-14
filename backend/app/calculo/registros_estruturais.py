"""Formata os resultados dos motores de Estruturas para o registro técnico."""

from collections.abc import Sequence
from hashlib import sha256
from typing import Any

from app.calculo import estrutura, vigas
from app.calculo.conjuntos import equilibrio
from app.calculo.registros import criar_registro_tecnico
from app.schemas import conjuntos as c
from app.schemas import portico as p
from app.schemas import vigas as v


def tabela(titulo: str, cabecalhos: Sequence[str], linhas: Sequence[Sequence[Any]]) -> dict[str, Any]:
    return {"legenda": titulo, "cabecalhos": list(cabecalhos), "linhas": [list(linha) for linha in linhas]}


def registrar_portico(portico: p.Portico, titulo: str) -> list[tuple[str, dict[str, Any]]]:
    resultado = estrutura.resolver(portico)
    if not resultado.casos:
        motivo = next((p.mensagem for p in resultado.pendencias), "O pórtico não tem solução para registrar.")
        raise ValueError(motivo)
    por_peca: dict[str, list[tuple[p.ResultadoDoCaso, p.ResultadoDaPeca]]] = {peca.id: [] for peca in portico.pecas}
    for caso in [*resultado.casos, *resultado.combinacoes]:
        for peca_resolvida in caso.pecas:
            por_peca[peca_resolvida.peca].append((caso, peca_resolvida))
    propriedades = {item.peca: item.model_dump(exclude_none=True) for item in resultado.propriedades}
    assinatura_do_modelo = sha256(portico.model_dump_json().encode("utf-8")).hexdigest()
    registros = []
    for peca in portico.pecas:
        casos = por_peca[peca.id]
        if not casos:
            continue
        nome = peca.nome or peca.id
        esforcos = [
            [caso.caso, calc.N_max, calc.V_max, calc.M_max, calc.flecha_max, calc.sigma_max_MPa]
            for caso, calc in casos
        ]
        reacoes = [
            [caso.caso, carga.no, carga.fx, carga.fy, carga.mz]
            for caso, calc in casos for carga in calc.forcas_nas_ligacoes
        ]
        entradas = {
            "Peça": nome, "Nó inicial": peca.no_i, "Nó final": peca.no_j,
            "Comprimento (mm)": casos[0][1].comprimento,
            "Peso próprio": portico.peso_proprio, "modelo_id": assinatura_do_modelo,
            **propriedades.get(peca.id, {}),
        }
        resultados = {
            "tabelas_memorial": [
                tabela("Esforços máximos por caso e combinação",
                       ["Caso", "N (N)", "V (N)", "M (N·mm)", "Flecha (mm)", "σ (MPa)"], esforcos),
                tabela("Forças das ligações sobre a peça",
                       ["Caso", "Nó", "Fx (N)", "Fy (N)", "Mz (N·mm)"], reacoes),
            ],
        }
        resumo = f"{nome}: esforços e deslocamentos do pórtico {resultado.estado}."
        registro = criar_registro_tecnico(
            "estruturas.portico", modulo="estruturas", titulo_do_modulo="Estruturas",
            titulo=f"{titulo} — {nome}", status="Calculado", resumo=resumo,
            entradas=entradas, resultados=resultados, conclusao=resumo,
            alertas=[p.mensagem for p in resultado.pendencias],
            casos_carga_ids=[caso.caso for caso, _ in casos],
        )
        registros.append((f"peca:{peca.id}", registro))
    return registros


def registrar_viga(modelo: v.ModeloDaViga, titulo: str) -> dict[str, Any]:
    resultado = vigas.resolver(modelo)
    if resultado.erro:
        raise ValueError(resultado.erro)
    secoes = [
        tabela("Valores extremos", ["Grandeza", "Valor", "Unidade", "x (m)"],
               [[e.rotulo, e.valor, e.unidade, e.x_m] for e in resultado.extremos]),
        tabela("Reações de apoio", ["Apoio", "x (m)", "Fx (kN)", "Fy (kN)", "Mz (kN·m)", "Mt (kN·m)"],
               [[a.apoio, a.x_m, a.fx_kN, a.fy_kN, a.mz_kNm, a.mt_kNm] for a in resultado.reacoes]),
    ]
    resumo = "Barra resolvida pelo motor de vigas."
    if resultado.flecha:
        flecha = resultado.flecha
        resumo += f" Flecha de {flecha.flecha_mm:.4g} mm para o admissível de {flecha.admissivel_mm:.4g} mm."
    return criar_registro_tecnico(
        "estruturas.viga", modulo="estruturas", titulo_do_modulo="Estruturas",
        titulo=titulo, status="Calculado", resumo=resumo,
        entradas={"Comprimento (m)": modelo.L_m, "Modelo em texto": resultado.texto},
        resultados={"tabelas_memorial": secoes, "equilibrio": resultado.equilibrio,
                    "fator_seguranca": resultado.fator_seguranca},
        conclusao=resumo, alertas=resultado.avisos,
    )


def registrar_conjunto(conjunto: c.Conjunto, titulo: str) -> list[tuple[str, dict[str, Any]]]:
    pedido = c.PedidoDeSolucao.model_validate({"conjunto": conjunto, "revisao_de_entrada": conjunto.revisao})
    resultado = equilibrio.resolver(pedido)
    if resultado.estado not in {"valido", "sem_solucao_admissivel"}:
        raise ValueError("; ".join(resultado.avisos or resultado.faltam) or "O conjunto não tem solução para registrar.")
    dados = resultado.model_dump(mode="json", exclude={"capacidade"})
    tabelas = [
        tabela("Reações por interface e caso", ["Interface", "Caso", "Componente", "Valor", "Unidade"],
               [[r.interface, r.caso, r.grau, r.valor, r.unidade] for r in resultado.reacoes]),
    ]
    if capacidade := resultado.capacidade:
        dados["capacidade"] = capacidade.model_dump(mode="json", exclude={"curvas"})
        tabelas.append(tabela("Critérios da trajetória", ["Critério", "Caso", "Solicitação", "Limite", "Unidade", "Utilização"],
                             [[l.criterio, l.caso, l.solicitacao, l.limite, l.unidade, l.utilizacao]
                              for l in capacidade.condicoes]))
    resumo = "Solução global do conjunto pelas tabelas."
    if resultado.estado == "sem_solucao_admissivel":
        resumo = "Sem solução admissível para o conjunto."
    entrada = {"Método": resultado.metodo, "modelo_id": sha256(conjunto.model_dump_json().encode("utf-8")).hexdigest()}
    global_ = criar_registro_tecnico(
        "estruturas.conjunto", modulo="estruturas", titulo_do_modulo="Estruturas",
        titulo=f"{titulo} — Conjunto avançado",
        status="Não atende" if resultado.estado == "sem_solucao_admissivel" else "Calculado",
        resumo=resumo, entradas=entrada,
        resultados={**dados, "tabelas_memorial": tabelas}, conclusao=resumo,
        alertas=resultado.avisos, premissas=resultado.faltam,
    )
    registros = [("conjunto", global_)]
    for instancia in conjunto.instancias:
        interfaces = {
            i.id for i in conjunto.interfaces
            if i.a.instancia == instancia.id or (i.b and i.b.instancia == instancia.id)
        }
        reacoes = [
            [r.interface, r.caso, r.grau, r.valor, r.unidade]
            for r in resultado.reacoes if r.interface in interfaces
        ]
        resumo_da_peca = f"Reações nas interfaces de {instancia.nome}, nos eixos de cada interface."
        registros.append((f"instancia:{instancia.id}", criar_registro_tecnico(
            "estruturas.conjunto", modulo="estruturas", titulo_do_modulo="Estruturas",
            titulo=f"{titulo} — {instancia.nome}", status="Calculado", resumo=resumo_da_peca,
            entradas={**entrada, "Componente": instancia.nome},
            resultados={"tabelas_memorial": [
                tabela("Reações nas interfaces", ["Interface", "Caso", "Componente", "Valor", "Unidade"], reacoes),
            ]},
            conclusao=resumo_da_peca,
            premissas=["Sinal da reação: ação do lado b sobre o lado a."],
        )))
    return registros
