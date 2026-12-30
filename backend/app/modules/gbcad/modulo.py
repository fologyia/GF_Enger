from app.modules.manifestos import ferramenta, manifesto
from app.schemas.gbcad import GBCAD_PART

#: Desenho 3D paramétrico de peças. A simulação por elementos finitos entra nas próximas etapas (documentation/plano_gb_cad.md).
MANIFESTO = manifesto(
    "gbcad", "GB CAD", "GB CAD", "box", 66,
    (
        ferramenta("desenho_de_pecas", "3D part design", pt_br="Desenho de peças em 3D", secao="GB CAD", situacao="disponivel",
                   tipos_documento=(GBCAD_PART,),
                   outros_nomes=("GB CAD", "CAD 3D", "Modelagem de sólidos", "Solid modeling", "Extrusão", "Extrude", "STEP")),
    ),
    prefixo_api="/api/v1/gbcad",
    areas=("gbcad",),
)
