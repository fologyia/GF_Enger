from app.modules.manifestos import ferramenta, manifesto
from app.schemas.maquinas import TIPOS

MANIFESTO = manifesto(
    "maquinas", "Elementos de máquinas", "Machine elements", "cog", 60,
    (
        ferramenta("assistente_cargas", "Machine part calculations", situacao="disponivel",
                   tipos_documento=(TIPOS["assistente_cargas"],)),
        ferramenta("ajustes_e_tolerancias", "Fits and tolerances", situacao="disponivel",
                   tipos_documento=(TIPOS["ajustes_e_tolerancias"],)),
    ),
    prefixo_api="/api/v1/machines",
    dados_do_projeto=("materiais_projeto",),
)
