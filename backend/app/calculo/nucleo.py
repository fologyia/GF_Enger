"""Acesso ao núcleo copiado do GBEnger (``backend/core``).

* Procedência: commit de origem e sha256 do manifesto (``migration/manifesto_nucleo.json``),
  anexados a toda resposta de cálculo.
* Trava: as chamadas que acessam estado compartilhado do motor usam a mesma trava reentrante
  (ADR 0001 e ADR 0007).
* Catálogos do usuário: os caminhos são atributos dos módulos do núcleo
  (``section_catalog.ARQUIVO_USUARIO`` e outros). ``preparar`` os aponta para a pasta de dados do
  Studio — o mesmo mecanismo que o ``conftest.py`` do original usa — sem editar o núcleo.
"""

from __future__ import annotations

import hashlib
import json
import threading
from collections.abc import Callable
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


def executar[**P, T](funcao: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """Executa na mesma trava usada pelos adaptadores que acessam estado do motor. O catálogo de perfis é lido
    uma vez por conta: verificar um modelo o consulta milhares de vezes, e cada consulta ia ao disco."""
    with TRAVA:
        preparar()
        from core import section_catalog

        with section_catalog.catalogo_estavel():
            return funcao(*args, **kwargs)


def marca_dos_catalogos() -> tuple[tuple[int, int], ...]:
    """Muda quando alguém salva um perfil, uma seção ou um material: entra na chave dos caches que leem o
    catálogo pelo nome. Sem ela, a seção salva de novo com o mesmo nome continuava valendo a antiga."""
    from core import material_catalog, section_catalog

    def marca(caminho: Path) -> tuple[int, int]:
        try:
            lido = Path(caminho).stat()
        except OSError:
            return (0, 0)
        return (lido.st_mtime_ns, lido.st_size)

    with TRAVA:
        preparar()
        return (marca(section_catalog.ARQUIVO_USUARIO), marca(material_catalog.ARQUIVO_USUARIO))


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
    # Os blocos e modelos do Studio (parafuso, solda, barras), fora do núcleo copiado.
    from app.calculo.formulas import pecas_do_studio
    from app.calculo.formulas.artigos import blocos as formulas_de_artigos
    from app.calculo.formulas.artigos import relatorio_do_motor

    pecas_do_studio.registrar()
    formulas_de_artigos.registrar()
    relatorio_do_motor.ensinar()
    _preparado = True

