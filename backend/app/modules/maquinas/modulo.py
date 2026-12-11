from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "maquinas", "Elementos de máquinas", "Machine elements", "cog", 60,
    (
        ferramenta("assistente_cargas", "Machine part calculations"),
        ferramenta("ajustes_e_tolerancias", "Fits and tolerances"),
    ),
    dados_do_projeto=("materiais_projeto",),
)
