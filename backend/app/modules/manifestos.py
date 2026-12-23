"""Construção de manifestos a partir dos nomes e seções do menu original."""

from app.calculo.metadados_de_navegacao import PAGINAS
from app.schemas.modulos import (
    AreaDaPlataforma,
    AreaDeTrabalho,
    FerramentaDoModulo,
    ManifestoDeModulo,
    SituacaoDaFerramenta,
    TituloDeModulo,
)


def ferramenta(
    id: str,
    en: str,
    *,
    pt_br: str | None = None,
    secao: str | None = None,
    outros_nomes: tuple[str, ...] = (),
    tipos_documento: tuple[str, ...] = (),
    situacao: SituacaoDaFerramenta = "planejado",
    area: AreaDaPlataforma | None = None,
) -> FerramentaDoModulo:
    original = PAGINAS.get(id)
    if original is None and (pt_br is None or secao is None):
        raise ValueError(f"A ferramenta {id!r} precisa de título e seção.")
    titulo_original = original.titulo if original else ""
    titulo = pt_br if pt_br is not None else titulo_original
    outros_nomes = (*(original.outros_nomes if original else ()), *outros_nomes)
    if original and titulo != titulo_original:
        outros_nomes = (titulo_original, *outros_nomes)
    return FerramentaDoModulo(
        id=id,
        titulo=TituloDeModulo(pt_br=titulo, en=en),
        secao=secao or (original.secao if original else ""),
        outros_nomes=outros_nomes,
        tipos_documento=tipos_documento,
        situacao=situacao,
        area=area,
    )


def formulas_recebidas(area: str) -> FerramentaDoModulo:
    """A ferramenta que mostra, num módulo, as fórmulas que o módulo Fórmulas enviou para ele."""
    return ferramenta(f"formulas_recebidas_{area}", "Received formulas", pt_br="Fórmulas recebidas",
                      secao="Fórmulas", situacao="disponivel")


def manifesto(
    id: str,
    pt_br: str,
    en: str,
    icone: str,
    ordem: int,
    ferramentas: tuple[FerramentaDoModulo, ...],
    *,
    prefixo_api: str | None = None,
    dados_do_projeto: tuple[str, ...] = (),
    areas: tuple[AreaDeTrabalho, ...] = (),
) -> ManifestoDeModulo:
    situacoes = {f.situacao for f in ferramentas}
    situacao: SituacaoDaFerramenta = "em_migracao"
    if situacoes == {"disponivel"}:
        situacao = "disponivel"
    elif not situacoes or situacoes == {"planejado"}:
        situacao = "planejado"
    return ManifestoDeModulo(
        id=id, titulo=TituloDeModulo(pt_br=pt_br, en=en), icone=icone, ordem=ordem, situacao=situacao,
        prefixo_api=prefixo_api or f"/api/v1/{id}", dados_do_projeto=dados_do_projeto,
        areas=areas, ferramentas=ferramentas,
    )
