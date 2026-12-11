"""Variáveis do projeto: a tabela de valores com nome e quem usa cada um.

A conta das variáveis (com grandeza e unidade) é feita na tela, em ``frontend/src/lib/variaveis.ts``,
e o documento grava o resultado de cada linha na base (N, mm, s). Um campo que recebeu "=F_pino"
guarda, em ``conteudo["variaveis"]``, a conta e o valor de cada variável que ela usou. Por isso aqui
não se refaz conta: basta comparar o valor gravado de cada variável usada com o de agora para dizer
se o campo está em dia, desatualizado (a variável mudou) ou quebrado (a variável saiu ou tem erro).
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from io import BytesIO
from typing import Any, Literal

from docx import Document as Word

from app.models import tabelas as t

TIPO = "variables"
FORMATO = "gbenger-studio/variaveis/v1"
Situacao = Literal["em dia", "desatualizado", "quebrado"]


def documento_das_variaveis(documentos: Sequence[t.Documento]) -> t.Documento | None:
    return next((d for d in documentos if d.tipo == TIPO), None)


def valores(doc: t.Documento | None) -> dict[str, float]:
    """O valor na base de cada variável sem erro."""
    saida: dict[str, float] = {}
    for linha in ((doc.conteudo or {}).get("variaveis") or []) if doc else []:
        valor = linha.get("valor_base") if isinstance(linha, dict) else None
        nome = str(linha.get("nome") or "").strip() if isinstance(linha, dict) else ""
        if nome and not linha.get("erro") and isinstance(valor, (int, float)) and math.isfinite(valor):
            saida[nome] = float(valor)
    return saida


def vinculos(doc: t.Documento) -> dict[str, dict[str, Any]]:
    """Os campos do documento que recebem variável (chave do campo → vínculo)."""
    if doc.tipo == TIPO:
        return {}
    bruto = (doc.conteudo or {}).get("variaveis")
    if not isinstance(bruto, dict):
        return {}
    return {str(k): v for k, v in bruto.items() if isinstance(v, dict) and isinstance(v.get("usa"), dict)}


def _mesmo(a: float, b: float) -> bool:
    return abs(a - b) <= 1e-9 * max(abs(a), abs(b), 1e-12)


def situacao(vinculo: dict[str, Any], atuais: dict[str, float]) -> Situacao:
    usa: dict[str, Any] = vinculo.get("usa") or {}
    if any(nome not in atuais for nome in usa):
        return "quebrado"
    if all(isinstance(v, (int, float)) and _mesmo(atuais[n], float(v)) for n, v in usa.items()):
        return "em dia"
    return "desatualizado"


def usos(documentos: Sequence[t.Documento]) -> list[dict[str, Any]]:
    """Cada campo de cada documento que usa variável, com a situação de agora."""
    atuais = valores(documento_das_variaveis(documentos))
    saida = []
    for doc in documentos:
        for chave, vinculo in vinculos(doc).items():
            saida.append({
                "documento": doc.id,
                "nome_do_documento": doc.nome,
                "tipo": doc.tipo,
                "chave": chave,
                "rotulo": str(vinculo.get("rotulo") or chave),
                "expressao": str(vinculo.get("expressao") or ""),
                "variaveis": sorted(vinculo.get("usa") or {}),
                "valor": vinculo.get("valor"),
                "unidade": str(vinculo.get("unidade") or ""),
                "situacao": situacao(vinculo, atuais),
            })
    return saida


def pendencias(documentos: Sequence[t.Documento], *, documento_id: str | None = None) -> list[str]:
    """Campos com variável desatualizada ou quebrada: o memorial não sai como atual assim."""
    saida = []
    for uso in usos(documentos):
        if documento_id is not None and uso["documento"] != documento_id:
            continue
        if uso["situacao"] == "desatualizado":
            saida.append(
                f"{uso['nome_do_documento']}: {uso['rotulo']} (={uso['expressao']}) usa variável que mudou. Atualize."
            )
        elif uso["situacao"] == "quebrado":
            saida.append(
                f"{uso['nome_do_documento']}: {uso['rotulo']} (={uso['expressao']}) usa variável que saiu do projeto "
                "ou tem erro (referência quebrada)."
            )
    return saida


def memorial(doc: t.Documento) -> bytes | None:
    """A tabela das variáveis em Word, para o memorial consolidado."""
    linhas = [x for x in ((doc.conteudo or {}).get("variaveis") or []) if isinstance(x, dict) and x.get("nome")]
    if not linhas:
        return None
    word = Word()
    word.add_heading(doc.nome, 0)
    word.add_paragraph(
        "Valores com nome usados nos documentos do projeto. Cada valor vem da conta ao lado, "
        "na unidade indicada; quem usa uma variável guarda a conta e é avisado quando ela muda."
    )
    tabela = word.add_table(rows=1, cols=5)
    tabela.style = "Table Grid"
    for celula, texto in zip(tabela.rows[0].cells, ("Nome", "Conta", "Unidade", "Valor (base N, mm, s)", "Descrição"),
                             strict=True):
        celula.text = texto
    for linha in linhas:
        celulas = tabela.add_row().cells
        celulas[0].text = str(linha.get("nome"))
        celulas[1].text = str(linha.get("expressao") or "")
        celulas[2].text = str(linha.get("unidade") or "automática")
        valor = linha.get("valor_base")
        celulas[3].text = (
            f"erro: {linha['erro']}" if linha.get("erro")
            else f"{float(valor):.6g}".replace(".", ",") if isinstance(valor, (int, float)) else "—"
        )
        celulas[4].text = str(linha.get("descricao") or "")
    saida = BytesIO()
    word.save(saida)
    return saida.getvalue()
