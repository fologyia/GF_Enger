"""Resultados do SolidWorks Simulation: leitura, verificação, superfície colorida e memorial."""

METODO = "Leitura dos resultados do SolidWorks Simulation por regras fixas"
VERSAO_DO_MOTOR = "2"

from app.calculo.fea.analise import analisar  # noqa: E402  (a análise usa as constantes acima)

__all__ = ["METODO", "VERSAO_DO_MOTOR", "analisar"]
