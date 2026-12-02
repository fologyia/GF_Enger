# Derivado de tests/test_memorial_do_projeto.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 4 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Juntar o projeto num documento: um de cada cálculo, na ordem do projeto (core/memorial_do_projeto.py
e a Central de relatórios), e as reações nas bases no memorial."""

from __future__ import annotations

from copy import deepcopy
from pathlib import Path


from core import reacoes_nas_bases as rb
from core.project_report import gerar_relatorio_industrial_word, montar_modelo_relatorio
from core.project_store import adicionar_registro_tecnico, obter_projeto_ativo
from core.technical_records import STATUS_SUPERADO, criar_registro_tecnico
from tests import portico_3d_teste01 as t
from tests.test_memorial_verificacoes import registro_flambagem, texto_word
from tests.test_nucleo_esforcos_ponta_a_ponta import montar



def _registro(modulo_id: str, titulo: str, criado_em: str, **resultados: object) -> dict:
    r = criar_registro_tecnico(
        modulo=modulo_id,
        modulo_id=modulo_id,
        titulo=titulo,
        status="Calculado",
        resumo=titulo,
        entradas={"x": 1},
        resultados={"destaque_memorial": titulo, **resultados},
    )
    r["criado_em"] = criado_em
    return r






def test_reacoes_nas_bases_no_memorial_com_os_desenhos():
    dados, apoios, geometria = montar()
    r = rb.montar(dados, apoios, plano=t.plano(), geometria=geometria)
    from core import cena_3d as c3
    from core import desenho_eixos_fundacao as de

    cena = de.cena_do_projeto(geometria, r)
    registro = rb.registro_das_reacoes(
        r,
        t.plano(),
        cena=c3.cena_para_dicionario(cena),
        legenda_da_cena=de.legenda_do_projeto(r),
    )
    assert registro["modulo_id"] == "reacoes_nas_bases"
    tabelas = registro["resultados"]["tabelas_memorial"]
    assert [tb["legenda"].split(" — ")[0] for tb in tabelas[1:3]] == [
        "AÇÃO DA ESTRUTURA NA FUNDAÇÃO",
        "REAÇÃO DO APOIO NA ESTRUTURA",
    ]
    assert len(tabelas[1]["linhas"]) == 4 * len(t.CASOS)
    projeto = {"id": "p", "codigo": "P-1", "nome": "teste", "registros_tecnicos": [registro]}
    modelo = montar_modelo_relatorio(projeto, registros_ids=[registro["id"]])
    capitulo = next(s for s in modelo["secoes"] if "Reações nas bases" in str(s.get("titulo", "")))
    titulos = [b.get("titulo") for b in capitulo.get("blocos", []) if b.get("tipo") == "imagem"]
    assert "Padrão de eixos das reações nas bases" in titulos and "O projeto e os pés" in titulos
    texto = texto_word(gerar_relatorio_industrial_word(projeto, registros_ids=[registro["id"]]))
    assert "AÇÃO DA ESTRUTURA NA FUNDAÇÃO" in texto and "REAÇÃO DO APOIO NA ESTRUTURA" in texto




