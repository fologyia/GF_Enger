from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "calculo", "Cálculo e desenho", "Calculation and drawing", "sigma", 10,
    (
        ferramenta("montador_formulas", "Formula builder", tipos_documento=("formula",), situacao="disponivel"),
        ferramenta("analise_sobre_desenho", "Drawing analysis", pt_br="Análise sobre desenho",
                   tipos_documento=("drawing",), situacao="disponivel"),
    ),
    prefixo_api="/api/v1/formulas",
    dados_do_projeto=("documentos", "variaveis"),
    areas=("maquinas", "formulas"),
)
