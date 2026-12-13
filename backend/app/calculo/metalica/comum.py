"""O que as ferramentas da Estrutura metálica repetem: números para o JSON e a linha da tabela."""

import math
from typing import Any

from app.schemas import metalica as s


def numero(valor: float | None) -> s.Numero:
    """Como a tabela do original: sem número, "—"; infinito, "∞" (o JSON não leva infinito)."""
    if valor is None or math.isnan(valor):
        return None
    if math.isinf(valor):
        return "∞" if valor > 0 else "−∞"
    return valor


def linha_de_verificacao(v: Any) -> s.LinhaDeVerificacao:
    """Uma ``core.verificacao.Verificacao`` nas oito colunas da tabela do original."""
    return s.LinhaDeVerificacao(
        nome=v.nome, solicitante=numero(v.solicitante), resistente=numero(v.resistente),
        unidade=v.unidade, referencia=v.referencia, formula=v.formula, status=v.status,
        aproveitamento=numero(v.aproveitamento), tipo=v.tipo, obrigatoria=v.obrigatoria,
    )
