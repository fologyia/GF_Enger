"""A hora que vai para a tela, sempre com o fuso."""

from datetime import UTC, datetime
from typing import Annotated

from pydantic import AfterValidator


def _em_utc(valor: datetime) -> datetime:
    return valor.replace(tzinfo=UTC) if valor.tzinfo is None else valor.astimezone(UTC)


#: O SQLite guarda a hora em UTC mas a devolve sem o fuso; sem ele, a tela a leria como hora local.
Instante = Annotated[datetime, AfterValidator(_em_utc)]
