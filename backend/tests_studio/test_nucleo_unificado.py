"""Fronteira e contrato do núcleo unificado (PL-004)."""

import ast
from pathlib import Path

from app.calculo.capacidades import REGISTRO
from app.calculo.registros import criar_registro_tecnico
from core.technical_records import SCHEMA_REGISTRO, calcular_hash_registro


def test_so_o_nucleo_importa_core() -> None:
    app = Path(__file__).resolve().parents[1] / "app"
    violacoes = []
    for arquivo in sorted(app.rglob("*.py")):
        relativo = arquivo.relative_to(app)
        if relativo.parts[0] in {"calculo", "engines"}:
            continue
        for no in ast.walk(ast.parse(arquivo.read_text(encoding="utf-8"), filename=str(arquivo))):
            if isinstance(no, ast.Import):
                imports = [alias.name for alias in no.names]
            elif isinstance(no, ast.ImportFrom) and not no.level and no.module:
                imports = [f"{no.module}.{alias.name}" for alias in no.names]
            else:
                continue
            if any(nome.startswith(("core.", "backend.core.")) or nome in {"core", "backend.core"}
                   for nome in imports):
                violacoes.append(f"{relativo.as_posix()}:{no.lineno}")
    assert not violacoes, "Importe o núcleo original por app/calculo:\n" + "\n".join(violacoes)


def test_registro_da_capacidade_usa_contrato_v2() -> None:
    capacidade = REGISTRO["secao.tensoes"]
    registro = criar_registro_tecnico(
        capacidade.id,
        modulo="plataforma",
        titulo="Tensões na seção",
        status="Atende",
        resumo="Tensão máxima avaliada.",
        entradas={"n_kN": 20},
        resultados={"sigma_MPa": 10},
        componentes_ids=["barra-1"],
    )

    assert registro["schema_registro"] == SCHEMA_REGISTRO
    assert registro["capacidade_id"] == capacidade.id
    assert registro["metodo_versao"] == capacidade.versao
    assert registro["metodo"] == capacidade.metodo
    assert registro["referencias"] == list(capacidade.normas)
    assert registro["componentes_ids"] == ["barra-1"]
    assert registro["hash_calculo"] == calcular_hash_registro(registro)
