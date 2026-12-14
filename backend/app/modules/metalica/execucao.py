"""A execução das contas da Estrutura metálica pelas rotas."""

from collections.abc import Callable

from fastapi import HTTPException

from app.calculo import nucleo


def executar[**P, T](fn: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """Os erros de entrada do motor vão inteiros para a tela, em português, como na página original."""
    try:
        return nucleo.executar(fn, *args, **kwargs)
    except ValueError as erro:
        raise HTTPException(422, str(erro)) from erro
