# Derivado de tests/test_gestao_industrial.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 2 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Testes da camada de gestão industrial: prazos, fluxo, diff, registros e carteira.

Os módulos aqui não fazem cálculo de engenharia; fazem gestão do projeto.
O que se testa é a leitura que eles produzem — um item vencido é vencido,
um projeto com bloqueio não pode ser emitido, uma revisão comparada mostra
exatamente o que mudou — porque é nessa leitura que a pessoa vai confiar
para decidir o que fazer em seguida.
"""

from __future__ import annotations

import json
import unittest
from datetime import date, timedelta

from core.project_dependencies import (
    STATUS_AUSENTE,
    STATUS_DESATUALIZADO,
    preparar_registro_dependencias,
)
from core.project_store import (
    EVENTO_CRIACAO,
    EVENTO_REGISTRO,
    EVENTO_REVISAO,
    EVENTO_SITUACAO,
    adicionar_registro_tecnico,
    arquivar_projeto,
    carregar_projetos,
    criar_item,
    criar_projeto,
    exportar_projeto,
    historico_eventos,
    novo_projeto_documento,
    obter_revisao,
    salvar_projeto,
)

HOJE = date(2026, 9, 11)




def projeto_documentado() -> dict:
    """Projeto que passa na validação sem bloqueios, para os testes de fluxo."""
    projeto = novo_projeto_documento(
        "Suporte do transportador CV-204",
        codigo="PRJ-2026-014",
        cliente="Mineração Norte",
        unidade_industrial="Planta Sul",
        area="Expedição",
        tag_equipamento="CV-204",
        objetivo="Verificar a estrutura de suporte para a nova carga.",
    )
    projeto.update(
        {
            "responsavel": "Eng. Ana",
            "verificador": "Eng. Bruno",
            "aprovador": "Eng. Carla",
        }
    )
    projeto["base_projeto"] = {
        "referencias_desenho": "DE-1042 rev. C",
        "base_carregamentos": "Folha de dados do fabricante",
        "condicoes_operacao": "Ambiente externo",
        "criterio_aceitacao": "NBR 8800",
        "vida_requerida": "20 anos",
        "limitacoes": "Fundação fora do escopo",
    }
    componente = criar_item(
        tag="CV-204-SUP-01",
        descricao="Suporte principal",
        material="ASTM A572 Gr. 50",
        fonte_material="Certificado MTR 88213",
        desenho="DE-1042 rev. C",
        criticidade="Alta",
    )
    projeto["componentes"] = [componente]
    projeto["normas"] = [
        criar_item(
            codigo="ABNT NBR 8800", edicao="2024", escopo="Barras", conferida=True, obrigatoria=True
        )
    ]
    projeto["registros_tecnicos"] = [
        criar_item(
            modulo="Análise estática",
            modulo_id="analise_estatica",
            titulo="Ponto crítico P1",
            status="Atende",
            resumo="von Mises",
            metodo="Estado plano",
            entradas={"sigma_x_MPa": 120.0},
            resultados={"fator_seguranca": 2.1, "fator_seguranca_minimo": 1.5},
            premissas=["Estado plano"],
            referencias=["DE-1042"],
            conclusao="Atende.",
            componentes_ids=[componente["id"]],
        )
    ]
    return projeto


# ---------------------------------------------------------------------------
# Prazos do checklist
# ---------------------------------------------------------------------------






# ---------------------------------------------------------------------------
# Fluxo de situação
# ---------------------------------------------------------------------------




# ---------------------------------------------------------------------------
# Comparação de revisões
# ---------------------------------------------------------------------------




# ---------------------------------------------------------------------------
# Registros técnicos: superar e remover
# ---------------------------------------------------------------------------




# ---------------------------------------------------------------------------
# Trilha de eventos e revisões no banco
# ---------------------------------------------------------------------------






def test_carregar_projetos_respeita_arquivados(tmp_path):
    banco = tmp_path / "carteira.sqlite3"
    a = criar_projeto("A", codigo="A-1", caminho_banco=banco)
    b = criar_projeto("B", codigo="B-1", caminho_banco=banco)
    arquivar_projeto(b["id"], caminho_banco=banco)
    assert [item["id"] for item in carregar_projetos(caminho_banco=banco)] == [a["id"]]
    todos = carregar_projetos(incluir_arquivados=True, caminho_banco=banco)
    assert {item["id"] for item in todos} == {a["id"], b["id"]}
    assert "componentes" in todos[0]
    # Arquivar deixa rastro na linha do tempo, com a mudança de situação.
    tipos = {evento["tipo"] for evento in historico_eventos(b["id"], caminho_banco=banco)}
    assert EVENTO_SITUACAO in tipos


# ---------------------------------------------------------------------------
# Carteira e próximos passos
# ---------------------------------------------------------------------------




# ---------------------------------------------------------------------------
# Regras de critérios e documentos de entrada
# ---------------------------------------------------------------------------




if __name__ == "__main__":  # pragma: no cover
    unittest.main()
