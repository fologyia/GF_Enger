"""A folha de fórmulas: a prancheta do Montador com as regras de quem junta fórmulas de artigos.

Na folha, **letra igual é a mesma variável**. Por isso o resultado de uma fórmula já nasce ligado na
letra de mesmo nome da outra, a grandeza de uma letra vale para todas as fórmulas, e desfazer a
ligação entre duas letras iguais quer dizer que elas são coisas diferentes: uma passa a se chamar M_2.

O desenho continua sendo o grafo do Montador. ``arrumar`` roda depois de cada mudança e mantém essas
regras, o bloco Em função de (que a folha não mostra) e os números junto das letras deles.
"""

from __future__ import annotations

import copy
from collections.abc import Iterable, Mapping
from dataclasses import replace
from typing import Any

from app.calculo.formulas.artigos import blocos, unidades
from app.calculo.formulas.artigos.arvore import (
    ErroDeLeitura,
    Formula,
    Letra,
    montar,
    nome_da_letra,
    nome_livre,
    renomear,
)
from app.calculo.formulas.artigos.blocos import (
    COMPARAR,
    FORMULA_DE_ARTIGO,
    Atributos,
    Leitura,
    gravar_atributos,
    ler_atributos,
)
from app.calculo.formulas.artigos.escrita import texto_da_formula
from app.calculo.formulas.artigos.leitor import ler_com_duvidas
from core import montador_blocos as mb
from core import montador_grandezas as g

MODO = "artigos"
DIGITADO = "Digitado"  # a mesma origem que o Montador anota
FIM = "fim"  # o bloco Em função de, que a folha mantém e não mostra
MAXIMO_DE_FORMULAS = 60
_SEM_NOME = "Y"

No = dict[str, Any]
Grafo = dict[str, Any]


class ErroDaFolha(ValueError):
    """O que não dá para fazer na folha, em palavras de quem está usando."""


def e_folha(estado: Mapping[str, Any]) -> bool:
    return estado.get("modo") == MODO


# ---------------------------------------------------------------------------
# Leitura do desenho
# ---------------------------------------------------------------------------


def formulas(grafo: Mapping[str, Any]) -> dict[str, No]:
    return {str(n["id"]): n for n in grafo["nos"] if n.get("tipo") == FORMULA_DE_ARTIGO}


def comparacoes(grafo: Mapping[str, Any]) -> dict[str, No]:
    return {str(n["id"]): n for n in grafo["nos"] if n.get("tipo") == COMPARAR}


def leitura(no: Mapping[str, Any]) -> Leitura:
    return blocos.leitura_das_opcoes(no.get("opcoes") or {})


def nome_da_saida(no: Mapping[str, Any]) -> str:
    """A letra que sai do bloco. Vazio numa verificação (a ≤ b), que não passa valor adiante."""
    if no.get("tipo") == COMPARAR:
        return blocos.nome_do_comparar(no.get("opcoes") or {})
    return leitura(no).resultado


def dimensao_da_saida(no: Mapping[str, Any]) -> str:
    if no.get("tipo") == COMPARAR:
        return str(no["opcoes"].get("dimensao") or g.PURO)
    lida = leitura(no)
    return lida.dimensoes.get(lida.resultado, g.PURO)


def saidas(grafo: Mapping[str, Any]) -> dict[str, str]:
    """Letra de resultado → bloco de onde ela sai."""
    return {
        nome: str(n["id"]) for n in grafo["nos"]
        if n.get("tipo") in blocos.TIPOS and (nome := nome_da_saida(n))
    }


def letras_em_uso(grafo: Mapping[str, Any]) -> set[str]:
    nomes = set(saidas(grafo))
    for no in formulas(grafo).values():
        nomes |= set(leitura(no).formula.letras)
    return nomes


def fios_de_valor(grafo: Mapping[str, Any]) -> list[dict[str, str]]:
    return [f for f in grafo["fios"] if f.get("para") != FIM]


def fontes_do_comparar(grafo: Mapping[str, Any], id_: str) -> list[str]:
    return [f["de"] for f in grafo["fios"] if f["para"] == id_]


def em_ordem(grafo: Mapping[str, Any]) -> list[No]:
    """Os blocos na ordem em que a conta anda; num laço, na ordem do desenho."""
    por_id = {str(n["id"]): n for n in grafo["nos"] if n.get("tipo") in blocos.TIPOS}
    esperam = {
        i: {f["de"] for f in fios_de_valor(grafo) if f["para"] == i and f["de"] in por_id}
        for i in por_id
    }
    feitos: dict[str, None] = {}
    while len(feitos) < len(por_id):
        faltam = [i for i in por_id if i not in feitos]
        for i in [i for i in faltam if esperam[i] <= feitos.keys()] or faltam[:1]:
            feitos[i] = None
    return [por_id[i] for i in feitos]


def _alcanca(grafo: Mapping[str, Any], de: str, ate: str) -> bool:
    vistos: set[str] = set()
    pilha = [de]
    while pilha:
        atual = pilha.pop()
        if atual == ate:
            return True
        if atual not in vistos:
            vistos.add(atual)
            pilha += [f["para"] for f in fios_de_valor(grafo) if f["de"] == atual]
    return False


def _por_id(grafo: Mapping[str, Any], id_: object) -> No:
    no = next((n for n in grafo["nos"] if n.get("id") == id_), None)
    if no is None:
        raise ErroDaFolha("Esse bloco não existe mais na folha.")
    return dict(no) if not isinstance(no, dict) else no


def _formula(grafo: Mapping[str, Any], id_: object) -> No:
    no = _por_id(grafo, id_)
    if no.get("tipo") != FORMULA_DE_ARTIGO:
        raise ErroDaFolha("Escolha uma fórmula da folha.")
    return no


# ---------------------------------------------------------------------------
# Arrumar
# ---------------------------------------------------------------------------


def arrumar(
    estado: dict[str, Any], sistema: str, *, trocas: Mapping[str, str] | None = None,
    antes: Mapping[str, Any] | None = None,
) -> list[str]:
    """Deixa o desenho dentro das regras da folha, e leva cada número junto da letra dele.

    ``trocas`` são as letras que mudaram de nome nesta ação; ``antes`` é o desenho de antes dela.
    """
    grafo: Grafo = estado["grafo"]
    chaves_de_antes = chaves(antes or grafo)
    valores = estado.setdefault("valores", {})
    # Letra com número digitado não muda de grandeza sozinha: o número perderia o sentido.
    congeladas = {
        (trocas or {}).get(n, n) for n, chave in chaves_de_antes.items()
        if valores.get(chave) is not None
    }
    grafo["nos"] = [n for n in grafo["nos"] if n.get("tipo") in blocos.TIPOS]
    ids = {str(n["id"]) for n in grafo["nos"]}
    chegaram = [f for f in fios_de_valor(grafo) if f["de"] in ids and f["para"] in ids]
    grafo["fios"] = []
    for fio in chegaram:  # um fio que fecharia um laço não entra
        if not _alcanca(grafo, fio["para"], fio["de"]):
            grafo["fios"].append(fio)
    _sem_repetir_resultados(grafo)
    recados = _ligar_letras_iguais(grafo)
    _decidir_grandezas(grafo, sistema, congeladas)
    _tirar_fios_sem_porta(grafo)
    _levar_valores(estado, chaves_de_antes, chaves(grafo), trocas or {})
    mirar(estado)
    return recados


def _sem_repetir_resultados(grafo: Grafo) -> None:
    """A cópia de uma fórmula calcula outra coisa: o resultado dela ganha nome próprio, e quem veio
    copiado junto passa a usar esse nome."""
    vistos: set[str] = set()
    for no in [n for n in grafo["nos"] if n["tipo"] in blocos.TIPOS]:
        nome = nome_da_saida(no)
        if nome and nome in vistos:
            novo = nome_livre(nome, letras_em_uso(grafo))
            if no["tipo"] == COMPARAR:
                no["opcoes"]["nome"] = novo
            else:
                trocar_letra(grafo, nome, novo, so=str(no["id"]))
            for fio in fios_de_valor(grafo):
                if fio["de"] == no["id"] and fio["entrada"] == nome:
                    trocar_letra(grafo, nome, novo, so=fio["para"])
            nome = novo
        vistos.add(nome)


def _ligar_letras_iguais(grafo: Grafo) -> list[str]:
    donos = saidas(grafo)
    recados = []
    for id_, no in formulas(grafo).items():
        letras = leitura(no).formula.letras
        grafo["fios"] = [f for f in grafo["fios"] if f["para"] != id_ or f["entrada"] in letras]
        ligadas = {f["entrada"] for f in grafo["fios"] if f["para"] == id_}
        for nome in letras:
            dono = donos.get(nome)
            if dono is None or dono == id_ or nome in ligadas:
                continue
            if _alcanca(grafo, id_, dono):
                novo = separar(grafo, id_, nome)
                recados.append(
                    f"As fórmulas de {nome} e de {nome_da_saida(no)} dependem uma da outra. Para a "
                    f"conta andar, {nome} passou a se chamar {novo} na segunda."
                )
            else:
                grafo["fios"].append({"de": dono, "saida": "saida", "para": id_, "entrada": nome})
    return recados


def _decidir_grandezas(grafo: Grafo, sistema: str, congeladas: set[str]) -> None:
    """Uma grandeza por letra na folha inteira: a escolhida, a que o fio traz, ou a proposta."""
    ditas: dict[str, str] = {}
    descricoes: dict[str, Atributos] = {}
    for no in formulas(grafo).values():
        for nome, a in ler_atributos(no["opcoes"].get("letras")).items():
            descricoes.setdefault(nome, a)
            if a.dimensao and (not a.proposta or nome in congeladas):
                ditas.setdefault(nome, a.dimensao)
    escolhidas = {
        nome for no in formulas(grafo).values()
        for nome, a in ler_atributos(no["opcoes"].get("letras")).items()
        if a.dimensao and not a.proposta
    }
    ordem = em_ordem(grafo)
    for _ in range(2):  # a segunda volta leva às de trás o que o Comparar pediu
        das_saidas: dict[str, str] = {}
        for no in ordem:
            id_ = str(no["id"])
            if no["tipo"] == COMPARAR:
                das_saidas[id_] = _grandeza_do_comparar(grafo, no, sistema, das_saidas, ditas)
                continue
            chegam = {
                f["entrada"]: das_saidas[f["de"]]
                for f in grafo["fios"] if f["para"] == id_ and f["de"] in das_saidas
            }
            das_saidas[id_] = _gravar_letras(no, sistema, ditas, escolhidas, chegam, descricoes)
    for no in grafo["nos"]:
        no["portas"] = mb.portas_para_a_tela(no["tipo"], no["opcoes"])


def _grandeza_do_comparar(
    grafo: Grafo, no: No, sistema: str, das_saidas: Mapping[str, str], ditas: dict[str, str]
) -> str:
    """A da primeira fórmula ligada. Tensão e pressão têm a mesma unidade: as outras se ajustam."""
    fontes = [f for f in fontes_do_comparar(grafo, str(no["id"])) if f in das_saidas]
    dimensao = das_saidas[fontes[0]] if fontes else g.PURO
    no["opcoes"].update(sistema=sistema, dimensao=dimensao)
    for fonte in fontes[1:]:
        if unidades.expoentes_da(das_saidas[fonte]) == unidades.expoentes_da(dimensao):
            ditas[nome_da_saida(_por_id(grafo, fonte))] = dimensao
    return dimensao


def _gravar_letras(
    no: No, sistema: str, ditas: dict[str, str], escolhidas: set[str],
    chegam: Mapping[str, str], descricoes: Mapping[str, Atributos],
) -> str:
    """Escreve no bloco o que ficou decidido das letras dele, e devolve a grandeza do resultado."""
    opcoes = no["opcoes"]
    opcoes["sistema"] = sistema
    proprias = ler_atributos(opcoes.get("letras"))
    formula, _ = ler_com_duvidas(str(opcoes["texto"]))
    nomes = (*formula.letras, *([formula.nome] if formula.nome else []))

    def gravar(dimensoes: Mapping[str, str]) -> None:
        novas = {}
        for nome in nomes:
            d = dimensoes.get(nome)
            novas[nome] = replace(
                descricoes.get(nome, Atributos()),
                dimensao=d,
                unidade=_unidade_que_serve(proprias.get(nome, Atributos()).unidade, d, sistema),
                proposta=d is not None and nome not in escolhidas,
            )
        opcoes["letras"] = gravar_atributos(novas)

    gravar({**{n: d for n, d in ditas.items() if n in nomes}, **chegam})
    lida = leitura(no)
    for nome in formula.letras:
        # A empírica que não conhece a letra deixa a decisão para outra fórmula que a use.
        sem_opiniao = lida.fixa and lida.dimensoes[nome] == g.PURO
        if nome not in chegam and not sem_opiniao:
            ditas.setdefault(nome, lida.dimensoes[nome])
    gravar(lida.dimensoes)
    return lida.dimensoes.get(formula.nome, g.PURO)


def _unidade_que_serve(unidade: str | None, dimensao: str | None, sistema: str) -> str | None:
    """A unidade do artigo cai quando a letra passa a medir outra coisa."""
    if unidade is None or dimensao is None:
        return unidade
    try:
        unidades.conversao(unidade, dimensao, sistema)
    except ErroDeLeitura:
        return None
    return unidade


def _tirar_fios_sem_porta(grafo: Grafo) -> None:
    portas = {str(n["id"]): n["portas"] for n in grafo["nos"]}
    grafo["fios"] = [
        f for f in grafo["fios"]
        if any(p["chave"] == f["saida"] for p in portas[f["de"]]["saidas"])
        and any(p["chave"] == f["entrada"] for p in portas[f["para"]]["entradas"])
    ]


# ---------------------------------------------------------------------------
# As letras no motor
# ---------------------------------------------------------------------------


def chaves(grafo: Mapping[str, Any]) -> dict[str, str]:
    """Letra → chave dela no motor. A do resultado é a de quem o calcula."""
    de_entrada: dict[str, str] = {}
    de_saida: dict[str, str] = {}
    for no in grafo.get("nos") or ():
        if no.get("tipo") == COMPARAR:
            opcoes = no["opcoes"]
            nome = nome_da_saida(no)
            de_saida[nome] = blocos.grandeza(
                nome, dimensao_da_saida(no), str(opcoes.get("sistema") or "solidos"),
                Atributos(), resultado=True,
            ).chave
        elif no.get("tipo") == FORMULA_DE_ARTIGO:
            lida = leitura(no)
            for nome in lida.formula.letras:
                de_entrada.setdefault(nome, lida.grandeza(nome).chave)
            if lida.resultado:
                de_saida[lida.resultado] = lida.grandeza(lida.resultado).chave
    return {**de_entrada, **de_saida}


def campos(estado: Mapping[str, Any]) -> dict[str, str]:
    """Chave → grandeza de todas as letras, também das fórmulas que não respondem pela procurada."""
    grafo = estado["grafo"]
    dimensoes = dimensoes_das_letras(grafo)
    return {chave: dimensoes[nome] for nome, chave in chaves(grafo).items()}


def _preencher(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> None:
    """O número de uma letra, na unidade em que a pessoa escreveu (``3 cm``, ``30 ksi``)."""
    nome = str(acao.get("letra") or "")
    chave = chaves(estado["grafo"]).get(nome)
    if chave is None:
        raise ErroDaFolha(f"A letra {nome} não está mais na folha.")
    if chave == estado.get("alvo"):
        raise ErroDaFolha(f"{nome} é o que a folha procura. Para digitar um valor, procure outra.")
    valor = acao.get("valor")
    if valor is None:
        estado["valores"].pop(chave, None)
        estado["origens"].pop(chave, None)
        mirar(estado)
        return
    fator, deslocamento = unidades.conversao(
        str(acao.get("unidade") or ""), campos(estado)[chave], sistema
    )
    na_base = float(valor) * fator + deslocamento
    if na_base < 0 and g.simbolo_de(chave).is_positive:
        # No motor o sinal é da chave: a letra passa a aceitar número negativo.
        aplicar(estado, sistema, {"operacao": "letra", "letra": nome, "sinal": True})
        chave = chaves(estado["grafo"])[nome]
    estado["valores"][chave] = na_base
    estado["origens"][chave] = DIGITADO
    mirar(estado)


def _levar_valores(
    estado: dict[str, Any], antes: Mapping[str, str], depois: Mapping[str, str],
    trocas: Mapping[str, str],
) -> None:
    valores, origens = estado["valores"], estado.setdefault("origens", {})
    alvo = estado.get("alvo")
    novos, novas_origens, novo_alvo = {}, {}, None
    for nome, velha in antes.items():
        nova = depois.get(trocas.get(nome, nome))
        if nova is None:
            continue
        if velha in valores:
            novos[nova] = valores[velha]
        if velha in origens:
            novas_origens[nova] = origens[velha]
        if velha == alvo:
            novo_alvo = nova
    estado["valores"], estado["origens"], estado["alvo"] = novos, novas_origens, novo_alvo
    # Cada número já foi para a letra dele: o motor não precisa tentar de novo.
    estado["letras_por_no"] = None


def resultado_final(grafo: Mapping[str, Any]) -> str | None:
    """O último resultado que nenhuma conta usa: é o que a folha procura."""
    por_id = {str(n["id"]): n for n in grafo["nos"]}
    usados = {f["de"] for f in fios_de_valor(grafo) if nome_da_saida(por_id[f["para"]])}
    # Na verificação σ ≤ σ_adm, quem interessa é o primeiro lado.
    usados |= {
        f["de"] for f in fios_de_valor(grafo)
        if f["de"] not in usados and not nome_da_saida(por_id[f["para"]])
        and f["entrada"] != leitura(por_id[f["para"]]).formula.letras[0]
    }
    finais = [
        n for n in em_ordem(grafo)
        if nome_da_saida(n) and n["id"] not in usados
        # O Comparar com uma fórmula só ainda não compara nada.
        and (n["tipo"] != COMPARAR or len(fontes_do_comparar(grafo, str(n["id"]))) > 1)
    ]
    if not finais:  # tudo termina em verificação, e nenhuma começa por um resultado
        finais = [n for n in em_ordem(grafo) if nome_da_saida(n) and n["tipo"] != COMPARAR]
    return nome_da_saida(finais[-1]) if finais else None


def mirar(estado: dict[str, Any]) -> None:
    """Decide o que se procura e quais fórmulas respondem por isso.

    Só elas ficam ligadas no Em função de: letra vazia numa fórmula que não tem a ver com a procurada
    não segura a resposta. Sem escolha, procura o último resultado.
    """
    grafo = estado["grafo"]
    por_nome = chaves(grafo)
    final = resultado_final(grafo)
    de_saida = {por_nome[nome] for nome in saidas(grafo)}
    if estado.get("alvo") not in por_nome.values():
        estado["alvo"] = por_nome[final] if final else None
        estado["adotado"] = None
    if estado["alvo"] in de_saida or estado["alvo"] is None:
        # Procurando um resultado, os outros são conta: um número ali contradiria a fórmula.
        for chave in de_saida:
            estado["valores"].pop(chave, None)
            estado["origens"].pop(chave, None)
    grafo["nos"] = [n for n in grafo["nos"] if n["id"] != FIM]
    grafo["fios"] = fios_de_valor(grafo)
    procurada = next((n for n, chave in por_nome.items() if chave == estado["alvo"]), None)
    if procurada is None:
        return
    quem_responde = _quem_responde(estado, por_nome, procurada)
    grafo["nos"].append({"id": FIM, "tipo": mb.RESULTADO, "opcoes": {}, "x": 0, "y": 0})
    grafo["fios"] += [
        {"de": id_, "saida": "condicao", "para": FIM, "entrada": "condicoes"}
        for id_ in quem_responde
    ]


def _quem_responde(
    estado: Mapping[str, Any], por_nome: Mapping[str, str], procurada: str
) -> list[str]:
    grafo, valores = estado["grafo"], estado["valores"]
    dona = saidas(grafo).get(procurada)
    if dona is not None:
        return [dona]
    # Procura-se uma entrada: quem a acha é um resultado com número, ou uma verificação a ≤ b.
    usam = [id_ for id_, no in formulas(grafo).items() if procurada in leitura(no).formula.letras]
    depois = [n for n in em_ordem(grafo) if any(_alcanca(grafo, u, str(n["id"])) for u in usam)]

    def tem_numero(nome: str) -> bool:
        return valores.get(por_nome.get(nome, "")) is not None

    prontos = []
    for no in depois:
        nome = nome_da_saida(no)
        if nome and tem_numero(nome):
            prontos.append(str(no["id"]))
        elif not nome and all(
            x == procurada or tem_numero(x) for x in _entradas_ate(grafo, str(no["id"]))
        ):
            prontos.append(str(no["id"]))
    # Sem nenhum, o último resultado: é o número que falta dar.
    return prontos or [str(no["id"]) for no in depois[-1:]]


def _entradas_ate(grafo: Mapping[str, Any], id_: str) -> set[str]:
    """As letras que se preenchem, desta fórmula para trás."""
    por_id = {str(n["id"]): n for n in grafo["nos"]}
    achadas: set[str] = set()
    vistos: set[str] = set()
    pilha = [id_]
    while pilha:
        atual = pilha.pop()
        if atual in vistos:
            continue
        vistos.add(atual)
        chegam = {f["entrada"]: f["de"] for f in fios_de_valor(grafo) if f["para"] == atual}
        if por_id[atual]["tipo"] == COMPARAR:
            pilha += fontes_do_comparar(grafo, atual)
            continue
        achadas |= {x for x in leitura(por_id[atual]).formula.letras if x not in chegam}
        pilha += chegam.values()
    return achadas


def _olhar_para_o_fim(estado: dict[str, Any]) -> None:
    """Fórmula nova costuma continuar a conta: quem procurava um resultado procura o novo."""
    por_nome = chaves(estado["grafo"])
    if estado.get("alvo") in {por_nome.get(n) for n in saidas(estado["grafo"])}:
        estado["alvo"] = None


# ---------------------------------------------------------------------------
# O que se faz na folha
# ---------------------------------------------------------------------------


def novo_id(grafo: Mapping[str, Any]) -> str:
    numeros = [int(str(n["id"])[1:]) for n in grafo["nos"] if str(n["id"])[1:].isdigit()]
    return f"n{max(numeros, default=0) + 1}"


def _com_nome(formula: Formula, ocupados: set[str]) -> Formula:
    """Todo valor sai com uma letra: só ``q*L^2/8`` vira ``Y = q*L^2/8``."""
    if formula.sinal:
        return formula
    nome = _SEM_NOME if _SEM_NOME not in ocupados else nome_livre(_SEM_NOME, ocupados)
    return montar(Letra(nome), "=", formula.direita)


def _lugar(grafo: Mapping[str, Any]) -> tuple[int, int]:
    """À direita do que já existe, sem cobrir nada."""
    visiveis = [n for n in grafo["nos"] if n["tipo"] in blocos.TIPOS]
    if not visiveis:
        return 60, 60
    return (
        max(int(n.get("x") or 0) for n in visiveis) + 340,
        min(int(n.get("y") or 0) for n in visiveis),
    )


def _incluir(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> list[str]:
    itens = acao.get("formulas") or []
    if not itens:
        raise ErroDaFolha("Digite ou cole uma fórmula.")
    grafo = estado["grafo"]
    if len(formulas(grafo)) + len(itens) > MAXIMO_DE_FORMULAS:
        raise ErroDaFolha(f"Cabem até {MAXIMO_DE_FORMULAS} fórmulas numa folha.")
    recados: list[str] = []
    x, y = acao.get("x"), acao.get("y")
    if x is None or y is None:
        x, y = _lugar(grafo)
    for i, item in enumerate(itens):
        formula, _ = ler_com_duvidas(str(item["texto"]))
        ocupados = letras_em_uso(grafo) | set(formula.letras)
        formula = _com_nome(formula, ocupados)
        if formula.nome in saidas(grafo):
            novo = nome_livre(formula.nome, ocupados)
            recados.append(
                f"{formula.nome} já sai de outra fórmula, e esta ficou com {novo}. Se as duas "
                "calculam a mesma coisa, ligue as duas no Comparar."
            )
            formula = renomear(formula, formula.nome, novo)
        grafo["nos"].append({
            "id": novo_id(grafo), "tipo": FORMULA_DE_ARTIGO,
            "x": round(float(x)) + 340 * (i % 3), "y": round(float(y)) + 190 * (i // 3),
            "opcoes": {
                "texto": texto_da_formula(formula), "sistema": sistema,
                "titulo": str(item.get("titulo") or "").strip()[:120],
                "fixa": "1" if item.get("fixa") else "",
            },
        })
    _olhar_para_o_fim(estado)
    return recados


def _juntar(estado: dict[str, Any], acao: Mapping[str, Any]) -> list[str]:
    """Põe nesta folha as fórmulas de uma salva. Letra igual é a mesma, se medir a mesma coisa."""
    grafo = estado["grafo"]
    chegam = copy.deepcopy(dict(acao.get("grafo") or {}))
    chegam["nos"] = [n for n in chegam.get("nos") or () if n.get("tipo") in blocos.TIPOS]
    chegam["fios"] = fios_de_valor({"fios": chegam.get("fios") or ()})
    if not chegam["nos"]:
        raise ErroDaFolha("Essa fórmula salva está vazia.")
    if len(formulas(grafo)) + len(formulas(chegam)) > MAXIMO_DE_FORMULAS:
        raise ErroDaFolha(f"Cabem até {MAXIMO_DE_FORMULAS} fórmulas numa folha.")
    daqui, de_la = dimensoes_das_letras(grafo), dimensoes_das_letras(chegam)
    recados = []
    for nome, dimensao in de_la.items():
        if nome in daqui and unidades.expoentes_da(daqui[nome]) != unidades.expoentes_da(dimensao):
            novo = nome_livre(nome, letras_em_uso(grafo) | letras_em_uso(chegam))
            trocar_letra(chegam, nome, novo)
            recados.append(f"{nome} já mede outra coisa nesta folha. Na fórmula que entrou, é {novo}.")
    x, y = _lugar(grafo)
    esquerda = min(int(n.get("x") or 0) for n in chegam["nos"])
    topo = min(int(n.get("y") or 0) for n in chegam["nos"])
    ids: dict[str, str] = {}
    for no in chegam["nos"]:
        ids[str(no["id"])] = novo = novo_id(grafo)
        no["id"] = novo
        no.update(x=int(no.get("x") or 0) - esquerda + x, y=int(no.get("y") or 0) - topo + y)
        grafo["nos"].append(no)
    grafo["fios"] += [
        {**f, "de": ids[f["de"]], "para": ids[f["para"]]} for f in chegam["fios"]
        if f["de"] in ids and f["para"] in ids
    ]
    _olhar_para_o_fim(estado)
    return recados


def dimensoes_das_letras(grafo: Mapping[str, Any]) -> dict[str, str]:
    dimensoes: dict[str, str] = {}
    for no in formulas(grafo).values():
        for nome, dimensao in leitura(no).dimensoes.items():
            dimensoes.setdefault(nome, dimensao)
    for no in comparacoes(grafo).values():
        dimensoes[nome_da_saida(no)] = dimensao_da_saida(no)
    return dimensoes


def _editar(estado: dict[str, Any], acao: Mapping[str, Any]) -> dict[str, str]:
    grafo = estado["grafo"]
    no = _formula(grafo, acao.get("no"))
    trocas: dict[str, str] = {}
    if acao.get("texto") is not None:
        antigo = nome_da_saida(no)
        formula, _ = ler_com_duvidas(str(acao["texto"]))
        outros = {n for n, dono in saidas(grafo).items() if dono != no["id"]}
        formula = _com_nome(formula, letras_em_uso(grafo) | set(formula.letras))
        if formula.nome in outros:
            raise ErroDaFolha(
                f"{formula.nome} já sai de outra fórmula. Use outro nome para este resultado."
            )
        if antigo and formula.nome and antigo != formula.nome:
            trocas[antigo] = formula.nome
            trocar_letra(grafo, antigo, formula.nome, menos=str(no["id"]))
        no["opcoes"]["texto"] = texto_da_formula(formula)
    if acao.get("titulo") is not None:
        no["opcoes"]["titulo"] = str(acao["titulo"]).strip()[:120]
    if acao.get("fixa") is not None:
        no["opcoes"]["fixa"] = "1" if acao["fixa"] else ""
    return trocas


def _mudar_letra(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> None:
    """Descrição, grandeza ou sinal de uma letra na folha; com ``no``, a unidade dela no artigo."""
    nome = str(acao.get("letra") or "")
    so_neste = acao.get("no")
    donos = [
        n for n in formulas(estado["grafo"]).values()
        if nome in leitura(n).dimensoes and (not so_neste or n["id"] == so_neste)
    ]
    if not donos:
        raise ErroDaFolha(f"A letra {nome} não está mais na folha.")
    dimensao, unidade = acao.get("dimensao"), acao.get("unidade")
    if unidade is not None and not so_neste:
        # A unidade escrita à mão, para a letra que mede o que o Montador não tem.
        dimensao, unidade = unidades.dimensao_da_unidade(str(unidade), sistema, dimensao), None
    if dimensao is not None and unidades.dimensao_lida(dimensao, sistema) is None:
        raise ErroDaFolha("Essa grandeza não existe nesta parte do programa.")
    for no in donos:
        atributos = ler_atributos(no["opcoes"].get("letras"))
        a = atributos.get(nome, Atributos())
        if dimensao is not None:
            a = replace(a, dimensao=dimensao, proposta=False)
        if acao.get("descricao") is not None:
            a = replace(a, nome=str(acao["descricao"]).strip()[:120])
        if acao.get("sinal") is not None:
            a = replace(a, sinal=bool(acao["sinal"]))
        if unidade is not None:
            unidades.conversao(str(unidade), leitura(no).dimensoes[nome], sistema)
            a = replace(a, unidade=unidades.ler_unidade(str(unidade)).texto)
        atributos[nome] = a
        no["opcoes"]["letras"] = gravar_atributos(atributos)


def trocar_letra(grafo: Grafo, de: str, para: str, *, so: str = "", menos: str = "") -> None:
    """A letra com outro nome, numa fórmula (``so``) ou na folha inteira."""
    for id_, no in formulas(grafo).items():
        if (so and id_ != so) or id_ == menos:
            continue
        lida = leitura(no)
        if de not in lida.dimensoes:
            continue
        if para in lida.dimensoes:
            raise ErroDaFolha(f"{para} já é outra letra em {texto_da_formula(lida.formula)}.")
        no["opcoes"]["texto"] = texto_da_formula(renomear(lida.formula, de, para))
        atributos = ler_atributos(no["opcoes"].get("letras"))
        if de in atributos:
            # O nome novo não muda o que a letra mede: F que vira P continua força.
            atributos[para] = replace(atributos.pop(de), proposta=False)
            no["opcoes"]["letras"] = gravar_atributos(atributos)
        for fio in grafo["fios"]:
            if fio["para"] == id_ and fio["entrada"] == de:
                fio["entrada"] = para
    if not so:
        for no in comparacoes(grafo).values():
            if nome_da_saida(no) == de:
                no["opcoes"]["nome"] = para


def _renomear(estado: dict[str, Any], acao: Mapping[str, Any]) -> dict[str, str]:
    grafo = estado["grafo"]
    de = str(acao.get("letra") or "")
    formula, _ = ler_com_duvidas(str(acao.get("para") or ""))
    if formula.sinal or not isinstance(formula.direita, Letra):
        raise ErroDaFolha("O nome precisa ser uma letra só, com índice se quiser: M, σ_b, d_1.")
    para = nome_da_letra(formula.direita.nome)
    em_uso = letras_em_uso(grafo)
    if de not in em_uso:
        raise ErroDaFolha(f"A letra {de} não está mais na folha.")
    if para == de:
        return {}
    if para in em_uso:
        raise ErroDaFolha(f"{para} já existe na folha. Para juntar as duas, ligue uma na outra.")
    trocar_letra(grafo, de, para)
    return {de: para}


def separar(grafo: Grafo, id_: str, nome: str) -> str:
    """Nesta fórmula a letra é outra coisa: ganha um nome só dela."""
    no = _formula(grafo, id_)
    if nome not in leitura(no).formula.letras:
        raise ErroDaFolha(f"A letra {nome} não entra nesta fórmula.")
    novo = nome_livre(nome, letras_em_uso(grafo))
    grafo["fios"] = [f for f in grafo["fios"] if not (f["para"] == id_ and f["entrada"] == nome)]
    trocar_letra(grafo, nome, novo, so=id_)
    return novo


def _mesma_unidade(a: str, da: str, b: str, db: str) -> None:
    if unidades.expoentes_da(da) != unidades.expoentes_da(db):
        ra, rb = (g.ROTULOS_DAS_DIMENSOES.get(d, d).lower() for d in (da, db))
        raise ErroDaFolha(f"{a} é {ra}, e {b} é {rb}: não medem a mesma coisa.")


def _ligar(estado: dict[str, Any], acao: Mapping[str, Any]) -> None:
    grafo = estado["grafo"]
    origem, destino = _por_id(grafo, acao.get("de")), _por_id(grafo, acao.get("para"))
    nome = nome_da_saida(origem)
    if origem["id"] == destino["id"]:
        raise ErroDaFolha("Uma fórmula não liga nela mesma.")
    if not nome:
        raise ErroDaFolha("Essa fórmula é uma verificação: ela não passa valor adiante.")
    if _alcanca(grafo, destino["id"], origem["id"]):
        raise ErroDaFolha("Essa ligação fecharia um laço: a fórmula dependeria dela mesma.")
    if destino["tipo"] == COMPARAR:
        _ligar_no_comparar(estado, origem, destino)
        return
    letra = str(acao.get("letra") or "")
    lida = leitura(destino)
    if letra not in lida.formula.letras:
        raise ErroDaFolha("Escolha a letra que recebe esse resultado.")
    dimensao = dimensao_da_saida(origem)
    dita = ler_atributos(destino["opcoes"].get("letras")).get(letra, Atributos())
    if dita.dimensao and not dita.proposta:
        _mesma_unidade(nome, dimensao, letra, dita.dimensao)
    # Na folha a letra é uma só: todas as fórmulas que a usam passam a receber o resultado.
    for id_, no in formulas(grafo).items():
        if letra not in leitura(no).formula.letras or _alcanca(grafo, id_, origem["id"]):
            continue
        grafo["fios"] = [
            f for f in grafo["fios"] if not (f["para"] == id_ and f["entrada"] == letra)
        ]
        grafo["fios"].append(
            {"de": origem["id"], "saida": "saida", "para": id_, "entrada": letra}
        )


def _ligar_no_comparar(estado: dict[str, Any], origem: No, destino: No) -> None:
    grafo = estado["grafo"]
    fontes = fontes_do_comparar(grafo, destino["id"])
    if origem["id"] in fontes:
        return
    if fontes:
        primeira = _por_id(grafo, fontes[0])
        _mesma_unidade(
            nome_da_saida(origem), dimensao_da_saida(origem),
            nome_da_saida(primeira), dimensao_da_saida(primeira),
        )
    grafo["fios"].append(
        {"de": origem["id"], "saida": "saida", "para": destino["id"], "entrada": "valores"}
    )
    _olhar_para_o_fim(estado)


def _comparar(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> dict[str, str]:
    """Cria o Comparar das fórmulas em ``ids``, ou muda o que já existe em ``no``."""
    grafo = estado["grafo"]
    if not acao.get("no"):
        _novo_comparar(estado, sistema, acao)
        return {}
    no = _por_id(grafo, acao["no"])
    if no["tipo"] != COMPARAR:
        raise ErroDaFolha("Escolha um bloco Comparar.")
    if acao.get("criterio") is not None:
        if acao["criterio"] not in blocos.MODOS:
            raise ErroDaFolha("Escolha menor, maior, média ou um deles.")
        no["opcoes"]["modo"] = acao["criterio"]
    if acao.get("de") is not None:
        fontes = fontes_do_comparar(grafo, no["id"])
        if acao["de"] not in fontes:
            raise ErroDaFolha("Essa fórmula não está ligada neste Comparar.")
        no["opcoes"].update(modo=blocos.ESCOLHIDO, indice=str(fontes.index(acao["de"])))
    return {}


def _novo_comparar(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> None:
    grafo = estado["grafo"]
    fontes = list(dict.fromkeys(str(i) for i in acao.get("ids") or ()))
    nos = [_por_id(grafo, i) for i in fontes]
    nomes = [nome_da_saida(n) for n in nos]
    if not all(nomes):
        raise ErroDaFolha("Só dá para comparar fórmulas que calculam um valor.")
    for nome, no in zip(nomes[1:], nos[1:], strict=True):
        _mesma_unidade(nome, dimensao_da_saida(no), nomes[0], dimensao_da_saida(nos[0]))
    em_uso = letras_em_uso(grafo)
    base = f"{nomes[0].split('_')[0]}_ad" if nomes else blocos.NOME_DO_COMPARAR
    x, y = _lugar(grafo)
    id_ = novo_id(grafo)
    grafo["nos"].append({
        "id": id_, "tipo": COMPARAR,
        "x": x if acao.get("x") is None else round(float(acao["x"])),
        "y": y if acao.get("y") is None else round(float(acao["y"])),
        "opcoes": {
            "modo": blocos.MENOR, "sistema": sistema,
            "nome": base if base not in em_uso else nome_livre(base, em_uso),
        },
    })
    # Quem usava um dos resultados comparados passa a usar o que o Comparar escolher.
    for fio in grafo["fios"]:
        if fio["de"] in fontes and fio["para"] not in (*fontes, FIM):
            if _por_id(grafo, fio["para"])["tipo"] == FORMULA_DE_ARTIGO:
                fio["de"] = id_
    grafo["fios"] += [
        {"de": i, "saida": "saida", "para": id_, "entrada": "valores"} for i in fontes
    ]
    _olhar_para_o_fim(estado)


def _trocar_desenho(estado: dict[str, Any], novo: Mapping[str, Any]) -> list[str]:
    """O desenho que veio da tela, com o que apagar um fio quer dizer na folha."""
    antes: Grafo = estado["grafo"]
    grafo: Grafo = copy.deepcopy(dict(novo))
    recados = []
    ids = {n["id"] for n in grafo["nos"]}
    donos = saidas(antes)
    ficaram = fios_de_valor(grafo)
    ocupadas = {(f["para"], f["entrada"]) for f in ficaram}
    for fio in fios_de_valor(antes):
        letra = fio["entrada"]
        if fio in ficaram or fio["de"] not in ids or fio["para"] not in ids:
            continue
        if letra == "valores" or (fio["para"], letra) in ocupadas:
            continue  # saiu do Comparar, ou só trocou de origem
        if donos.get(letra) == fio["de"]:
            nova = separar(grafo, fio["para"], letra)
            recados.append(
                f"{letra} não vem mais da outra fórmula. Nesta, ela passou a se chamar {nova}."
            )
        else:  # nomes diferentes: a letra deixa de receber o resultado na folha toda
            grafo["fios"] = [
                f for f in grafo["fios"] if not (f["de"] == fio["de"] and f["entrada"] == letra)
            ]
    _guardar_escolhido(antes, grafo)
    estado["grafo"] = grafo
    return recados


def _guardar_escolhido(antes: Mapping[str, Any], grafo: Grafo) -> None:
    """O escolhido do Comparar é uma fórmula, e não a posição dela na lista."""
    for id_, no in comparacoes(grafo).items():
        velhas, novas = fontes_do_comparar(antes, id_), fontes_do_comparar(grafo, id_)
        if not velhas or no["opcoes"].get("modo") != blocos.ESCOLHIDO:
            continue
        escolhida = velhas[blocos.indice_do_escolhido(no["opcoes"], len(velhas))]
        if escolhida in novas:
            no["opcoes"]["indice"] = str(novas.index(escolhida))
        else:
            no["opcoes"].update(modo=blocos.MENOR, indice="0")


def aplicar(estado: dict[str, Any], sistema: str, acao: Mapping[str, Any]) -> None:
    """Uma ação da folha: muda o desenho e o arruma. ``grafo`` é o desenho que a tela mudou."""
    if not e_folha(estado):
        raise ErroDaFolha("Abra uma folha de fórmulas para fazer isso.")
    antes = copy.deepcopy(estado["grafo"])
    trocas: dict[str, str] = {}
    recados: list[str] = []
    try:
        match acao.get("operacao"):
            case "desenho":
                recados = _trocar_desenho(estado, acao["grafo"])
            case "incluir":
                recados = _incluir(estado, sistema, acao)
            case "juntar":
                recados = _juntar(estado, acao)
            case "editar":
                trocas = _editar(estado, acao)
            case "letra":
                _mudar_letra(estado, sistema, acao)
            case "preencher":
                _preencher(estado, sistema, acao)
                return
            case "renomear":
                trocas = _renomear(estado, acao)
            case "separar":
                nome = str(acao.get("letra") or "")
                nova = separar(estado["grafo"], str(acao.get("no") or ""), nome)
                recados = [f"Nesta fórmula, {nome} passou a se chamar {nova}."]
            case "ligar":
                _ligar(estado, acao)
            case "comparar":
                trocas = _comparar(estado, sistema, acao)
            case _:
                raise ErroDaFolha("Essa operação não existe na folha de fórmulas.")
        recados += arrumar(estado, sistema, trocas=trocas, antes=antes)
    except ErroDeLeitura as erro:
        raise ErroDaFolha(str(erro)) from erro
    estado["modelo_atual"] = None
    estado["recados"] = [*(estado.get("recados") or ()), *recados]


def letras_da_folha(grafo: Mapping[str, Any]) -> Iterable[str]:
    """Na ordem em que a conta usa: entradas e resultados de cada fórmula."""
    vistas: dict[str, None] = {}
    for no in em_ordem(grafo):
        if no["tipo"] == FORMULA_DE_ARTIGO:
            for nome in leitura(no).formula.letras:
                vistas.setdefault(nome)
        if nome_da_saida(no):
            vistas.setdefault(nome_da_saida(no))
    return vistas
