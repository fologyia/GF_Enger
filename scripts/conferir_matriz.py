"""Confere a estrutura da matriz e as referências de testes declaradas.

Execute da raiz: python scripts/conferir_matriz.py
Referências de testes usam caminho relativo à raiz e, opcionalmente, ::nome_da_funcao.
"""

from __future__ import annotations

import ast
import csv
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
MATRIZ = RAIZ / "documentation" / "matriz_equivalencia.csv"
COLUNAS = {"id", "funcionalidade", "situacao", "evidencias", "observacoes"}
SITUACOES = {"migrado", "parcial", "pendente"}


def conferir(caminho: Path = MATRIZ) -> list[str]:
    erros: list[str] = []
    ids: set[str] = set()
    with caminho.open(encoding="utf-8-sig", newline="") as arquivo:
        leitor = csv.DictReader(arquivo)
        if set(leitor.fieldnames or []) != COLUNAS:
            return ["Cabeçalho inválido na matriz."]
        for numero, linha in enumerate(leitor, 2):
            identificador = (linha.get("id") or "").strip()
            estado = (linha.get("situacao") or "").strip()
            if not re.fullmatch(r"(?:MF|AD|DS|IN|CA|PL|PJ|BI|CV|ME|EM|EL|AA|FL|TE)-\d{3}", identificador):
                erros.append(f"Linha {numero}: ID inválido: {identificador!r}.")
            if identificador in ids:
                erros.append(f"Linha {numero}: ID duplicado: {identificador}.")
            ids.add(identificador)
            if not (linha.get("funcionalidade") or "").strip():
                erros.append(f"Linha {numero}: funcionalidade vazia.")
            if estado not in SITUACOES:
                erros.append(f"Linha {numero}: situação inválida: {estado!r}.")
            referencias = [r.strip() for r in (linha.get("evidencias") or "").split(";") if r.strip()]
            if estado == "migrado" and not referencias:
                erros.append(f"Linha {numero}: migrado sem teste de evidência.")
            for referencia in referencias:
                arquivo_teste, separador, nome = referencia.partition("::")
                alvo = (RAIZ / arquivo_teste).resolve()
                if not alvo.is_relative_to(RAIZ) or not alvo.is_file():
                    erros.append(f"Linha {numero}: teste inexistente: {referencia}.")
                    continue
                if not (alvo.name.startswith("test_") or ".test." in alvo.name or ".spec." in alvo.name):
                    erros.append(f"Linha {numero}: evidência não é arquivo de teste: {referencia}.")
                if separador:
                    if alvo.suffix != ".py" or not nome:
                        erros.append(f"Linha {numero}: referência de função inválida: {referencia}.")
                        continue
                    arvore = ast.parse(alvo.read_text(encoding="utf-8"), filename=str(alvo))
                    funcoes = {n.name for n in ast.walk(arvore) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
                    if nome not in funcoes or not nome.startswith("test_"):
                        erros.append(f"Linha {numero}: função de teste inexistente: {referencia}.")
    if not ids:
        erros.append("Matriz vazia.")
    return erros


if __name__ == "__main__":
    problemas = conferir()
    if problemas:
        print("\n".join(problemas), file=sys.stderr)
        sys.exit(1)
    print("Matriz de equivalência válida.")
