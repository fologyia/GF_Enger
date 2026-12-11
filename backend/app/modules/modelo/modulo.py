from app.modules.manifestos import ferramenta, manifesto

MANIFESTO = manifesto(
    "modelo", "Modelo estrutural", "Structural model", "box", 40,
    (
        ferramenta("origem_do_modelo", "Model source"),
        ferramenta("enviar_do_robot", "Import from Robot"),
        ferramenta("esforcos_modelo", "Model forces"),
        ferramenta("reacoes_nas_bases", "Base reactions"),
        ferramenta("nomes_das_barras", "Member names"),
        ferramenta("colunas_do_modelo", "Model columns"),
        ferramenta("sensores_do_modelo", "Model sensors"),
        ferramenta("modelo_3d", "3D model", situacao="disponivel"),
        ferramenta("lista_de_material", "Bill of materials"),
    ),
    dados_do_projeto=("base_tecnica", "plano_de_cargas", "combinacoes_carga"),
)
