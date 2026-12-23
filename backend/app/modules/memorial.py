"""Memorial consolidado do projeto (IN-002).

Um ZIP com um índice em Word e o memorial de cada documento, cada um gerado pelos mesmos geradores
do original (Montador: Word e Excel; Análise sobre desenho: Word; Desenhar seção: Word e PNG; Conjuntos: Word).

O índice diz de onde veio cada arquivo: documento, ferramenta, versão gravada, data e o motor
(commit do núcleo e sha do manifesto). A emissão é recusada quando um vínculo entre documentos está
desatualizado (a seção mudou depois de escolhida no Montador, ou uma variável do projeto mudou depois
de ir para um campo) ou quebrado (a seção ou a variável saiu do projeto):
o memorial não sai como atual com resultado que não corresponde mais à fonte.
"""

from __future__ import annotations

import re
import zipfile
from collections.abc import Sequence
from datetime import UTC, datetime
from io import BytesIO
from typing import Any, Literal

from docx import Document as Word

from app.calculo import analise_desenho as analise
from app.calculo import nucleo, secoes
from app.calculo.formulas import montador as fachada
from app.calculo.vigas import ErroDoModelo
from app.models import tabelas as t
from app.modules import variaveis, vigas
from app.modules.conjuntos import memorial as memorial_do_conjunto
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma import vinculos
from app.schemas import analise_desenho as sa
from app.schemas.montador import FaixaDaFolha

FERRAMENTAS = {
    "variables": "Variáveis do projeto",
    "formula": "Montador de fórmulas", "drawing": "Análise sobre desenho", "section": "Desenhar seção",
    "assembly": "Estruturas", "beam": "Estruturas (vigas e eixos)",
}
ORDEM = tuple(FERRAMENTAS)


class ErroDeEmissao(ValueError):
    """O memorial não pode sair como atual; a mensagem diz por quê."""


def _referencias(doc: t.Documento) -> list[dict[str, Any]]:
    """As referências a documentos de seção: blocos do Montador e peças do conjunto desenhado."""
    conteudo = doc.conteudo or {}
    if doc.tipo == "formula":
        return list((conteudo.get("referencias") or {}).values())
    if doc.tipo in ("assembly", "beam"):  # a viga aberta em Estruturas guarda a estrutura
        pecas = ((conteudo.get("portico") or {}).get("pecas")) or []
        return [p["secao"] for p in pecas if isinstance(p.get("secao"), dict) and p["secao"].get("documento")]
    return []


def pendencias(documentos: Sequence[t.Documento], *, documento_id: str | None = None) -> list[str]:
    """Vínculos desatualizados ou quebrados das montagens e dos conjuntos com as seções do projeto."""
    versoes = {d.id: d for d in documentos}
    saida = []
    for doc in documentos:
        if documento_id is not None and doc.id != documento_id:
            continue
        if vinculos.pendencia(doc, versoes):
            saida.append(f"{doc.nome}: as fontes mudaram. Execute o documento antes de emitir.")
        for referencia in _referencias(doc):
            fonte = versoes.get(str(referencia.get("documento")))
            nome = referencia.get("nome")
            if fonte is None:
                saida.append(f"{doc.nome}: a seção {nome} não está mais no projeto (referência quebrada).")
            elif fonte.versao > int(referencia.get("versao") or 0):
                saida.append(
                    f"{doc.nome}: a seção {nome} mudou depois de escolhida "
                    f"(versão {referencia.get('versao')} → {fonte.versao}). Atualize ou mantenha fixada."
                )
    return saida + variaveis.pendencias(documentos, documento_id=documento_id)


def _arquivo(nome: str) -> str:
    return re.sub(r"[^\w.-]+", "_", nome, flags=re.UNICODE).strip("_") or "documento"


def _memoriais(doc: t.Documento) -> list[tuple[str, bytes]]:
    """Os arquivos do memorial de um documento, ou nenhum se ele ainda não tem conteúdo."""
    conteudo = doc.conteudo or {}
    base = _arquivo(doc.nome)
    if doc.tipo == "formula" and conteudo.get("estado"):
        parte = str(conteudo.get("parte") or "solidos")
        folha = conteudo.get("folha") or {}
        faixa = FaixaDaFolha.model_validate(folha["faixa"]) if folha.get("faixa") else None
        formatos: tuple[Literal["docx", "xlsx"], ...] = ("docx", "xlsx")
        return [
            (f"{base}.{x}", fachada.exportar_relatorio(
                parte, conteudo["estado"], x, folha.get("identificacao"), faixa,
            ))
            for x in formatos
        ]
    if doc.tipo == "drawing" and (conteudo.get("estado") or {}).get("marcas"):
        estado = conteudo["estado"]
        pedido = sa.PedidoDeAnalise.model_validate(
            {"fundo": estado.get("fundo"), "marcas": estado["marcas"], "escala": estado.get("escala")}
        )
        return [(f"{base}.docx", analise.relatorio(pedido))]
    if doc.tipo == "section" and conteudo.get("esboco"):
        word, png = secoes.memorial(conteudo["esboco"])
        return [(f"{base}.docx", word), (f"{base}.png", png)]
    if doc.tipo == variaveis.TIPO:
        tabela = variaveis.memorial(doc)
        return [(f"{base}.docx", tabela)] if tabela else []
    if doc.tipo == "beam" and not isinstance(conteudo.get("portico"), dict):
        modelo = vigas.de_conteudo(conteudo)
        if modelo is None or not modelo.apoios:
            return []
        return [(f"{base}.docx", vigas.memorial(doc.nome, modelo))]
    if doc.tipo in ("assembly", "beam"):
        portico, conjunto = memorial_do_conjunto.de_conteudo(conteudo)
        if memorial_do_conjunto.tem_portico(portico) or memorial_do_conjunto.tem_conjunto(conjunto):
            projeto = getattr(doc, "projeto", None)
            return [(f"{base}.docx", memorial_do_conjunto.gerar(
                doc.nome, doc.versao, portico, conjunto,
                memorial_do_conjunto.fontes(projeto.documentos) if projeto else None, dp.mapa(projeto) if projeto else None,
            ))]
    return []


def consolidado(projeto: t.Projeto, documentos: Sequence[t.Documento]) -> bytes:
    """O ZIP do memorial consolidado. Levanta ``ErroDeEmissao`` com o motivo da recusa."""
    problemas = pendencias(documentos)
    if problemas:
        raise ErroDeEmissao("O memorial não pode sair como atual: " + " ".join(problemas))
    ordenados = sorted(
        (d for d in documentos if d.tipo in FERRAMENTAS), key=lambda d: (ORDEM.index(d.tipo), d.nome)
    )
    linhas: list[tuple[t.Documento, list[str]]] = []
    arquivos: list[tuple[str, bytes]] = []
    usados: set[str] = set()
    for numero, doc in enumerate(ordenados, 1):
        nomes = []
        try:
            gerados = _memoriais(doc)
        except (fachada.ErroDoMontador, ErroDoModelo) as erro:
            # A montagem sem resposta completa e a barra que não resolve ficam no índice, sem arquivo.
            linhas.append((doc, [f"não entra: {erro}"]))
            continue
        for nome, dados in gerados:
            caminho = f"{numero:02d}-{nome}"
            while caminho in usados:
                caminho = f"{numero:02d}-{doc.id[:6]}-{nome}"
            usados.add(caminho)
            arquivos.append((caminho, dados))
            nomes.append(caminho)
        linhas.append((doc, nomes))
    if not arquivos:
        raise ErroDeEmissao("Nenhum documento do projeto tem conteúdo para o memorial.")

    motor = nucleo.procedencia()
    indice = Word()
    indice.add_heading(f"Memorial consolidado — {projeto.nome}", 0)
    if projeto.descricao:
        indice.add_paragraph(projeto.descricao)
    indice.add_paragraph(
        f"Responsável: {projeto.responsavel or '—'} · Revisão do projeto: {projeto.revisao or '—'} · "
        f"Emitido em {datetime.now(UTC).strftime('%d/%m/%Y %H:%M')} (UTC)."
    )
    indice.add_paragraph(
        f"Motor de cálculo: núcleo de {motor['repositorio']} no commit {motor['commit_nucleo']}, "
        f"manifesto {str(motor['sha_manifesto'])[:12]}, GBEnger Studio {motor['versao_app']}."
    )
    tabela = indice.add_table(rows=1, cols=5)
    tabela.style = "Table Grid"
    for celula, texto in zip(tabela.rows[0].cells, ("Documento", "Ferramenta", "Versão", "Gravado em", "Arquivos"),
                             strict=True):
        celula.text = texto
    for doc, nomes in linhas:
        celulas = tabela.add_row().cells
        celulas[0].text = doc.nome
        celulas[1].text = FERRAMENTAS[doc.tipo]
        celulas[2].text = str(doc.versao)
        celulas[3].text = doc.atualizado_em.strftime("%d/%m/%Y %H:%M")
        celulas[4].text = ", ".join(nomes) if nomes else "sem conteúdo"
    indice.add_paragraph("Situação: todos os vínculos entre documentos estão em dia.")
    buffer_indice = BytesIO()
    indice.save(buffer_indice)

    saida = BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as zip_:
        zip_.writestr("00-indice.docx", buffer_indice.getvalue())
        for caminho, dados in arquivos:
            zip_.writestr(caminho, dados)
    return saida.getvalue()

