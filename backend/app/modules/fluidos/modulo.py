from app.modules.manifestos import ferramenta, formulas_recebidas, manifesto
from app.schemas.fluidos import REDE, TANQUES

MANIFESTO = manifesto(
    "fluidos", "Fluidos", "Fluids", "droplet", 80,
    (
        ferramenta("montador_fluidos", "Fluid formula builder", situacao="disponivel"),
        ferramenta("rede_de_tubos", "Pipe networks", tipos_documento=(REDE,), situacao="disponivel"),
        ferramenta("tanques_e_linhas", "Transient tanks and pipelines", tipos_documento=(TANQUES,), situacao="disponivel"),
        formulas_recebidas("fluidos"),
    ),
    areas=("fluidos_termica",),
)
