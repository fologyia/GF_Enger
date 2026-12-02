"""Fixtures dos testes copiados do programa original (``fologyia/engenering``, ``tests/conftest.py``).

Este arquivo é **derivado** do ``conftest.py`` original. Ficou igual o que os testes do núcleo
usam e saiu só o que dependia da interface Streamlit ou de módulos que não foram copiados:

* removidos: a configuração ``client.showErrorDetails`` e o vigia de tabelas do Streamlit, o
  ``atualizacao_de_codigo`` (recarga de módulos do Streamlit Cloud) e a fixture
  ``banco_com_projeto`` (gestão de projetos, ``core.project_records`` não copiado);
* mantidos sem alteração: banco temporário da sessão, modo ``levantar`` do diagnóstico,
  ``banco_isolado``, isolamento dos catálogos do usuário, espelho remoto desligado,
  ``github_falso`` e ``espelho_github``.

A variável ``MECANICA_TOOLKIT_SENHA`` vem escrita por extenso porque ``core.acesso`` não foi
copiado (no original ela vinha de ``acesso.VARIAVEL_SENHA``).
"""

from __future__ import annotations

from pathlib import Path

import pytest
from github_falso import GitHubFalso

from core import armazenamento, diagnostico, espelho_remoto, project_store
from core.espelho_remoto import ConfiguracaoGitHub, EspelhoGitHub

VARIAVEL_SENHA = "MECANICA_TOOLKIT_SENHA"  # core.acesso.VARIAVEL_SENHA no original

# `--basetemp=tmp/pytest` (pyproject.toml) pede que `tmp/` já exista.
Path(__file__).resolve().parent.parent.joinpath("tmp").mkdir(exist_ok=True)


@pytest.fixture(scope="session", autouse=True)
def _banco_da_sessao_isolado(tmp_path_factory):
    """Rede de proteção: a suíte inteira roda contra um banco temporário."""
    banco = tmp_path_factory.mktemp("banco_sessao") / "projetos_sessao.sqlite3"
    with pytest.MonkeyPatch.context() as ambiente:
        ambiente.setenv(project_store.VARIAVEL_BANCO, str(banco))
        ambiente.setattr(project_store, "BANCO_PADRAO", banco)
        # Nos testes a falha sobe (no original, a contenção da interface não pode esconder erro).
        ambiente.setenv(diagnostico.VARIAVEL_MODO, "levantar")
        yield banco


@pytest.fixture
def banco_isolado(tmp_path, monkeypatch) -> Path:
    """Banco vazio e exclusivo deste teste, já como padrão do módulo."""
    banco = tmp_path / "projetos.sqlite3"
    monkeypatch.setattr(project_store, "BANCO_PADRAO", banco)
    return banco


@pytest.fixture(autouse=True)
def _catalogos_do_usuario_isolados(tmp_path, monkeypatch):
    """Nenhum teste grava no catálogo de perfis ou de materiais de quem roda a suíte."""
    from core import material_catalog, section_catalog

    monkeypatch.setattr(section_catalog, "ARQUIVO_USUARIO", tmp_path / "perfis_usuario.json")
    monkeypatch.setattr(material_catalog, "ARQUIVO_USUARIO", tmp_path / "materiais_usuario.json")


@pytest.fixture(autouse=True)
def _espelho_remoto_desligado(monkeypatch):
    """Nenhum teste fala com o GitHub de verdade nem herda a configuração de quem roda a suíte."""
    for variavel in (*espelho_remoto.VARIAVEIS, "MECANICA_TOOLKIT_AMBIENTE", VARIAVEL_SENHA):
        monkeypatch.delenv(variavel, raising=False)
    espelho_remoto.redefinir()
    armazenamento.redefinir()
    espelho_remoto.definir_espelho(None)
    yield
    espelho_remoto.redefinir()
    armazenamento.redefinir()


@pytest.fixture
def github_falso():
    """Servidor local que imita a API de conteúdo do GitHub (ver ``github_falso.py``)."""
    servidor = GitHubFalso()
    servidor.iniciar()
    yield servidor
    servidor.parar()


@pytest.fixture
def espelho_github(github_falso) -> EspelhoGitHub:
    """Espelho ligado ao servidor falso: o que o programa gravar aparece em ``github_falso``."""
    espelho = EspelhoGitHub(
        ConfiguracaoGitHub(
            repositorio=github_falso.repositorio,
            token=github_falso.token,
            api=github_falso.url,
        )
    )
    espelho_remoto.definir_espelho(espelho)
    return espelho
