from app.modules.manifestos import ferramenta, manifesto
from app.schemas.resultados_fea import FEA_STUDY

#: Um serviço à parte: a peça sai do SolidWorks, é verificada na tela dela e vira memorial.
MANIFESTO = manifesto(
    "pecas", "Análise de peças", "Part analysis", "scan", 65,
    (
        ferramenta("resultados_solidworks", "SolidWorks results", pt_br="Resultados do SolidWorks",
                   secao="Análise de peças", situacao="disponivel", tipos_documento=(FEA_STUDY,),
                   outros_nomes=("Análise de peças", "Part analysis", "Elementos finitos", "Finite elements", "FEA", "Simulation")),
    ),
    prefixo_api="/api/v1/part-analysis",
    dados_do_projeto=("materiais_projeto",),
    areas=("pecas",),
)
