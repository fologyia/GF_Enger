"""Contrato do pacote de entrega do projeto."""

from typing import Literal

from pydantic import BaseModel

PlanilhaDeEntrega = Literal["lista_de_material", "quadro_fundacoes", "reacoes_nas_bases"]


class ConteudoDaEntrega(BaseModel):
    """As planilhas que acompanham o memorial no ZIP."""

    planilhas: list[PlanilhaDeEntrega]
    #: As que não entram porque o projeto ainda não tem os dados.
    faltam: list[PlanilhaDeEntrega]
    #: Casos do plano de cargas sem resultado: não estão nas planilhas das fundações.
    casos_sem_resultado: list[str]
    itens_sem_peso: int
    reacoes_preliminares: bool
