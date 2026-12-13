from app.modules.manifestos import ferramenta, manifesto
from app.schemas.metalica import COLUNA, VIGA_DE_PISO

MANIFESTO = manifesto(
    "metalica", "Estrutura metálica", "Steel structures", "building", 50,
    (
        ferramenta("viga_de_piso", "Floor beams", tipos_documento=(VIGA_DE_PISO,), situacao="disponivel"),
        ferramenta("flambagem_colunas", "Column buckling", tipos_documento=(COLUNA,), situacao="disponivel"),
        ferramenta("contraventamento_estrutura", "Bracing"),
        ferramenta("degrau_escada", "Grating stairs"),
        ferramenta("escada_marinheiro", "Fixed ladders"),
        ferramenta("estruturas_aco", "Members, trusses and frames"),
        ferramenta("forcas_localizadas", "Concentrated web forces"),
        ferramenta("monovia", "Monorail beams"),
        ferramenta("viga_mista", "Composite beams"),
        ferramenta("contencao_lateral", "Lateral restraints"),
        ferramenta("aberturas_alma", "Web openings"),
        ferramenta("tercas", "Purlins and girts"),
        ferramenta("ligacoes_estruturais", "Structural connections"),
        ferramenta("projeto_parafusos", "Bolt design"),
        ferramenta("emenda_pilar", "Column splices"),
        ferramenta("ligacao_rigida", "Beam-to-column moment connections"),
        ferramenta("nos_tubulares", "Tubular truss joints"),
        ferramenta("ligacao_contraventamento", "Bracing connections"),
        ferramenta("placa_de_base", "Base plates"),
        ferramenta("fadiga_estrutural", "Structural fatigue"),
        ferramenta("incendio", "Structural fire design"),
    ),
    prefixo_api="/api/v1/steel",
    dados_do_projeto=("base_tecnica", "materiais_projeto", "esforcos_do_modelo", "combinacoes_carga"),
)
