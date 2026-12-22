from app.modules.manifestos import ferramenta, manifesto
from app.schemas.cargas import TIPOS

MANIFESTO = manifesto(
    "cargas", "Cargas e vento", "Loads and wind", "wind", 30,
    (
        ferramenta("cargas_esqueleto", "Frame loads",
                   tipos_documento=(TIPOS["cargas_esqueleto"],), situacao="disponivel"),
        ferramenta("vento_estrutura_aberta", "Wind on open structures",
                   tipos_documento=(TIPOS["vento_estrutura_aberta"],), situacao="disponivel"),
        ferramenta("vento_nbr6123", "Wind on buildings",
                   tipos_documento=(TIPOS["vento_nbr6123"],), situacao="disponivel"),
        ferramenta("plano_cargas", "Load plan",
                   tipos_documento=(TIPOS["plano_cargas"],), situacao="disponivel"),
        ferramenta("casos_carga", "Load cases and combinations",
                   tipos_documento=(TIPOS["casos_carga"],), situacao="disponivel"),
    ),
    prefixo_api="/api/v1/loads",
    dados_do_projeto=("base_tecnica", "componentes", "plano_de_cargas", "casos_carga", "combinacoes_carga"),
    areas=("estruturas_metalicas",),
)
