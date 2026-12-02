# Derivado de tests/test_planejamento.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 8 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Planejamento do projeto: tarefas, progresso físico, horas, atraso e filtros da carteira."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from core.project_store import criar_projeto, obter_projeto, salvar_projeto
from core.projeto_documento import _validar_documento, novo_projeto_documento

HOJE = date(2026, 12, 1)




def test_documento_novo_e_antigo_ganham_planejamento_e_tarefas_sem_migracao():
    novo = novo_projeto_documento("A")
    assert novo["planejamento"] == {} and novo["tarefas"] == []
    antigo = dict(novo)
    del antigo["planejamento"], antigo["tarefas"]
    lido = _validar_documento(antigo)
    assert lido["planejamento"] == {} and lido["tarefas"] == []
    estragado = _validar_documento(
        {**novo, "planejamento": "x", "tarefas": [1, "a", {"titulo": "ok"}]}
    )
    assert estragado["planejamento"] == {}
    assert estragado["tarefas"] == [{"titulo": "ok"}]


















