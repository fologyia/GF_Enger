from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "termica", "Térmica", "Thermal engineering", "thermometer", 90,
    (
        ferramenta("montador_termico", "Thermal formula builder"),
        ferramenta("montador_processos", "Process formula builder"),
        ferramenta("circuito_fechado", "Closed-loop circuits"),
        ferramenta("calor_no_tempo", "Transient heat transfer"),
    ),
)
