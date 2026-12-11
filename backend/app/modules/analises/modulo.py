from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "analises", "Análises avançadas", "Advanced analyses", "chart", 70,
    (
        ferramenta("analise_estatica", "Static analysis"),
        ferramenta("circulo_mohr", "Mohr’s circle"),
        ferramenta("analise_fadiga", "Fatigue analysis"),
        ferramenta("analise_sensibilidade", "Sensitivity analysis"),
    ),
    dados_do_projeto=("materiais_projeto",),
)
