from app.modules.manifestos import ferramenta, formulas_recebidas, manifesto

MANIFESTO = manifesto(
    "estruturas", "Estruturas", "Structures", "boxes", 20,
    (
        ferramenta("vigas_eixos", "Structures", pt_br="Estruturas", secao="Barras e vigas",
                   tipos_documento=("assembly", "beam"), situacao="disponivel"),
        ferramenta("estudo_secao", "Section study", pt_br="Estudo de seção", secao="Barras e vigas",
                   tipos_documento=("section",), situacao="disponivel"),
        formulas_recebidas("estruturas"),
    ),
    prefixo_api="/api/v1/assemblies",
    dados_do_projeto=("documentos", "variaveis"),
    areas=("estruturas_metalicas",),
)
