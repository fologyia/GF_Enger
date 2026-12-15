"""Figura do memorial: vista XY do grupo, curvas da junta e diagrama de fadiga, desenhadas com Pillow.

A tela desenha as mesmas figuras em SVG a partir do mesmo ``ResultadoDaJunta``; aqui sai o PNG do Word.
"""

import functools
from io import BytesIO
from math import hypot

from PIL import Image, ImageDraw, ImageFont

from app.schemas import juntas as s

_LARGURA, _ALTURA = 520, 420
_FUNDO, _EIXO, _TEXTO = (255, 255, 255), (150, 150, 150), (30, 30, 30)
_AZUL, _VERMELHO, _VERDE, _LARANJA = (31, 95, 190), (200, 50, 50), (40, 140, 80), (220, 130, 20)


_FONTES = ("segoeui.ttf", "arial.ttf", "calibri.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf", "NotoSans-Regular.ttf")


@functools.cache
def _fonte(tamanho: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    """TrueType do sistema (a embutida não desenha acentos nem letras gregas)."""
    for nome in _FONTES:
        try:
            return ImageFont.truetype(nome, tamanho)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=tamanho)
    except TypeError:  # pragma: no cover - Pillow antigo
        return ImageFont.load_default()


def _painel_xy(r: s.ResultadoDaJunta, d: ImageDraw.ImageDraw, ox: int) -> None:
    f, fp = _fonte(13), _fonte(11)
    d.text((ox + 8, 6), "Vista XY do grupo", fill=_TEXTO, font=f)
    if not r.grupo or not r.grupo.parafusos:
        return
    xs = [p.x_mm for p in r.grupo.parafusos]
    ys = [p.y_mm for p in r.grupo.parafusos]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    span = max(max(xs) - min(xs), max(ys) - min(ys), 50.0) * 1.6
    escala = (_LARGURA - 60) / span

    def pt(x: float, y: float) -> tuple[float, float]:
        return ox + _LARGURA / 2 + (x - cx) * escala, 40 + (_ALTURA - 80) / 2 - (y - cy) * escala

    d.rectangle([ox + 4, 30, ox + _LARGURA - 4, _ALTURA - 40], outline=_EIXO)
    raio = max(5.0, (r.geometria.d_mm if r.geometria else 12.0) * escala / 2)
    gx, gy = pt(r.grupo.xc_mm, r.grupo.yc_mm)
    d.line([gx - 10, gy, gx + 10, gy], fill=_VERDE, width=1)
    d.line([gx, gy - 10, gx, gy + 10], fill=_VERDE, width=1)
    d.text((gx + 6, gy + 4), "G", fill=_VERDE, font=fp)
    caso = r.curvas.caso if r.curvas and r.curvas.caso else (r.por_parafuso[0].caso if r.por_parafuso else "")
    linhas = {x.parafuso: x for x in r.por_parafuso if x.caso == caso}
    maior = max((x.V_N for x in linhas.values()), default=0.0)
    for p in r.grupo.parafusos:
        x, y = pt(p.x_mm, p.y_mm)
        critico = p.id == r.parafuso_critico
        d.ellipse([x - raio, y - raio, x + raio, y + raio], outline=_VERMELHO if critico else _AZUL, width=2)
        d.text((x + raio + 2, y - raio - 12), p.id, fill=_TEXTO, font=fp)
        linha = linhas.get(p.id)
        if linha and maior > 0 and linha.V_N > 0:
            comp = 55 * linha.V_N / maior
            ux, uy = linha.Vx_dir_N + linha.Vx_sec_N, linha.Vy_dir_N + linha.Vy_sec_N
            n = hypot(ux, uy) or 1.0
            x2, y2 = x + comp * ux / n, y - comp * uy / n
            d.line([x, y, x2, y2], fill=_LARANJA, width=2)
            d.ellipse([x2 - 2, y2 - 2, x2 + 2, y2 + 2], fill=_LARANJA)
    d.text((ox + 8, _ALTURA - 34), "Setas: cisalhamento resultante por parafuso (caso: " + caso + ")",
           fill=_TEXTO, font=fp)


def _eixos(d: ImageDraw.ImageDraw, ox: int, titulo: str, rx: str, ry: str) -> tuple[int, int, int, int]:
    f, fp = _fonte(13), _fonte(11)
    esq, topo, dir_, base = ox + 54, 44, ox + _LARGURA - 18, _ALTURA - 52
    d.text((ox + 8, 6), titulo, fill=_TEXTO, font=f)
    d.line([esq, topo, esq, base, dir_, base], fill=_TEXTO, width=1)
    d.text((dir_ - 60, base + 8), rx, fill=_TEXTO, font=fp)
    d.text((ox + 8, topo - 14), ry, fill=_TEXTO, font=fp)
    return esq, topo, dir_, base


def _painel_curvas(r: s.ResultadoDaJunta, d: ImageDraw.ImageDraw, ox: int) -> None:
    fp = _fonte(11)
    esq, topo, dir_, base = _eixos(d, ox, "Fb(P) e Fclamp(P) do parafuso crítico", "P (kN)", "Força (kN)")
    c = r.curvas
    if c is None or not c.P_N:
        return
    pmax = max(c.P_N) or 1.0
    fmax = max(max(c.Fb_N), max(c.Fclamp_N), c.Fi_N) or 1.0

    def pt(p: float, f: float) -> tuple[float, float]:
        return esq + (dir_ - esq) * p / pmax, base - (base - topo) * f / fmax

    d.line([pt(p, f) for p, f in zip(c.P_N, c.Fb_N, strict=True)], fill=_AZUL, width=2)
    d.line([pt(p, f) for p, f in zip(c.P_N, c.Fclamp_N, strict=True)], fill=_VERDE, width=2)
    d.text((esq + 6, topo + 2), "Fb (parafuso)", fill=_AZUL, font=fp)
    d.text((esq + 6, topo + 16), "Fclamp (compressão dos membros)", fill=_VERDE, font=fp)
    for nome, p, cor in (("Psep", c.P_separacao_N, _LARANJA), ("Pprova", c.P_prova_N, _VERMELHO)):
        if p and p <= pmax:
            x, _ = pt(p, 0)
            d.line([x, topo, x, base], fill=cor, width=1)
            d.text((x + 3, base - 14), nome, fill=cor, font=fp)
    if c.P_operacional_N is not None and c.Fb_operacional_N is not None:
        x, y = pt(c.P_operacional_N, c.Fb_operacional_N)
        d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=_VERMELHO)
    d.text((esq - 50, base + 2), "0", fill=_TEXTO, font=fp)
    d.text((dir_ - 40, base - 14), f"{pmax / 1000:.0f}", fill=_TEXTO, font=fp)
    d.text((esq - 50, topo), f"{fmax / 1000:.0f}", fill=_TEXTO, font=fp)


def _painel_fadiga(r: s.ResultadoDaJunta, d: ImageDraw.ImageDraw, ox: int) -> None:
    fp = _fonte(11)
    esq, topo, dir_, base = _eixos(d, ox, "Diagrama de fadiga do parafuso", "σm (MPa)", "σa (MPa)")
    g = r.fadiga
    if g is None:
        return
    mmax = g.Sut_MPa * 1.05
    amax = g.Se_MPa * 1.4

    def pt(m: float, a: float) -> tuple[float, float]:
        return esq + (dir_ - esq) * m / mmax, base - (base - topo) * a / amax

    d.line([pt(m, a) for m, a in g.curva_criterio], fill=_AZUL, width=2)
    d.line([pt(m, a) for m, a in g.reta_de_prova if 0 <= a <= amax], fill=_VERMELHO, width=1)
    trajetoria = [pt(m, a) for m, a in g.reta_de_carga if a <= amax and m <= mmax]
    if len(trajetoria) > 1:
        d.line(trajetoria, fill=_LARANJA, width=2)
    x, y = pt(g.sigma_m_MPa, g.sigma_a_MPa)
    d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=_VERDE)
    d.text((esq + 6, topo + 2), f"{g.criterio}: curva de falha (azul); prova (vermelho); trajetória (laranja)",
           fill=_TEXTO, font=fp)


def figura_do_memorial(r: s.ResultadoDaJunta) -> bytes:
    """PNG com as vistas disponíveis lado a lado."""
    paineis = [_painel_xy, _painel_curvas, *([_painel_fadiga] if r.fadiga else [])]
    img = Image.new("RGB", (_LARGURA * len(paineis), _ALTURA), _FUNDO)
    d = ImageDraw.Draw(img)
    for k, painel in enumerate(paineis):
        painel(r, d, k * _LARGURA)
    buf = BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()
