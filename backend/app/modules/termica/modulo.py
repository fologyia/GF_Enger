from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "termica", "Térmica", "Thermal engineering", "thermometer", 90,
    (
        ferramenta("montador_termico", "Thermal formula builder", situacao="disponivel"),
        ferramenta("montador_processos", "Process formula builder", situacao="disponivel"),
        ferramenta("circuito_fechado", "Closed-loop circuits"),
        ferramenta("calor_no_tempo", "Transient heat transfer"),
    ),
)
