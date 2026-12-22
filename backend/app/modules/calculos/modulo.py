from app.modules.manifestos import ferramenta, manifesto

#: Contas rápidas de qualquer assunto, com matriz de estudo e tabela, no lugar de uma planilha.
MANIFESTO = manifesto(
    "calculos", "Cálculos", "Calculations", "calculator", 17,
    (
        ferramenta("cadernos", "Notebooks", pt_br="Cadernos", secao="Cálculos", situacao="disponivel"),
    ),
    prefixo_api="/api/v1/notebooks",
    areas=("calculos",),
)
