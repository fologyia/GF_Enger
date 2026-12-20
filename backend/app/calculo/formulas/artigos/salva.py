"""A fórmula salva: da folha para o bloco fechado que o Montador usa.

Por fora o bloco tem uma porta para cada letra que se preenche e o resultado. Por dentro são as mesmas
fórmulas ligadas. O que ela verifica fica nas opções do bloco, e vai junto para onde ele for.
"""

from __future__ import annotations

import copy
import unicodedata
from collections.abc import Iterable, Mapping
from typing import Any

from app.calculo import nucleo
from app.calculo.formulas.artigos import blocos, folha
from app.calculo.formulas.artigos.arvore import ErroDeLeitura, nome_livre
from app.calculo.formulas.artigos.escrita import latex_da_formula, texto_da_formula
from core import montador as mt
from core import montador_blocos as mb
from core import montador_conjuntos as mc

GRUPO = "Fórmulas de artigos"
#: O que identifica a fórmula, guardado nas opções do bloco.
IDENTIDADE = ("assunto", "subtitulo", "fonte", "limites")


def conferir(estado: Mapping[str, Any]) -> dict[str, Any]:
    """O desenho da folha que vai para a biblioteca, sem o que é só desta conta."""
    with nucleo.TRAVA:
        nucleo.preparar()
        if not folha.e_folha(estado):
            raise folha.ErroDaFolha("Só uma folha de fórmulas pode ir para a biblioteca.")
        grafo = copy.deepcopy(dict(estado.get("grafo") or {"nos": [], "fios": []}))
        grafo["nos"] = [n for n in grafo["nos"] if n.get("tipo") in blocos.TIPOS]
        grafo["fios"] = folha.fios_de_valor(grafo)
        if not folha.formulas(grafo):
            raise folha.ErroDaFolha("A folha ainda não tem fórmula para salvar.")
        try:
            fechar(grafo)  # o que não fecha em bloco não serve ao Montador
        except (ErroDeLeitura, mc.ErroDeConjunto, KeyError, TypeError) as erro:
            raise folha.ErroDaFolha(f"Esta folha não pode ser salva: {erro}") from erro
        return grafo


def _entradas(grafo: Mapping[str, Any]) -> dict[str, list[str]]:
    """Letra que se preenche → fórmulas que a usam, na ordem da conta."""
    ligadas = {(f["para"], f["entrada"]) for f in grafo["fios"]}
    usos: dict[str, list[str]] = {}
    for no in folha.em_ordem(grafo):
        if no["tipo"] == blocos.FORMULA_DE_ARTIGO:
            for nome in folha.leitura(no).formula.letras:
                if (no["id"], nome) not in ligadas:
                    usos.setdefault(nome, []).append(str(no["id"]))
    return usos


def _finais(grafo: Mapping[str, Any]) -> list[str]:
    usados = {f["de"] for f in grafo["fios"]}
    return [str(n["id"]) for n in folha.em_ordem(grafo) if n["id"] not in usados]


def fechar(desenho: Mapping[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """O desenho de dentro do bloco e as portas dele."""
    grafo = copy.deepcopy(dict(desenho))
    finais = _finais(grafo)
    portas_de_entrada: list[tuple[str, str]] = []
    for nome, usos in _entradas(grafo).items():
        if len(usos) == 1:
            portas_de_entrada.append((usos[0], nome))
            continue
        # Letra de várias fórmulas: uma porta só, senão ligar uma deixaria as outras para trás.
        dona = next(n for n in grafo["nos"] if n["id"] == usos[0])
        lida = folha.leitura(dona)
        id_ = folha.novo_id(grafo)
        grafo["nos"].append({
            "id": id_, "tipo": blocos.PASSAGEM, "x": int(dona.get("x") or 0) - 280,
            "y": int(dona.get("y") or 0) + 60 * len(portas_de_entrada),
            "opcoes": {
                "nome": nome, "dimensao": lida.dimensoes[nome], "sistema": lida.sistema,
                "letras": blocos.gravar_atributos(
                    {nome: lida.atributos.get(nome, blocos.Atributos())}
                ),
            },
        })
        grafo["fios"] += [
            {"de": id_, "saida": "saida", "para": uso, "entrada": nome} for uso in usos
        ]
        portas_de_entrada.append((id_, "valor"))
    return grafo, _portas(grafo, portas_de_entrada, finais)


def _portas(
    grafo: dict[str, Any], entradas: list[tuple[str, str]], finais: Iterable[str]
) -> dict[str, Any]:
    for no in grafo["nos"]:
        no["portas"] = mb.portas_para_a_tela(no["tipo"], no["opcoes"])
    por_id = {str(n["id"]): n for n in grafo["nos"]}

    def publica(chave: str, id_: str, porta: Mapping[str, Any]) -> dict[str, Any]:
        return {**porta, "chave": chave, "no": id_, "porta": porta["chave"]}

    saidas = [(i, p) for i in finais for p in por_id[i]["portas"]["saidas"]]
    return {
        "entradas": [
            publica(f"e{n}", i, next(p for p in por_id[i]["portas"]["entradas"] if p["chave"] == c))
            for n, (i, c) in enumerate(entradas, 1)
        ],
        "saidas": [publica(f"s{n}", i, p) for n, (i, p) in enumerate(saidas, 1)],
    }


def _letras(desenho: Mapping[str, Any]) -> list[dict[str, str]]:
    """As que aparecem na montagem: o que se preenche e o resultado."""
    chaves = folha.chaves(desenho)
    nomes = [*_entradas(desenho)]
    por_id = {str(n["id"]): n for n in desenho["nos"]}
    nomes += [n for i in _finais(desenho) if (n := folha.nome_da_saida(por_id[i]))]
    return [{"nome": n, "chave": chaves[n]} for n in dict.fromkeys(nomes)]


def formulas(desenho: Mapping[str, Any]) -> list[dict[str, str]]:
    with nucleo.TRAVA:
        nucleo.preparar()
        return [
            {"texto": texto_da_formula(f), "latex": latex_da_formula(f)}
            for no in folha.em_ordem(desenho) if no["tipo"] == blocos.FORMULA_DE_ARTIGO
            for f in [folha.leitura(no).formula]
        ]


def para_o_catalogo(ficha: Mapping[str, Any]) -> dict[str, Any]:
    """O bloco da biblioteca do Montador, no formato dos conjuntos."""
    with nucleo.TRAVA:
        nucleo.preparar()
        desenho = ficha["grafo"]
        grafo, portas = fechar(desenho)
        fonte = ficha["fonte"]
        identidade = {k: ficha[k] for k in IDENTIDADE}
        return {
            "chave": f"artigo:{ficha['id']}:{ficha['versao']}",
            "nome": ficha["subtitulo"],
            "versao": ficha["versao"],
            "grupo": GRUPO,
            "classe": "g-conjunto",
            "categoria": ficha["assunto"],
            "opcoes": [],
            "dica": " ".join(x for x in (
                f"{ficha['assunto']}: {ficha['subtitulo']}.",
                f"Fonte: {fonte}." if fonte else "Sem fonte.",
                f"Limites: {ficha['limites']}." if ficha["limites"] else "",
            ) if x),
            "formula": "; ".join(f["texto"] for f in formulas(desenho)),
            **portas,
            "conjunto": {
                "nome": f"{ficha['assunto']}: {ficha['subtitulo']}", "grafo": grafo, "portas": portas,
                "opcoes": {
                    **identidade, "artigo": ficha["id"], "versao_do_artigo": str(ficha["versao"]),
                },
            },
            "artigo": {**identidade, "letras": _letras(desenho)},
        }


# ---------------------------------------------------------------------------
# No Montador
# ---------------------------------------------------------------------------


def separar_letras(estado: dict[str, Any], no_id: str, letras: Iterable[str]) -> None:
    """``d`` desta fórmula não é o ``d`` da montagem: passa a se chamar ``d_2``, por dentro dela."""
    no = next((n for n in estado["grafo"]["nos"] if n.get("id") == no_id), None)
    if no is None or not (no.get("opcoes") or {}).get("artigo"):
        raise folha.ErroDaFolha("Escolha uma fórmula salva da montagem.")
    grafo = no["grafo"]
    ocupadas = set(_nomes_da_montagem(estado))
    for nome in letras:
        passagens = [
            n for n in grafo["nos"]
            if n["tipo"] == blocos.PASSAGEM and n["opcoes"].get("nome") == nome
        ]
        if nome not in folha.letras_em_uso(grafo):
            raise folha.ErroDaFolha(f"A letra {nome} não está nesta fórmula.")
        novo = nome_livre(nome, ocupadas | folha.letras_em_uso(grafo))
        ocupadas.add(novo)
        folha.trocar_letra(grafo, nome, novo)
        for passagem in passagens:
            opcoes = passagem["opcoes"]
            atributos = blocos.ler_atributos(opcoes.get("letras"))
            opcoes["nome"] = novo
            opcoes["letras"] = blocos.gravar_atributos(
                {novo: atributos.get(nome, blocos.Atributos())}
            )
        for porta in no["portas"]["entradas"]:
            if porta["porta"] == nome:
                porta["porta"] = novo
    entradas = [(p["no"], p["porta"]) for p in no["portas"]["entradas"]]
    novas = _portas(grafo, entradas, dict.fromkeys(p["no"] for p in no["portas"]["saidas"]))
    # As chaves públicas ficam: os fios de fora continuam nelas.
    for lado in ("entradas", "saidas"):
        velhas = {(p["no"], p["porta"]): p["chave"] for p in no["portas"][lado]}
        no["portas"][lado] = [
            {**p, "chave": velhas[p["no"], p["porta"]]} for p in novas[lado]
            if (p["no"], p["porta"]) in velhas
        ]
    estado["letras_por_no"] = None


def _nomes_da_montagem(estado: dict[str, Any]) -> Iterable[str]:
    for letra in mt.montar(mt.grafo_de_dados(estado["grafo"])).grandezas:
        yield str(letra.texto)
    for no in estado["grafo"]["nos"]:  # sem critério ainda, o motor não lista as letras delas
        if (no.get("opcoes") or {}).get("artigo"):
            yield from folha.letras_em_uso(no["grafo"])


def letras_repetidas(estado: Mapping[str, Any], no_id: str) -> list[str]:
    """As letras desta fórmula salva que o resto da montagem também usa: são a mesma coisa?"""
    grafo = estado["grafo"]
    no = next((n for n in grafo["nos"] if n.get("id") == no_id), None)
    if no is None or not (no.get("opcoes") or {}).get("artigo"):
        return []
    resto = mt.montar(mt.grafo_de_dados({
        **grafo,
        "nos": [n for n in grafo["nos"] if n is not no],
        "fios": [f for f in grafo["fios"] if no_id not in (f["de"], f["para"])],
    }))
    usadas = {str(letra.chave) for letra in resto.grandezas}
    for saidas in resto.saidas.values():
        for valor in saidas.values():
            usadas |= {s.name for s in getattr(valor, "free_symbols", ())}
    return [x["nome"] for x in _letras(no["grafo"]) if x["chave"] in usadas]


# ---------------------------------------------------------------------------
# Assunto
# ---------------------------------------------------------------------------


def assunto_igual(assunto: str) -> str:
    """``pino``, ``Pinos`` e ``Verifica pino`` são o mesmo assunto."""
    limpo = unicodedata.normalize("NFD", assunto.casefold())
    palavras = "".join(c for c in limpo if not unicodedata.combining(c)).split()
    while len(palavras) > 1 and palavras[0] in (
        "verifica", "verificar", "verificacao", "calculo", "calcula", "calcular", "de", "do", "da",
        "dos", "das", "o", "a", "os", "as",
    ):
        palavras.pop(0)
    return " ".join(p[:-1] if len(p) > 3 and p.endswith("s") else p for p in palavras)
