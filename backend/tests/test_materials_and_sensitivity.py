# Derivado de tests/test_materials_and_sensitivity.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 6 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
import pytest

from core.materials_registry import (
    avaliar_material,
    criar_material_projeto,
    listar_catalogo_referencia,
    verificar_temperatura,
)


def _material_certificado():
    return criar_material_projeto(
        nome="Aço do lote HN-24017",
        familia="Aço carbono",
        condicao="Normalizado",
        forma_produto="Chapa 12,5 mm",
        lote="HN-24017",
        propriedades={
            "Sut_MPa": 430.0,
            "Sy_MPa": 285.0,
            "E_GPa": 200.0,
            "nu": 0.3,
            "densidade_kg_m3": 7850.0,
            "temperatura_min_C": -20.0,
            "temperatura_max_C": 120.0,
        },
        origem_tipo="Certificado do lote / MTR",
        fonte="Usina ABC",
        documento="MTR-45821",
        edicao="Rev. 0",
        pagina_clausula="p. 2",
        data_verificacao="2026-08-14",
        responsavel_verificacao="Eng. A",
        aplicabilidade="Mesma corrida e espessura do item SK-101.",
    )


def test_catalogo_permanece_orientativo_e_material_certificado_e_rastreavel():
    catalogo = listar_catalogo_referencia()
    assert catalogo
    assert all(avaliar_material(item)["nivel"] == "Referência" for item in catalogo)

    material = _material_certificado()
    assert material["avaliacao"]["nivel"] == "Confirmado"
    assert material["avaliacao"]["indice_rastreabilidade"] >= 85
    assert verificar_temperatura(material, 80.0)["status"] == "Dentro da faixa"
    assert verificar_temperatura(material, 180.0)["status"] == "Fora da faixa"


def test_material_rejeita_propriedades_inconsistentes():
    with pytest.raises(ValueError, match="Sy não pode superar Sut"):
        criar_material_projeto(
            nome="Material inválido",
            familia="Aço",
            condicao="Teste",
            forma_produto="Chapa",
            propriedades={"Sut_MPa": 200.0, "Sy_MPa": 250.0},
            origem_tipo="Relatório de ensaio",
            fonte="Laboratório",
        )












