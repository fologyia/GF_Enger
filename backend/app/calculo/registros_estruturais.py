"""Formata os resultados dos motores de Estruturas para o registro técnico."""

import re
from base64 import b64encode
from collections.abc import Mapping, Sequence
from hashlib import sha256
from typing import Any

from app.calculo import vigas
from app.calculo.conjuntos import desenho, equilibrio, memorial
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao
from app.calculo.registros import criar_registro_tecnico
from app.schemas import conjuntos as c
from app.schemas import portico as p
from app.schemas import vigas as v


def tabela(titulo: str, cabecalhos: Sequence[str], linhas: Sequence[Sequence[Any]]) -> dict[str, Any]:
    return {"legenda": titulo, "cabecalhos": list(cabecalhos), "linhas": [list(linha) for linha in linhas]}


def _sem_milhar(texto: str) -> str:
    """O texto sem o ponto de milhar: o memorial do registro lê "26.122" como 26,122."""
    return re.sub(r"(?<=\d)\.(?=\d{3}(?!\d))", "", texto)


def _em_texto(equacoes: Sequence[str]) -> str:
    """As contas numa linha só, para o quadro do memorial geral (que não monta equações)."""
    texto = "; ".join(equacoes).replace("10^6", "10⁶").replace("10^3", "10³")
    return re.sub(r"_(vM|adm|[A-Za-z])", r"\1", _sem_milhar(texto))


def _figura(chave: str, titulo: str, figura: desenho.Figura) -> dict[str, Any]:
    return {"chave": chave, "titulo": titulo, "legenda": figura.legenda, "largura_pol": figura.largura_pol,
            "png": b64encode(figura.png).decode("ascii")}


def _figuras_do_portico(calculo: memorial.Calculo) -> dict[str, tuple[dict[str, Any], set[str] | None]]:
    """As figuras da estrutura, com as peças de cada uma (``None``: todas)."""
    resultados = memorial.ordenados(calculo)
    esquema = desenho.figura_da_estrutura(calculo.original, resultados[0] if len(resultados) == 1 else None)
    diagramas = desenho.figura_dos_diagramas(calculo.preparado, resultados[0])
    saida: dict[str, tuple[dict[str, Any], set[str] | None]] = {
        "estrutura": (_figura("estrutura", "Estrutura desenhada", esquema), None),
        "diagramas": (_figura("diagramas", f"Diagramas de {resultados[0].caso}", diagramas), None),
    }
    for d, curva in memorial.figuras_das_distribuidas(calculo, resultados[0]):
        saida[f"reacao:{d.apoio}"] = (_figura(f"reacao:{d.apoio}", f"Reação do apoio distribuído {d.apoio}", curva), {d.peca})
    for k, usada in enumerate(calculo.secoes, 1):
        if figura := memorial.figura_da_secao(usada):
            saida[f"secao:{k}"] = (_figura(f"secao:{k}", f"Seção {usada.nome}".rstrip(), figura), set(usada.pecas))
        if mapa := memorial.figura_do_mapa(calculo, usada):
            conta, figura = mapa
            saida[f"tensoes:{k}"] = (_figura(f"tensoes:{k}", f"Tensões na seção {usada.nome}, {conta.onde}", figura), {conta.peca})
    return saida


def _verificacao(conta: memorial.Conta, com_o_lugar: bool) -> dict[str, Any]:
    return {
        "nome": f"{conta.nome}, {conta.onde}" if com_o_lugar else conta.nome,
        "solicitante": conta.solicitante, "resistente": conta.resistente, "unidade": conta.unidade,
        "aproveitamento_pct": 100 * conta.u,
        "status": "OK" if conta.passa else "Alerta" if conta.informativa else "Não OK",
        "fórmula": _em_texto(conta.equacoes),
        "equações": [_sem_milhar(x) for x in conta.equacoes], "referência": f"{conta.referencia}. {conta.onde}",
    }


def registrar_portico(
    portico: p.Portico, titulo: str, fontes: Mapping[str, FonteDeSecao] | None = None,
) -> list[tuple[str, dict[str, Any]]]:
    """Um registro por peça: os dados dela, a seção, os esforços e as verificações com a conta escrita.

    ``figuras_studio`` guarda cada figura uma vez, no primeiro registro que a usa; ``figuras_usadas`` diz
    quais são as de cada peça."""
    calculo = memorial.calcular(portico, fontes)
    resultado = calculo.resultado
    if not resultado.casos:
        motivo = next((p.mensagem for p in resultado.pendencias), "O pórtico não tem solução para registrar.")
        raise ValueError(motivo)
    comprimentos = {r.peca: r.comprimento for r in resultado.casos[0].pecas}
    da_peca = {pid: usada for usada in calculo.secoes for pid in usada.pecas}
    assinatura_do_modelo = sha256(portico.model_dump_json().encode("utf-8")).hexdigest()
    postas, limites = memorial.hipoteses(calculo)
    figuras = _figuras_do_portico(calculo)
    gravadas: set[str] = set()
    registros: list[tuple[str, dict[str, Any]]] = []
    for peca in portico.pecas:
        if peca.id not in comprimentos:
            continue
        nome = peca.nome or peca.id
        usada = da_peca.get(peca.id)
        material = memorial.material_da_peca(calculo, peca.id)
        entradas: dict[str, Any] = {
            "Peça": nome, "Nós": f"{peca.no_i} → {peca.no_j}", "Comprimento": f"{desenho.n(comprimentos[peca.id])} mm",
            "Seção": f"{usada.nome or 'sem nome'} ({usada.origem})" if usada else "sem seção",
        }
        if usada:
            entradas |= {"Área A": f"{desenho.n(usada.area)} mm²", "Inércia I": f"{desenho.n(usada.inercia)} mm⁴"}
            if usada.w:
                entradas["Módulo resistente W"] = f"{desenho.n(usada.w)} mm³"
        if material:
            entradas["Material"] = f"{memorial.nome_do_material(material)}, E = {desenho.n(material.E_GPa)} GPa" + (
                f", Sy = {desenho.n(material.Sy_MPa)} MPa" if material.Sy_MPa else "")
        entradas = {k: _sem_milhar(texto) for k, texto in entradas.items()}
        entradas |= {"Peso próprio": portico.peso_proprio, "modelo_id": assinatura_do_modelo}
        contas = [c for c in calculo.contas if c.peca == peca.id]
        # O que é da estrutura toda (apoios, ligações e o torque do eixo) vai no primeiro registro.
        gerais = [c for c in calculo.contas if not c.peca] if not registros else []
        verificacoes = [_verificacao(c, False) for c in contas] + [_verificacao(c, True) for c in gerais]
        tabelas = [*memorial.quadro_de_esforcos(calculo, peca.id), *memorial.quadro_das_ligacoes(calculo, peca.id)]
        if portico.apoios or not portico.apoios_distribuidos:
            tabelas += memorial.quadro_de_reacoes(calculo)
        # A nota embaixo do quadro é do Word da página: aqui entram só as tabelas.
        tabelas += [q for q in memorial.quadro_das_distribuidas(calculo) if q["tipo"] == "tabela"]
        if usada:
            tabelas += memorial.quadro_de_propriedades(usada, material.densidade_kg_m3 if material else 7850.0)
        usadas = [chave for chave, (_, pecas) in figuras.items() if pecas is None or peca.id in pecas]
        governa = max((c for c in [*contas, *gerais] if not c.informativa), key=lambda c: c.u, default=None)
        alertas = [c for c in [*contas, *gerais] if c.informativa and not c.passa]
        if governa is None:
            status, resumo = "Calculado", f"{nome}: esforços e deslocamentos do pórtico {resultado.estado}, sem seção para verificar."
        else:
            falha = any(not c.passa and not c.informativa for c in [*contas, *gerais])
            status = "Não atende" if falha else "Atenção" if alertas else "Atende"
            resumo = (f"{nome}: {status.lower() if not alertas or falha else 'atende, com atenção'}. Governa {governa.nome.lower()} em "
                      f"{governa.onde}, U = {memorial.uso(governa.u)}.")
            resumo += "".join(f" {c.nome} em {c.onde}: {desenho.n(c.solicitante)} MPa para {desenho.n(c.resistente)} MPa." for c in alertas)
        resumo = _sem_milhar(resumo)
        registro = criar_registro_tecnico(
            "estruturas.portico", modulo="estruturas", titulo_do_modulo="Estruturas",
            titulo=f"{titulo} — {nome}", status=status, resumo=resumo, entradas=entradas,
            resultados={**({"verificações": verificacoes} if verificacoes else {}), "tabelas_memorial": tabelas},
            conclusao=resumo, premissas=[_sem_milhar(x) for x in [*postas, *limites]],
            alertas=[p.mensagem for p in resultado.pendencias], casos_carga_ids=[c.caso for c in calculo.resultados],
        )
        registro["figuras_studio"] = [figuras[chave][0] for chave in usadas if chave not in gravadas]
        registro["figuras_usadas"] = usadas
        gravadas.update(usadas)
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
