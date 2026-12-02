# Derivado de tests/test_isolamento_do_banco.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 1 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""A suíte nunca grava no banco de trabalho do usuário, nem quando os módulos são reimportados.

O ``app.py`` descarta os módulos do programa quando o código em disco muda
(``core/atualizacao_de_codigo.py``). Se isso acontecesse no meio da suíte, o ``core.project_store``
reimportado perderia o ``BANCO_PADRAO`` redirecionado pelo ``conftest`` — e foi assim que rodadas
completas, com o código editado durante a execução, gravaram registros de teste no banco real.
"""

from __future__ import annotations

import importlib
import os
import sys
from pathlib import Path

from core import project_store



def test_variavel_do_banco_aponta_para_o_banco_temporario_da_suite():
    configurado = Path(os.environ[project_store.VARIAVEL_BANCO])
    real = project_store.pasta_dados_usuario() / project_store.NOME_BANCO
    assert configurado.resolve() != real.resolve()
    assert configurado.name == "projetos_sessao.sqlite3"


