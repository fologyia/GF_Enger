from app.modules.manifestos import ferramenta, formulas_recebidas, manifesto
from app.schemas.termica import CALOR, CIRCUITO

MANIFESTO = manifesto(
    "termica", "Térmica", "Thermal engineering", "thermometer", 90,
    (
        ferramenta("montador_termico", "Thermal formula builder", situacao="disponivel"),
        ferramenta("montador_processos", "Process formula builder", situacao="disponivel"),
        ferramenta("circuito_fechado", "Closed-loop circuits", tipos_documento=(CIRCUITO,), situacao="disponivel"),
        ferramenta("calor_no_tempo", "Transient heat transfer", tipos_documento=(CALOR,), situacao="disponivel"),
        formulas_recebidas("termica"),
    ),
    areas=("fluidos_termica",),
)
