"""A foto da estrutura de um projeto, para reconhecer cada um de relance na lista: o 3D dela, com as seções de verdade.

Sai do Modelo em 3D (SolidWorks ou Robot) ou, sem ele, do que foi desenhado na tela Estruturas ou montado em
Barras, treliças e pórticos.
"""

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from io import BytesIO
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

from app.calculo import modelo
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao, SecaoUsada, levantar
from app.schemas import portico as pt
from app.schemas.modelo import Opcoes
from core import cena_3d as c3
from core import robot
from core import secao_desenhada as sd

#: Muda quando o desenho muda: as fotos já reveladas deixam de valer.
VERSAO = "1"
#: Onde cada documento diz que tem o que desenhar: o esqueleto do SolidWorks, o modelo do Robot, a primeira peça da
#: tela Estruturas e a primeira barra de Barras, treliças e pórticos.
SINAIS: tuple[tuple[str | int, ...], ...] = (
    ("modelo", "geometria_do_modelo", "arquivo"), ("modelo", robot.CAMPO, "nome"),
    ("portico", "pecas", 0, "id"), ("registro", "entradas", "elementos", 0, "perfil"),
)
#: Uma cor por seção: num engate ou numa mão francesa é o que separa uma peça da outra.
_CORES = ("#3f6fb5", "#d9822b", "#5b9a8b", "#8a6fb0", "#b5563f", "#c2a03a")
_APOIO = "#6f7f90"
_VAZIO = "#2b3440"
_FUNDO = (251, 251, 253)
_LARGURA, _ALTURA, _FOLGA = 720, 540, 22
#: No alto do cartão ficam os selos: a estrutura começa abaixo deles.
_TOPO = 104
#: A foto é desenhada maior e encolhida no fim, para as bordas saírem lisas.
_VEZES = 2


@dataclass(frozen=True)
class Foto:
    cena: c3.Cena
    #: Azimute e elevação de quem olha.
    vista: tuple[float, float]


def do_modelo(projeto: Mapping[str, Any], verificado: bool) -> Foto | None:
    """O Modelo em 3D; com as barras verificadas, na cor do aproveitamento. O guarda-corpo que o programa supõe
    fica de fora: a foto é do que foi modelado."""
    cena = modelo.cena(projeto, Opcoes(cor="utilizacao" if verificado else "tipo", guardas=False))
    return Foto(cena, c3.VISTAS[c3.VISTA_ISOMETRICA]) if cena and cena.barras else None


# --- As estruturas planas ----------------------------------------------------------------------------


@dataclass(frozen=True)
class _Contorno:
    """Uma seção pelo contorno dela, no lugar das formas prontas do 3D (``c3.Secao``)."""

    pontos: tuple[c3.Ponto2, ...]
    redondo: bool = False

    def contorno(self) -> list[c3.Ponto2]:
        return list(self.pontos)


def _caixa(largura: float, altura: float) -> _Contorno:
    x, y = largura / 2, altura / 2
    return _Contorno(pontos=((-x, -y), (x, -y), (x, y), (-x, y)))


def _roda(raio: float, x: float = 0.0, y: float = 0.0) -> _Contorno:
    voltas = (math.tau * i / 28 for i in range(28))
    return _Contorno(pontos=tuple((x + raio * math.cos(a), y + raio * math.sin(a)) for a in voltas), redondo=True)


def _da_parte(parte: sd.Parte, prop: Any) -> _Contorno:
    """Em torno do G. A peça corre para a direita de quem olha; o x da seção vai para o fundo."""
    if parte.forma == sd.CIRC:
        return _roda(parte.b / 2, prop.xc - parte.x, parte.y - prop.yc)
    return _Contorno(pontos=tuple((prop.xc - x, y - prop.yc) for x, y in parte.cantos))


class _Trecho:
    """Uma peça em 3D: o eixo, da esquerda para a direita, e as partes cheias e vazias da seção."""

    def __init__(self, a: c3.Ponto2, b: c3.Ponto2, usada: SecaoUsada | None, sem_secao: float) -> None:
        self.a, self.b = sorted((a, b))
        self.comprimento = math.dist(a, b)
        self.direcao = ((self.b[0] - self.a[0]) / self.comprimento, (self.b[1] - self.a[1]) / self.comprimento)
        if usada and usada.analise:
            partes = [(q.furo, _da_parte(q, usada.analise.prop)) for q in usada.analise.partes]
        else:
            # Sem desenho, um quadrado com a mesma área.
            lado = math.sqrt(usada.area) if usada else sem_secao
            partes = [(False, _caixa(lado, lado))]
        self.cheias = [c for furo, c in partes if not furo]
        self.furos = [c for furo, c in partes if furo]
        pontos = [q for c in self.cheias for q in c.pontos]
        self.largura = 2 * max(abs(t) for t, _ in pontos)
        self.altura = 2 * max(abs(s) for _, s in pontos)
        self.baixo = -min(s for _, s in pontos)

    def ponto(self, s: float, desce: float = 0.0) -> c3.Ponto:
        """A ``s`` do começo da peça e ``desce`` abaixo do eixo dela."""
        (x, y), (dx, dy) = self.a, self.direcao
        return x + dx * s + dy * desce, 0.0, y + dy * s - dx * desce

    def passa_por(self, p: c3.Ponto2) -> bool:
        return math.dist(self.a, p) + math.dist(p, self.b) - self.comprimento < 1e-6 * self.comprimento


def da_analise_plana(entrada: Mapping[str, Any]) -> pt.Portico:
    """A treliça ou o pórtico de Barras, treliças e pórticos (m) como peças da tela Estruturas."""
    def apoio(no: Mapping[str, Any]) -> str | None:
        if no["fixa_x"] and no["fixa_y"]:
            return "engaste" if no.get("fixa_rotacao") else "pino"
        return "rolete" if no["fixa_x"] or no["fixa_y"] else None

    return pt.Portico.model_validate({
        "nos": [{"id": str(n["id"]), "x": 1000 * n["x_m"], "y": 1000 * n["y_m"]} for n in entrada["nos"]],
        "pecas": [{"id": str(b["id"]), "no_i": str(b["no_i"]), "no_j": str(b["no_j"]),
                   "forma": {"tipo": "perfil", "perfil": b["perfil"], "eixo": "x"}} for b in entrada["elementos"]],
        "apoios": [{"id": str(n["id"]), "no": str(n["id"]), "tipo": tipo} for n in entrada["nos"] if (tipo := apoio(n))],
    })


def do_portico(portico: pt.Portico, fontes: Mapping[str, FonteDeSecao]) -> Foto | None:
    """As peças (mm), cada uma com a seção dela, e os apoios."""
    nos = {n.id: (n.x, n.y) for n in portico.nos}
    pecas = [p for p in portico.pecas if p.no_i in nos and p.no_j in nos and nos[p.no_i] != nos[p.no_j]]
    if not pecas:
        return None
    pontas = [nos[no] for p in pecas for no in (p.no_i, p.no_j)]
    tamanho = max(max(v) - min(v) for v in zip(*pontas, strict=True))
    usadas = levantar(portico, fontes)[1]
    da_peca = {id_: (i, usada) for i, usada in enumerate(usadas) for id_ in usada.pecas}
    trechos: dict[str, _Trecho] = {}
    barras: list[c3.BarraCena] = []
    for p in pecas:
        i, usada = da_peca.get(p.id, (len(usadas), None))
        trechos[p.id] = t = _Trecho(nos[p.no_i], nos[p.no_j], usada, tamanho / 40)
        inicio, fim, sobra = 0.0, t.comprimento, 1e-3 * tamanho
        barras += [c3.BarraCena(p.id, t.ponto(inicio), t.ponto(fim), c, cor=_CORES[i % len(_CORES)]) for c in t.cheias]
        # O vazio passa um fio das pontas da peça: ali ele aparece, escuro, e o tubo se lê como tubo.
        barras += [c3.BarraCena(p.id, t.ponto(inicio - sobra), t.ponto(fim + sobra), c, cor=_VAZIO) for c in t.furos]
    barras += _apoios(portico, nos, trechos, 0.035 * tamanho)
    # Quase de frente, porque a estrutura é plana; o pouco de lado mostra a seção na ponta das peças.
    return Foto(c3.Cena(barras=tuple(barras)), (-62.0, 20.0))


def _apoios(
    portico: pt.Portico, nos: Mapping[str, c3.Ponto2], trechos: Mapping[str, _Trecho], h: float,
) -> Iterable[c3.BarraCena]:
    """Bloco no engaste, rolo no rolete, cunha nos outros e uma base corrida no apoio distribuído."""
    for apoio in portico.apoios:
        p = nos.get(apoio.no)
        aqui = [t for t in trechos.values() if p and t.passa_por(p)]
        if p is None or not aqui:
            continue
        largura, altura = (max(1.6 * h, *(getattr(t, lado) for t in aqui)) for lado in ("largura", "altura"))
        if apoio.tipo in ("engaste", "deslizante"):
            # Do lado de fora da peça: na ponta da viga em balanço é a parede; no pé do pilar, o chão.
            rumo = [sum(t.direcao[e] * (1 if math.dist(t.a, p) < math.dist(t.b, p) else -1) for t in aqui) for e in (0, 1)]
            norma = math.hypot(*rumo)
            fora = (rumo[0] / norma, rumo[1] / norma) if norma > 1e-6 else (0.0, 1.0)
            yield c3.BarraCena(apoio.id, (p[0], 0.0, p[1]), (p[0] - fora[0] * h, 0.0, p[1] - fora[1] * h),
                               _caixa(1.8 * largura, 1.8 * altura), cor=_APOIO)
            continue
        topo = p[1] - max((t.baixo / abs(t.direcao[0]) for t in aqui if abs(t.direcao[0]) > 0.5), default=0.0)
        forma = _roda(0.8 * h, 0.0, -0.8 * h) if apoio.tipo == "rolete" else _Contorno(
            pontos=((0.0, 0.0), (h, -1.7 * h), (-h, -1.7 * h)))
        yield c3.BarraCena(apoio.id, (p[0], -largura / 2, topo), (p[0], largura / 2, topo), forma, cor=_APOIO)
    for base in portico.apoios_distribuidos:
        if t := trechos.get(base.peca):
            ate = t.comprimento if base.b is None else min(base.b, t.comprimento)
            meio = t.baixo + h / 2
            yield c3.BarraCena(base.id, t.ponto(base.a, meio), t.ponto(ate, meio), _caixa(1.3 * t.largura, h), cor=_APOIO)


# --- O desenho -------------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Face:
    pontos: Sequence[c3.Ponto]
    cor: str
    #: Entre faces do mesmo grupo não vai risco: o tubo redondo sai liso.
    grupo: int
    opacidade: float = 1.0


def _faces(cena: c3.Cena) -> Iterable[_Face]:
    pontas = [p for b in cena.barras for p in (b.inicio, b.fim)]
    tamanho = max(max(v) - min(v) for v in zip(*pontas, strict=True))
    grupo = 0
    for barra in cena.barras:
        # O perfil que o catálogo não conhece aparece como uma barra fina.
        secao = barra.secao or c3.Secao(d=tamanho / 120, b=tamanho / 120)
        redondo = secao.redondo if isinstance(secao, _Contorno) else secao.forma == c3.FORMA_TUBO_CIRCULAR
        grupo += 1
        for pontos, tampa in c3._faces_da_barra(replace(barra, secao=secao), math.inf):
            grupo += tampa or not redondo
            yield _Face(pontos, barra.cor, grupo)
    for apoio in cena.apoios:
        for pontos in c3._faces_do_apoio(apoio, 0.03 * tamanho):
            grupo += 1
            yield _Face(pontos, _APOIO, grupo)
    for painel in cena.paineis:
        grupo += 1
        yield _Face(painel.pontos, painel.cor, grupo, painel.opacidade)


def revelar(foto: Foto) -> bytes:
    """A cena num JPEG de 4 por 3, do maior tamanho que couber. Em cada ponto aparece a face mais perto de quem olha."""
    camera = c3.Camera(*foto.vista)
    luz = camera.luz()
    faces = []
    for face in _faces(foto.cena):
        normal = c3.normal_da_face(face.pontos)
        de_frente = c3._dot(normal, camera.olho) if normal else 0.0
        translucida = face.opacidade < 1.0
        # O avesso de um sólido não aparece; a chapa se vê dos dois lados.
        if normal is None or abs(de_frente) < 1e-6 or (de_frente < 0 and not translucida):
            continue
        claridade = c3._dot(normal, luz)
        cor = c3._rgb(c3.sombrear(face.cor, abs(claridade) if translucida else claridade))
        tela = np.array([(*camera.tela(p), camera.profundidade(p)) for p in face.pontos])
        # Quanto a profundidade muda por unidade da tela, para a direita e para baixo.
        inclinacao = -c3._dot(normal, camera.direita) / de_frente, c3._dot(normal, camera.cima) / de_frente
        faces.append((face, tela, inclinacao, cor))
    todos = np.concatenate([tela[:, :2] for _, tela, _, _ in faces])
    canto, vao = todos.min(axis=0), np.maximum(np.ptp(todos, axis=0), 1e-9)
    medida = np.array([_LARGURA, _ALTURA]) * _VEZES
    antes = np.array([_FOLGA, _TOPO]) * _VEZES
    cabe = medida - antes - _FOLGA * _VEZES
    k = float((cabe / vao).min())
    margem = antes + (cabe - vao * k) / 2
    largura, altura = (int(v) for v in medida)

    imagem = np.full((altura, largura, 3), _FUNDO, dtype=np.float32)
    perto = np.full((altura, largura), -np.inf)
    grupos = np.zeros((altura, largura), dtype=np.int64)
    folga = 1e-4 * float(vao.max())
    for face, tela, (para_direita, para_baixo), cor in sorted(faces, key=lambda f: f[0].opacidade < 1.0):
        xy = (tela[:, :2] - canto) * k + margem
        x0, y0 = (int(v) for v in np.floor(xy.min(axis=0)))
        x1, y1 = (int(v) + 1 for v in np.ceil(xy.max(axis=0)))
        mascara = Image.new("1", (x1 - x0, y1 - y0))
        ImageDraw.Draw(mascara).polygon([(float(x) - x0, float(y) - y0) for x, y in xy], fill=1)
        ys, xs = np.ogrid[y0:y1, x0:x1]
        z = tela[0, 2] + ((xs - xy[0, 0]) * para_direita + (ys - xy[0, 1]) * para_baixo) / k
        z = np.clip(z, tela[:, 2].min(), tela[:, 2].max())
        aqui = np.s_[y0:y1, x0:x1]
        ganha = np.asarray(mascara) & (z > perto[aqui] + folga)
        if face.opacidade < 1.0:
            imagem[aqui][ganha] = imagem[aqui][ganha] * (1 - face.opacidade) + np.array(cor) * face.opacidade
            grupos[aqui][ganha] += face.grupo << 32
        else:
            imagem[aqui][ganha] = cor
            perto[aqui][ganha] = z[ganha]
            grupos[aqui][ganha] = face.grupo
    risco = np.zeros((altura, largura), dtype=bool)
    risco[:, 1:] |= grupos[:, 1:] != grupos[:, :-1]
    risco[1:] |= grupos[1:] != grupos[:-1]
    imagem[risco] *= 0.55
    saida = BytesIO()
    inteira = Image.fromarray(imagem.round().astype(np.uint8))
    inteira.resize((_LARGURA, _ALTURA), Image.Resampling.LANCZOS).save(saida, "JPEG", quality=88)
    return saida.getvalue()
