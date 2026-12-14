from app.modules.manifestos import ferramenta, manifesto
from app.schemas.metalica import COLUNA, CONTENCAO, VIGA_DE_PISO
from app.schemas.verificacoes_metalicas import TIPOS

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
        ferramenta("contencao_lateral", "Lateral restraints", tipos_documento=(CONTENCAO,), situacao="disponivel"),
        ferramenta("aberturas_alma", "Web openings"),
        ferramenta("tercas", "Purlins and girts"),
        ferramenta("ligacoes_estruturais", "Structural connections", situacao="disponivel",
                   tipos_documento=(TIPOS["ligacoes_estruturais"],)),
        ferramenta("projeto_parafusos", "Bolt design", situacao="disponivel",
                   tipos_documento=(TIPOS["projeto_parafusos"],)),
        ferramenta("emenda_pilar", "Column splices", situacao="disponivel", tipos_documento=(TIPOS["emenda_pilar"],)),
        ferramenta("ligacao_rigida", "Beam-to-column moment connections", situacao="disponivel",
                   tipos_documento=(TIPOS["ligacao_rigida"],)),
        ferramenta("nos_tubulares", "Tubular truss joints", situacao="disponivel",
                   tipos_documento=(TIPOS["nos_tubulares"],)),
        ferramenta("ligacao_contraventamento", "Bracing connections", situacao="disponivel",
                   tipos_documento=(TIPOS["ligacao_contraventamento"],)),
        ferramenta("placa_de_base", "Base plates", situacao="disponivel", tipos_documento=(TIPOS["placa_de_base"],)),
        ferramenta("fadiga_estrutural", "Structural fatigue", situacao="disponivel",
                   tipos_documento=(TIPOS["fadiga_estrutural"],)),
        ferramenta("incendio", "Structural fire design", situacao="disponivel",
                   tipos_documento=(TIPOS["incendio"],)),
    ),
    prefixo_api="/api/v1/steel",
    dados_do_projeto=("base_tecnica", "materiais_projeto", "esforcos_do_modelo", "combinacoes_carga"),
)
