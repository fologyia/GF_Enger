from app.modules.manifestos import ferramenta, manifesto
from app.schemas.modelo import TIPO_MODELO, TIPOS_RESULTADO

MANIFESTO = manifesto(
    "modelo", "Modelo estrutural", "Structural model", "box", 40,
    (
        ferramenta("origem_do_modelo", "Model source", tipos_documento=(TIPO_MODELO,), situacao="disponivel"),
        ferramenta("enviar_do_robot", "Import from Robot", situacao="disponivel"),
        ferramenta("rodar_no_solidworks", "Run in SolidWorks", pt_br="Rodar no SolidWorks", secao="Envio dos dados",
                   situacao="disponivel"),
        ferramenta("esforcos_modelo", "Model forces", tipos_documento=(TIPOS_RESULTADO["esforcos_modelo"],),
                   situacao="disponivel"),
        ferramenta("nomes_das_barras", "Member names", situacao="disponivel"),
        ferramenta("colunas_do_modelo", "Model columns", tipos_documento=(TIPOS_RESULTADO["colunas_do_modelo"],),
                   situacao="disponivel"),
        ferramenta("reacoes_nas_bases", "Base reactions", tipos_documento=(TIPOS_RESULTADO["reacoes_nas_bases"],),
                   situacao="disponivel"),
        ferramenta("sensores_do_modelo", "Model sensors", tipos_documento=(TIPOS_RESULTADO["sensores_do_modelo"],),
                   situacao="disponivel"),
        ferramenta("modelo_3d", "3D model", tipos_documento=(TIPOS_RESULTADO["modelo_3d"],), situacao="disponivel"),
        ferramenta("lista_de_material", "Bill of materials", tipos_documento=(TIPOS_RESULTADO["lista_de_material"],),
                   situacao="disponivel"),
    ),
    dados_do_projeto=("base_tecnica", "plano_de_cargas", "combinacoes_carga", TIPO_MODELO),
    areas=("estruturas_metalicas",),
)
