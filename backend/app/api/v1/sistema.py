"""Saúde do serviço e procedência do motor."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app import registro
from app.calculo import nucleo
from app.config import settings
from app.dependencias_de_conta import Administrador

router = APIRouter(tags=["sistema"])
router_publico = APIRouter(tags=["sistema"])


@router_publico.get("/system/health")
def saude() -> dict[str, str]:
    return {"situacao": "ok"}


@router.get("/system/engine")
def motor() -> dict[str, Any]:
    """De onde veio o motor de cálculo: commit do GBEnger e sha do manifesto da cópia."""
    return nucleo.procedencia()


@router.get("/system/log")
def ultimas_linhas_do_registro(_admin: Administrador, linhas: int = 200) -> dict[str, Any]:
    """O fim do registro do servidor (para anexar a um relato de problema) e onde fica o arquivo."""
    pasta = settings.obter().data_dir
    return {"arquivo": str(registro.arquivo(pasta)), "linhas": registro.fim(pasta, max(1, min(linhas, 2000)))}
