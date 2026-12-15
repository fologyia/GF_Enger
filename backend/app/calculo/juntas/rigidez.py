"""Rigidez axial da junta: o fixador (trechos elásticos em série) e os membros (troncos de cone).

Shigley, §8-4 e §8-5, equações 8-15 a 8-23. Unidades: N, mm, MPa; rigidez em N/mm.
"""

from dataclasses import dataclass
from math import exp, log, pi, radians, tan

from app.calculo.juntas.catalogo import MATERIAIS_EMPIRICOS


@dataclass(frozen=True)
class Camada:
    """Um membro da pilha, da cabeça para a porca: espessura e módulo."""

    nome: str
    t: float
    E: float


@dataclass(frozen=True)
class Segmento:
    nome: str
    cone: str  # "cabeça" ou "porca"
    de: float
    ate: float
    D_menor: float
    k: float


def rigidez_do_fixador(Ad: float, At: float, E: float, Ld: float, Lt: float) -> float:
    """1/kb = Ld/(Ad E) + Lt/(At E). Trecho nulo contribui com flexibilidade zero, sem dividir por zero."""
    if E <= 0 or Ad <= 0 or At <= 0:
        raise ValueError("Rigidez do fixador: áreas e módulo precisam ser positivos.")
    flex = max(Ld, 0.0) / (Ad * E) + max(Lt, 0.0) / (At * E)
    if flex <= 0:
        raise ValueError("Comprimento efetivo do fixador nulo: não há rigidez a calcular.")
    return 1.0 / flex


def _k_tronco(E: float, d: float, t: float, D: float, tan_a: float) -> float:
    """Eq. 8-20: tronco de cone de espessura ``t`` e face menor ``D``, furo ``d``."""
    if D <= d:
        raise ValueError("O diâmetro de apoio precisa ser maior que o diâmetro do furo do cone.")
    a = 2 * t * tan_a
    num = (a + D - d) * (D + d)
    den = (a + D + d) * (D - d)
    return pi * E * d * tan_a / log(num / den)


def cortar_camadas(camadas: list[Camada], l_efetivo: float) -> list[Camada]:
    """Mantém as camadas até ``l_efetivo`` (corta a última, como o agarre efetivo do furo roscado)."""
    saida: list[Camada] = []
    resto = l_efetivo
    for c in camadas:
        if resto <= 1e-12:
            break
        t = min(c.t, resto)
        saida.append(Camada(c.nome, t, c.E))
        resto -= t
    return saida


def rigidez_dos_membros(
    camadas: list[Camada], D_cabeca: float, D_porca: float, d_interno: float, semiangulo_deg: float = 30.0,
) -> tuple[float, list[Segmento]]:
    """km pela soma em série dos troncos, a partir das duas faces de apoio (cabeça e porca).

    Os cones nascem em cada face com o diâmetro de apoio, crescem com o semiângulo e se encontram onde
    os diâmetros se igualam; cada trecho é dividido nas interfaces de material e nesse encontro, para
    não contar duas vezes o volume comprimido. Quando as duas faces têm o mesmo diâmetro, o encontro é
    no meio do agarre e o resultado coincide com a equação 8-22 (``D = 1,5 d``, mesmo material).
    """
    if not camadas:
        raise ValueError("A junta precisa de ao menos um membro apertado.")
    if any(c.t <= 0 or c.E <= 0 for c in camadas):
        raise ValueError("Espessuras e módulos dos membros precisam ser positivos.")
    if D_cabeca <= d_interno or D_porca <= d_interno:
        raise ValueError("O diâmetro de apoio precisa ser maior que o diâmetro interno do cone.")
    tan_a = tan(radians(semiangulo_deg))
    l = sum(c.t for c in camadas)
    meio = l / 2 + (D_porca - D_cabeca) / (4 * tan_a)
    meio = min(max(meio, 0.0), l)
    cortes = {0.0, l, meio}
    acumulado = 0.0
    for c in camadas[:-1]:
        acumulado += c.t
        cortes.add(acumulado)
    pontos = sorted(cortes)
    segmentos: list[Segmento] = []
    flexibilidade = 0.0
    for a, b in zip(pontos, pontos[1:], strict=False):
        if b - a <= 1e-12:
            continue
        ponto_medio = (a + b) / 2
        topo = 0.0
        camada = camadas[-1]
        for c in camadas:
            if ponto_medio <= topo + c.t:
                camada = c
                break
            topo += c.t
        if b <= meio + 1e-12:
            D_menor = D_cabeca + 2 * a * tan_a
            lado = "cabeça"
        else:
            D_menor = D_porca + 2 * (l - b) * tan_a
            lado = "porca"
        k = _k_tronco(camada.E, d_interno, b - a, D_menor, tan_a)
        flexibilidade += 1 / k
        segmentos.append(Segmento(camada.nome, lado, a, b, D_menor, k))
    return 1 / flexibilidade, segmentos


def rigidez_empirica(E: float, d: float, l: float, material: str) -> float:
    """Eq. 8-23: ``km = E d A exp(B d/l)``; coeficientes da Tabela 8-8. Faixa do ajuste: 0,1 ≤ d/l ≤ 1,9."""
    coef = MATERIAIS_EMPIRICOS.get(material)
    if coef is None:
        raise ValueError("Material do ajuste empírico desconhecido.")
    razao = d / l
    if not 0.1 <= razao <= 1.9:
        raise ValueError(
            f"O ajuste empírico (Tabela 8-8, figura 8-16) só vale para 0,1 ≤ d/l ≤ 1,9; aqui d/l = {razao:.2f}."
        )
    return E * d * coef["A"] * exp(coef["B"] * razao)


def constante_da_junta(kb: float, km: float) -> float:
    """C = kb/(kb + km): fração da carga externa axial que o parafuso recebe (carga idealizada)."""
    if kb <= 0 or km <= 0:
        raise ValueError("As rigidezes do parafuso e da junta precisam ser positivas.")
    return kb / (kb + km)
