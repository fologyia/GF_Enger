"""Acesso ao núcleo copiado do GBEnger (``backend/core``).

* Procedência: commit de origem e sha256 do manifesto (``migration/manifesto_nucleo.json``),
  anexados a toda resposta de cálculo.
* Trava: partes do núcleo guardam estado global sem proteção entre threads (o registro de
  esboços de ``core.montador_secoes`` e os ``lru_cache``). Na fase 1 toda chamada ao motor passa
  por uma trava única (ADR 0001).
* Catálogos do usuário: os caminhos são atributos dos módulos do núcleo
  (``section_catalog.ARQUIVO_USUARIO`` e outros). ``preparar`` os aponta para a pasta de dados do
  Studio — o mesmo mecanismo que o ``conftest.py`` do original usa — sem editar o núcleo.
"""

from __future__ import annotations

import hashlib
import json
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import settings

RAIZ_DO_BACKEND = Path(__file__).resolve().parents[2]
MANIFESTO = RAIZ_DO_BACKEND.parent / "migration" / "manifesto_nucleo.json"

TRAVA = threading.RLock()


@lru_cache
def procedencia() -> dict[str, Any]:
    """De onde veio o motor que fez a conta."""
    commit = "desconhecido"
    sha = ""
    if MANIFESTO.exists():
        conteudo = MANIFESTO.read_bytes()
        sha = hashlib.sha256(conteudo).hexdigest()
        commit = json.loads(conteudo)["origem"]["commit"]
    return {
        "repositorio": "fologyia/engenering",
        "commit_nucleo": commit,
        "sha_manifesto": sha,
        "versao_app": settings.VERSAO_DO_APP,
    }


_preparado = False


def preparar() -> None:
    """Carrega o motor e redireciona os catálogos do usuário para a pasta do Studio."""
    global _preparado
    if _preparado:
        return
    from core import (
        material_catalog,
        montador_conjuntos,
        montador_modelos,  # noqa: F401  (registra os blocos de pino, chapa e desenho)
        section_catalog,
    )

    pasta = settings.obter().data_dir / "catalogos"
    pasta.mkdir(parents=True, exist_ok=True)
    section_catalog.ARQUIVO_USUARIO = pasta / "perfis_usuario.json"
    material_catalog.ARQUIVO_USUARIO = pasta / "materiais_usuario.json"
    montador_conjuntos.ARQUIVO_USUARIO = pasta / "conjuntos_usuario.json"
    _preparado = True


def esquecer_contas() -> None:
    """Contorno do defeito 2: o ``lru_cache`` de ``core.montador.montar`` guarda a montagem pelo
    grafo, que só tem o nome da seção ou do material. Depois de regravar um catálogo, a conta
    tem que ser refeita. Não muda o núcleo: só esvazia o cache dele.
    """
    from core import montador as mt

    mt.montar.cache_clear()
