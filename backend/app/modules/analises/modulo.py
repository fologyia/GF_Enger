from app.modules.manifestos import ferramenta, manifesto
from app.schemas.analises import TIPOS
from app.schemas.resultados_fea import FEA_STUDY

MANIFESTO = manifesto(
    "analises", "Análises avançadas", "Advanced analyses", "chart", 70,
    (
        ferramenta("analise_estatica", "Static analysis", situacao="disponivel",
                   tipos_documento=(TIPOS["analise_estatica"],)),
        ferramenta("circulo_mohr", "Mohr’s circle", situacao="disponivel",
                   tipos_documento=(TIPOS["circulo_mohr"],)),
        ferramenta("analise_fadiga", "Fatigue analysis", situacao="disponivel",
                   tipos_documento=(TIPOS["analise_fadiga"],)),
        ferramenta("analise_sensibilidade", "Sensitivity analysis", situacao="disponivel",
                   tipos_documento=(TIPOS["analise_sensibilidade"],)),
        ferramenta("resultados_solidworks", "SolidWorks results", pt_br="Resultados do SolidWorks",
                   secao="Análises avançadas", situacao="disponivel", tipos_documento=(FEA_STUDY,)),
    ),
    prefixo_api="/api/v1/analysis",
    dados_do_projeto=("materiais_projeto",),
    areas=("estruturas_metalicas", "maquinas"),
)
