# Derivado de tests/test_navegacao.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 5 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""O menu: um lugar só, coerente com as páginas, os módulos e o guia."""

from __future__ import annotations

from pathlib import Path

from core import navegacao as nv
from core.technical_modules import listar_modulos

RAIZ = Path(__file__).resolve().parent.parent




def test_modulos_tecnicos_seguem_o_menu():
    for modulo in listar_modulos():
        grupo = nv.grupo_da_pagina(modulo.pagina)
        assert grupo is not None and grupo.nome == modulo.grupo_navegacao, modulo.id
        item = next(i for i in grupo.itens if i.pagina == modulo.pagina)
        assert item.titulo == modulo.titulo, modulo.id




def test_submenus_ficam_juntos_e_nao_se_repetem():
    for grupo in nv.MENU:
        nomes = [secao for secao, _ in grupo.secoes()]
        assert len(nomes) == len(set(nomes)), grupo.nome
        # Ou o grupo inteiro tem submenus, ou nenhum item tem.
        assert all(nomes) or nomes == [""], grupo.nome
    estrutura = next(g for g in nv.MENU if g.nome == "Estrutura metálica")
    assert [s for s, _ in estrutura.secoes()] == [nv.BARRAS, nv.LIGACOES, nv.COMPLEMENTOS]
    fluidos = next(g for g in nv.MENU if g.nome == "Fluidos e térmica")
    assert [s for s, _ in fluidos.secoes()] == [nv.FLUIDOS, nv.TERMICA]




def test_nomes_antigos_nao_sao_nome_de_outra_pagina():
    titulos = {i.titulo for i in nv.todos_os_itens()}
    for item in nv.todos_os_itens():
        for antigo in item.outros_nomes:
            assert antigo not in titulos, (item.titulo, antigo)






