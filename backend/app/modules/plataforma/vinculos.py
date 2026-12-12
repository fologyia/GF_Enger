"""Vínculos tipados e execução ordenada entre documentos do projeto."""

from collections import defaultdict, deque
from math import isfinite
from typing import Any, Literal
from uuid import uuid4

from sqlalchemy.orm import Session

from app.calculo import nucleo
from app.calculo import projeto as motor
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_schemas import (
    CampoVinculavel,
    EstadoDoVinculo,
    GrandezaVinculada,
    OrigemDoVinculo,
    PedidoDeVinculo,
    Vinculo,
)

# Fatores para converter a quantidade à unidade-base de cada dimensão.
MEDIDAS = {"m": ("comprimento", 1000.), "cm": ("comprimento", 10.), "mm": ("comprimento", 1.),
           "1": ("adimensional", 1.)}
ENTRADAS = {"altura_m": "m", "pisos": "1"}
Situacao = Literal["em_dia", "desatualizado", "quebrado", "ciclo", "fixado", "copia"]


def _numero(valor: Any, unidade: str) -> GrandezaVinculada | None:
    if isinstance(valor, str):
        try:
            valor = float(valor.replace(",", "."))
        except ValueError:
            return None
    if unidade not in MEDIDAS or isinstance(valor, bool) or not isinstance(valor, (float, int)) or not isfinite(valor):
        return None
    return GrandezaVinculada(tipo="numero", dimensao=MEDIDAS[unidade][0], unidade=unidade, valor=float(valor))


def _converter(grandeza: GrandezaVinculada, unidade: str) -> float:
    if (grandeza.tipo != "numero" or grandeza.dimensao != MEDIDAS[unidade][0]
            or grandeza.unidade not in MEDIDAS or MEDIDAS[grandeza.unidade][0] != grandeza.dimensao
            or not isinstance(grandeza.valor, (float, int)) or isinstance(grandeza.valor, bool)):
        raise FalhaDaApi(422, "vinculo_incompativel", "A grandeza de origem e a entrada têm unidades incompatíveis.")
    return float(grandeza.valor) * MEDIDAS[grandeza.unidade][1] / MEDIDAS[unidade][1]


def ler(projeto: t.Projeto) -> tuple[t.Documento | None, list[Vinculo]]:
    grafo = dp.do_tipo(projeto, dp.GRAFO)
    return grafo, [Vinculo.model_validate(dado) for dado in grafo.conteudo.get("vinculos", [])] if grafo else []


def _variaveis(doc: t.Documento) -> list[tuple[str, str, str, Any]]:
    linhas = doc.conteudo.get("variaveis", [])
    return [
        (f"variaveis/{linha['nome']}", linha["nome"], unidade, linha["valor_base"])
        for linha in linhas if isinstance(linha, dict) and isinstance(linha.get("nome"), str) and linha["nome"]
        and not linha.get("erro") and "valor_base" in linha
        for unidade in [
            "mm" if linha.get("dimensao") == [0, 1, 0] else
            "1" if linha.get("dimensao") == [0, 0, 0] and linha.get("unidade") in ("", "1") else ""
        ]
    ] if isinstance(linhas, list) else []


def _saidas(doc: t.Documento) -> list[tuple[str, str, str, Any]]:
    if doc.tipo == "variables":
        return _variaveis(doc)
    if doc.tipo == dp.VERIFICACAO:
        return [
            (f"entradas/{chave}", chave, unidade,
             (doc.conteudo.get("entradas_executadas") or doc.conteudo["entradas"]).get(chave))
            for chave, unidade in ENTRADAS.items()
        ] + [("resultados/deslocamento_mm", "δ", "mm", (doc.conteudo.get("resultado") or {}).get("deslocamento_mm"))]
    return []


def _saidas_registro(registro: t.Registro) -> list[tuple[str, str, str, Any]]:
    conteudo = registro.conteudo
    saida = []
    for grupo in ("entradas", "resultados"):
        campos = conteudo.get(grupo) or {}
        for chave, valor in campos.items():
            if chave.endswith(" (m)") or chave.endswith("_m"):
                saida.append((f"{grupo}/{chave}", chave, "m", valor))
            elif chave.endswith(" (mm)") or chave.endswith("_mm"):
                saida.append((f"{grupo}/{chave}", chave, "mm", valor))
        for indice, linha in enumerate(campos.get("grandezas") or []):
            if isinstance(linha, dict):
                saida.append((f"{grupo}/grandezas/{indice}", linha.get("grandeza", ""), linha.get("unidade", ""),
                              linha.get("valor")))
    return saida


def fontes(
    documentos: dict[str, t.Documento], registros: list[t.Registro],
) -> dict[tuple[str, str, str], CampoVinculavel]:
    saida = {}
    for doc in documentos.values():
        for chave, titulo, unidade, valor in _saidas(doc):
            if dado := _numero(valor, unidade):
                saida["documento", doc.id, chave] = CampoVinculavel(
                    origem=OrigemDoVinculo(tipo="documento", id=doc.id, caminho=chave), revisao=doc.versao,
                    titulo=f"{doc.nome} · {titulo}", dado=dado,
                )
    for reg in registros:
        origem = documentos.get(reg.documento_id)
        if origem is None or origem.versao != reg.versao_documento:
            continue
        for chave, titulo, unidade, valor in _saidas_registro(reg):
            if dado := _numero(valor, unidade):
                saida["registro", reg.id, chave] = CampoVinculavel(
                    origem=OrigemDoVinculo(tipo="registro", id=reg.id, caminho=chave), revisao=reg.versao_documento,
                    titulo=f"{reg.conteudo['titulo']} · {titulo}", dado=dado,
                )
    return saida


def _chave(origem: OrigemDoVinculo) -> tuple[str, str, str]:
    return origem.tipo, origem.id, origem.caminho


def _campo_atual(
    origem: OrigemDoVinculo | None, campos: dict[tuple[str, str, str], CampoVinculavel], registros: list[t.Registro],
) -> CampoVinculavel | None:
    if origem is None:
        return None
    direto = campos.get(_chave(origem))
    if direto or origem.tipo != "registro":
        return direto
    antigo = next((r for r in registros if r.id == origem.id), None)
    if antigo is None:
        return None
    atual = next((r for r in reversed(registros)
                  if (r.documento_id, r.capacidade, r.componente) == (antigo.documento_id, antigo.capacidade, antigo.componente)
                  and ("registro", r.id, origem.caminho) in campos), None)
    return campos["registro", atual.id, origem.caminho] if atual else None


def _arcos(vinculos: list[Vinculo], registros: dict[str, str]) -> dict[str, set[str]]:
    arcos: dict[str, set[str]] = defaultdict(set)
    for v in vinculos:
        if v.modo == "dinamico" and v.origem:
            fonte = v.origem.id if v.origem.tipo == "documento" else registros.get(v.origem.id)
            if fonte:
                arcos[v.destino].add(fonte)
    return dict(arcos)


def _ordenar(arcos: dict[str, set[str]]) -> tuple[list[str], set[str]]:
    pendentes = {alvo: len(fontes) for alvo, fontes in arcos.items()}
    dependentes: dict[str, set[str]] = defaultdict(set)
    for alvo, fontes in arcos.items():
        for fonte in fontes:
            dependentes[fonte].add(alvo)
            pendentes.setdefault(fonte, 0)
    fila = deque(sorted(alvo for alvo, grau in pendentes.items() if grau == 0))
    ordem = []
    while fila:
        fonte = fila.popleft()
        ordem.append(fonte)
        for alvo in sorted(dependentes[fonte]):
            pendentes[alvo] -= 1
            if pendentes[alvo] == 0:
                fila.append(alvo)
    return ordem, set(pendentes).difference(ordem)


def pendencia(doc: t.Documento, documentos: dict[str, t.Documento]) -> bool:
    if doc.tipo != dp.VERIFICACAO or not doc.conteudo.get("resultado"):
        return False
    # O resultado guarda as revisões transitivas usadas na execução.
    return any(id_ not in documentos or documentos[id_].versao != revisao
               for item in doc.conteudo.get("revisoes_fontes", [])
               for id_, revisao in [(item["documento"], item["versao"])])


def estados(projeto: t.Projeto, registros: list[t.Registro]) -> dict[str, Any]:
    grafo, vinculos = ler(projeto)
    documentos = {d.id: d for d in projeto.documentos}
    referencias = {r.id: r.documento_id for r in registros}
    campos = fontes(documentos, registros)
    _, ciclos = _ordenar(_arcos(vinculos, referencias))
    resultados = {}
    for doc in documentos.values():
        if doc.tipo == dp.VERIFICACAO:
            dados = doc.conteudo
            resultados[doc.id] = {
                "nome": doc.nome, "resultado": dados.get("resultado"), "entradas": dados["entradas"],
                "desatualizado": pendencia(doc, documentos),
            }
    saida = []
    for v in vinculos:
        campo = _campo_atual(v.origem, campos, registros)
        situacao: Situacao
        if v.modo == "copia":
            situacao = "copia"
        elif v.modo == "fixado":
            situacao = "fixado"
        elif v.destino in ciclos:
            situacao = "ciclo"
        elif v.destino not in documentos or not v.origem or not campo:
            situacao = "quebrado"
        else:
            fonte = v.origem.id if v.origem.tipo == "documento" else referencias[v.origem.id]
            situacao = "desatualizado" if (
                campo.revisao != v.revisao or campo.origem != v.origem or pendencia(documentos[fonte], documentos)
            ) else "em_dia"
        saida.append(EstadoDoVinculo(**v.model_dump(), situacao=situacao))
    return {"documento": grafo, "vinculos": saida, "fontes": list(campos.values()), "resultados": resultados}


def novo(
    projeto: t.Projeto, registros: list[t.Registro], vinculos: list[Vinculo], pedido: PedidoDeVinculo,
) -> list[Vinculo]:
    alvo = dp.encontrar(projeto, pedido.destino, dp.VERIFICACAO)
    documentos = {d.id: d for d in projeto.documentos}
    if pedido.entrada not in ENTRADAS:
        raise FalhaDaApi(422, "entrada_nao_vinculavel", "A entrada não aceita vínculos.")
    campo = fontes(documentos, registros).get(_chave(pedido.origem))
    if campo is None or campo.revisao != pedido.revisao:
        raise FalhaDaApi(409, "fonte_do_vinculo_alterada", "A fonte mudou ou deixou de estar disponível.")
    origem_doc = pedido.origem.id if pedido.origem.tipo == "documento" else next(
        r.documento_id for r in registros if r.id == pedido.origem.id
    )
    if pedido.modo != "dinamico" and pendencia(documentos[origem_doc], documentos):
        raise FalhaDaApi(409, "fonte_do_vinculo_alterada", "Execute a fonte desatualizada antes de fixar ou copiar o valor.")
    _converter(campo.dado, ENTRADAS[pedido.entrada])
    vinculo = Vinculo(
        id=uuid4().hex, destino=alvo.id, entrada=pedido.entrada, modo=pedido.modo,
        origem=pedido.origem if pedido.modo != "copia" else None,
        revisao=campo.revisao if pedido.modo != "copia" else None, dado=campo.dado,
    )
    novos = [v for v in vinculos if (v.destino, v.entrada) != (alvo.id, pedido.entrada)] + [vinculo]
    if _ordenar(_arcos(novos, {r.id: r.documento_id for r in registros}))[1]:
        raise FalhaDaApi(409, "ciclo_de_documentos", "O vínculo criaria um ciclo entre documentos.")
    return novos


def invalidar(banco: Session, projeto: t.Projeto, doc: t.Documento) -> None:
    if doc.conteudo.get("resultado") is not None:
        dp.salvar(banco, projeto, dp.VERIFICACAO, doc, doc.versao, {
            **doc.conteudo, "resultado": None, "entradas_executadas": None, "revisoes_fontes": [],
        })


def executar(
    banco: Session, projeto: t.Projeto, registros: list[t.Registro], vinculos: list[Vinculo], alvo: t.Documento,
) -> list[Vinculo]:
    base = dp.do_tipo(projeto, dp.BASE)
    if base is None or not base.conteudo.get("base"):
        raise FalhaDaApi(422, "base_tecnica_ausente", "Grave a base técnica antes de executar a verificação.")
    documentos = {d.id: d for d in projeto.documentos}
    origens = {r.id: r.documento_id for r in registros}
    arcos = _arcos(vinculos, origens)
    ordem, ciclos = _ordenar(arcos)
    if alvo.id in ciclos:
        raise FalhaDaApi(409, "ciclo_de_documentos", "O cálculo depende de um ciclo entre documentos.")
    visitar = {alvo.id}
    for id_ in reversed(ordem):
        if id_ in visitar:
            visitar.update(arcos.get(id_, ()))
    atualizados = {v.id: v for v in vinculos}
    for id_ in [id_ for id_ in ordem if id_ in visitar and id_ != alvo.id] + [alvo.id]:
        doc = documentos.get(id_)
        if doc is None or doc.tipo != dp.VERIFICACAO:
            continue
        if doc.id != alvo.id and doc.conteudo.get("resultado") and not pendencia(doc, documentos):
            continue
        campos = fontes(documentos, registros)
        entradas = {**doc.conteudo["entradas"], "base": base.conteudo["base"]}
        versoes = {base.id: base.versao}
        for v in vinculos:
            if v.destino != doc.id:
                continue
            dado = v.dado
            if v.modo == "dinamico":
                campo = _campo_atual(v.origem, campos, registros)
                if campo is None:
                    raise FalhaDaApi(409, "vinculo_quebrado", "A execução encontrou uma fonte ausente ou sem resultado atual.")
                fonte = campo.origem.id if campo.origem.tipo == "documento" else origens[campo.origem.id]
                versoes.update(
                    (item["documento"], item["versao"])
                    for item in documentos[fonte].conteudo.get("revisoes_fontes", [])
                )
                versoes[fonte] = campo.revisao
                dado = campo.dado
                atualizados[v.id] = v.model_copy(update={"origem": campo.origem, "revisao": campo.revisao, "dado": dado})
            entradas[v.entrada] = _converter(dado, ENTRADAS[v.entrada])
        resultado = nucleo.executar(motor.executar_deslocamento, entradas)
        conteudo = {
            **doc.conteudo, "revisoes_fontes": [{"documento": fonte, "versao": v} for fonte, v in versoes.items()],
            "entradas_executadas": entradas, "resultado": resultado,
        }
        if conteudo != doc.conteudo:
            dp.salvar(banco, projeto, dp.VERIFICACAO, doc, doc.versao, conteudo)
    return list(atualizados.values())
