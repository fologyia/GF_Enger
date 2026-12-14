from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "fluidos", "Fluidos", "Fluids", "droplet", 80,
    (
        ferramenta("montador_fluidos", "Fluid formula builder", situacao="disponivel"),
        ferramenta("rede_de_tubos", "Pipe networks"),
        ferramenta("tanques_e_linhas", "Transient tanks and pipelines"),
    ),
)
