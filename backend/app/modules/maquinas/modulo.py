from app.modules.manifestos import ferramenta, formulas_recebidas, manifesto
from app.schemas.juntas import BOLTED_JOINT
from app.schemas.maquinas import TIPOS

MANIFESTO = manifesto(
    "maquinas", "Elementos de máquinas", "Machine elements", "cog", 60,
    (
        ferramenta("assistente_cargas", "Machine part calculations", situacao="disponivel",
                   tipos_documento=(TIPOS["assistente_cargas"],)),
        ferramenta("ajustes_e_tolerancias", "Fits and tolerances", situacao="disponivel",
                   tipos_documento=(TIPOS["ajustes_e_tolerancias"],)),
        ferramenta("juntas_aparafusadas", "Bolted joints", pt_br="Juntas aparafusadas",
                   secao="Elementos de máquinas", situacao="disponivel", tipos_documento=(BOLTED_JOINT,)),
        formulas_recebidas("maquinas"),
    ),
    prefixo_api="/api/v1/machines",
    dados_do_projeto=("materiais_projeto",),
    areas=("maquinas",),
)
