"""Figuras do memorial: vistas 3D coloridas e gráficos, desenhados com Pillow.

A tela desenha as mesmas coisas em WebGL e Plotly; aqui sai o PNG do Word, a partir dos mesmos números.
"""

from __future__ import annotations

import textwrap
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw

from app.calculo.fea import malha
from app.calculo.fea.leitura import Vetor
from app.calculo.fea.verificacoes import num
from app.calculo.juntas.desenho import _fonte as fonte
from app.schemas import resultados_fea as s

_SUAVE = 2
_TEXTO, _FRACO, _GRADE = (30, 36, 44), (110, 120, 132), (222, 227, 233)
_SEM_DADO = (206, 211, 218)
AZUL, VERMELHO, LARANJA, VERDE, CINZA = (37, 125, 224), (190, 40, 45), (244, 114, 48), (0, 184, 148), (130, 138, 148)
SERIES = (AZUL, LARANJA, VERDE, (120, 70, 170), (0, 130, 145), (160, 100, 60))

PALETAS: dict[str, tuple[tuple[int, int, int], ...]] = {
    "sequencial": ((255, 246, 205), (253, 208, 112), (249, 148, 66), (226, 80, 46), (166, 24, 48), (92, 10, 40)),
    "invertida": ((92, 10, 40), (166, 24, 48), (226, 80, 46), (249, 148, 66), (253, 208, 112), (255, 246, 205)),
    "regime": ((221, 227, 234), (47, 127, 193), (242, 163, 58), (166, 24, 48)),
    "solidworks": ((0, 0, 255), (0, 170, 255), (0, 255, 170), (85, 255, 0), (255, 255, 0), (255, 128, 0), (255, 0, 0)),
}


def cores(valores: Vetor, baixo: float, alto: float, paleta: str) -> Vetor:
    """Cor RGB de cada valor; NaN vira o cinza de "sem dado"."""
    pontos = np.array(PALETAS[paleta], dtype=np.float64)
    t = np.clip((valores - baixo) / max(alto - baixo, 1e-12), 0, 1)
    posicao = np.linspace(0, 1, len(pontos))
    sem = np.isnan(t)
    t = np.where(sem, 0, t)
    rgb = np.column_stack([np.interp(t, posicao, pontos[:, k]) for k in range(3)])
    rgb[sem] = _SEM_DADO
    return rgb


# --------------------------------------------------------------------------- vista 3D


@dataclass(slots=True)
class Camera:
    """Projeção paralela: direção de quem olha, eixos da tela, centro e escala (px/mm)."""

    direita: Vetor
    cima: Vetor
    frente: Vetor
    centro: Vetor
    escala: float
    largura: int
    altura: int

    def projetar(self, p: Vetor) -> tuple[Vetor, Vetor]:
        r = p - self.centro
        x = self.largura / 2 + (r @ self.direita) * self.escala
        y = self.altura / 2 - (r @ self.cima) * self.escala
        return np.stack([x, y], axis=-1), r @ self.frente


def _eixos(frente: Vetor) -> tuple[Vetor, Vetor, Vetor]:
    f = frente / np.linalg.norm(frente)
    acima = np.array([0.0, 1.0, 0.0]) if abs(f[1]) < 0.95 else np.array([0.0, 0.0, 1.0])
    direita = np.cross(acima, f)
    direita /= np.linalg.norm(direita)
    return direita, np.cross(f, direita), f


def enquadrar(frente: Vetor, pontos: Vetor, largura: int, altura: int, folga: float = 0.9) -> Camera:
    direita, cima, f = _eixos(frente)
    a, b = pontos @ direita, pontos @ cima
    meio = direita * (a.min() + a.max()) / 2 + cima * (b.min() + b.max()) / 2 + f * float((pontos @ f).mean())
    vao = max(float(np.ptp(a)) / largura, float(np.ptp(b)) / altura, 1e-6)
    return Camera(direita, cima, f, meio, folga / vao, largura, altura)


def melhor_direcao(sup: malha.Superficie | None, valores: Vetor | None, pontos: Vetor, pesos: Vetor) -> Vetor:
    """Entre as 8 isométricas, a que mostra mais das regiões carregadas."""
    candidatas = [np.array([x, 0.75 * y, z], dtype=np.float64) for x in (1, -1) for y in (1, -1) for z in (1, -1)]
    if sup is None or valores is None:
        return candidatas[0]
    normal, area = malha.normais(sup)
    no_triangulo = np.nan_to_num(valores[sup.triangulos].mean(axis=1), nan=0.0)
    peso = area * np.abs(no_triangulo)
    notas = [float((peso * np.clip(normal @ (c / np.linalg.norm(c)), 0, None)).sum()) for c in candidatas]
    return candidatas[int(np.argmax(notas))]


def _dizer(valor: float, casas: int, logaritmica: bool) -> str:
    """O número da escala. Na logarítmica, o valor é o expoente e o texto é o número inteiro."""
    if not logaritmica:
        return num(valor, casas)
    inteiro = 10.0**valor
    if inteiro < 1e7:
        return num(inteiro, 0)
    k = int(np.floor(valor + 1e-9))
    return f"{num(10.0 ** (valor - k), 1)}E{k}"


def _escala_de_cor(d: ImageDraw.ImageDraw, x: int, y: int, h: int, baixo: float, alto: float, unidade: str, paleta: str,
                   limite: float | None, corta: bool, casas: int, marca: str, logaritmica: bool = False) -> None:
    k = _SUAVE
    f = fonte(11 * k)
    n = h
    rgb = cores(np.linspace(alto, baixo, n), baixo, alto, paleta)
    for i in range(n):
        d.line([x, y + i, x + 16 * k, y + i], fill=tuple(int(c) for c in rgb[i]))
    d.rectangle([x, y, x + 16 * k, y + h], outline=_FRACO)
    for i in range(6):
        valor = alto - (alto - baixo) * i / 5
        yy = y + h * i / 5
        texto = ("≥ " if corta and i == 0 else "") + _dizer(valor, casas, logaritmica)
        d.line([x + 16 * k, yy, x + 20 * k, yy], fill=_FRACO)
        d.text((x + 23 * k, yy - 7 * k), texto, fill=_TEXTO, font=f)
    d.text((x, y - 20 * k), unidade, fill=_TEXTO, font=f)
    if limite is not None and baixo < limite < alto:
        yy = y + h * (alto - limite) / (alto - baixo)
        d.line([x - 5 * k, yy, x + 16 * k, yy], fill=(0, 0, 0), width=2 * k)
        d.text((x - 24 * k, yy - 7 * k), marca, fill=_TEXTO, font=f)
    d.rectangle([x, y + h + 12 * k, x + 16 * k, y + h + 24 * k], fill=_SEM_DADO, outline=_FRACO)
    d.text((x + 23 * k, y + h + 11 * k), "sem dado", fill=_FRACO, font=f)


def _triade(d: ImageDraw.ImageDraw, cam: Camera) -> None:
    k = _SUAVE
    ox, oy = 46 * k, cam.altura - 44 * k
    for nome, eixo, cor in (("X", [1, 0, 0], (200, 40, 40)), ("Y", [0, 1, 0], (30, 140, 60)), ("Z", [0, 0, 1], (40, 80, 200))):
        e = np.array(eixo, dtype=np.float64)
        x, y = ox + 30 * k * float(e @ cam.direita), oy - 30 * k * float(e @ cam.cima)
        d.line([ox, oy, x, y], fill=cor, width=2 * k)
        d.text((x + 2 * k, y - 7 * k), nome, fill=cor, font=fonte(11 * k))


def vista(
    *, titulo: str, unidade: str, valores: Vetor, pontos: Vetor, pontos_valor: Vetor, sup: malha.Superficie | None,
    contorno: Vetor | None, paleta: str = "sequencial", limite: float | None = None, casas: int = 0,
    pico: s.PontoMedido | None = None, direcao: Vetor | None = None, raio_do_detalhe: float | None = None, ponto: str = "nó",
    classes: Sequence[str] = (), faixa: tuple[float, float] | None = None, so_acima: bool = False, marca: str = "lim", largura: int = 900, altura: int = 560,
    logaritmica: bool = False,
) -> bytes:
    """PNG da peça colorida. Sem superfície, desenha os pontos; ``so_acima`` mostra só o que passa do limite.
    Com ``logaritmica``, os valores são o log10 da grandeza e os números saem em 10^valor."""
    k = _SUAVE
    w, h = largura * k, altura * k
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    base = faixa or (min(0.0, float(pontos_valor.min())), float(pontos_valor.max()))
    frente = direcao if direcao is not None else melhor_direcao(sup, valores, pontos, pontos_valor)
    tudo = sup.vertices if sup is not None else pontos
    area = (w - 130 * k, h)
    if raio_do_detalhe and pico is not None:
        c = np.array(pico.ponto)
        cam = enquadrar(frente, c + raio_do_detalhe * np.array([[1, 1, 1], [-1, -1, -1], [1, -1, 1], [-1, 1, -1]]), *area)
    else:
        cam = enquadrar(frente, tudo, *area, folga=0.84)

    # Tudo o que se desenha vai do fundo para a frente: triângulos, traços do contorno e pontos. As listas
    # saem do numpy de uma vez e um laço só desenha; um lambda por triângulo custava segundos por figura.
    camadas: list[tuple[Vetor, Callable[[int], None]]] = []
    if sup is not None:
        normal, _ = malha.normais(sup)
        luz = cam.frente * 0.8 + cam.cima * 0.5 + cam.direita * 0.3
        virado = normal @ cam.frente > 0
        cantos, fundo = cam.projetar(sup.vertices)
        tri = sup.triangulos[virado]
        x, y = cantos[..., 0][tri], cantos[..., 1][tri]
        na_tela = (x.max(axis=1) > 0) & (x.min(axis=1) < area[0]) & (y.max(axis=1) > 0) & (y.min(axis=1) < h)
        tri, n = tri[na_tela], normal[virado][na_tela]
        cor = np.full((len(tri), 3), 226.0) if so_acima else cores(valores[tri].mean(axis=1), *base, paleta)
        brilho = 0.72 + 0.28 * np.clip(n @ (luz / np.linalg.norm(luz)), 0, 1)
        cor_tri = [tuple(c) for c in np.clip(cor * brilho[:, None], 0, 255).astype(int).tolist()]
        poligonos = cantos[tri].reshape(len(tri), 6).tolist()
        camadas.append((fundo[tri].mean(axis=1), lambda i: d.polygon(poligonos[i], fill=cor_tri[i])))
    if contorno is not None and len(contorno):
        pares = contorno.reshape(-1, 2, 3)
        comprimento = np.linalg.norm(pares[:, 1] - pares[:, 0], axis=1)
        folga_z = 0.004 * float(np.ptp(tudo, axis=0).max())
        passo = max(float(np.ptp(tudo, axis=0).max()) / 60, 1e-6)
        # Cada aresta em pedaços, para a profundidade de cada pedaço decidir o que fica na frente.
        partes = np.maximum(1, np.ceil(comprimento / passo)).astype(int)
        qual = np.repeat(np.arange(len(pares)), partes)
        j = np.arange(int(partes.sum())) - np.repeat(np.cumsum(partes) - partes, partes)
        a, b = pares[qual, 0], pares[qual, 1]
        p0, z0 = cam.projetar(a + (b - a) * (j / partes[qual])[:, None])
        p1, z1 = cam.projetar(a + (b - a) * ((j + 1) / partes[qual])[:, None])
        tracos = np.hstack([p0, p1]).tolist()
        camadas.append(((z0 + z1) / 2 + folga_z, lambda i: d.line(tracos[i], fill=(70, 78, 90), width=k)))
    quais = np.arange(len(pontos)) if sup is None else np.zeros(0, dtype=int)
    if so_acima and limite is not None:
        if sup is None:  # sem a peça, os outros pontos dão o contorno
            claros, z_claros = cam.projetar(pontos[:: max(1, len(pontos) // 6000)])
            lista_claros, rc = claros.tolist(), 1.8 * k
            camadas.append((z_claros, lambda i: d.ellipse(
                [lista_claros[i][0] - rc, lista_claros[i][1] - rc, lista_claros[i][0] + rc, lista_claros[i][1] + rc], fill=(222, 226, 231))))
        quais = np.flatnonzero(pontos_valor > limite)
    if len(quais):
        p2, z = cam.projetar(pontos[quais])
        lista, r = p2.tolist(), (2.6 if so_acima or len(quais) > 3000 else 3.4) * k
        cor_ponto = [VERMELHO] * len(quais) if so_acima else [tuple(c) for c in cores(pontos_valor[quais], *base, paleta).astype(int).tolist()]
        camadas.append((z + (1e9 if so_acima else 0.0), lambda i: d.ellipse(
            [lista[i][0] - r, lista[i][1] - r, lista[i][0] + r, lista[i][1] + r], fill=cor_ponto[i])))
    if camadas:
        profundidade = np.concatenate([np.asarray(z, dtype=np.float64) for z, _ in camadas])
        camada = np.concatenate([np.full(len(z), c) for c, (z, _) in enumerate(camadas)])
        indice = np.concatenate([np.arange(len(z)) for z, _ in camadas])
        ordem = np.argsort(profundidade, kind="stable")
        desenhos = [f for _, f in camadas]
        for c, i in zip(camada[ordem].tolist(), indice[ordem].tolist(), strict=True):
            desenhos[c](i)

    if pico is not None and not so_acima:
        p2, _ = cam.projetar(np.array([pico.ponto]))
        x, y = p2[0]
        if 0 < x < area[0] and 0 < y < h:
            r = 8 * k
            d.ellipse([x - r, y - r, x + r, y + r], outline=(0, 0, 0), width=2 * k)
            texto = " ".join(x for x in (_dizer(pico.valor, casas, logaritmica), unidade, f"({ponto} {pico.id})") if x)
            f = fonte(12 * k)
            tam = d.textlength(texto, font=f)
            tx = min(max(x + 14 * k, 6 * k), area[0] - tam - 10 * k)
            ty = y - 30 * k if y > 90 * k else y + 16 * k
            d.line([x, y, tx, ty + 8 * k], fill=(0, 0, 0), width=k)
            d.rectangle([tx - 4 * k, ty - 2 * k, tx + tam + 4 * k, ty + 17 * k], fill=(255, 255, 255), outline=_FRACO)
            d.text((tx, ty), texto, fill=_TEXTO, font=f)
    d.rectangle([w - 130 * k, 0, w, h], fill=(255, 255, 255))
    if so_acima:
        d.ellipse([w - 120 * k, 70 * k, w - 112 * k, 78 * k], fill=VERMELHO)
        d.text((w - 106 * k, 66 * k), f"> {num(limite, casas)} {unidade}", fill=_TEXTO, font=fonte(11 * k))
    elif classes:
        for i, nome in enumerate(classes):
            y0 = (74 + 46 * i) * k
            d.rectangle([w - 122 * k, y0, w - 108 * k, y0 + 14 * k], fill=PALETAS["regime"][i], outline=_FRACO)
            for j, trecho in enumerate(textwrap.wrap(nome, 15)):
                d.text((w - 102 * k, y0 + (14 * j - 1) * k), trecho, fill=_TEXTO, font=fonte(11 * k))
    else:
        corta = float(pontos_valor.max()) > base[1] * 1.0001
        _escala_de_cor(d, w - 88 * k, 74 * k, h - 170 * k, *base, unidade, paleta, limite, corta, casas, marca, logaritmica)
    d.rectangle([0, 0, w, 30 * k], fill=(255, 255, 255))
    d.text((12 * k, 7 * k), titulo, fill=_TEXTO, font=fonte(14 * k))
    _triade(d, cam)
    return _png(img)


def miniatura(png: bytes, largura: int = 360) -> bytes:
    """Só a peça de uma figura de ``vista``, sem o título nem a escala de cores: vai na lista de estudos."""
    with Image.open(BytesIO(png)) as aberta:
        img = aberta.convert("RGB")
    img = img.crop((0, 30, img.width - 130, img.height))
    img = img.resize((largura, round(img.height * largura / img.width)), Image.Resampling.LANCZOS)
    buf = BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


def _png(img: Image.Image) -> bytes:
    menor = img.resize((img.width // _SUAVE, img.height // _SUAVE), Image.Resampling.LANCZOS)
    buf = BytesIO()
    menor.save(buf, "PNG")  # "optimize" custava 3× o tempo para 4 % de arquivo
    return buf.getvalue()


# --------------------------------------------------------------------------- gráficos


@dataclass(slots=True)
class Serie:
    nome: str
    x: Sequence[float]
    y: Sequence[float]
    cor: tuple[int, int, int] = AZUL
    tipo: str = "linha"  # linha, pontos, destaque (ponto maior), barras ou tracejada


def _marcas(baixo: float, alto: float, quantas: int = 5) -> list[float]:
    """Marcas redondas (1, 2, 2,5 ou 5 vezes uma potência de 10) que cobrem a faixa."""
    # Série constante também precisa de uma faixa: sem ela, a escala estoura.
    vao = max(alto - baixo, 1e-6 * max(abs(alto), abs(baixo)), 1e-12)
    bruto = vao / quantas
    potencia = 10.0 ** np.floor(np.log10(bruto))
    passo = next(m * potencia for m in (1, 2, 2.5, 5, 10) if m * potencia >= bruto * 0.999)
    inicio, fim = np.floor(baixo / passo + 1e-9), np.ceil(alto / passo - 1e-9)
    return [float(v * passo) for v in np.arange(inicio, max(fim, inicio + 1) + 0.5)]


def redondo(valor: float) -> float:
    """O maior 1, 2 ou 5 vezes uma potência de 10 que não passa do valor."""
    potencia = float(10.0 ** np.floor(np.log10(valor)))
    return next(m * potencia for m in (5, 2, 1) if m * potencia <= valor * 1.0001)


def _marcas_log(baixo: float, alto: float) -> list[float]:
    """Marcas do eixo logarítmico, em log10: as décadas, com 2 e 5 no meio quando são poucas."""
    k0, k1 = int(np.floor(baixo + 1e-9)), int(np.ceil(alto - 1e-9))
    if k1 - k0 > 3:
        return [float(k) for k in range(k0, k1 + 1)]
    todas = [float(k + np.log10(m)) for k in range(k0, k1 + 1) for m in (1, 2, 5)]
    de = max((v for v in todas if v <= baixo + 1e-9), default=todas[0])
    ate = min((v for v in todas if v >= alto - 1e-9), default=todas[-1])
    return [v for v in todas if de <= v <= (ate if ate > de else de + 1)]


def _casas(marcas: Sequence[float]) -> int:
    passo = abs(marcas[1] - marcas[0]) if len(marcas) > 1 else 1
    return max(0, min(6, int(np.ceil(-np.log10(passo) - 1e-9)) + (1 if round(passo / 10 ** np.floor(np.log10(passo)), 3) == 2.5 else 0)))


def grafico(titulo: str, eixo_x: str, eixo_y: str, series: Sequence[Serie], *, horizontais: Sequence[tuple[str, float]] = (),
            verticais: Sequence[tuple[str, float]] = (), largura: int = 900, altura: int = 430, zero: bool = True,
            logaritmico: bool = False) -> bytes:
    """Gráfico de linhas ou pontos. ``logaritmico`` vale para os dois eixos (curva S-N)."""
    if logaritmico:
        def lg(v: Sequence[float]) -> list[float]:
            return np.log10(np.maximum(np.asarray(v, dtype=float), 1e-9)).tolist()  # type: ignore[no-any-return]

        series = [replace(q, x=lg(q.x), y=lg(q.y)) for q in series]
        horizontais, verticais = [(n, lg([v])[0]) for n, v in horizontais], [(n, lg([v])[0]) for n, v in verticais]
    k = _SUAVE
    w, h = largura * k, altura * k
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    f, fp = fonte(14 * k), fonte(11 * k)
    d.text((12 * k, 8 * k), titulo, fill=_TEXTO, font=f)
    xs = np.concatenate([np.asarray(q.x, dtype=float) for q in series if len(q.x)] or [np.array([0.0, 1.0])])
    ys = np.concatenate([np.asarray(q.y, dtype=float) for q in series if len(q.y)] or [np.array([0.0, 1.0])])
    xs, ys = np.r_[xs, [v for _, v in verticais]], np.r_[ys, [v for _, v in horizontais]]
    if logaritmico:
        mx, my = _marcas_log(float(xs.min()), float(xs.max())), _marcas_log(float(ys.min()), float(ys.max()))
    else:
        mx = _marcas(float(xs.min()), float(xs.max()), 8)
        my = _marcas(min(0.0, float(ys.min())) if zero else float(ys.min()), float(ys.max()))
    # A legenda quebra de linha em vez de cortar o nome da face.
    legenda: list[tuple[float, int, Serie]] = []
    x_leg, linha_leg = 130.0 * k, 0
    for q in series if len(series) > 1 else ():
        vao = 44 * k + d.textlength(q.nome, font=fp)
        if legenda and x_leg + vao > w - 10 * k:
            x_leg, linha_leg = 130.0 * k, linha_leg + 1
        legenda.append((x_leg, linha_leg, q))
        x_leg += vao
    esq, topo, dir_, base = 74 * k, (62 + 17 * linha_leg) * k, w - 22 * k, h - 50 * k

    def pt(x: float, y: float) -> tuple[float, float]:
        return (esq + (dir_ - esq) * (x - mx[0]) / (mx[-1] - mx[0]), base - (base - topo) * (y - my[0]) / (my[-1] - my[0]))

    for v in my:
        _, y = pt(mx[0], v)
        d.line([esq, y, dir_, y], fill=_GRADE, width=k)
        texto = _dizer(v, _casas(my), logaritmico)
        d.text((esq - 7 * k - d.textlength(texto, font=fp), y - 7 * k), texto, fill=_FRACO, font=fp)
    for v in mx:
        x, _ = pt(v, my[0])
        d.line([x, base, x, base + 4 * k], fill=_FRACO, width=k)
        texto = _dizer(v, _casas(mx), logaritmico)
        meio = d.textlength(texto, font=fp) / 2
        d.text((min(x - meio, w - 2 * meio - 3 * k), base + 7 * k), texto, fill=_FRACO, font=fp)
    d.line([esq, base, dir_, base], fill=_FRACO, width=k)
    d.text((dir_ - d.textlength(eixo_x, font=fp), base + 25 * k), eixo_x, fill=_TEXTO, font=fp)
    d.text((12 * k, 34 * k), eixo_y, fill=_TEXTO, font=fp)

    for nome, v in horizontais:
        _, y = pt(mx[0], v)
        d.line([esq, y, dir_, y], fill=VERMELHO, width=k)
        d.text((dir_ - d.textlength(nome, font=fp) - 4 * k, y - 16 * k), nome, fill=VERMELHO, font=fp)
    for q in series:
        pontos = [pt(float(x), float(y)) for x, y in zip(q.x, q.y, strict=True)]
        if q.tipo in ("pontos", "destaque"):
            raio = (2.4 if q.tipo == "pontos" else 5) * k
            for x, y in pontos:
                d.ellipse([x - raio, y - raio, x + raio, y + raio], fill=q.cor)
        elif q.tipo == "barras":
            vao = (dir_ - esq) / max(len(pontos), 1) * 0.36
            for x, y in pontos:
                d.rectangle([x - vao, y, x + vao, base], fill=q.cor)
        elif q.tipo == "tracejada":
            for (x1, y1), (x2, y2) in zip(pontos[:-1], pontos[1:], strict=True):
                n = max(1, int(np.hypot(x2 - x1, y2 - y1) / (8 * k)))
                for j in range(0, n, 2):
                    a, b = j / n, min(1.0, (j + 1) / n)
                    d.line([x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b], fill=q.cor, width=2 * k)
        elif len(pontos) > 1:
            d.line(pontos, fill=q.cor, width=2 * k, joint="curve")
            if len(pontos) <= 30:
                for x, y in pontos:
                    d.ellipse([x - 3 * k, y - 3 * k, x + 3 * k, y + 3 * k], fill=q.cor)
    for nome, v in verticais:
        x, _ = pt(v, my[0])
        d.line([x, topo, x, base], fill=VERMELHO, width=k)
        d.text((x + 4 * k, topo), nome, fill=VERMELHO, font=fp)
    for x, i, q in legenda:
        y = (42 + 17 * i) * k
        d.line([x, y, x + 16 * k, y], fill=q.cor, width=3 * k)
        d.text((x + 20 * k, y - 7 * k), q.nome, fill=_TEXTO, font=fp)
    return _png(img)


def circulos_de_mohr(m: s.EstadoNoPonto, largura: int = 900, altura: int = 470) -> bytes:
    """Os três círculos do ponto crítico, na mesma escala nos dois eixos."""
    k = _SUAVE
    w, h = largura * k, altura * k
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    f, fp = fonte(14 * k), fonte(11 * k)
    d.text((12 * k, 8 * k), f"Círculos de Mohr no nó {m.no}", fill=_TEXTO, font=f)
    baixo, alto = min(m.p3, 0.0), max(m.p1, 0.0)
    vao = max(alto - baixo, 1e-6)
    escala = min((w - 150 * k) / vao, (h - 130 * k) / max(m.p1 - m.p3, 1e-6))
    x0 = w / 2 - escala * (baixo + alto) / 2
    y0 = 45 * k + (h - 75 * k) / 2

    def x(v: float) -> float:
        return x0 + escala * v

    d.line([40 * k, y0, w - 40 * k, y0], fill=_FRACO, width=k)
    d.line([x(0), 45 * k, x(0), h - 30 * k], fill=_FRACO, width=k)
    d.text((w - 70 * k, y0 + 6 * k), "σ [MPa]", fill=_TEXTO, font=fp)
    d.text((x(0) + 5 * k, 42 * k), "τ [MPa]", fill=_TEXTO, font=fp)
    for a, b, cor in ((m.p3, m.p1, AZUL), (m.p2, m.p1, LARANJA), (m.p3, m.p2, VERDE)):
        r = escala * (b - a) / 2
        if r > k:
            d.ellipse([x(a), y0 - r, x(b), y0 + r], outline=cor, width=2 * k)
    vistos: list[float] = []
    for nome, v in (("P1", m.p1), ("P3", m.p3), ("P2", m.p2)):
        # Principais quase iguais: o rótulo desce uma linha em vez de cobrir o outro.
        nivel = sum(abs(x(v) - z) < 90 * k for z in vistos)
        vistos.append(x(v))
        d.ellipse([x(v) - 3 * k, y0 - 3 * k, x(v) + 3 * k, y0 + 3 * k], fill=_TEXTO)
        texto = f"{nome} = {num(v, 1)}"
        d.text((x(v) - d.textlength(texto, font=fp) / 2, y0 + (9 + 15 * nivel) * k), texto, fill=_TEXTO, font=fp)
    topo = y0 - escala * (m.p1 - m.p3) / 2
    texto = f"τ máx. = {num(m.cisalhamento_maximo, 1)}"
    d.text((x((m.p1 + m.p3) / 2) - d.textlength(texto, font=fp) / 2, topo - 18 * k), texto, fill=_TEXTO, font=fp)
    return _png(img)
