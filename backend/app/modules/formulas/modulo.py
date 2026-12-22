from app.modules.manifestos import ferramenta, manifesto

#: Fórmulas de qualquer assunto, digitadas ou coladas, que se enviam às áreas que vão usá-las.
MANIFESTO = manifesto(
    "formulas", "Fórmulas", "Formulas", "variable", 15,
    (
        ferramenta("formulas_de_artigos", "Article formulas", pt_br="Fórmulas de artigos", secao="Fórmulas",
                   situacao="disponivel"),
        ferramenta("formulas_recebidas", "Received formulas", pt_br="Fórmulas recebidas", secao="Fórmulas",
                   situacao="disponivel"),
    ),
    prefixo_api="/api/v1/formulas/articles",
    areas=("formulas",),
)
