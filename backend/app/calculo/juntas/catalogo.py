"""Catálogo de fixadores: roscas e classes de resistência, com fonte, edição e faixa dimensional.

Os valores vêm das tabelas do capítulo 8 de Shigley (Elementos de máquinas, 8.ª ed. em português,
pp. 424, 425, 444 a 446 e 456). Elas são históricas: não equivalem a um catálogo normativo
atualizado (ISO 898-1, SAE J429, ASTM) e cada linha diz de onde veio. As resistências não são
deduzidas da classe: onde a tabela não traz um valor, ele fica ``None`` e quem usa decide.
"""

from dataclasses import dataclass
from math import pi, sqrt

FONTE = "Shigley, Elementos de Máquinas, cap. 8 (tabelas 8-1, 8-2, 8-9, 8-10, 8-11 e 8-17)"
EDICAO = "8.ª edição em português; tabelas históricas, não equivalem à norma vigente"
KPSI = 6.894757  # MPa por kpsi
POL = 25.4

#: Tabela 8-1: d, passo grosso (p, At, Ar) e passo fino (p, At, Ar); áreas em mm².
_ISO = (
    (1.6, (0.35, 1.27, 1.7), None), (2, (0.40, 2.07, 1.79), None), (2.5, (0.45, 3.39, 2.98), None),
    (3, (0.5, 5.03, 4.47), None), (3.5, (0.6, 6.78, 6.00), None), (4, (0.7, 8.78, 7.75), None),
    (5, (0.8, 14.2, 12.7), None), (6, (1.0, 20.1, 17.9), None),
    (8, (1.25, 36.6, 32.8), (1.0, 39.2, 36.0)), (10, (1.5, 58.0, 52.3), (1.25, 61.2, 56.3)),
    (12, (1.75, 84.3, 76.3), (1.25, 92.1, 86.0)), (14, (2.0, 115, 104), (1.5, 125, 116)),
    (16, (2.0, 157, 144), (1.5, 167, 157)), (20, (2.5, 245, 225), (1.5, 272, 259)),
    (24, (3.0, 353, 324), (2.0, 384, 365)), (30, (3.5, 561, 519), (2.0, 621, 596)),
    (36, (4.0, 817, 759), (2.0, 915, 884)), (42, (4.5, 1120, 1050), (2.0, 1260, 1230)),
    (48, (5.0, 1470, 1380), (2.0, 1670, 1630)), (56, (5.5, 2030, 1910), (2.0, 2300, 2250)),
    (64, (6.0, 2680, 2520), (2.0, 3030, 2980)), (72, (6.0, 3460, 3280), (2.0, 3860, 3800)),
    (80, (6.0, 4340, 4140), (1.5, 4850, 4800)), (90, (6.0, 5590, 5360), (2.0, 6100, 6020)),
    (100, (6.0, 6990, 6740), (2.0, 7560, 7470)), (110, None, (2.0, 9180, 9080)),
)

#: Tabela 8-2: (designação, d em pol, grossa (fios/pol, At, Ar), fina (fios/pol, At, Ar)); áreas em pol².
_UN = (
    ("0", 0.0600, None, (80, 0.001800, 0.001510)),
    ("1", 0.0730, (64, 0.00263, 0.00218), (72, 0.00278, 0.00237)),
    ("2", 0.0860, (56, 0.00370, 0.00310), (64, 0.00394, 0.00339)),
    ("3", 0.0990, (48, 0.00487, 0.00406), (56, 0.00523, 0.00451)),
    ("4", 0.1120, (40, 0.00604, 0.00496), (48, 0.00661, 0.00566)),
    # O livro imprime At = 0,00880 para 5-44 UNF; a ANSI B1.1 e a própria fórmula da nota da tabela dão 0,00830.
    ("5", 0.1250, (40, 0.00796, 0.00672), (44, 0.00830, 0.00716)),
    ("6", 0.1380, (32, 0.00909, 0.00745), (40, 0.01015, 0.00874)),
    ("8", 0.1640, (32, 0.0140, 0.01196), (36, 0.01474, 0.01285)),
    ("10", 0.1900, (24, 0.0175, 0.01450), (32, 0.0200, 0.0175)),
    ("12", 0.2160, (24, 0.0242, 0.0206), (28, 0.0258, 0.0226)),
    ("1/4", 0.2500, (20, 0.0318, 0.0269), (28, 0.0364, 0.0326)),
    ("5/16", 0.3125, (18, 0.0524, 0.0454), (24, 0.0580, 0.0524)),
    ("3/8", 0.3750, (16, 0.0775, 0.0678), (24, 0.0878, 0.0809)),
    ("7/16", 0.4375, (14, 0.1063, 0.0933), (20, 0.1187, 0.1090)),
    ("1/2", 0.5000, (13, 0.1419, 0.1257), (20, 0.1599, 0.1486)),
    ("9/16", 0.5625, (12, 0.182, 0.162), (18, 0.203, 0.189)),
    ("5/8", 0.6250, (11, 0.226, 0.202), (18, 0.256, 0.240)),
    ("3/4", 0.7500, (10, 0.334, 0.302), (16, 0.373, 0.351)),
    ("7/8", 0.8750, (9, 0.462, 0.419), (14, 0.509, 0.480)),
    ("1", 1.0000, (8, 0.606, 0.551), (12, 0.663, 0.625)),
    ("1 1/4", 1.2500, (7, 0.969, 0.890), (12, 1.073, 1.024)),
    ("1 1/2", 1.5000, (6, 1.405, 1.294), (12, 1.581, 1.521)),
)

_PASSO_ISO_D3 = 1.226869  # d3 = d − 1,226869·p (ISO, Tabela 8-1)
_PASSO_UN_D3 = 1.299038  # dr = d − 1,299038·p (UN, Tabela 8-2)
_PASSO_D2 = 0.649519  # dp = d − 0,649519·p


@dataclass(frozen=True)
class ItemDeRosca:
    familia: str
    designacao: str
    d_mm: float
    p_mm: float
    At_mm2: float
    Ar_mm2: float


def _construir() -> dict[tuple[str, str], ItemDeRosca]:
    itens: dict[tuple[str, str], ItemDeRosca] = {}
    for d, grossa, fina in _ISO:
        for familia, dados in (("iso_grossa", grossa), ("iso_fina", fina)):
            if dados is None:
                continue
            p, at, ar = dados
            sufixo = f"M{d:g}x{p:g}"
            itens[(familia, sufixo)] = ItemDeRosca(familia, sufixo, float(d), float(p), float(at), float(ar))
    for nome, d, grossa, fina in _UN:
        for familia, rotulo, dados in (("unc", "UNC", grossa), ("unf", "UNF", fina)):
            if dados is None:
                continue
            fios, at, ar = dados
            itens[(familia, f"{nome}-{fios} {rotulo}")] = ItemDeRosca(
                familia, f"{nome}-{fios} {rotulo}", d * POL, POL / fios, at * POL**2, ar * POL**2,
            )
    return itens


ROSCAS = _construir()


def roscas_do_catalogo() -> list[ItemDeRosca]:
    return list(ROSCAS.values())


def achar_rosca(familia: str, designacao: str) -> ItemDeRosca | None:
    chave = designacao.strip().replace("×", "x").replace("X", "x")
    achado = ROSCAS.get((familia, chave))
    if achado is not None:
        return achado
    normal = chave.lower().replace(" ", "")
    return next((r for (f, _), r in ROSCAS.items() if f == familia and r.designacao.lower().replace(" ", "") == normal),
                None)


@dataclass(frozen=True)
class ThreadGeometry:
    """Geometria da rosca em mm e mm²: ``Ad`` da haste, ``At`` de tração e ``Ar`` da raiz (d3)."""

    familia: str
    designacao: str
    d: float
    p: float
    d2: float
    d3: float
    Ad: float
    At: float
    Ar: float
    do_catalogo: bool


def geometria_da_rosca(familia: str, designacao: str, d: float | None, p: float | None) -> ThreadGeometry:
    """Do catálogo (valores tabelados) ou, se personalizada, das fórmulas do livro com ``d`` e ``p``."""
    if familia != "personalizada":
        item = achar_rosca(familia, designacao)
        if item is None:
            raise ValueError(f"Rosca {designacao!r} não encontrada no catálogo {familia}.")
        coef_d3 = _PASSO_ISO_D3 if familia.startswith("iso") else _PASSO_UN_D3
        return ThreadGeometry(
            familia, item.designacao, item.d_mm, item.p_mm, item.d_mm - _PASSO_D2 * item.p_mm,
            item.d_mm - coef_d3 * item.p_mm, pi * item.d_mm**2 / 4, item.At_mm2, item.Ar_mm2, True,
        )
    if d is None or p is None:
        raise ValueError("Rosca personalizada exige o diâmetro e o passo.")
    if p >= d / 2:
        raise ValueError("O passo da rosca precisa ser menor que a metade do diâmetro.")
    d3 = d - _PASSO_ISO_D3 * p
    d2 = d - _PASSO_D2 * p
    at = pi / 4 * (d - 0.9382 * p) ** 2  # ISO métrica, At = π/4 (d − 0,9382 p)²
    return ThreadGeometry(familia, designacao or f"d{d:g}x{p:g}", d, p, d2, d3, pi * d**2 / 4, at,
                          pi * d3**2 / 4, False)


def comprimento_roscado_padrao(familia: str, d: float, L: float) -> float:
    """Comprimento de rosca de parafuso de cabeça (Tabela 8-11, nota; polegadas: 2d + 1/4 pol)."""
    if familia in {"unc", "unf"}:
        return 2 * d + (0.25 if L <= 6 * POL else 0.5) * POL
    if L <= 125:
        return 2 * d + 6
    return 2 * d + (12 if L <= 200 else 25)


@dataclass(frozen=True)
class ClasseDeResistencia:
    id: str
    norma: str
    faixa: str
    d_min: float
    d_max: float
    Sp: float
    Sy: float | None
    Sut: float
    Se: float | None
    material: str
    fonte: str


def _sae(grau: str, faixa: str, lo: float, hi: float, sp: float, sut: float, sy: float, se: float | None,
         material: str) -> ClasseDeResistencia:
    return ClasseDeResistencia(f"SAE {grau}", "SAE J429", faixa + " pol", lo * POL, hi * POL, sp * KPSI,
                               sy * KPSI, sut * KPSI, se * KPSI if se else None, material, "Tabelas 8-9 e 8-17")


def _astm(nome: str, faixa: str, lo: float, hi: float, sp: float, sut: float, sy: float,
          material: str) -> ClasseDeResistencia:
    return ClasseDeResistencia(f"ASTM {nome}", "ASTM", faixa + " pol", lo * POL, hi * POL, sp * KPSI,
                               sy * KPSI, sut * KPSI, None, material, "Tabela 8-10")


def _iso(classe: str, faixa: str, lo: float, hi: float, sp: float, sut: float, sy: float, se: float | None,
         material: str) -> ClasseDeResistencia:
    return ClasseDeResistencia(f"ISO {classe}", "ISO 898-1", faixa, lo, hi, sp, sy, sut, se, material,
                               "Tabelas 8-11 e 8-17")


CLASSES: tuple[ClasseDeResistencia, ...] = (
    _sae("1", "1/4–1 1/2", 0.25, 1.5, 33, 60, 36, None, "Baixo ou médio carbono"),
    _sae("2", "1/4–3/4", 0.25, 0.75, 55, 74, 57, None, "Baixo ou médio carbono"),
    _sae("2 (7/8–1 1/2)", "7/8–1 1/2", 0.875, 1.5, 33, 60, 36, None, "Baixo ou médio carbono"),
    _sae("4", "1/4–1 1/2", 0.25, 1.5, 65, 115, 100, None, "Médio carbono, estirado a frio"),
    _sae("5", "1/4–1", 0.25, 1.0, 85, 120, 92, 18.6, "Médio carbono, Q&T"),
    _sae("5 (1 1/8–1 1/2)", "1 1/8–1 1/2", 1.125, 1.5, 74, 105, 81, 16.3, "Médio carbono, Q&T"),
    _sae("5.2", "1/4–1", 0.25, 1.0, 85, 120, 92, None, "Martensita de baixo carbono, Q&T"),
    _sae("7", "1/4–1 1/2", 0.25, 1.5, 105, 133, 115, 20.6, "Liga de baixo carbono, Q&T"),
    _sae("8", "1/4–1 1/2", 0.25, 1.5, 120, 150, 130, 23.2, "Liga de médio carbono, Q&T"),
    _sae("8.2", "1/4–1", 0.25, 1.0, 120, 150, 130, None, "Martensita de baixo carbono, Q&T"),
    _astm("A307", "1/4–1 1/2", 0.25, 1.5, 33, 60, 36, "Baixo carbono"),
    _astm("A325 (1/2–1)", "1/2–1", 0.5, 1.0, 85, 120, 92, "Médio carbono, Q&T"),
    _astm("A325 (1 1/8–1 1/2)", "1 1/8–1 1/2", 1.125, 1.5, 74, 105, 81, "Médio carbono, Q&T"),
    _astm("A354 BC (1/4–2 1/2)", "1/4–2 1/2", 0.25, 2.5, 105, 125, 109, "Aço-liga Q&T"),
    _astm("A354 BD", "1/4–4", 0.25, 4.0, 120, 150, 130, "Aço-liga Q&T"),
    _astm("A449 (1/4–1)", "1/4–1", 0.25, 1.0, 85, 120, 92, "Médio carbono, Q&T"),
    _astm("A490", "1/2–1 1/2", 0.5, 1.5, 120, 150, 130, "Aço-liga, Q&T"),
    _iso("4.6", "M5–M36", 5, 36, 225, 400, 240, None, "Baixo e médio carbono"),
    _iso("4.8", "M1,6–M16", 1.6, 16, 310, 420, 340, None, "Baixo e médio carbono"),
    _iso("5.8", "M5–M24", 5, 24, 380, 520, 420, None, "Baixo e médio carbono"),
    _iso("8.8", "M16–M36", 16, 36, 600, 830, 660, 129, "Médio carbono, Q&T"),
    _iso("9.8", "M1,6–M16", 1.6, 16, 650, 900, 720, 140, "Médio carbono, Q&T"),
    _iso("10.9", "M5–M36", 5, 36, 830, 1040, 940, 162, "Baixo carbono, martensita, Q&T"),
    _iso("12.9", "M1,6–M36", 1.6, 36, 970, 1220, 1100, 190, "Liga, Q&T"),
)

#: Tabela 8-8: (A, B) do modelo empírico ``km = E·d·A·exp(B·d/l)``; E em GPa e Poisson como na tabela.
MATERIAIS_EMPIRICOS = {
    "aco": {"A": 0.78715, "B": 0.62873, "E_GPa": 207.0, "poisson": 0.291},
    "aluminio": {"A": 0.79670, "B": 0.63816, "E_GPa": 71.0, "poisson": 0.334},
    "cobre": {"A": 0.79568, "B": 0.63553, "E_GPa": 119.0, "poisson": 0.326},
    "ferro_fundido": {"A": 0.77871, "B": 0.61616, "E_GPa": 100.0, "poisson": 0.211},
    "geral": {"A": 0.78952, "B": 0.62914, "E_GPa": 0.0, "poisson": 0.0},
}


def achar_classe(id_: str, d_mm: float | None = None) -> ClasseDeResistencia | None:
    """A classe pelo id. Quando há duas faixas (SAE 5), escolhe a que cobre ``d_mm``."""
    id_ = id_.strip()
    candidatas = [c for c in CLASSES if c.id == id_ or c.id.startswith(id_ + " (")]
    if not candidatas:
        return None
    if d_mm is not None:
        dentro = [c for c in candidatas if c.d_min - 1e-9 <= d_mm <= c.d_max + 1e-9]
        if dentro:
            return dentro[0]
    return candidatas[0]


def classe_cobre_diametro(classe: ClasseDeResistencia, d_mm: float) -> bool:
    return classe.d_min - 1e-9 <= d_mm <= classe.d_max + 1e-9


def area_de_tracao_iso(d: float, p: float) -> float:
    """At = π/4 (d − 0,9382 p)² da rosca métrica ISO."""
    return pi / 4 * (d - 0.9382 * p) ** 2


def furo_de_passagem(d_mm: float) -> float:
    """Furo de passagem da série média da ISO 273 (como sugestão; quem projeta pode trocar)."""
    tabela = ((1.6, 1.8), (2, 2.4), (2.5, 2.9), (3, 3.4), (4, 4.5), (5, 5.5), (6, 6.6), (8, 9), (10, 11),
              (12, 13.5), (14, 15.5), (16, 17.5), (18, 20), (20, 22), (22, 24), (24, 26), (27, 30), (30, 33),
              (36, 39), (42, 45), (48, 52), (56, 62), (64, 70), (72, 78), (80, 86), (90, 96), (100, 107))
    for nominal, furo in tabela:
        if d_mm <= nominal + 1e-9:
            return float(furo)
    return d_mm * 1.07


def diametro_equivalente_da_area(area: float) -> float:
    return sqrt(4 * area / pi)
