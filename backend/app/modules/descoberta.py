"""Descobre pacotes de módulo e registra as rotas que cada um oferece."""

from importlib import import_module
from importlib.util import find_spec
from pkgutil import iter_modules
from typing import Any

from fastapi import Depends, FastAPI

from app import modules
from app.erros import RESPOSTA_DE_ERRO
from app.modules.liberacao import RESPOSTA_DE_BLOQUEIO, exigir_modulo
from app.schemas.modulos import ManifestoDeModulo


def descobrir() -> list[tuple[str, ManifestoDeModulo]]:
    modulos: list[tuple[str, ManifestoDeModulo]] = []
    for pacote in iter_modules(modules.__path__, prefix=f"{modules.__name__}."):
        if not pacote.ispkg or find_spec(f"{pacote.name}.modulo") is None:
            continue
        manifesto = import_module(f"{pacote.name}.modulo").MANIFESTO
        if not isinstance(manifesto, ManifestoDeModulo) or manifesto.id != pacote.name.rsplit(".", 1)[-1]:
            raise ValueError(f"Manifesto inválido em {pacote.name}.modulo.")
        modulos.append((pacote.name, manifesto))
    return sorted(modulos, key=lambda item: (item[1].ordem, item[1].id))


def registrar_modulos(app: FastAPI) -> None:
    modulos = descobrir()
    app.state.catalogo_de_modulos = tuple(manifesto for _, manifesto in modulos)
    for pacote, manifesto in modulos:
        if find_spec(f"{pacote}.api") is not None:
            api = import_module(f"{pacote}.api")
            respostas: dict[int | str, dict[str, Any]] = {"4XX": RESPOSTA_DE_ERRO}
            if manifesto.id != "plataforma":
                respostas["403"] = RESPOSTA_DE_BLOQUEIO
            publico = getattr(api, "router_publico", None)
            if publico is not None:
                app.include_router(publico, prefix="/api/v1", responses=respostas)
            app.include_router(
                api.router, prefix="/api/v1",
                dependencies=[Depends(exigir_modulo(manifesto.id))], responses=respostas,
            )
