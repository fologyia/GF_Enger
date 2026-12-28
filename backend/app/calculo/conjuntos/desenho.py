"""Figuras do memorial da estrutura: a seção cotada, o esquema, os diagramas e o mapa de tensões.

Tudo é desenhado no tamanho em que entra na página (``PX_POR_POL`` pontos de tela por polegada, com o dobro
de pixels no arquivo), para o texto sair do mesmo corpo em todas as figuras. As cores são as dos desenhos de
estática do programa original (``core.desenho_estatica``).
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

from app.schemas import portico as p
from core import desenho_estatica as de
from core import esboco as eb
from core import secao_desenhada as sd

Ponto = tuple[float, float]
Caixa = tuple[float, float, float, float]

#: Pontos de tela por polegada da página: a figura de 700 pontos ocupa a largura útil (6,4 pol).
PX_POR_POL = 110.0
LARGURA = 700
ALTURA_MAXIMA_POL = 7.4
#: Acima disso, os níveis do contorno (arcos, muitos cantos) não viram cotas: ficam só as medidas totais.
NIVEIS_COTADOS = 9

E = de._ESC
_TINTA, _FRACO, _LINHA = de._TEXTO, de._TEXTO_FRACO, de._CONTORNO
_ACO, _FUNDO, _CARGA, _REACAO, _CURVA = de._CORPO, de._FUNDO, de._CARGA, de._REACAO, de._COMPRESSAO
_AREA = "#d5e7f0"


@dataclass(frozen=True)
class Figura:
    png: bytes
    legenda: str
    largura_pol: float


def n(valor: float, algarismos: int = 4) -> str:
    """Número curto em pt-BR, com os algarismos que importam: 23,3; 6,242; 1.584."""
    if not math.isfinite(valor):
        return "—"
    if abs(valor) < 1e-9:
        return "0"
    casas = min(4, max(0, algarismos - 1 - math.floor(math.log10(abs(valor)))))
    texto = f"{valor:,.{casas}f}"
    if "." in texto:
        texto = texto.rstrip("0").rstrip(".")
    if texto.strip("-") == "0":
        return "0" if casas < 4 else f"{valor:.1e}".replace(".", ",")
    return texto.replace(",", "\0").replace(".", ",").replace("\0", ".")


def _medida(valor: float, casas: int = 2) -> str:
    """Uma medida do desenho, sem zeros sobrando: 12; 12,7; 1.234,5."""
    texto = f"{valor:,.{casas}f}".rstrip("0").rstrip(".") if casas else f"{valor:,.0f}"
    return "0" if texto in ("-0", "") else texto.replace(",", "\0").replace(".", ",").replace("\0", ".")


def _fechar(imagem: Image.Image, legenda: str) -> Figura:
    final = de._fechar(imagem, "", legenda)
    largura = min(LARGURA / PX_POR_POL, final.largura_px / PX_POR_POL)
    altura = largura * final.altura_px / max(final.largura_px, 1)
    if altura > ALTURA_MAXIMA_POL:
        largura *= ALTURA_MAXIMA_POL / altura
    return Figura(final.png, legenda, round(largura, 2))


# ----------------------------------------------------------------------------- textos sem sobreposição


@dataclass
class _Rotulos:
    """Escreve cada texto no primeiro lugar livre entre os candidatos (ou no primeiro, se nenhum está)."""

    imagem: Image.Image
    d: ImageDraw.ImageDraw
    ocupados: list[Caixa] = field(default_factory=list)

    def caixa(self, texto: str, tamanho: int, girado: bool = False) -> tuple[float, float]:
        x0, y0, x1, y1 = self.d.textbbox((0, 0), texto, font=de._fonte(tamanho * E))
        largura, altura = float(x1 - x0), float(y1 - y0)
        return (altura, largura) if girado else (largura, altura)

    def livre(self, c: Caixa) -> bool:
        return all(c[2] <= o[0] or c[0] >= o[2] or c[3] <= o[1] or c[1] >= o[3] for o in self.ocupados)

    def reservar(self, x0: float, y0: float, x1: float, y1: float) -> None:
        self.ocupados.append((min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)))

    def escrever(
        self, texto: str, centros: Sequence[Ponto], *, tamanho: int = 13, cor: str = _TINTA, girado: bool = False,
        fundo: bool = True,
    ) -> None:
        w, h = self.caixa(texto, tamanho, girado)
        folga = 3 * E

        def em(c: Ponto) -> Caixa:
            return (c[0] - w / 2 - folga, c[1] - h / 2 - folga, c[0] + w / 2 + folga, c[1] + h / 2 + folga)

        # Nada sai da folha: o texto que passaria da borda encosta nela.
        meio_w, meio_h = w / 2 + folga, h / 2 + folga
        centros = [(min(max(x, meio_w), self.imagem.width - meio_w), min(max(y, meio_h), self.imagem.height - meio_h))
                   for x, y in centros]
        centro = next((c for c in centros if self.livre(em(c))), centros[0])
        caixa = em(centro)
        self.ocupados.append(caixa)
        if fundo:
            self.d.rectangle(caixa, fill=_FUNDO)
        if not girado:
            de._texto(self.d, centro, texto, cor=cor, tamanho=tamanho)
            return
        placa = Image.new("RGB", (int(h + 4 * folga), int(w + 4 * folga)), _FUNDO)
        de._texto(ImageDraw.Draw(placa), (placa.width / 2, placa.height / 2), texto, cor=cor, tamanho=tamanho)
        placa = placa.rotate(90, expand=True).crop((int(folga), int(folga), int(3 * folga + w), int(3 * folga + h)))
        self.imagem.paste(placa, (int(centro[0] - placa.width / 2), int(centro[1] - placa.height / 2)))


# ----------------------------------------------------------------------------- cotas


def _traco(d: ImageDraw.ImageDraw, ponto: Ponto, u: Ponto) -> None:
    """O traço a 45° na ponta da linha de cota."""
    c = math.cos(math.radians(45)) * 5 * E
    vx, vy = (u[0] + u[1]) * c, (u[1] - u[0]) * c
    d.line([(ponto[0] - vx, ponto[1] - vy), (ponto[0] + vx, ponto[1] + vy)], fill=_LINHA, width=E)


def _cota(r: _Rotulos, a: Ponto, b: Ponto, na: Ponto, nb: Ponto, texto: str) -> None:
    """Uma cota em pixels: ``a`` e ``b`` medidos; ``na`` e ``nb`` na linha de cota."""
    d = r.d
    for medido, na_linha in ((a, na), (b, nb)):
        dx, dy = na_linha[0] - medido[0], na_linha[1] - medido[1]
        dist = math.hypot(dx, dy)
        if dist > 6 * E:
            u = (dx / dist, dy / dist)
            d.line([(medido[0] + u[0] * 4 * E, medido[1] + u[1] * 4 * E),
                    (na_linha[0] + u[0] * 5 * E, na_linha[1] + u[1] * 5 * E)], fill=_FRACO, width=1)
    comp = math.hypot(nb[0] - na[0], nb[1] - na[1])
    if comp < 1e-6:
        return
    u = ((nb[0] - na[0]) / comp, (nb[1] - na[1]) / comp)
    d.line([na, nb], fill=_LINHA, width=E)
    _traco(d, na, u)
    _traco(d, nb, u)
    girado = abs(u[1]) > 0.8
    # Texto em cima da linha (à esquerda dela, na vertical); sem lugar, do outro lado ou deslizado.
    normal = (-abs(u[1]), 0.0) if girado else ((u[1], -u[0]) if u[0] >= 0 else (-u[1], u[0]))
    sobra = 11 * E
    centros = [
        (na[0] + (nb[0] - na[0]) * t + normal[0] * sobra * lado, na[1] + (nb[1] - na[1]) * t + normal[1] * sobra * lado)
        for lado in (1, -1) for t in (0.5, 0.3, 0.7)
    ]
    r.escrever(texto, centros, girado=girado, fundo=False)


def _cadeia(
    r: _Rotulos, niveis: Sequence[tuple[float, float]], medido: float, base: float, passo: float, vertical: bool,
) -> None:
    """Uma fila de cotas pelos ``niveis`` (mm, pixel) e, fora dela, a medida total.

    ``medido`` é o pixel da borda do desenho; ``base``, o da primeira linha de cota; ``passo``, até a segunda."""

    def xy(px: float, fora: float) -> Ponto:
        return (fora, px) if vertical else (px, fora)

    if len(niveis) < 2:
        return
    if len(niveis) > 2:
        for k in range(len(niveis) - 1):
            (v0, p0), (v1, p1) = niveis[k], niveis[k + 1]
            texto = _medida(abs(v1 - v0))
            _cota(r, xy(p0, medido), xy(p1, medido), xy(p0, base), xy(p1, base), texto)
        base += passo
    _cota(r, xy(niveis[0][1], medido), xy(niveis[-1][1], medido), xy(niveis[0][1], base), xy(niveis[-1][1], base),
          _medida(abs(niveis[-1][0] - niveis[0][0])))


def _distintos(valores: Iterable[float], tol: float) -> list[float]:
    saida: list[float] = []
    for v in sorted(valores):
        if not saida or v - saida[-1] > tol:
            saida.append(v)
    return saida


# ----------------------------------------------------------------------------- a seção


@dataclass(frozen=True)
class CotaDoDesenho:
    """Uma cota que a pessoa pôs no esboço, com a medida de agora."""

    tipo: str
    modo: str
    rotulo: str
    valor: float
    pontos: tuple[Ponto, ...]
    lugar: Ponto | None
    raio: float = 0.0


def cotas_do_esboco(esboco: Mapping[str, Any], centro: Ponto) -> list[CotaDoDesenho]:
    """As cotas à vista no desenho, com o mesmo rótulo da prancheta (letra = valor; Ø; R; de referência entre
    parênteses)."""
    try:
        lido = eb.esboco_de_dicionario(esboco)
        sistema = eb.Sistema(lido)
    except (eb.ErroDeEsboco, ValueError, KeyError):
        return []
    q = sistema.q0[None, :]
    meio = (np.array([centro[0]]), np.array([centro[1]]))

    def xy(pid: str) -> Ponto:
        i = sistema.colunas[pid]
        return float(q[0, i]), float(q[0, i + 1])

    saida = []
    for c in lido.cotas:
        if c.oculta:
            continue
        try:
            valor = float(eb.medida_da_cota(sistema, c, q, meio)[0])
            pontos: tuple[Ponto, ...]
            raio = 0.0
            if c.tipo == eb.DISTANCIA:
                if c.centro:
                    pontos = (xy(c.pontos[0]), centro)
                else:
                    ids = c.pontos if len(c.pontos) >= 2 else lido.curva(c.curvas[0]).pontos[:2]
                    pontos = (xy(ids[0]), xy(ids[1]))
            elif c.tipo == eb.PONTO_LINHA:
                (px, py), (ax, ay), (bx, by) = xy(c.pontos[0]), *(xy(i) for i in lido.curva(c.curvas[0]).pontos[:2])
                comp2 = (bx - ax) ** 2 + (by - ay) ** 2
                t = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / comp2 if comp2 else 0.0
                pontos = ((px, py), (ax + t * (bx - ax), ay + t * (by - ay)))
            elif c.tipo in (eb.DIAMETRO, eb.RAIO):
                pontos, raio = (xy(lido.curva(c.curvas[0]).pontos[0]),), valor / (2 if c.tipo == eb.DIAMETRO else 1)
            else:
                pontos = tuple(xy(i) for curva in c.curvas[:2] for i in lido.curva(curva).pontos[:2])
        except (KeyError, IndexError, ValueError, eb.ErroDeEsboco):
            continue
        if not math.isfinite(valor) or abs(valor) < 1e-6:
            continue  # a cota zero só alinha: não há o que medir
        prefixo = {eb.DIAMETRO: "Ø", eb.RAIO: "R"}.get(c.tipo, "")
        medida = f"{prefixo}{_medida(valor, 2 if c.referencia else 3)}{'°' if c.tipo == eb.ANGULO else ''}"
        try:
            so_numero = not eb.letras_da_conta(eb.ler_conta(c.expressao))
        except eb.ErroDeEsboco:
            so_numero = True
        if c.referencia:
            rotulo = f"({c.nome} = {medida})" if c.nome else f"({medida})"
        elif so_numero:
            rotulo = medida
        else:
            rotulo = f"{c.expressao.replace('.', ',')} = {medida}"
        saida.append(CotaDoDesenho(c.tipo, c.modo, rotulo, valor, pontos, c.lugar, raio))
    return saida


@dataclass(frozen=True)
class _Vista:
    """Milímetros para pixels, com a mesma escala nos dois eixos."""

    x0: float
    y0: float
    k: float
    ox: float
    oy: float

    def px(self, x: float, y: float) -> Ponto:
        return self.ox + (x - self.x0) * self.k, self.oy - (y - self.y0) * self.k


def _desenhar_partes(d: ImageDraw.ImageDraw, v: _Vista, partes: Sequence[Any]) -> None:
    for furo in (False, True):
        for parte in partes:
            if bool(parte.furo) != furo:
                continue
            cor = _FUNDO if furo else _ACO
            if parte.forma == sd.CIRC:
                r = parte.b / 2.0
                a, b = v.px(parte.x - r, parte.y + r), v.px(parte.x + r, parte.y - r)
                d.ellipse([*a, *b], fill=cor, outline=_LINHA, width=2 * E)
            else:
                pontos = [v.px(x, y) for x, y in parte.cantos]
                d.polygon(pontos, fill=cor)
                d.line([*pontos, pontos[0], pontos[1]], fill=_LINHA, width=2 * E, joint="curve")


def _niveis(partes: Sequence[Any], eixo: int, prop: Any) -> list[float]:
    """Os x (ou y) dos cantos e dos furos. Com arcos, os das faces retas; muitos mesmo assim: só as pontas."""
    tamanho = max(prop.largura, prop.altura)
    tol = 1e-4 * tamanho
    valores: list[float] = []
    faces: list[float] = []
    for parte in partes:
        if parte.forma == sd.CIRC:
            centro = (parte.x, parte.y)[eixo]
            if parte.furo:
                if abs(centro - (prop.xc, prop.yc)[eixo]) > tol:
                    valores.append(centro)
            else:
                valores += [centro - parte.b / 2, centro + parte.b / 2]
        else:
            cantos = parte.cantos
            valores += [c[eixo] for c in cantos]
            faces += [a[eixo] for a, b in zip(cantos, [*cantos[1:], cantos[0]], strict=True)
                      if abs(a[eixo] - b[eixo]) < tol and abs(a[1 - eixo] - b[1 - eixo]) > 0.05 * tamanho]
    pontas = [prop.x0, prop.x0 + prop.largura] if eixo == 0 else [prop.y0, prop.y0 + prop.altura]
    for candidatos in (valores, faces):
        niveis = _distintos([*candidatos, *pontas], tol)
        if len(niveis) <= NIVEIS_COTADOS:
            return niveis
    return pontas


def _chamada(r: _Rotulos, de_onde: Ponto, ate: Ponto, texto: str) -> None:
    """A linha com seta até o contorno e o texto na outra ponta (diâmetro, raio, ângulo)."""
    de._seta(r.d, ate, de_onde, _LINHA, largura=1, ponta=7)
    w, _ = r.caixa(texto, 13)
    lado = 1 if ate[0] >= de_onde[0] else -1
    r.escrever(texto, [(ate[0] + lado * (w / 2 + 4 * E), ate[1])], fundo=False)


def _cotas_da_pessoa(r: _Rotulos, v: _Vista, cotas: Sequence[CotaDoDesenho], prop: Any) -> None:
    fora_x = fora_y = 0
    for c in cotas:
        lugar = c.lugar
        if c.tipo in (eb.DISTANCIA, eb.PONTO_LINHA):
            (ax, ay), (bx, by) = c.pontos
            if c.tipo == eb.DISTANCIA and c.modo in (eb.MODO_H, eb.MODO_V):
                u = (1.0, 0.0) if c.modo == eb.MODO_H else (0.0, 1.0)
            else:
                comp = math.hypot(bx - ax, by - ay)
                if comp < 1e-9:
                    continue
                u = ((bx - ax) / comp, (by - ay) / comp)
            if lugar is None:
                if u == (1.0, 0.0):
                    fora_y += 1
                    lugar = (0.0, prop.y0 - (8 + 26 * fora_y) * E / v.k)
                elif u == (0.0, 1.0):
                    fora_x += 1
                    lugar = (prop.x0 - (8 + 26 * fora_x) * E / v.k, 0.0)
                else:
                    mx, my, nx, ny = (ax + bx) / 2, (ay + by) / 2, -u[1], u[0]
                    lado = 1.0 if (mx - prop.xc) * nx + (my - prop.yc) * ny >= 0 else -1.0
                    lugar = (mx + lado * nx * 24 * E / v.k, my + lado * ny * 24 * E / v.k)
            lx, ly = lugar
            ta, tb = (ax - lx) * u[0] + (ay - ly) * u[1], (bx - lx) * u[0] + (by - ly) * u[1]
            _cota(r, v.px(ax, ay), v.px(bx, by), v.px(lx + ta * u[0], ly + ta * u[1]),
                  v.px(lx + tb * u[0], ly + tb * u[1]), c.rotulo)
        elif c.tipo in (eb.DIAMETRO, eb.RAIO):
            cx, cy = c.pontos[0]
            lx, ly = lugar or (cx + 1.3 * c.raio + 16 * E / v.k, cy + 0.6 * c.raio + 16 * E / v.k)
            dist = math.hypot(lx - cx, ly - cy) or 1.0
            borda = (cx + (lx - cx) / dist * c.raio, cy + (ly - cy) / dist * c.raio)
            _chamada(r, v.px(*borda), v.px(lx, ly), c.rotulo)
        elif len(c.pontos) == 4:
            (x1, y1), (x2, y2), (x3, y3), (x4, y4) = c.pontos
            det = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3)
            if abs(det) < 1e-12:
                continue
            t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / det
            vertice = v.px(x1 + t * (x2 - x1), y1 + t * (y2 - y1))
            meio = v.px(*lugar) if lugar else v.px((x1 + x2 + x3 + x4) / 4, (y1 + y2 + y3 + y4) / 4)
            _chamada(r, vertice, meio, c.rotulo)


def _na_faixa(valor: float, inicio: float, tamanho: float, folga: float) -> float:
    return min(max(valor, inicio - folga), inicio + tamanho + folga)


def figura_da_secao(
    partes: Sequence[Any], prop: Any, esboco: Mapping[str, Any] | None = None, *, eixo: str = "x",
) -> Figura:
    """A seção em escala, com as cotas do desenho (ou, sem elas, as medidas dos cantos), o G, o centro de
    cisalhamento e o eixo da flexão."""
    cotas = cotas_do_esboco(esboco, (prop.xc, prop.yc)) if esboco else []
    folga = 0.6 * max(prop.largura, prop.altura)
    cotas = [
        c if c.lugar is None else CotaDoDesenho(c.tipo, c.modo, c.rotulo, c.valor, c.pontos, (
            _na_faixa(c.lugar[0], prop.x0, prop.largura, folga), _na_faixa(c.lugar[1], prop.y0, prop.altura, folga)), c.raio)
        for c in cotas
    ]
    lugares = [c.lugar for c in cotas if c.lugar is not None]
    # Em cada direção: as cotas da pessoa; sem nenhuma, as dos cantos. A medida total entra sempre.
    tem = {eixo_: any(c.tipo == eb.DISTANCIA and (c.modo == modo or (c.modo == eb.MODO_DIRETO and abs(
        c.pontos[0][1 - k] - c.pontos[1][1 - k]) < 1e-6 * folga)) for c in cotas)
        for k, (eixo_, modo) in enumerate((("x", eb.MODO_H), ("y", eb.MODO_V)))}

    def total_ja_cotado(medida: float) -> bool:
        return any(c.tipo in (eb.DISTANCIA, eb.PONTO_LINHA) and abs(c.valor - medida) < 1e-3 * medida for c in cotas)

    niveis_x = _niveis(partes, 0, prop) if not tem["x"] else []
    niveis_y = _niveis(partes, 1, prop) if not tem["y"] else []
    circulos = [q for q in partes if q.forma == sd.CIRC] if not any(c.tipo in (eb.DIAMETRO, eb.RAIO) for c in cotas) else []
    if tem["x"] and not total_ja_cotado(prop.largura) or len(niveis_x) == 2:
        niveis_x = [prop.x0, prop.x0 + prop.largura]
    if tem["y"] and not total_ja_cotado(prop.altura) or len(niveis_y) == 2:
        niveis_y = [prop.y0, prop.y0 + prop.altura]
    if len(partes) <= 2 and all(q.forma == sd.CIRC for q in partes):
        niveis_x = niveis_y = []  # barra redonda e tubo: os diâmetros dizem tudo

    xs = [prop.x0, prop.x0 + prop.largura, *(x for x, _ in lugares)]
    ys = [prop.y0, prop.y0 + prop.altura, *(y for _, y in lugares)]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    k = min(330 / max(x1 - x0, 1e-9), 290 / max(y1 - y0, 1e-9)) * E
    linhas_y = 1 + (len(niveis_x) > 2) + sum(1 for c in cotas if c.lugar is None and c.modo == eb.MODO_H)
    linhas_x = 1 + (len(niveis_y) > 2) + sum(1 for c in cotas if c.lugar is None and c.modo == eb.MODO_V)
    esquerda, direita = 40 + 30 * linhas_x, 130
    acima, abaixo = 46, 34 + 30 * linhas_y
    imagem, d = de._nova(math.ceil((x1 - x0) * k / E) + esquerda + direita, math.ceil((y1 - y0) * k / E) + acima + abaixo)
    v = _Vista(x0, y0, k, esquerda * E, imagem.height - abaixo * E)
    r = _Rotulos(imagem, d)
    _desenhar_partes(d, v, partes)

    # Eixos pelo G: x é o da flexão no plano do desenho da estrutura.
    g = v.px(prop.xc, prop.yc)
    canto_a, canto_b = v.px(prop.x0, prop.y0), v.px(prop.x0 + prop.largura, prop.y0 + prop.altura)
    de._tracejado(d, (canto_a[0] - 14 * E, g[1]), (canto_b[0] + 20 * E, g[1]), _CURVA)
    de._tracejado(d, (g[0], canto_a[1] + 10 * E), (g[0], canto_b[1] - 20 * E), _FRACO)
    r.escrever(eixo, [(canto_b[0] + 28 * E, g[1])], cor=_CURVA, fundo=False)
    r.escrever("y" if eixo == "x" else "x", [(g[0], canto_b[1] - 28 * E)], cor=_FRACO, fundo=False)
    raio = 5 * E
    d.ellipse([g[0] - raio, g[1] - raio, g[0] + raio, g[1] + raio], outline=_CURVA, width=2 * E, fill=_FUNDO)
    r.reservar(g[0] - raio, g[1] - raio, g[0] + raio, g[1] + raio)

    r.escrever("G", [(g[0] + 13 * E, g[1] - 13 * E), (g[0] - 13 * E, g[1] - 13 * E), (g[0] + 13 * E, g[1] + 13 * E)],
               cor=_CURVA, fundo=False)
    tamanho = max(prop.largura, prop.altura)
    legenda = "Seção em escala, medidas em mm. G: centro de gravidade; tracejado: eixo da flexão."
    if prop.pedacos == 1 and abs(prop.x_s) + abs(prop.y_s) > 0.01 * tamanho:
        sx, sy = v.px(prop.xc + prop.x_s, prop.yc + prop.y_s)
        d.polygon([(sx, sy - raio), (sx + raio, sy), (sx, sy + raio), (sx - raio, sy)], outline=_CARGA, width=2 * E)
        r.escrever("CC", [(sx + 15 * E, sy - 12 * E), (sx - 15 * E, sy - 12 * E), (sx + 15 * E, sy + 14 * E)], cor=_CARGA, fundo=False)
        legenda += " CC: centro de cisalhamento."
    if niveis_x:
        _cadeia(r, [(x, v.px(x, 0)[0]) for x in niveis_x], canto_a[1],
                canto_a[1] + (28 + 30 * (linhas_y - 1 - (len(niveis_x) > 2))) * E, 30 * E, False)
    if niveis_y:
        _cadeia(r, [(y, v.px(0, y)[1]) for y in niveis_y], canto_a[0],
                canto_a[0] - (28 + 30 * (linhas_x - 1 - (len(niveis_y) > 2))) * E, -30 * E, True)
    _cotas_da_pessoa(r, v, cotas, prop)
    for i, q in enumerate(circulos[:6]):
        ang = math.radians(50 - 25 * (i % 3))
        borda = v.px(q.x + q.b / 2 * math.cos(ang), q.y + q.b / 2 * math.sin(ang))
        fim = (max(borda[0], canto_b[0]) + 22 * E, borda[1] - 14 * E)
        _chamada(r, borda, fim, f"Ø{_medida(q.b)}")
    return _fechar(imagem, legenda)


# ----------------------------------------------------------------------------- mapa de tensões na seção


def _pintar_tensao(imagem: Image.Image, d: ImageDraw.ImageDraw, v: _Vista, analise: Any, mapa: Any, campo: str) -> None:
    """O mesmo mapa da tela de seções (``core.desenho_estatica.figura_de_tensoes``), num painel."""
    pr, m = analise.prop, analise.malha
    x_a, y_a = v.px(pr.x0, pr.y0 + pr.altura)
    x_b, y_b = v.px(pr.x0 + pr.largura, pr.y0)
    nx, ny = max(int(x_b - x_a), 1), max(int(y_b - y_a), 1)
    xs = pr.x0 + (np.arange(nx) + 0.5) / nx * pr.largura
    ys = pr.y0 + pr.altura - (np.arange(ny) + 0.5) / ny * pr.altura
    ix = np.clip(np.searchsorted(m.xs, xs) - 1, 0, len(m.xs) - 2)
    iy = np.clip(np.searchsorted(m.ys, ys) - 1, 0, len(m.ys) - 2)
    if campo == "sigma":
        gx, gy = np.meshgrid(xs, ys)
        maior = max(abs(mapa.sigma_max), abs(mapa.sigma_min), 1e-9)
        r = np.clip((mapa.a + mapa.b * (gx - pr.xc) + mapa.c * (gy - pr.yc)) / maior, -1.0, 1.0)[..., None]
        cor = np.where(r >= 0.0, de._BRANCO + (de._QUENTE - de._BRANCO) * r, de._BRANCO + (de._FRIO - de._BRANCO) * -r)
    else:
        valores = np.hypot(mapa.no_tau_x, mapa.no_tau_y) if campo == "tau" else mapa.no_mises
        teto = max(mapa.tau_max if campo == "tau" else mapa.mises, 1e-9)
        celulas = de._valores_por_celula(m, mapa.no_x, mapa.no_y, valores)
        r = np.clip(celulas[np.ix_(ix, iy)].T / teto, 0.0, 1.0)[..., None]
        cor = de._BRANCO + ((de._FRIO if campo == "tau" else de._QUENTE) - de._BRANCO) * r
    aco = m.ativo[np.ix_(ix, iy)].T
    pixels = np.where(aco[..., None], cor, 255.0).astype(np.uint8)
    # Um contorno fino em volta do aço: sem ele, a parte sem tensão (branca) some no papel.
    dentro = np.pad(aco, 1)
    borda = aco & ~(dentro[:-2, 1:-1] & dentro[2:, 1:-1] & dentro[1:-1, :-2] & dentro[1:-1, 2:])
    pixels[borda] = (51, 65, 85)
    imagem.paste(Image.fromarray(pixels, "RGB"), (int(x_a), int(y_a)))
    # A malha é de retângulos: o contorno verdadeiro do furo redondo vai por cima.
    for furo in (q for q in analise.partes if q.furo and q.forma == sd.CIRC):
        a, b = v.px(furo.x - furo.b / 2, furo.y + furo.b / 2), v.px(furo.x + furo.b / 2, furo.y - furo.b / 2)
        d.ellipse([*a, *b], outline=_LINHA, width=E)
    if campo == "sigma":
        linha = de._linha_neutra(mapa, pr)
        if linha is not None:
            de._tracejado(d, v.px(*linha[0]), v.px(*linha[1]), _LINHA)
        return
    maximo, ponto = (mapa.tau_max, mapa.ponto_tau) if campo == "tau" else (mapa.mises, mapa.ponto_mises)
    if maximo > 0.0:
        x, y = v.px(*ponto)
        t = 7 * E
        d.ellipse([x - t, y - t, x + t, y + t], outline=_TINTA, width=2 * E)


def figura_das_tensoes(analise: Any, mapa: Any) -> Figura:
    """σ, τ e von Mises lado a lado, na mesma escala de desenho."""
    pr = analise.prop
    painel, alto = LARGURA // 3, 210
    k = min((painel - 44) / pr.largura, alto / pr.altura) * E
    altura = math.ceil(pr.altura * k / E) + 92
    imagem, d = de._nova(LARGURA, altura)
    textos = (
        ("sigma", "Tensão normal σ", f"{n(mapa.sigma_min)} a {n(mapa.sigma_max)} MPa"),
        ("tau", "Cisalhamento τ", f"máx. {n(mapa.tau_max)} MPa"),
        ("mises", "von Mises √(σ² + 3τ²)", f"máx. {n(mapa.mises)} MPa"),
    )
    for i, (campo, titulo, valor) in enumerate(textos):
        meio = (painel * i + painel / 2) * E
        v = _Vista(pr.x0, pr.y0, k, meio - pr.largura * k / 2, imagem.height - 42 * E)
        _pintar_tensao(imagem, d, v, analise, mapa, campo)
        de._texto(d, (meio, 20 * E), titulo, tamanho=14)
        de._texto(d, (meio, imagem.height - 18 * E), valor, tamanho=13)
    return _fechar(imagem, "Tensões na seção crítica: σ com tração em vermelho e compressão em azul (linha neutra "
                           "tracejada); em τ e von Mises, o círculo marca o maior valor.")


# ----------------------------------------------------------------------------- a estrutura


def _ponto_na_peca(nos: Mapping[str, p.No], peca: p.Peca, s: float) -> tuple[float, float, float, float]:
    """O ponto da peça a ``s`` mm da ponta i e a direção dela (x, y, cos, sen)."""
    a, b = nos[peca.no_i], nos[peca.no_j]
    comp = math.hypot(b.x - a.x, b.y - a.y) or 1.0
    c, sn = (b.x - a.x) / comp, (b.y - a.y) / comp
    return a.x + c * s, a.y + sn * s, c, sn


def _reta_horizontal(portico: p.Portico) -> bool:
    ys = [q.y for q in portico.nos]
    xs = [q.x for q in portico.nos]
    return max(ys) - min(ys) < 1e-6 * max(max(xs) - min(xs), 1.0)


def _desenhar_apoio(d: ImageDraw.ImageDraw, onde: Ponto, apoio: p.Apoio, para_as_pecas: Ponto) -> None:
    """O símbolo do lado de fora das peças. ``para_as_pecas``: a direção média delas a partir do nó (tela)."""
    ang = math.radians(apoio.angulo_graus if apoio.tipo in ("rolete", "deslizante") else 0.0)
    u = (math.cos(ang), -math.sin(ang))  # ao longo da superfície
    atras = (math.sin(ang), math.cos(ang))  # para dentro do chão, com a superfície horizontal
    if apoio.tipo == "engaste":
        comp = math.hypot(*para_as_pecas)
        atras = (-para_as_pecas[0] / comp, -para_as_pecas[1] / comp) if comp > 0.2 else (0.0, 1.0)
        u = (-atras[1], atras[0])
    elif atras[0] * para_as_pecas[0] + atras[1] * para_as_pecas[1] > 0.5:
        atras = (-atras[0], -atras[1])

    def pt(lado: float, fundo: float) -> Ponto:
        return onde[0] + (u[0] * lado + atras[0] * fundo) * E, onde[1] + (u[1] * lado + atras[1] * fundo) * E

    def chao(fundo: float, meia: float = 17) -> None:
        d.line([pt(-meia, fundo), pt(meia, fundo)], fill=_LINHA, width=2 * E)
        for k in range(-2, 3):
            d.line([pt(k * 7 + 3, fundo), pt(k * 7 - 3, fundo + 7)], fill=_LINHA, width=E)

    if apoio.tipo == "engaste":
        chao(3, 20)
        return
    if apoio.tipo == "deslizante":
        d.line([pt(-17, 4), pt(17, 4)], fill=_LINHA, width=2 * E)
        chao(12)
        return
    if apoio.tipo == "mola":
        dentes = [pt(0, 2), *(pt(6 if k % 2 else -6, 5 + 3 * k) for k in range(6)), pt(0, 23)]
        d.line(dentes, fill=_LINHA, width=2 * E)
        chao(24)
        return
    d.polygon([pt(0, 3), pt(-11, 20), pt(11, 20)], outline=_LINHA, fill=_FUNDO, width=2 * E)
    if apoio.tipo == "rolete":
        for lado in (-6, 6):
            x, y = pt(lado, 24)
            d.ellipse([x - 4 * E, y - 4 * E, x + 4 * E, y + 4 * E], outline=_LINHA, width=E)
        chao(29)
    else:
        chao(20)


def _lado_da_base(c: float, sn: float) -> Ponto:
    """Para que lado da peça se desenha a base (tela): embaixo ou, na vertical, à direita."""
    # A normal à direita do sentido i → j é (sen, −cos) no mundo, ou seja, (sen, cos) na tela.
    return (sn, c) if c > 1e-9 or (abs(c) <= 1e-9 and sn > 0) else (-sn, -c)


def _desenhar_base(
    d: ImageDraw.ImageDraw, a: Ponto, b: Ponto, lado: Ponto, altura: float = 17.0, cor: str = _LINHA, rigido: bool = False,
) -> None:
    """O apoio distribuído de ``a`` a ``b`` (pixels sobre a peça): molas lado a lado e o chão delas. No rígido, o
    chão encosta na peça."""
    if rigido:
        altura = 4.0
    comp = math.hypot(b[0] - a[0], b[1] - a[1])
    if comp < 1:
        return
    u = ((b[0] - a[0]) / comp, (b[1] - a[1]) / comp)

    def pt(ao_longo: float, fundo: float) -> Ponto:
        return a[0] + u[0] * ao_longo + lado[0] * fundo * E, a[1] + u[1] * ao_longo + lado[1] * fundo * E

    quantas = max(2, round(comp / (20 * E)) + 1)
    for k in range(0 if rigido else quantas):
        x = comp * k / (quantas - 1)
        dentes = [pt(x, 3), *(pt(x + (4 if j % 2 else -4) * E, 5 + (altura - 7) * j / 3) for j in range(4)), pt(x, altura)]
        d.line(dentes, fill=cor, width=E)
    d.line([pt(-4 * E, altura), pt(comp + 4 * E, altura)], fill=cor, width=2 * E)
    riscos = max(2, round(comp / (9 * E)))
    for k in range(riscos + 1):
        x = comp * k / riscos
        d.line([pt(x + 3 * E, altura), pt(x - 3 * E, altura + 6)], fill=cor, width=E)


def _bases(portico: p.Portico, nos: Mapping[str, p.No], tela: Any) -> list[tuple[p.ApoioDistribuido, Ponto, Ponto, Ponto]]:
    """Cada apoio distribuído com as pontas dele na tela e o lado em que se desenha."""
    pecas = {q.id: q for q in portico.pecas}
    saida = []
    for ad in portico.apoios_distribuidos:
        pc = pecas.get(ad.peca)
        if pc is None or pc.no_i not in nos or pc.no_j not in nos:
            continue
        comp = math.dist((nos[pc.no_i].x, nos[pc.no_i].y), (nos[pc.no_j].x, nos[pc.no_j].y))
        fim = comp if ad.b is None else min(ad.b, comp)
        xa, ya, c, sn = _ponto_na_peca(nos, pc, max(0.0, ad.a))
        xb, yb, _, _ = _ponto_na_peca(nos, pc, fim)
        saida.append((ad, tela(xa, ya), tela(xb, yb), _lado_da_base(c, sn)))
    return saida


def _desenhar_carga(
    r: _Rotulos, tela: Any, portico: p.Portico, nos: Mapping[str, p.No], carga: p.Carga, com_caso: bool,
) -> None:
    d = r.d
    sufixo = f" ({carga.caso})" if com_caso else ""
    peca = next((q for q in portico.pecas if q.id == getattr(carga, "peca", None)), None)

    def lados(x: float, y: float, texto: str, ux: float, uy: float) -> list[Ponto]:
        """Ao lado e na ponta da seta: ``ux``, ``uy`` é para onde ela aponta (tela)."""
        w, h = r.caixa(texto, 13)
        meio_x, meio_y = w / 2 + 9 * E, h / 2 + 7 * E
        atras = (x - ux * meio_x, y - uy * meio_y)
        return [atras, (x + meio_x, y), (x - meio_x, y), (x, y - meio_y - 4 * E), (x, y + meio_y + 4 * E)]

    if isinstance(carga, p.Distribuida):
        if peca is None:
            return
        a, b = nos[peca.no_i], nos[peca.no_j]
        comp = math.hypot(b.x - a.x, b.y - a.y)
        fim = comp if carga.b is None else carga.b
        wf = carga.wi if carga.wf is None else carga.wf
        maior = max(abs(carga.wi), abs(wf), 1e-12)
        caudas = []
        for k in range(9):
            t = k / 8
            x, y, c, sn = _ponto_na_peca(nos, peca, carga.a + (fim - carga.a) * t)
            w = carga.wi + (wf - carga.wi) * t
            dx, dy = {"local": (-sn, c), "axial": (c, sn)}.get(carga.direcao, (0.0, 1.0))
            sinal = 1.0 if w >= 0 else -1.0
            alvo = tela(x, y)
            if carga.direcao == "axial":
                alvo = (alvo[0] - sn * 10 * E, alvo[1] - c * 10 * E)
                tam = 14 * E * abs(w) / maior
            else:
                tam = 32 * E * abs(w) / maior
            cauda = (alvo[0] - sinal * dx * tam, alvo[1] + sinal * dy * tam)
            caudas.append(cauda)
            if tam > 6 * E:
                de._seta(d, cauda, alvo, _CARGA, largura=1, ponta=6)
        if carga.direcao != "axial":
            d.line(caudas, fill=_CARGA, width=2 * E)
        faixa = n(abs(carga.wi)) if abs(wf - carga.wi) < 1e-9 * maior else f"{n(abs(carga.wi))} a {n(abs(wf))}"
        meio = caudas[4]
        alvo = tela(*_ponto_na_peca(nos, peca, (carga.a + fim) / 2)[:2])
        sobe = meio[1] <= alvo[1]
        r.reservar(min(q[0] for q in caudas), min(alvo[1], *(q[1] for q in caudas)), max(q[0] for q in caudas),
                   max(alvo[1], *(q[1] for q in caudas)))
        r.escrever(f"{carga.id} = {faixa} kN/m{sufixo}",
                   [(meio[0], meio[1] + (-1 if sobe else 1) * 13 * E), (meio[0], meio[1] + (1 if sobe else -1) * 60 * E)])
        return
    if peca is not None:
        x, y, c, sn = _ponto_na_peca(nos, peca, carga.s)
    else:
        no = nos.get(getattr(carga, "no", None) or "")
        if no is None:
            return
        x, y, c, sn = no.x, no.y, 1.0, 0.0
    alvo = tela(x, y)
    if isinstance(carga, p.Forca):
        fx, fy = carga.fx, carga.fy
        if carga.direcao == "local" and peca is not None:
            fx, fy = fx * c - fy * sn, fx * sn + fy * c
        modulo = math.hypot(fx, fy)
        if modulo <= 0:
            return
        ux, uy = fx / modulo, -fy / modulo
        cauda = (alvo[0] - ux * 52 * E, alvo[1] - uy * 52 * E)
        de._seta(d, cauda, (alvo[0] - ux * 4 * E, alvo[1] - uy * 4 * E), _CARGA)
        r.reservar(*cauda, *alvo)
        texto = f"{carga.id} = {n(modulo / 1e3)} kN{sufixo}"
        r.escrever(texto, lados(*cauda, texto, ux, uy))
        return
    if isinstance(carga, p.Torque):
        texto = f"{carga.id} = {n(carga.t / 1e6)} kN·m (torque){sufixo}"
        for desl in (-3, 3):
            de._seta(d, (alvo[0] - c * 16 * E, alvo[1] + sn * 16 * E), (alvo[0] + c * (14 + desl) * E, alvo[1] - sn * (14 + desl) * E), _CARGA)
    else:
        texto = f"{carga.id} = {n(abs(carga.mz) / 1e6)} kN·m{sufixo}"
        raio = 17 * E
        d.arc([alvo[0] - raio, alvo[1] - raio, alvo[0] + raio, alvo[1] + raio], 30, 300, fill=_CARGA, width=2 * E)
        # Positivo é anti-horário: a ponta fica no fim do arco que gira nesse sentido (na tela, y desce).
        grau = math.radians(30 if carga.mz > 0 else 300)
        giro = grau + math.radians(-90 if carga.mz > 0 else 90)
        px, py = alvo[0] + raio * math.cos(grau), alvo[1] + raio * math.sin(grau)
        de._seta(d, (px - math.cos(giro) * 8 * E, py - math.sin(giro) * 8 * E), (px, py), _CARGA, ponta=8)
    r.reservar(alvo[0] - 17 * E, alvo[1] - 17 * E, alvo[0] + 17 * E, alvo[1] + 17 * E)
    r.escrever(texto, [(alvo[0], alvo[1] - 30 * E), (alvo[0], alvo[1] + 30 * E)])


def _desenhar_reacao(r: _Rotulos, onde: Ponto, apoio: str, reacao: p.ReacaoDoApoio | None) -> None:
    """O nome do apoio e, embaixo dele, as componentes da reação (seta no sentido em que ela age)."""
    d = r.d
    y = onde[1] + 42 * E
    r.escrever(apoio, [(onde[0], y)], cor=_FRACO)
    if reacao is None:
        return
    maior = max(abs(reacao.rx), abs(reacao.ry), 1e-9)
    y += 14 * E
    for nome, valor in (("Ry", reacao.ry), ("Rx", reacao.rx)):
        if abs(valor) < 1e-6 * maior:
            continue
        texto = f"{nome} = {n(valor / 1e3)} kN"
        w, h = r.caixa(texto, 13)
        if nome == "Ry":
            a, b = (onde[0], y + 34 * E), (onde[0], y)
            linha, altura = y + 17 * E, 38 * E
        else:
            a, b = (onde[0] - 17 * E, y + 9 * E), (onde[0] + 17 * E, y + 9 * E)
            linha, altura = y + 9 * E, 20 * E
        de._seta(d, *((a, b) if valor > 0 else (b, a)), _REACAO)
        r.reservar(a[0] - 3 * E, a[1], b[0] + 3 * E, b[1])
        desl = w / 2 + (10 if nome == "Ry" else 26) * E
        r.escrever(texto, [(onde[0] + desl, linha), (onde[0] - desl, linha)])
        y += altura
    if abs(reacao.mz) > 1e-3 * maior:
        texto = f"M = {n(reacao.mz / 1e6)} kN·m"
        w, _ = r.caixa(texto, 13)
        r.escrever(texto, [(onde[0], y + 10 * E), (onde[0] + w / 2 + 10 * E, y + 10 * E)])


def figura_da_estrutura(portico: p.Portico, resultado: p.ResultadoDoCaso | None = None) -> Figura:
    """Peças, apoios, cargas, cotas e, se vier o resultado, as reações."""
    reacoes = resultado.reacoes if resultado else []
    distribuidas = {q.apoio: q for q in resultado.distribuidas} if resultado else {}
    nos = {q.id: q for q in portico.nos}
    usados = {q for pc in portico.pecas for q in (pc.no_i, pc.no_j)} | {a.no for a in portico.apoios}
    xs = [nos[q].x for q in usados if q in nos]
    ys = [nos[q].y for q in usados if q in nos]
    dx, dy = max(xs) - min(xs), max(ys) - min(ys)
    reta = dy < 1e-6 * max(dx, 1.0)
    por_apoio = {q.apoio: q for q in reacoes}
    por_baixo = any(isinstance(q, p.Forca) and q.fy > 0 for q in portico.cargas)
    embaixo = 74 + (92 if reacoes else 24 if distribuidas or por_baixo else 0)
    # Força que vem da esquerda ou da direita: a seta e o texto dela ficam fora da estrutura.
    de_lado = [c.fx for c in portico.cargas if isinstance(c, p.Forca) and abs(c.fx) > abs(c.fy)]
    esquerda = 74 + (60 if dy > 0 else 0) + (100 if any(x > 0 for x in de_lado) else 0)
    direita = 100 + (60 if any(x < 0 for x in de_lado) else 0)
    k = min((LARGURA - esquerda - direita) / max(dx, 1e-9), 380 / max(dy, 1e-9)) * E if max(dx, dy) > 0 else E
    imagem, d = de._nova(LARGURA, math.ceil(dy * k / E) + 100 + embaixo + 70)
    util = (LARGURA - esquerda - direita) * E
    v = _Vista(min(xs), min(ys), k, esquerda * E + max(0.0, (util - dx * k) / 2), imagem.height - (embaixo + 70) * E)
    r = _Rotulos(imagem, d)
    for pc in portico.pecas:
        a, b = nos[pc.no_i], nos[pc.no_j]
        d.line([v.px(a.x, a.y), v.px(b.x, b.y)], fill=_LINHA, width=5 * E)
        for no, outro, solta in ((a, b, pc.articulada_i), (b, a, pc.articulada_j)):
            if solta:
                comp = math.hypot(outro.x - no.x, outro.y - no.y) or 1.0
                x, y = v.px(no.x, no.y)
                x, y = x + (outro.x - no.x) / comp * 10 * E, y - (outro.y - no.y) / comp * 10 * E
                d.ellipse([x - 5 * E, y - 5 * E, x + 5 * E, y + 5 * E], fill=_FUNDO, outline=_LINHA, width=2 * E)
    for ap in portico.apoios:
        if ap.no not in nos:
            continue
        no = nos[ap.no]
        rumo = [0.0, 0.0]
        for pc in portico.pecas:
            if ap.no in (pc.no_i, pc.no_j):
                outro = nos[pc.no_j if pc.no_i == ap.no else pc.no_i]
                comp = math.hypot(outro.x - no.x, outro.y - no.y) or 1.0
                rumo[0] += (outro.x - no.x) / comp
                rumo[1] -= (outro.y - no.y) / comp
        onde = v.px(no.x, no.y)
        _desenhar_apoio(d, onde, ap, (rumo[0], rumo[1]))
        r.reservar(onde[0] - 18 * E, onde[1], onde[0] + 18 * E, onde[1] + 32 * E)
    bases = _bases(portico, nos, v.px)
    for ad, pa, pb, lado in bases:
        _desenhar_base(d, pa, pb, lado, rigido=ad.rigido)
        fundo = (lado[0] * 25 * E, lado[1] * 25 * E)
        cantos = [pa, pb, (pa[0] + fundo[0], pa[1] + fundo[1]), (pb[0] + fundo[0], pb[1] + fundo[1])]
        if min(abs(pb[0] - pa[0]), abs(pb[1] - pa[1])) < 4 * E:  # inclinado, a caixa cobriria a figura
            r.reservar(min(q[0] for q in cantos), min(q[1] for q in cantos), max(q[0] for q in cantos), max(q[1] for q in cantos))
    for no in portico.nos:
        if no.id in usados:
            x, y = v.px(no.x, no.y)
            raio = 5 * E if no.ligacao == "pino" else 3 * E
            d.ellipse([x - raio, y - raio, x + raio, y + raio], outline=_LINHA, width=2 * E,
                      fill=_FUNDO if no.ligacao == "pino" else _LINHA)
    casos = {c.caso for c in portico.cargas}
    for carga in portico.cargas:
        _desenhar_carga(r, v.px, portico, nos, carga, len(casos) > 1)
    for ap in portico.apoios:
        if ap.no in nos:
            _desenhar_reacao(r, v.px(nos[ap.no].x, nos[ap.no].y), ap.id, por_apoio.get(ap.id))
    for ad, pa, pb, lado in bases:
        nome = f"{ad.id} (rígido)" if ad.rigido else f"{ad.id} (k = {n(ad.k_N_mm2)} N/mm²)" if ad.k_N_mm2 else ad.id
        textos = [(nome, _FRACO)]
        if q := distribuidas.get(ad.id):
            forca = math.hypot(q.rx, q.ry)
            if not q.rigido:
                fim = f", até {n(max(abs(q.q_max), abs(q.q_min)))} kN/m"
            else:  # o momento é em relação ao meio do trecho
                fim = f" e M = {n(q.mz / 1e6)} kN·m no meio do trecho" if abs(q.mz) > 1e-6 * forca * (q.b - q.a) else ""
            textos.append((f"{ad.id} = {n(forca / 1e3)} kN{fim}", _REACAO))
        for i, (texto, cor) in enumerate(textos):
            w, h = r.caixa(texto, 13)
            longe = abs(lado[0]) * w / 2 + abs(lado[1]) * h / 2 + (32 + 19 * i) * E
            r.escrever(texto, [(pa[0] + (pb[0] - pa[0]) * t + lado[0] * (longe + mais * E), pa[1] + (pb[1] - pa[1]) * t + lado[1] * (longe + mais * E))
                               for mais in (0, 19, 38) for t in (0.5, 0.3, 0.7)], cor=cor)
    for pc in portico.pecas:
        a, b = nos[pc.no_i], nos[pc.no_j]
        comp = math.hypot(b.x - a.x, b.y - a.y) or 1.0
        c, sn = (b.x - a.x) / comp, (b.y - a.y) / comp
        texto = pc.nome or pc.id
        w, h = r.caixa(texto, 13)
        afasta = abs(sn) * w / 2 + abs(c) * h / 2 + 9 * E
        centros = []
        for t in (0.5, 0.35, 0.65, 0.2, 0.8):
            x, y = v.px(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
            centros += [(x + lado * sn * afasta, y + lado * c * afasta) for lado in (1, -1)]
        r.escrever(texto, centros, cor=_LINHA)
    tol = 1e-6 * max(dx, dy, 1.0)
    marcas = list(xs)
    if reta:
        por_id = {pc.id: pc for pc in portico.pecas}
        marcas += [_ponto_na_peca(nos, por_id[ad.peca], s)[0] for ad in portico.apoios_distribuidos if ad.peca in por_id
                   for s in (ad.a, *([ad.b] if ad.b is not None else []))]
        for carga in portico.cargas:
            pc_ = por_id.get(getattr(carga, "peca", None) or "")
            if pc_ is None:
                continue
            onde_s = [carga.a, *([carga.b] if carga.b is not None else [])] if isinstance(carga, p.Distribuida) else [carga.s]
            marcas += [_ponto_na_peca(nos, pc_, s)[0] for s in onde_s]
    niveis_x, niveis_y = _distintos(marcas, tol), _distintos(ys, tol)
    chao = v.oy + (embaixo - 14) * E  # as linhas de chamada começam embaixo dos apoios, para não cruzar os textos
    if 1 < len(niveis_x) <= 14:
        _cadeia(r, [(x, v.px(x, 0)[0]) for x in niveis_x], chao, v.oy + (embaixo + 6) * E, 28 * E, False)
    if 1 < len(niveis_y) <= 14:
        borda = min(v.px(min(xs), 0)[0] - 22 * E, *(o[0] for o in r.ocupados if o[3] < v.oy + embaixo * E))
        _cadeia(r, [(y, v.px(0, y)[1]) for y in niveis_y], borda, borda - 24 * E, -28 * E, True)
    legenda = "Esquema da estrutura em escala, medidas em mm"
    legenda += ", com as cargas aplicadas e as reações nos apoios." if resultado else ", com os apoios e as cargas aplicadas."
    return _fechar(imagem, legenda)


# ----------------------------------------------------------------------------- diagramas


@dataclass(frozen=True)
class _Grandeza:
    atributo: str
    titulo: str
    unidade: str
    fator: float


GRANDEZAS = (
    _Grandeza("N", "Esforço normal N (kN)", "kN", 1e3),
    _Grandeza("V", "Esforço cortante V (kN)", "kN", 1e3),
    _Grandeza("M", "Momento fletor M (kN·m), do lado tracionado", "kN·m", 1e6),
    _Grandeza("flecha", "Deformada (mm), ampliada", "mm", 1.0),
)


def _extremos(valores: Sequence[float], referencia: float) -> list[int]:
    """Onde estão o maior positivo e o menor negativo. O que é desprezível frente ao maior da estrutura
    (a mesma regra da tela) não vira número."""
    piso = max(1e-9, 0.02 * abs(referencia))
    folga = max(1e-9, 1e-6 * abs(referencia))

    def meio_do_patamar(i: int) -> int:
        """No trecho constante, o número fica no meio dele."""
        a = b = i
        while a > 0 and abs(valores[a - 1] - valores[i]) <= folga:
            a -= 1
        while b < len(valores) - 1 and abs(valores[b + 1] - valores[i]) <= folga:
            b += 1
        return (a + b) // 2

    maior = meio_do_patamar(max(range(len(valores)), key=lambda i: valores[i]))
    menor = meio_do_patamar(min(range(len(valores)), key=lambda i: valores[i]))
    return [i for i in dict.fromkeys((maior, menor)) if abs(valores[i]) > piso]


def _painel(
    imagem: Image.Image, canto: Ponto, tamanho: tuple[float, float], portico: p.Portico, resultado: p.ResultadoDoCaso,
    g: _Grandeza, reta: bool,
) -> None:
    d = ImageDraw.Draw(imagem)
    r = _Rotulos(imagem, d)
    nos = {q.id: q for q in portico.nos}
    pecas = {q.id: q for q in portico.pecas}
    xs = [nos[q].x for pc in portico.pecas for q in (pc.no_i, pc.no_j)]
    ys = [nos[q].y for pc in portico.pecas for q in (pc.no_i, pc.no_j)]
    dx, dy = max(xs) - min(xs), max(ys) - min(ys)
    amplitude = 34.0 if reta else 40.0
    folga_x, folga_y = 64.0 if reta else 88.0, amplitude + 18
    k = min((tamanho[0] - 2 * folga_x) / max(dx, 1e-9), (tamanho[1] - 26 - 2 * folga_y) / max(dy, 1e-9)) * E if not reta \
        else (tamanho[0] - 2 * folga_x) / max(dx, 1e-9) * E
    meio_x, meio_y = canto[0] + tamanho[0] / 2, canto[1] + 26 + (tamanho[1] - 26) / 2
    v = _Vista((max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, k, meio_x * E, meio_y * E)
    de._texto(d, ((canto[0] + 6) * E, (canto[1] + 12) * E), g.titulo, tamanho=13, ancora="lm")
    r.reservar(canto[0] * E, canto[1] * E, (canto[0] + tamanho[0]) * E, (canto[1] + 22) * E)
    deformada = g.atributo == "flecha"
    todos = [(math.hypot(pt.ux, pt.uy) if deformada else abs(getattr(pt, g.atributo)))
             for rp in resultado.pecas for pt in rp.pontos]
    maior = max(todos, default=0.0)
    escala = amplitude * E / maior if maior > 1e-9 else 0.0
    referencia = max((abs(getattr(pt, g.atributo)) for rp in resultado.pecas for pt in rp.pontos), default=0.0)
    curvas = []
    for rp in resultado.pecas:
        pc = pecas[rp.peca]
        _, _, c, sn = _ponto_na_peca(nos, pc, 0.0)
        base, ponta = [], []
        for pt in rp.pontos:
            x, y, _, _ = _ponto_na_peca(nos, pc, pt.s)
            b = v.px(x, y)
            base.append(b)
            if deformada:
                ponta.append((b[0] + pt.ux * escala, b[1] - pt.uy * escala))
            else:
                o = getattr(pt, g.atributo) * escala * (-1.0 if g.atributo == "M" else 1.0)
                ponta.append((b[0] - sn * o, b[1] - c * o))
        curvas.append((rp, base, ponta))
        if escala and not deformada:
            d.polygon([base[0], *ponta, base[-1]], fill=_AREA)
    for _, base, ponta in curvas:
        if deformada:
            de._tracejado(d, base[0], base[-1], _FRACO)
        else:
            d.line([base[0], base[-1]], fill=_LINHA, width=3 * E)
        if escala:
            d.line([base[0], *ponta, base[-1]] if not deformada else ponta, fill=_CURVA, width=2 * E, joint="curve")
    for ap in portico.apoios:
        if ap.no in nos:
            x, y = v.px(nos[ap.no].x, nos[ap.no].y)
            d.polygon([(x, y + 2 * E), (x - 6 * E, y + 12 * E), (x + 6 * E, y + 12 * E)], outline=_LINHA, fill=_FUNDO, width=E)
    for ad, pa, pb, lado in _bases(portico, nos, v.px):
        _desenhar_base(d, pa, pb, lado, 7.0, _FRACO, ad.rigido)
        if min(abs(pb[0] - pa[0]), abs(pb[1] - pa[1])) < 4 * E:
            fx, fy = lado[0] * 14 * E, lado[1] * 14 * E
            r.reservar(min(pa[0], pa[0] + fx, pb[0]), min(pa[1], pa[1] + fy, pb[1]), max(pa[0], pa[0] + fx, pb[0]), max(pa[1], pa[1] + fy, pb[1]))
    for _, base, _ in curvas:  # os números desviam das peças
        (xa, ya), (xb, yb) = base[0], base[-1]
        if min(abs(xb - xa), abs(yb - ya)) < 4 * E:
            r.reservar(min(xa, xb) - 2 * E, min(ya, yb) - 2 * E, max(xa, xb) + 2 * E, max(ya, yb) + 2 * E)
    if not escala:
        r.escrever("nulo em toda a estrutura", [(meio_x * E, (meio_y - 14) * E)], cor=_FRACO)
        return
    # Na deformada do pórtico vale o deslocamento total, que é o que se vê; na barra reta, a flecha com sinal.
    total = deformada and not reta
    marcados: list[tuple[str, Ponto]] = []
    maior_total = max(((math.hypot(pt.ux, pt.uy), k, i) for k, (rp, _, _) in enumerate(curvas) for i, pt in enumerate(rp.pontos)),
                      default=(0.0, 0, 0)) if total else None
    for k_peca, (rp, base, ponta) in enumerate(curvas):
        valores = [math.hypot(pt.ux, pt.uy) if total else getattr(pt, g.atributo) for pt in rp.pontos]
        for i in _extremos(valores, referencia) if maior_total is None else [maior_total[2]] if maior_total[1] == k_peca else []:
            texto = n(valores[i] / g.fator)
            px, py = ponta[i]
            if any(outro == texto and math.dist(onde, (px, py)) < 10 * E for outro, onde in marcados):
                continue  # as duas peças do mesmo canto têm o mesmo valor
            marcados.append((texto, (px, py)))
            w, h = r.caixa(texto, 13)
            vx, vy = px - base[i][0], py - base[i][1]
            comp = math.hypot(vx, vy)
            ux, uy = (vx / comp, vy / comp) if comp > 1e-6 else (0.0, -1.0)
            dist = abs(ux) * w / 2 + abs(uy) * h / 2 + 6 * E
            x, y = px + ux * dist, py + uy * dist
            limite_a, limite_b = canto[0] * E + w / 2 + 4 * E, (canto[0] + tamanho[0]) * E - w / 2 - 4 * E
            x = min(max(x, limite_a), limite_b)
            raio = 3 * E
            d.ellipse([px - raio, py - raio, px + raio, py + raio], fill=_CURVA)
            passo = w + 8 * E
            pula = (1 if uy > 0 else -1) * (h + 8 * E)
            r.escrever(texto, [(xx, yy) for yy in (y, y + pula, y - pula, y + 2 * pula, y - 2 * pula) for xx in (
                x, min(x + passo, limite_b), max(x - passo, limite_a))], fundo=False)


def figura_dos_diagramas(portico: p.Portico, resultado: p.ResultadoDoCaso) -> Figura:
    """N, V, M e a deformada de um caso ou combinação: empilhados na barra reta; em dois por dois no pórtico."""
    reta = _reta_horizontal(portico)
    maior = max((max(abs(pt.V), abs(pt.N)) for rp in resultado.pecas for pt in rp.pontos), default=0.0)
    sem_normal = all(abs(pt.N) <= 1e-9 * max(maior, 1.0) for rp in resultado.pecas for pt in rp.pontos)
    grandezas = [g for g in GRANDEZAS if not (g.atributo == "N" and sem_normal and reta)]
    if reta:
        alto = 138
        imagem, _ = de._nova(LARGURA, alto * len(grandezas))
        for i, g in enumerate(grandezas):
            _painel(imagem, (0.0, float(alto * i)), (float(LARGURA), float(alto)), portico, resultado, g, True)
    else:
        largo = LARGURA // 2
        usados = [q for q in portico.nos if any(q.id in (pc.no_i, pc.no_j) for pc in portico.pecas)]
        dx, dy = (max(getattr(q, e) for q in usados) - min(getattr(q, e) for q in usados) for e in ("x", "y"))
        alto = round(min(300.0, max(190.0, 142 + dy * (largo - 176) / max(dx, 1e-9))))
        imagem, _ = de._nova(LARGURA, alto * 2)
        for i, g in enumerate(grandezas):
            _painel(imagem, (float(largo * (i % 2)), float(alto * (i // 2))), (float(largo), float(alto)), portico, resultado, g, False)
    legenda = f"Diagramas de {resultado.caso}, com o valor nos extremos de cada peça"
    legenda += "." if reta else "; na deformada, o maior deslocamento da estrutura."
    if sem_normal and reta:
        legenda += " Não há esforço normal."
    return _fechar(imagem, legenda)


def figura_da_reacao(reacao: p.ReacaoDistribuida, peca: str, resultado: str) -> Figura:
    """A curva da reação de um apoio distribuído (kN/m, perpendicular à peça) e a resultante dela."""
    alto = 190
    imagem, d = de._nova(LARGURA, alto)
    r = _Rotulos(imagem, d)
    esquerda, direita = 80 * E, (LARGURA - 80) * E
    de._texto(d, (6 * E, 12 * E), f"Reação do apoio {reacao.apoio} (kN/m)", tamanho=13, ancora="lm")
    maior = max(abs(reacao.q_max), abs(reacao.q_min))
    acima, abaixo = max(reacao.q_max, 0.0), max(-reacao.q_min, 0.0)
    if min(acima, abaixo) < 1e-3 * maior:  # um lado só: sem reservar espaço para o resto numérico
        acima, abaixo = (acima, 0.0) if acima > abaixo else (0.0, abaixo)
    util = (alto - 24 - 22 - 34 - (18 if abaixo else 0)) * E
    escala = util / (acima + abaixo)
    eixo = (24 + 22) * E + acima * escala
    comp = max(reacao.b - reacao.a, 1e-9)

    def px(s: float, q: float) -> Ponto:
        return esquerda + (s - reacao.a) / comp * (direita - esquerda), eixo - q * escala

    curva = [px(pt.s, pt.q) for pt in reacao.pontos]
    d.polygon([(curva[0][0], eixo), *curva, (curva[-1][0], eixo)], fill=_AREA)
    d.line([(curva[0][0], eixo), *curva, (curva[-1][0], eixo)], fill=_CURVA, width=2 * E, joint="curve")
    d.line([(esquerda, eixo), (direita, eixo)], fill=_LINHA, width=3 * E)
    r.reservar(esquerda, eixo - 2 * E, direita, eixo + 2 * E)
    valores = [pt.q for pt in reacao.pontos]
    marcados = dict.fromkeys([*_extremos(valores, maior), *(i for i in (0, len(valores) - 1) if abs(valores[i]) > 0.02 * maior)])
    for i in marcados:
        x, y = curva[i]
        texto = n(valores[i])
        w, h = r.caixa(texto, 13)
        fora = -1 if valores[i] > 0 else 1
        raio = 3 * E
        d.ellipse([x - raio, y - raio, x + raio, y + raio], fill=_CURVA)
        borda = -1 if i == 0 else 1 if i == len(valores) - 1 else 0
        r.escrever(texto, [(x, y + fora * (h / 2 + 7 * E)), (x + (borda or 1) * (w / 2 + 8 * E), y), (x - (borda or 1) * (w / 2 + 8 * E), y)], fundo=False)
    pe = imagem.height - 14 * E
    for s in (reacao.a, reacao.b):
        r.escrever(f"s = {n(s)} mm", [(px(s, 0)[0], pe)], cor=_FRACO)
    legenda = f"Reação do apoio distribuído {reacao.apoio} sobre a peça {peca}, em {resultado}"
    if reacao.s_resultante is not None and reacao.a <= reacao.s_resultante <= reacao.b:
        x = px(reacao.s_resultante, 0)[0]
        de._tracejado(d, (x, 40 * E), (x, pe - 12 * E), _REACAO)
        r.escrever(f"resultante em {n(reacao.s_resultante)} mm", [(x, pe)], cor=_REACAO)
        legenda += "; tracejada, a posição da resultante"
    return _fechar(imagem, legenda + ".")
