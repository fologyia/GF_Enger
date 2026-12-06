"""Operações do Montador e adaptação dos conjuntos à biblioteca do Studio."""

from collections.abc import Mapping
from typing import Any, cast

from core import montador_blocos as mb
from core import montador_conjuntos as mc
from core import montador_historico as mh
from core import montador_registro as rg
from core.montador import grafo_de_dados


def _obter(grafo: Mapping[str, Any], no_id: str) -> Mapping[str, Any]:
    no = rg.por_id(grafo.get("nos") or [], no_id)
    if no is None or no.get("tipo") != mc.CONJUNTO:
        raise mc.ErroDeConjunto("Esse conjunto não existe mais.")
    return cast(Mapping[str, Any], no)


def para_biblioteca(grafo: dict[str, Any], no_id: str, dominio: str) -> dict[str, Any]:
    try:
        no = _obter(mc.tirar_portas_mortas(grafo), no_id)
        nome = str(no.get("nome") or "").strip()
        if not nome or len(nome) > 200:
            raise mc.ErroDeConjunto("Dê um nome de até 200 caracteres ao conjunto.")
        blocos = grafo_de_dados(no["grafo"]).nos
        permitidos = {*mb.dominios_de(dominio), mb.COMUM}
        if not blocos or any(
            n.tipo == mb.RESULTADO or mb.POR_CHAVE[n.tipo].dominio not in permitidos for n in blocos
        ):
            raise mc.ErroDeConjunto("O conjunto precisa conter blocos desta parte do Montador.")
        return {"nome": nome, "grafo": no["grafo"], "portas": no["portas"]}
    except (AttributeError, KeyError, TypeError) as erro:
        raise mc.ErroDeConjunto("O desenho do conjunto é inválido.") from erro


def inspetores(grafo: Mapping[str, Any]) -> dict[str, Any]:
    resposta = {}
    for id_, no in mh.blocos(grafo).items():
        if no.get("tipo") == mc.CONJUNTO:
            entradas, saidas = mc.candidatas(no)
            resposta[id_] = {"entradas": entradas, "saidas": saidas}
    return resposta


def _remapear_letras(estado: dict[str, Any], caminho: str, troca: dict[str, str]) -> None:
    """Mantém o vínculo com as letras quando um bloco passa a ter outro caminho."""
    anteriores = estado.get("letras_por_no")
    if not anteriores:
        return
    prefixo = f"{caminho}/" if caminho else ""
    remapeadas = {}
    for id_, letras in anteriores.items():
        if id_.startswith(prefixo):
            local = id_[len(prefixo) :]
            antigo = next((k for k in troca if local == k or local.startswith(f"{k}/")), None)
            if antigo is not None:
                id_ = f"{prefixo}{troca[antigo]}{local[len(antigo) :]}"
        remapeadas[id_] = letras
    estado["letras_por_no"] = remapeadas


def limpar_portas(grafo: Mapping[str, Any]) -> dict[str, Any]:
    """Elimina portas públicas sem destino e ajusta sua grandeza após editar um bloco interno."""
    novo = mc.tirar_portas_mortas(grafo)

    def limpar(atual: dict[str, Any]) -> None:
        for no in atual["nos"]:
            if no.get("tipo") != mc.CONJUNTO:
                continue
            interno = no["grafo"]
            limpar(interno)
            blocos = {n["id"]: mc.portas_do_no(n) for n in interno["nos"]}
            for i, lado in enumerate(("entradas", "saidas")):
                portas = []
                for publica in no["portas"][lado]:
                    original = next(
                        (p for p in blocos[publica["no"]][i] if p["chave"] == publica["porta"]),
                        None,
                    )
                    if original is not None:
                        portas.append(
                            {
                                **original,
                                "no": publica["no"],
                                "porta": publica["porta"],
                                "chave": publica["chave"],
                            }
                        )
                no["portas"][lado] = portas

    limpar(novo)
    return cast(dict[str, Any], mc.tirar_portas_mortas(novo))


def _portas_do_pai_ao_agrupar(
    grafo: dict[str, Any],
    caminho: list[str],
    conjunto: Mapping[str, Any],
) -> dict[str, Any]:
    pai_id = "/".join(caminho)
    pai = _obter(grafo, pai_id)
    internas = {n["id"] for n in conjunto["grafo"]["nos"]}
    pedidas: dict[str, list[tuple[str, str]]] = {}
    for lado in ("entradas", "saidas"):
        atuais = [(p["no"], p["porta"]) for p in conjunto["portas"][lado]]
        externas = [(p["no"], p["porta"]) for p in pai["portas"][lado] if p["no"] in internas]
        pedidas[lado] = list(dict.fromkeys([*atuais, *externas]))
    novo = mc.definir_portas(grafo, conjunto["id"], pedidas["entradas"], pedidas["saidas"], caminho)
    pai = _obter(novo, pai_id)
    conjunto = _obter(pai["grafo"], conjunto["id"])
    for lado, portas in pai["portas"].items():
        publicas = {(p["no"], p["porta"]): p["chave"] for p in conjunto["portas"][lado]}
        for porta in portas:
            chave = publicas.get((porta["no"], porta["porta"]))
            if chave is not None:
                porta.update(no=conjunto["id"], porta=chave)
    return cast(dict[str, Any], novo)


def editar(estado: dict[str, Any], acao: Mapping[str, Any]) -> None:
    grafo = estado["grafo"]
    caminho = acao.get("caminho") or []
    nivel = mc.nivel(grafo, caminho)
    local = str(acao.get("no") or "")
    operacao = acao.get("operacao")
    troca: dict[str, str] = {}
    if operacao == "agrupar":
        ids = acao.get("ids") or []
        novo = mc.agrupar(grafo, ids, caminho=caminho)
        conjunto = mc.nivel(novo, caminho)["nos"][-1]
        troca = {n["id"]: f"{conjunto['id']}/{n['id']}" for n in conjunto["grafo"]["nos"]}
        if caminho:
            novo = _portas_do_pai_ao_agrupar(novo, caminho, conjunto)
    elif operacao in ("desagrupar", "renomear", "portas"):
        if "/" in local:
            raise mc.ErroDeConjunto("Selecione um conjunto no nível aberto.")
        conjunto = _obter(nivel, local)
        if operacao == "desagrupar":
            novo = mc.desagrupar(grafo, local, caminho)
            internos = conjunto["grafo"]["nos"]
            abertos = mc.nivel(novo, caminho)["nos"][-len(internos) :] if internos else []
            mapa = {a["id"]: b["id"] for a, b in zip(internos, abertos, strict=True)}
            troca = {f"{local}/{a}": b for a, b in mapa.items()}
            if caminho:
                pai = _obter(novo, "/".join(caminho))
                for lado, portas in pai["portas"].items():
                    publicas = {p["chave"]: p for p in conjunto["portas"][lado]}
                    for porta in portas:
                        anterior = publicas.get(porta["porta"]) if porta["no"] == local else None
                        if anterior is not None:
                            porta.update(no=mapa[anterior["no"]], porta=anterior["porta"])
        elif operacao == "renomear":
            nome = str(acao.get("nome") or "").strip()
            if not nome or len(nome) > 200:
                raise mc.ErroDeConjunto("Dê um nome de até 200 caracteres ao conjunto.")
            novo = mc.renomear(grafo, local, nome, caminho)
        else:
            entradas = list(dict.fromkeys(acao.get("entradas_publicas") or []))
            saidas = list(dict.fromkeys(acao.get("saidas_publicas") or []))
            for pedidas, candidatas in zip(
                (entradas, saidas), mc.candidatas(conjunto), strict=True
            ):
                if not set(pedidas) <= {(p["no"], p["porta"]) for p in candidatas}:
                    raise mc.ErroDeConjunto("Escolha apenas portas disponíveis dentro do conjunto.")
            novo = mc.definir_portas(grafo, local, entradas, saidas, caminho)
    else:
        raise mc.ErroDeConjunto("Informe a operação do conjunto.")
    if troca:
        _remapear_letras(estado, "/".join(caminho), troca)
    estado["grafo"] = limpar_portas(novo)
    estado["modelo_atual"] = None


def catalogar(
    nome: str, versao: int, grafo: dict[str, Any], portas: dict[str, Any]
) -> dict[str, Any]:
    quantidade = len(grafo["nos"])
    return {
        "chave": f"conjunto-studio:{nome}:{versao}",
        "nome": nome,
        "versao": versao,
        "grupo": mc.GRUPO_CONJUNTOS,
        "classe": "g-conjunto",
        "opcoes": [],
        "dica": f"Versão {versao} do conjunto, com {quantidade} blocos.",
        "formula": f"v{versao} · {quantidade} blocos",
        **portas,
        "conjunto": {"nome": nome, "grafo": grafo, "portas": portas},
    }
