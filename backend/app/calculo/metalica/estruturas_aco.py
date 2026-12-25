"""Adaptadores da verificação de barras e da análise plana do programa original."""

from dataclasses import asdict, dataclass, field
from math import isfinite
from typing import Any, Literal, cast

from core import cena_3d as cena
from core import desenho_2d as desenho
from core import nbr8800, section_catalog
from core import structural_2d as estrutura
from core.technical_records import criar_registro_tecnico
from core.verificacao import Verificacao, linhas_para_registro
from core.verificacao_modulo import Grupo, com_desenhos, registro_padrao

PERFIL_PADRAO = 'I 4" x 11,46'


@dataclass
class Barra:
    perfil: str = PERFIL_PADRAO
    fy_MPa: float = 250.0
    fu_MPa: float = 400.0
    E_GPa: float = 200.0
    G_GPa: float = 77.0
    axial: Literal["Compressão", "Tração"] = "Compressão"
    N_kN: float = 0.0
    Mx_kNm: float = 0.0
    My_kNm: float = 0.0
    V_kN: float = 0.0
    L_m: float = 3.0
    kx: float = 1.0
    ky: float = 1.0
    kz: float = 1.0
    Lb_m: float = 3.0
    cb: float = 1.0
    soldado: bool = False
    area_liquida_pct: float = 100.0
    ct: float = 1.0


def verificar_barra(e: Barra) -> tuple[dict[str, Any], list[Verificacao]]:
    perfil = section_catalog.obter_perfil(e.perfil)
    if not 0 < e.fy_MPa <= e.fu_MPa or min(e.E_GPa, e.G_GPa, e.L_m, e.Lb_m, e.kx, e.ky, e.kz, e.cb) <= 0:
        raise ValueError("Confira as resistências do aço, módulos, comprimentos e fatores de estabilidade.")
    if not 0 < e.area_liquida_pct <= 100 or not 0 < e.ct <= 1:
        raise ValueError("Informe uma área líquida de até 100 % e um Cₜ entre 0 e 1.")
    if min(e.N_kN, e.Mx_kNm, e.My_kNm, e.V_kN) < 0:
        raise ValueError("Informe os módulos dos esforços de cálculo.")
    n = e.N_kN * (-1 if e.axial == "Compressão" else 1)
    r = nbr8800.verificar_barra(
        perfil, fy_MPa=e.fy_MPa, fu_MPa=e.fu_MPa, modulo_elasticidade_MPa=e.E_GPa * 1000,
        modulo_cisalhamento_MPa=e.G_GPa * 1000, comprimento_mm=e.L_m * 1000,
        kx=e.kx, ky=e.ky, kz=e.kz, forca_axial_N=n * 1000,
        momento_x_Nmm=e.Mx_kNm * 1e6, momento_y_Nmm=e.My_kNm * 1e6, cortante_N=e.V_kN * 1000,
        comprimento_destravado_mm=e.Lb_m * 1000, cb=e.cb, soldado=e.soldado,
        area_liquida_mm2=perfil.area_mm2 * e.area_liquida_pct / 100, coeficiente_ct=e.ct,
    )
    axial = r.compressao or r.tracao
    linhas = [
        Verificacao("Esforço axial", e.N_kN, axial.resistencia_N / 1000, "kN", "NBR 8800, 5.2 e 5.3"),
        Verificacao("Flexão em x", e.Mx_kNm, r.flexao_x.resistencia_Nmm / 1e6, "kN·m", "NBR 8800, Anexo G"),
        Verificacao("Cisalhamento", e.V_kN, r.cisalhamento.resistencia_N / 1000, "kN", "NBR 8800, 5.4.3"),
        Verificacao("Interação N–Mx–My", r.interacao.indice, 1.0, "—", "NBR 8800, 5.5.1.2",
                    formula=r.interacao.expressao),
    ]
    if r.flexao_y is not None:
        linhas.append(Verificacao("Flexão em y", e.My_kNm, r.flexao_y.resistencia_Nmm / 1e6,
                                  "kN·m", "NBR 8800, Anexo G"))
    # Sem número para o aproveitamento (esbeltez acima do limite), o nome da linha diz o motivo da reprovação.
    linhas.append(Verificacao("Critério governante" if isfinite(r.utilizacao_governante) else r.modo_governante,
                              r.utilizacao_governante, 1.0, "—",
                              "NBR 8800", formula=r.modo_governante))
    registro = registro_padrao(
        modulo_id="estruturas_aco", modulo_titulo="Barras, treliças e pórticos", titulo=f"Barra {e.perfil}",
        entradas=asdict(e), grupos=[Grupo("Estados-limites e esbeltez", linhas)],
        metodo="Verificação de barra prismática com o motor NBR 8800 do original.",
        premissas=["Esforços de cálculo já majorados."], referencias=["ABNT NBR 8800"],
        objeto="A barra", alertas=r.avisos, resultados_extras={"modo governante": r.modo_governante},
    )
    return registro, linhas


@dataclass
class No:
    id: int = 1
    x_m: float = 0.0
    y_m: float = 0.0
    fixa_x: bool = False
    fixa_y: bool = False
    Fx_kN: float = 0.0
    Fy_kN: float = 0.0


@dataclass
class NoPortico(No):
    fixa_rotacao: bool = False
    Mz_kNm: float = 0.0


@dataclass
class Elemento:
    id: int = 1
    no_i: int = 1
    no_j: int = 2
    perfil: str = PERFIL_PADRAO
    E_GPa: float = 200.0


@dataclass
class ElementoPortico(Elemento):
    qy_kN_m: float = 0.0


@dataclass
class Trelica:
    nos: list[No] = field(default_factory=lambda: [
        No(1, fixa_x=True, fixa_y=True), No(2, 4, fixa_y=True), No(3, 2, 3, Fy_kN=-100),
    ])
    elementos: list[Elemento] = field(default_factory=lambda: [
        Elemento(1, 1, 2), Elemento(2, 1, 3), Elemento(3, 2, 3),
    ])


@dataclass
class Portico:
    nos: list[NoPortico] = field(default_factory=lambda: [
        NoPortico(1, fixa_x=True, fixa_y=True, fixa_rotacao=True), NoPortico(2, 0, 3),
        NoPortico(3, 4, 3), NoPortico(4, 4, fixa_x=True, fixa_y=True, fixa_rotacao=True),
    ])
    elementos: list[ElementoPortico] = field(default_factory=lambda: [
        ElementoPortico(1, 1, 2), ElementoPortico(2, 2, 3, qy_kN_m=-10), ElementoPortico(3, 3, 4),
    ])
    segunda_ordem: bool = False
    carga_nocional_pct: float = 0.0
    sentido_nocional: float = 1.0
    reducao_rigidez: float = 1.0
    altura_referencia_m: float | None = None
    divisor_h: float = 400.0


def _analisar(e: Trelica | Portico) -> estrutura.ResultadoEstrutural:
    if isinstance(e, Trelica):
        nos = [estrutura.NoTrelica(n.id, n.x_m * 1000, n.y_m * 1000, n.fixa_x, n.fixa_y,
                                  n.Fx_kN * 1000, n.Fy_kN * 1000) for n in e.nos]
        elementos = [estrutura.ElementoTrelica(
            b.id, b.no_i, b.no_j, section_catalog.obter_perfil(b.perfil).area_mm2, b.E_GPa * 1000,
        ) for b in e.elementos]
        return estrutura.analisar_trelica(nos, elementos)

    nos_portico = [estrutura.NoPortico(n.id, n.x_m * 1000, n.y_m * 1000, n.fixa_x, n.fixa_y,
                                     n.fixa_rotacao, n.Fx_kN * 1000, n.Fy_kN * 1000, n.Mz_kNm * 1e6)
                   for n in e.nos]
    elementos_portico = []
    for b in e.elementos:
        p = section_catalog.obter_perfil(b.perfil)
        elementos_portico.append(estrutura.ElementoPortico(
            b.id, b.no_i, b.no_j, p.area_mm2, p.ix_mm4, b.E_GPa * 1000, b.qy_kN_m,
        ))
    return estrutura.analisar_portico(
        nos_portico, elementos_portico, segunda_ordem=e.segunda_ordem,
        carga_nocional=e.carga_nocional_pct / 100, sentido_nocional=e.sentido_nocional,
        reducao_rigidez=e.reducao_rigidez,
        altura_referencia_mm=e.altura_referencia_m * 1000 if e.altura_referencia_m is not None else None,
    )


def _deformada(e: Trelica | Portico, r: estrutura.ResultadoEstrutural) -> cena.Desenho2D:
    pontos = {n.id: (n.x_m, -n.y_m) for n in e.nos}
    xs, ys = zip(*pontos.values(), strict=True)
    dimensao = max(max(xs) - min(xs), max(ys) - min(ys), 1.0)
    escala = 0.15 * dimensao * 1000 / r.deslocamento_maximo_mm if r.deslocamento_maximo_mm else 1.0
    deslocados = {
        n["no"]: (pontos[n["no"]][0] + escala * n["ux_mm"] / 1000,
                  pontos[n["no"]][1] - escala * n["uy_mm"] / 1000)
        for n in r.deslocamentos_nodais
    }
    quadro = cena.Enquadramento([*pontos.values(), *deslocados.values()], (42, 25, 678, 320))
    itens: list[desenho.Item] = []
    for posicoes, cor in ((pontos, "#345568"), (deslocados, "#ad520b")):
        itens.extend(desenho.linha(quadro(posicoes[b.no_i]), quadro(posicoes[b.no_j]), cor)
                     for b in e.elementos)
    for no, ponto in pontos.items():
        x, y = quadro(ponto)
        itens.append(cena.circulo((x, y), 3.0, contorno="#345568"))
        itens.append(desenho.texto(x, y - 8, str(no)))
    itens.append(desenho.texto(360, 350, f"Original em azul · Deformada em laranja ({escala:.2g}×)"))
    return cena.Desenho2D(720, 370, tuple(itens), titulo="Forma original e deformada")


def analisar(e: Trelica | Portico) -> tuple[dict[str, Any], list[Verificacao], cena.Desenho2D]:
    if len(e.nos) > 200 or len(e.elementos) > 400:
        raise ValueError("A análise aceita até 200 nós e 400 elementos.")
    if len({b.id for b in e.elementos}) != len(e.elementos):
        raise ValueError("Os elementos precisam ter identificadores distintos.")
    r = _analisar(e)
    titulo = "Treliça 2D" if isinstance(e, Trelica) else "Pórtico 2D"
    tabelas = [
        {"legenda": legenda, "cabecalhos": list(linhas[0]), "linhas": [list(row.values()) for row in linhas]}
        for legenda, linhas in (
            ("Deslocamentos nodais", r.deslocamentos_nodais), ("Reações nodais", r.reacoes_nodais),
            ("Esforços dos elementos", r.esforcos_elementos),
        ) if linhas
    ]
    linhas_verificacao = []
    if isinstance(e, Portico) and r.altura_referencia_mm > 0:
        limite = estrutura.verificar_deslocamento_horizontal(r, divisor=e.divisor_h)
        linhas_verificacao.append(Verificacao(
            "Deslocamento horizontal", limite["deslocamento_mm"], limite["limite_mm"], "mm",
            "NBR 8800, Anexo C",
        ))
    resumo = f"Deslocamento máximo: {r.deslocamento_maximo_mm:.3f} mm."
    registro = criar_registro_tecnico(
        modulo="Barras, treliças e pórticos", modulo_id="estruturas_aco", titulo=titulo,
        status=("Não atende" if any(v.status == "NÃO OK" for v in linhas_verificacao)
                else "Atenção" if r.avisos else "Calculado"),
        resumo=resumo, entradas=asdict(e), metodo="Análise matricial por rigidez direta.",
        alertas=list(r.avisos),
        resultados={
            "deslocamento máximo (mm)": r.deslocamento_maximo_mm,
            "fator crítico": r.fator_carga_critica,
            "Δ₂/Δ₁": r.razao_delta2_delta1,
            "classificação da deslocabilidade": r.classificacao_deslocabilidade,
            "B₂": r.coeficiente_b2,
            "verificações": linhas_para_registro(linhas_verificacao),
            "tabelas_memorial": tabelas,
        },
    )
    figura = _deformada(e, r)
    return cast(dict[str, Any], com_desenhos(registro, [figura])), linhas_verificacao, figura
