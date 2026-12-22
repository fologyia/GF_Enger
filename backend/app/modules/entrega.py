"""O pacote de entrega: o memorial e as planilhas do projeto num ZIP, com os nomes prontos para enviar."""

from __future__ import annotations

import re
import zipfile
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta, timezone
from io import BytesIO
from typing import cast, get_args

from app.calculo import modelo, nucleo
from app.models import tabelas as t
from app.modules.plataforma import documentos_projeto as dp
from app.schemas.entrega import ConteudoDaEntrega, PlanilhaDeEntrega
from app.schemas.modelo import TIPOS_RESULTADO, Opcoes

#: Arquivo e descrição de cada parte, na ordem em que saem.
PARTES = {
    "memorial_pdf": ("memorial-geral.pdf", "memorial de cálculo"),
    "memorial_word": ("memorial-geral.docx", "memorial de cálculo editável"),
    "lista_de_material": ("lista-de-material.xlsx", "lista de material, com o peso por perfil e por chapa"),
    "quadro_fundacoes": ("quadro-fundacoes.xlsx", "cargas dos pilares nas fundações, por caso, sem majorar"),
    "reacoes_nas_bases": ("reacoes-nas-bases.xlsx", "reações de cada apoio, por caso, com a locação das bases"),
}
_BRASILIA = timezone(timedelta(hours=-3))


def planilhas(projeto: t.Projeto, *, liberado: bool) -> modelo.PlanilhasDeEntrega:
    """As planilhas do modelo estrutural; sem o módulo liberado para a conta, nenhuma."""
    if not liberado:
        return modelo.PlanilhasDeEntrega()
    salvo = dp.do_tipo(projeto, TIPOS_RESULTADO["reacoes_nas_bases"])
    # As reações saem nos eixos em que foram gravadas (os da fundação ou os do modelo).
    opcoes = Opcoes.model_validate((salvo.conteudo.get("opcoes") if salvo else None) or {})
    return nucleo.executar(modelo.planilhas_de_entrega, dp.mapa(projeto, incluir_modelo=True), opcoes)


def conteudo(de: modelo.PlanilhasDeEntrega) -> ConteudoDaEntrega:
    todas = cast(tuple[PlanilhaDeEntrega, ...], get_args(PlanilhaDeEntrega))
    return ConteudoDaEntrega(
        planilhas=[p for p in todas if p in de.planilhas], faltam=[p for p in todas if p not in de.planilhas],
        casos_sem_resultado=de.casos_sem_resultado, itens_sem_peso=de.itens_sem_peso,
        reacoes_preliminares=de.reacoes_preliminares,
    )


def prefixo(codigo: str, revisao: str) -> str:
    """``MC-001_Rev0_``: o começo do nome de cada arquivo, vazio enquanto o documento não tem código."""
    codigo, revisao = (re.sub(r'[\\/:*?"<>|\s]+', "-", v.strip()) for v in (codigo, revisao))
    return "_".join(filter(None, (codigo, revisao and f"Rev{revisao}", ""))) + "_" if codigo else ""


def ressalvas(de: modelo.PlanilhasDeEntrega) -> list[str]:
    textos = []
    if de.casos_sem_resultado:
        textos.append(f"As cargas nas fundações não trazem os casos {', '.join(de.casos_sem_resultado)}: ainda sem resultado.")
    if de.reacoes_preliminares:
        textos.append("As reações nas bases são preliminares: a planilha diz o que falta corrigir no modelo.")
    if de.itens_sem_peso:
        textos.append(f"O peso total não inclui {de.itens_sem_peso} item(ns) da lista de material, sem peso calculado.")
    return textos


def montar(nome: str, comeco: str, memorial: Mapping[str, bytes], de: modelo.PlanilhasDeEntrega) -> bytes:
    arquivos = {**memorial, **{chave: nucleo.executar(gerar) for chave, gerar in de.planilhas.items()}}
    partes = [(comeco + arquivo, descricao, arquivos[chave]) for chave, (arquivo, descricao) in PARTES.items() if chave in arquivos]
    avisos = ressalvas(de)
    linhas = [
        "PACOTE DE ENTREGA", f"Projeto: {nome}",
        f"Gerado em {datetime.now(UTC).astimezone(_BRASILIA).strftime('%d/%m/%Y')} pelo GBEnger Studio.",
        "", "Arquivos:", *(f"- {arquivo}: {descricao}." for arquivo, descricao, _ in partes),
        *(["", "Ressalvas:", *(f"- {aviso}" for aviso in avisos)] if avisos else []), "",
    ]
    saida = BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as zip_:
        # Com a marca de UTF-8, o Bloco de Notas abre os acentos certos.
        zip_.writestr("00-conteudo.txt", "\r\n".join(linhas).encode("utf-8-sig"))
        for arquivo, _, dados in partes:
            zip_.writestr(arquivo, dados)
    return saida.getvalue()
