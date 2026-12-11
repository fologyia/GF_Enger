from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "cargas", "Cargas e vento", "Loads and wind", "wind", 30,
    (
        ferramenta("cargas_esqueleto", "Frame loads"),
        ferramenta("vento_estrutura_aberta", "Wind on open structures"),
        ferramenta("vento_nbr6123", "Wind on buildings"),
        ferramenta("plano_cargas", "Load plan"),
        ferramenta("casos_carga", "Load cases and combinations"),
    ),
    dados_do_projeto=("base_tecnica", "componentes"),
)
