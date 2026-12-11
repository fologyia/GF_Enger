from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "estruturas", "Estruturas", "Structures", "boxes", 20,
    (
        ferramenta("vigas_eixos", "Structures", pt_br="Estruturas", secao="Barras e vigas",
                   tipos_documento=("assembly", "beam"), situacao="disponivel"),
    ),
    prefixo_api="/api/v1/assemblies",
    dados_do_projeto=("documentos", "variaveis"),
)
