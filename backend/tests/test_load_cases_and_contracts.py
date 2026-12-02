# Derivado de tests/test_load_cases_and_contracts.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 5 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
from core.project_report import montar_modelo_relatorio
from core.project_store import criar_projeto, duplicar_projeto, salvar_projeto
from core.technical_modules import listar_modulos, resolver_modulo
from core.technical_records import (
    avaliar_contrato_registro,
    criar_registro_tecnico,
)










def test_registro_tecnico_resolve_modulo_assina_e_detecta_alteracao():
    registro = criar_registro_tecnico(
        modulo="Análise estática",
        titulo="Ponto P1",
        status="Atende",
        resumo="Verificação",
        entradas={"sigma_x_MPa": 80.0},
        resultados={"fator_seguranca": 2.0},
        metodo="von Mises",
        conclusao="Atende.",
    )
    assert registro["modulo_id"] == "analise_estatica"
    assert len(registro["hash_calculo"]) == 64
    assert avaliar_contrato_registro(registro)["valido"]
    registro["resultados"]["fator_seguranca"] = 1.0
    assert not avaliar_contrato_registro(registro)["assinatura_valida"]


def test_catalogo_de_modulos_governa_grupos_de_navegacao():
    # O antigo grupo "Mecânica" virou três disciplinas (Especificação de redesign, rev. 01).
    assert listar_modulos(grupo="Mecânica") == []
    assert [item.id for item in listar_modulos(grupo="Elementos de máquinas")] == [
        "vigas_eixos",
        "ajustes_e_tolerancias",
        "montador_formulas",
        "assistente_cargas",
    ]
    assert [item.id for item in listar_modulos(grupo="Análises avançadas")] == [
        "analise_estatica",
        "analise_fadiga",
        "circulo_mohr",
        "analise_sensibilidade",
    ]
    assert [item.id for item in listar_modulos(grupo="Fluidos e térmica")] == [
        "montador_fluidos",
        "rede_de_tubos",
        "tanques_e_linhas",
        "montador_termico",
        "montador_processos",
        "calor_no_tempo",
        "circuito_fechado",
    ]
    cargas = [item.id for item in listar_modulos(grupo="Cargas e vento")]
    assert cargas == [
        "cargas_esqueleto",
        "vento_estrutura_aberta",
        "vento_nbr6123",
        "casos_carga",
    ]
    assert resolver_modulo("Casos de carga").id == "casos_carga"
    assert resolver_modulo("Linha elástica").id == "vigas_eixos"




