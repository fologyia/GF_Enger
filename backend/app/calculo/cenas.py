"""Adapta as primitivas tridimensionais e o PNG do núcleo para o Studio."""

from typing import cast

from app.schemas.cenas import CenaEmJson, CenaParaVisualizar, PedidoDeFigura3D, Varredura
from core import cena_3d as c3
from core import cena_3d_png, memorial_trecho


def exemplo() -> c3.Cena:
    """Uma cena pequena para inspecionar perfis, cargas, apoios e rótulos."""
    esquinas = ((0., 0., 3.2), (6., 0., 3.2), (6., 4., 3.2), (0., 4., 3.2))
    bases = tuple((x, y, 0.) for x, y, _ in esquinas)
    pilar = c3.Secao(c3.FORMA_I, 0.24, 0.18, 0.012, 0.018)
    viga = c3.Secao(c3.FORMA_U, 0.28, 0.11, 0.012, 0.018)
    barras = [
        c3.BarraCena(f"Pilar P{i}", a, b, pilar, cor="#3f6fb5", grupo="Pilares")
        for i, (a, b) in enumerate(zip(bases, esquinas, strict=True), 1)
    ]
    barras += [
        c3.BarraCena(f"Viga V{i}", a, b, viga, cor="#287969", grupo="Vigas")
        for i, (a, b) in enumerate(zip(esquinas, (*esquinas[1:], esquinas[0]), strict=True), 1)
    ]
    chao_do_painel = tuple((x, y, z + 0.16) for x, y, z in esquinas)
    return c3.Cena(
        barras=tuple(barras),
        paineis=(c3.PainelCena("Piso", chao_do_painel, grupo="Painéis"),),
        setas=(
            c3.SetaCena((3., 0., 3.2), (0., 0., -12.), "12 kN"),
            c3.SetaCena(bases[1], (0., 0., 12.), "12 kN", "#4778bc", reacao=True),
        ),
        distribuidas=(c3.CargaDistribuidaCena(esquinas[0], esquinas[3], (0., 0., -3.), "3 kN/m"),),
        apoios=tuple(c3.ApoioCena(base, c3.APOIO_ARTICULADO) for base in bases),
        textos=(c3.TextoCena((6., 4., 3.45), "Cota +3,20 m"),),
        titulo="Plataforma de exemplo",
        subtitulo="Perfis, apoios e cargas ilustrativas",
        legenda=(("#3f6fb5", "Pilares"), ("#287969", "Vigas"), ("#d4760a", "Cargas"), ("#4778bc", "Reações")),
        eixo_vertical_do_modelo="Z",
    )


def preparar(cena: c3.Cena) -> CenaParaVisualizar:
    cena, avisos = c3._limpar(cena)
    perfis: list[list[c3.Ponto2]] = []
    por_secao: dict[c3.Secao, int] = {}
    varreduras: list[Varredura | None] = []
    for barra in cena.barras:
        if barra.secao is None:
            varreduras.append(None)
            continue
        if barra.secao not in por_secao:
            por_secao[barra.secao] = len(perfis)
            perfis.append(barra.secao.contorno())
        u = c3._unitario(c3._sub(barra.fim, barra.inicio))
        assert u is not None  # _limpar já retirou os eixos degenerados
        mesa, alma = c3._base_da_secao(u, barra.alma)
        varreduras.append(Varredura(perfil=por_secao[barra.secao], mesa=mesa, alma=alma))
    return CenaParaVisualizar(
        cena=CenaEmJson.model_validate(c3.cena_para_dicionario(cena)),
        perfis=perfis, varreduras=varreduras,
        normais_dos_paineis=[c3.normal_da_face(painel.pontos) for painel in cena.paineis],
        eixos=list(c3.eixos_do_modelo(cena.eixo_vertical_do_modelo)),
        vistas=[(n, a, e) for n, (a, e) in c3.VISTAS.items()], avisos=avisos,
    )


def importar(dados: CenaEmJson) -> CenaParaVisualizar:
    return preparar(c3.cena_de_dicionario(dados.model_dump()))


def word(pedido: PedidoDeFigura3D) -> bytes:
    cena = c3.cena_de_dicionario(pedido.cena.model_dump())
    azimute, elevacao = c3.VISTAS[c3.VISTA_ISOMETRICA]
    desenho = c3.projetar(
        cena, azimute=pedido.azimute if pedido.azimute is not None else azimute,
        elevacao=pedido.elevacao if pedido.elevacao is not None else elevacao,
    )
    trecho = memorial_trecho.Trecho()
    trecho.titulo(cena.titulo or "Modelo em 3D")
    if cena.subtitulo:
        trecho.paragrafo(cena.subtitulo)
    trecho.figura(cena_3d_png.png_da_cena(desenho), "Vista do modelo em 3D.")
    for aviso in desenho.avisos:
        trecho.paragrafo(aviso)
    return cast(bytes, trecho.bytes())
