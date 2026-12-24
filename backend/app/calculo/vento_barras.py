"""Vento viga a viga: as mudanças do usuário nas barras do esqueleto e a vista "O que o vento vê"."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import replace
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from core import cena_3d as c3
from core import section_catalog as sc
from core import vento_aberto_desenho as vad
from core import vento_por_barras as vpb

EIXOS = {"X": (1.0, 0.0, 0.0), "Y": (0.0, 1.0, 0.0), "Z": (0.0, 0.0, 1.0)}
#: A direção da medida maior da seção: vazio mantém a do modelo; "livre" usa a maior medida de qualquer lado.
ALMAS = ("", *EIXOS, "livre")
CORES_DOS_PLANOS = ("#d9e3f0", "#7c9cc4", "#1f5fbf", "#123a75")
COR_FORA = "#8c96a3"


class AjusteDaBarra(BaseModel):
    """O que muda numa barra do esqueleto, só na conta do vento."""

    model_config = ConfigDict(extra="forbid")

    usar: bool = True
    perfil: str = ""
    maior_m: float | None = Field(default=None, gt=0, le=5, allow_inf_nan=False)
    menor_m: float | None = Field(default=None, gt=0, le=5, allow_inf_nan=False)
    alma: str = ""

    @property
    def vazio(self) -> bool:
        return self == AjusteDaBarra()


def ler_ajustes(dados: Any) -> dict[str, AjusteDaBarra]:
    lidos = TypeAdapter(dict[str, AjusteDaBarra]).validate_python(dados or {})
    for nome, ajuste in lidos.items():
        if ajuste.alma not in ALMAS:
            raise ValueError(f"{nome}: direção da alma desconhecida ({ajuste.alma}).")
    return {nome: ajuste for nome, ajuste in lidos.items() if not ajuste.vazio}


def perfis_das_barras() -> list[str]:
    return [nome for nome, p in sc.listar_perfis().items() if p.altura_mm and p.largura_mm]


def _ajustada(barra: Any, ajuste: AjusteDaBarra, eixo_vertical: str) -> Any:
    maior, menor = barra.maior_m, barra.menor_m
    if ajuste.perfil:
        perfil = sc.listar_perfis().get(ajuste.perfil)
        if perfil is None or not (perfil.altura_mm and perfil.largura_mm):
            raise ValueError(f"{barra.nome}: o perfil {ajuste.perfil} não está no catálogo.")
        maior, menor = perfil.altura_mm / 1e3, perfil.largura_mm / 1e3
    else:
        maior, menor = ajuste.maior_m or maior, ajuste.menor_m or menor
    direcao = barra.direcao_maior
    if ajuste.alma:
        eixo = EIXOS.get(ajuste.alma)
        direcao = vpb.para_a_planta(eixo, eixo_vertical) if eixo else None
        if direcao and barra.comprimento_m > 0 and abs(
            sum(a * b for a, b in zip(direcao, barra.vetor, strict=True))
        ) > 0.98 * barra.comprimento_m:
            raise ValueError(f"{barra.nome}: a alma não pode apontar ao longo da própria barra (eixo {ajuste.alma}).")
    return replace(barra, maior_m=max(maior, menor), menor_m=min(maior, menor), direcao_maior=direcao,
                   perfil=ajuste.perfil or barra.perfil)


def aplicar(barras: Sequence[Any], dados: Any, eixo_vertical: str) -> tuple[Any, ...]:
    """As barras que recebem vento, com as mudanças do usuário."""
    ajustes = ler_ajustes(dados)
    return tuple(
        _ajustada(b, ajustes[b.nome], eixo_vertical) if b.nome in ajustes else b
        for b in barras if b.nome not in ajustes or ajustes[b.nome].usar
    )


def _rotulo_da_alma(direcao: Sequence[float] | None, eixo_vertical: str) -> str:
    if direcao is None:
        return "livre"
    no_modelo = vpb.do_modelo(direcao, eixo_vertical)
    return next((e for e, v in zip(EIXOS, no_modelo, strict=True) if abs(v) >= 0.98), "")


def para_a_tela(barras: Sequence[Any], dados: Any, eixo_vertical: str) -> list[dict[str, Any]]:
    """Todas as barras do esqueleto, inclusive as tiradas do vento, com as medidas do modelo e as usadas."""
    ajustes = ler_ajustes(dados)
    linhas = []
    for original in barras:
        ajuste = ajustes.get(original.nome, AjusteDaBarra())
        usada = _ajustada(original, ajuste, eixo_vertical)
        linhas.append({
            "nome": original.nome, "comprimento_m": original.comprimento_m,
            "perfil": usada.perfil, "maior_m": usada.maior_m, "menor_m": usada.menor_m,
            "maior_m_do_modelo": original.maior_m, "menor_m_do_modelo": original.menor_m,
            "perfil_do_modelo": original.perfil, "alma_do_modelo": _rotulo_da_alma(original.direcao_maior, eixo_vertical),
        })
    return linhas


def resumo(barras: Sequence[Any], dados: Any) -> tuple[str, str]:
    """O texto das mudanças (vai ao memorial) e o aviso das que não têm mais barra no esqueleto."""
    nomes = {b.nome for b in barras}
    textos, perdidas = [], []
    for nome, a in ler_ajustes(dados).items():
        if nome not in nomes:
            perdidas.append(nome)
            continue
        if not a.usar:
            textos.append(f"{nome} fora do vento")
            continue
        partes = [a.perfil] if a.perfil else [
            f"{rotulo} {valor * 1e3:.1f} mm".replace(".", ",")
            for rotulo, valor in (("medida maior", a.maior_m), ("medida menor", a.menor_m)) if valor
        ]
        if a.alma:
            partes.append("medida maior vista de qualquer lado" if a.alma == "livre" else f"alma em {a.alma}")
        textos.append(f"{nome}: {', '.join(partes)}")
    aviso = ("Mudanças de barras que não estão neste esqueleto, sem efeito na conta: " + ", ".join(perdidas[:12])
             + (f" e mais {len(perdidas) - 12}" if len(perdidas) > 12 else "") + ".") if perdidas else ""
    return "; ".join(textos), aviso


def _envoltoria(pontos: Sequence[tuple[float, float]]) -> tuple[tuple[float, float], ...]:
    """Contorno convexo dos pontos (cadeia monótona)."""
    ordenados = sorted(set(pontos))
    if len(ordenados) <= 2:
        return tuple(ordenados)

    def metade(sequencia: Sequence[tuple[float, float]]) -> list[tuple[float, float]]:
        cadeia: list[tuple[float, float]] = []
        for q in sequencia:
            while len(cadeia) >= 2 and (
                (cadeia[-1][0] - cadeia[-2][0]) * (q[1] - cadeia[-2][1])
                - (cadeia[-1][1] - cadeia[-2][1]) * (q[0] - cadeia[-2][0])
            ) <= 0:
                cadeia.pop()
            cadeia.append(q)
        return cadeia[:-1]

    return (*metade(ordenados), *metade(ordenados[::-1]))


def _num(valor: float, casas: int = 2) -> str:
    return f"{valor:.{casas}f}".replace(".", ",")


def desenho_da_frente(r: Any, angulo: int) -> c3.Desenho2D:
    """A estrutura vista por quem olha para onde o vento sopra: a área de sombra de cada barra (NBR 6123, 8.3)."""
    largura, altura = 1000.0, 600.0
    x_quadro = largura - 235.0
    direcao = r.direcao(angulo)
    seno, cosseno = math.sin(math.radians(angulo)), math.cos(math.radians(angulo))

    def projeta(p: Sequence[float]) -> tuple[float, float]:
        return p[0] * seno - p[1] * cosseno, -p[2]

    faces = {el.nome: [projeta(p) for face in vad.faces_do_elemento(el) for p in face] for el in r.entrada.elementos}
    pontos = [projeta(p) for b in r.entrada.barras for p in (b.inicio, b.fim)]
    pontos += [p for silhueta in faces.values() for p in silhueta]
    pontos.append((pontos[0][0], -r.cota_do_terreno_m))
    quadro = c3.Enquadramento(pontos, (60.0, 84.0, x_quadro - 40.0, altura - 76.0))
    itens: list[Any] = [
        c3.Etiqueta2D(24, 30, f"O que o vento vê — vento a {angulo}° ({vpb.SENTIDOS[angulo]})", "#1f2328", 18,
                      "bold", False, "start"),
        c3.Etiqueta2D(24, 50, "Área de sombra de cada barra, num plano perpendicular ao vento (NBR 6123, 8.3). "
                      "Transparente: parte protegida pelo reticulado da frente (η).", vad.COR_SUAVE, 13,
                      "normal", False, "start"),
    ]
    chao = quadro((0.0, -r.cota_do_terreno_m))[1]
    x0, x1 = quadro((quadro.xmin, 0.0))[0] - 26, quadro((quadro.xmax, 0.0))[0] + 26
    itens.append(c3.Linha2D((x0, chao), (x1, chao), "#3f4652", 1.6))
    itens += [c3.Linha2D((x, chao), (x - 6, chao + 7), "#3f4652", 0.8) for x in range(int(x0) + 8, int(x1), 12)]

    ordem = {p.nome: k for k, p in enumerate(direcao.planos)}
    ultimo = max(len(ordem) - 1, 1)
    forcas = {f.barra: f for f in direcao.barras}
    # Do fundo para a frente: o reticulado de barlavento fica por cima.
    for b in sorted(r.entrada.barras, key=lambda b: -ordem.get(forcas[b.nome].plano, len(ordem))):
        f = forcas[b.nome]
        (ax, ay), (bx, by) = quadro(projeta(b.inicio)), quadro(projeta(b.fim))
        comprimento = math.hypot(bx - ax, by - ay)
        if f.area_m2 <= 1e-9 or comprimento <= 1e-6:
            continue
        meia = max(f.largura_vista_m * quadro.escala / 2, 1.0)
        px, py = -(by - ay) / comprimento * meia, (bx - ax) / comprimento * meia
        k = ordem.get(f.plano)
        cor = COR_FORA if k is None else c3.cor_da_escala(1.0 - 0.75 * k / ultimo, CORES_DOS_PLANOS)
        itens.append(c3.Poligono2D(
            ((ax + px, ay + py), (bx + px, by + py), (bx - px, by - py), (ax - px, ay - py)),
            cor, "#1d2a3a", opacidade=0.9 if k is not None and f.eta >= 0.999 else 0.55,
        ))
    itens += [c3.Poligono2D(_envoltoria([quadro(p) for p in silhueta]), vad.COR_PAINEL, "#4f6b91", opacidade=0.3)
              for silhueta in faces.values()]
    for plano in direcao.planos[:6]:
        l0, l1, z0, z1 = plano.retangulo
        (xa, ya), (xb, yb) = quadro((-l1, -z1)), quadro((-l0, -z0))
        cantos = ((xa, ya), (xb, ya), (xb, yb), (xa, yb))
        itens += [c3.Linha2D(cantos[i], cantos[(i + 1) % 4], vad.COR_CONTRAVENTADO, 0.8, "4 3") for i in range(4)]

    def nota(linha: int, texto: str, cor: str = vad.COR_SUAVE) -> None:
        itens.append(c3.Etiqueta2D(x_quadro, 96 + 21 * linha, texto, cor, 14, "normal", False, "start"))

    if direcao.planos:
        nota(0, "Reticulados, a partir de barlavento", "#1f2328")
        for k, p in enumerate(direcao.planos[:12]):
            nota(k + 1, f"{p.nome}: φ {_num(p.phi)} · Cₐ {_num(p.ca)} · η {_num(p.eta)}")
        if len(direcao.planos) > 12:
            nota(13, f"… e mais {len(direcao.planos) - 12}")
    elif direcao.perpendicular:
        nota(0, "Sem barra de frente para o vento:")
        nota(1, "Cₐ = 2,0 e η = 1 em todas")
    else:
        nota(0, "Vento diagonal, sem reticulados:")
        nota(1, "Cₐ = 2,0 e η = 1 em todas as barras")
    total = sum(f.area_m2 for f in direcao.barras)
    nota(15, f"Soma das áreas: {_num(total)} m²", "#1f2328")
    legenda = [
        *([(CORES_DOS_PLANOS[-1], "reticulado de barlavento")] if direcao.planos else []),
        *([(CORES_DOS_PLANOS[1], "reticulados de trás")] if len(direcao.planos) > 1 else []),
        *([(COR_FORA, "fora dos reticulados (Cₐ 2,0)")] if any(f.plano not in ordem for f in direcao.barras) else []),
        *([(vad.COR_PAINEL, "guarda-corpos e outros elementos")] if faces else []),
    ]
    x, y = 28.0, altura - 22
    for cor, rotulo in legenda:
        itens.append(c3.Poligono2D(((x, y - 9), (x + 14, y - 9), (x + 14, y + 1), (x, y + 1)), cor, "#4f6b91",
                                  opacidade=0.3 if cor == vad.COR_PAINEL and rotulo.startswith("guarda") else 1.0))
        itens.append(c3.Etiqueta2D(x + 20, y, rotulo, vad.COR_SUAVE, 13, "normal", False, "start"))
        x += 44 + 6.6 * len(rotulo)
    return c3.Desenho2D(largura, altura, tuple(itens))

