"""Saúde do serviço e procedência do motor."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.engines import nucleo

router = APIRouter(tags=["sistema"])


@router.get("/system/health")
def saude() -> dict[str, str]:
    return {"situacao": "ok"}


@router.get("/system/engine")
def motor() -> dict[str, Any]:
    """De onde veio o motor de cálculo: commit do GBEnger e sha do manifesto da cópia."""
    return nucleo.procedencia()
