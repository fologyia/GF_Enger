"""Adapta as cinco ferramentas de ações aos motores originais."""

from __future__ import annotations

import csv
import re
from base64 import b64encode
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field, replace
from datetime import date
from html import escape
from io import StringIO
from itertools import pairwise
from math import atan2, cos, sin
from typing import Any, cast

from pydantic import TypeAdapter

from app.calculo import cenas, vento_barras
from app.calculo.quadros import VAZIO, numero, quadro
from app.calculo.registros import criar_registro_tecnico
from app.schemas import cargas as s
from core import base_tecnica as bt
from core import cargas_esqueleto as ce
from core import cargas_pelo_modelo as cpm
from core import cena_3d as c3
from core import cena_do_modelo as cm
from core import cena_do_piso as cp
from core import criterio_anglo as ca
from core import exportacao_cargas as ex
from core import gerenciador_solidworks as gs
from core import guarda_corpo_do_modelo as gm
from core import leitura_do_modelo as ld
from core import load_cases as lc
from core import load_combinations as comb
from core import piso_do_modelo as pm
from core import plano_de_cargas as pc
from core import portico_figuras as pf
from core import portico_plano as pp
from core import section_catalog as sc
from core import steel_sections as ss
from core import vento_aberto_desenho as vad
from core import vento_aberto_registro as var
from core import vento_coeficientes as coef
from core import vento_edificio as ve
from core import vento_edificio_desenho as vd
from core import vento_estrutura_aberta as va
from core import vento_por_barras as vpb
from core import vento_por_barras_registro as vpr
from core import vento_por_nivel as vpn
from core import vento_portico as vp
from core import vento_registro as vr

#: O eixo vertical do modelo e a convenção do plano (é ela que dá as direções e os sinais dos casos exportados).
EIXOS_DO_PLANO: dict[str, str] = {"Y": ex.EIXO_Y_PARA_CIMA, "Z": ex.EIXO_Z_PARA_CIMA}
ELU_NORMAL: str = comb.ELU_NORMAL


@dataclass
class Calculo:
    dados: dict[str, Any]
    resultado: s.Resultado
    registro: dict[str, Any]
    cenas: dict[str, Any] = field(default_factory=dict)
    arquivos: dict[str, bytes] = field(default_factory=dict)
    #: Desenhos que acompanham a vista mostrada: {título: função da vista}.
    por_vista: dict[str, Any] = field(default_factory=dict)


def _registro(
    capacidade: str, titulo: str, resumo: str, dados: dict[str, Any], quadros: list[dict[str, Any]],
    alertas: Sequence[str] = (),
) -> dict[str, Any]:
    """O capítulo do memorial: ``dados`` e ``quadros`` já em texto para quem lê, não a entrada da tela
    (que fica inteira no documento registrado)."""
    return criar_registro_tecnico(
        capacidade, modulo="cargas", titulo_do_modulo="Cargas e vento", titulo=titulo, status="Calculado",
        resumo=resumo, entradas=dados, resultados={"tabelas_memorial": quadros} if quadros else {}, alertas=alertas, conclusao=resumo,
    )


def _modelo[T](classe: type[T], dados: Any) -> T:
    return TypeAdapter(classe).validate_python(dados)


def _tabela(titulo: str, linhas: Sequence[Mapping[str, Any]]) -> s.Tabela:
    colunas = list(dict.fromkeys(k for linha in linhas for k in linha))
    return s.Tabela(titulo=titulo, colunas=colunas, linhas=[[linha.get(k) for k in colunas] for linha in linhas])


def _tabela_original(tabela: Mapping[str, Any]) -> s.Tabela:
    return s.Tabela(titulo=tabela["legenda"], colunas=tabela["cabecalhos"], linhas=tabela["linhas"])


def _svg_desenho(desenho: Any) -> str:
    linhas = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {desenho.largura} {desenho.altura}">',
              '<rect width="100%" height="100%" fill="#ffffff"/>']
    for item in desenho.itens:
        cor = escape(getattr(item, "cor", "#1f2328"), quote=True)
        if isinstance(item, c3.Linha2D | c3.Seta2D):
            ax, ay = item.a
            bx, by = item.b
            tracos = getattr(item, "tracejado", "")
            tracejado = f' stroke-dasharray="{escape(tracos, quote=True)}"' if tracos else ""
            linhas.append(f'<path d="M {ax:.2f} {ay:.2f} L {bx:.2f} {by:.2f}" '
                          f'fill="none" stroke="{cor}" stroke-width="{item.largura:.2f}"{tracejado}/>')
            if isinstance(item, c3.Seta2D):
                angulo = atan2(by - ay, bx - ax)
                pontos = [(bx - item.cabeca * cos(angulo + delta), by - item.cabeca * sin(angulo + delta))
                          for delta in (-0.45, 0.45)]
                linhas.append(f'<polygon points="{bx:.2f},{by:.2f} '
                              f'{pontos[0][0]:.2f},{pontos[0][1]:.2f} {pontos[1][0]:.2f},{pontos[1][1]:.2f}" '
                              f'fill="{cor}"/>')
        elif isinstance(item, c3.Poligono2D):
            pontos_svg = " ".join(f"{x:.2f},{y:.2f}" for x, y in item.pontos)
            linhas.append(f'<polygon points="{pontos_svg}" fill="{escape(item.preenchimento, quote=True)}" '
                          f'opacity="{item.opacidade}" stroke="{escape(item.contorno, quote=True)}"/>')
        elif isinstance(item, c3.Etiqueta2D):
            linhas.append(f'<text x="{item.x:.2f}" y="{item.y:.2f}" fill="{cor}" '
                          f'text-anchor="{item.ancora}" font-family="sans-serif" font-size="{item.tamanho:.2f}">'
                          f'{escape(item.texto)}</text>')
    linhas.append("</svg>")
    return "data:image/svg+xml;base64," + b64encode("".join(linhas).encode()).decode("ascii")


def _diagrama_portico(resultado: Any, esforco: str) -> str:
    curvas = pf.curvas_do_diagrama(resultado, esforco)
    pontos = [p for _, eixo, curva in curvas for p in (*eixo, *curva)]
    x0, y0 = min(x for x, _ in pontos), min(y for _, y in pontos)
    dx, dy = max(x for x, _ in pontos) - x0, max(y for _, y in pontos) - y0
    escala = min(840. / max(dx, .01), 420. / max(dy, .01))

    def pixel(ponto: tuple[float, float]) -> tuple[float, float]:
        return 90. + escala * (ponto[0] - x0), 515. - escala * (ponto[1] - y0)

    tipo = pf.DIAGRAMAS[esforco]
    itens = []
    for _, eixo, curva in curvas:
        pts = tuple(pixel(p) for p in (*curva, *reversed(eixo)))
        itens.append(c3.Poligono2D(pts, tipo.cor, tipo.cor, opacidade=.28))
        itens.extend(c3.Linha2D(pixel(a), pixel(b), "#242a32", largura=2.) for a, b in pairwise(eixo))
    for rotulo in pf.rotulos_do_diagrama(resultado, esforco):
        x, y = pixel(rotulo.ponta)
        itens.append(c3.Etiqueta2D(x + 5, y - 7, rotulo.texto, tipo.cor, tamanho=12., ancora="start"))
    return _svg_desenho(c3.Desenho2D(1040., 575., tuple(itens)))


def _finalizar(calculo: Calculo, opcao: str) -> Calculo:
    calculo.resultado.vistas = list(calculo.cenas)
    calculo.resultado.exportacoes = list(calculo.arquivos)
    if calculo.cenas:
        escolha = opcao or next(iter(calculo.cenas))
        if escolha not in calculo.cenas:
            raise ValueError("Vista indisponível para este cálculo.")
        cena = calculo.cenas[escolha]()
        calculo.resultado.cena = cenas.preparar(cena)
        if len(cena.barras) + len(cena.paineis) <= 1000:
            planta = c3.projetar(cena, azimute=-90, elevacao=90, perfil_real=False, chao=False)
            calculo.resultado.imagens_2d = {"Planta": _svg_desenho(planta), **calculo.resultado.imagens_2d}
        for titulo, desenhar in calculo.por_vista.items():
            calculo.resultado.imagens_2d[titulo] = _svg_desenho(desenhar(escolha))
    return calculo


def _na_base(dados: dict[str, Any], base: Any) -> dict[str, Any]:
    if base is None:
        return dados
    v = base.vento
    return {
        **dados, "v0_m_s": v.v0_m_s, "s1": v.s1, "categoria": v.categoria,
        "grupo_s3": 3 if v.grupo_s3 == "cliente" else int(v.grupo_s3),
        "s3": v.s3_cliente if v.grupo_s3 == "cliente" else None,
    }


def catalogo(ferramenta: s.Ferramenta) -> s.Catalogo:
    opcoes: dict[str, list[str]] = {}
    linhas: dict[str, dict[str, Any]] = {}
    dados: dict[str, Any]
    if ferramenta == "cargas_esqueleto":
        dados = {"metodo": "grade", **asdict(ce.EntradaEsqueleto()),
                 "modelo": None, "eixo_vertical": "Y", "escolha": {}, "guarda_do_modelo": asdict(gm.EscolhaDoGuardaCorpo())}
        opcoes = {"metodo": ["grade", "modelo"], "vigas_paralelas_a": list(ce.DIRECOES),
                  "borda": list(ce.BORDAS), "bordas_com_guarda_corpo": list(ce.BORDAS),
                  "peso": list(pm.PESOS), "tipo": list(pm.TIPOS), "sentido": list(cpm.SENTIDOS),
                  "tipo_trecho": [gm.TIPO_MAO_GUARDA_CORPO, gm.TIPO_MAO_ACESSO]}
        linhas = {"niveis": asdict(ce.Nivel()), "escadas": asdict(ce.Escada()),
                  "equipamentos": asdict(ce.Equipamento()), "cargas_lineares": asdict(ce.CargaLinear()),
                  "a_mao": {"viga": "", "de_m": None, "ate_m": None, "tipo_trecho": gm.TIPO_MAO_GUARDA_CORPO}}
    elif ferramenta == "vento_estrutura_aberta":
        dados = {"metodo": "grade", "geometria": asdict(va.GeometriaAberta()),
                 "vento": asdict(va.ParametrosVento()), "barras": (), "elementos": (),
                 "direcoes": (0, 90, 180, 270), "cota_do_terreno_m": None, "protecao": True,
                 "modelo": None, "eixo_vertical": "Y", "incluir_guarda_modelo": False,
                 "origem_barras": "", "ajustes_barras": {}, "perfil_pilares": "", "perfil_vigas": "",
                 "identificacao": {"obra": "", "tag": "", "responsavel": "", "data_do_calculo": ""}}
        opcoes = {"metodo": ["grade", "barras"], "categoria": ["I", "II", "III", "IV", "V"],
                  "forma": list(va.FORMAS_DE_EQUIPAMENTO), "tipo": list(vpb.TIPOS_DE_ELEMENTO),
                  "eixo_vertical": ["Y", "Z"], "perfis_barras": vento_barras.perfis_das_barras(),
                  "alma": list(vento_barras.ALMAS), "perfis_vento": [
                      nome for nome, perfil in sc.listar_perfis().items()
                      if ss.familia_do_perfil(perfil) in ("w", "hp", "i", "u")
                  ],
                  "forma_plano": list(var.FORMAS), "forma_plano_barras": list(vpn.FORMAS)}
        linhas = {
            "equipamentos": asdict(va.Equipamento("Equipamento", 1)),
            "barras": asdict(vpb.BarraAoVento("Barra", (0., 0., 0.), (0., 0., 4.), .25, .15)),
            "elementos": asdict(vpb.ElementoAoVento("Elemento", vpb.TIPOS_DE_ELEMENTO[0], (0., 0., 4.))),
        }
    elif ferramenta == "vento_nbr6123":
        dados = asdict(ve.EntradaEdificio(40., 30., 15., 6., theta_graus=10.))
        dados["portico"] = {"pilar": asdict(vp.SecaoDoElemento(6200., 8e7)),
                           "rafter": asdict(vp.SecaoDoElemento(4600., 5e7)), "bases_engastadas": True}
        dados["abertura"] = {"posicao": "", "razao_aberturas": None, "ce_da_zona": None}
        dados["caso_portico"] = ""
        opcoes = {"cobertura": list(ve.COBERTURAS), "referencia_altura": list(ve.REFERENCIAS_DE_ALTURA),
                  "categoria": ["I", "II", "III", "IV", "V"], "classe": ["", "A", "B", "C"],
                  "cenario_permeabilidade": list(coef.CENARIOS_PERMEABILIDADE),
                  "posicao": ["", "barlavento", "sotavento", "paralela", "paralela_alta_succao"]}
    elif ferramenta == "plano_cargas":
        dados = {"plano": pc.para_dicionario(pc.PlanoDeCargas()), "estados": list(comb.ESTADOS_PADRAO),
                 "sistema": next(iter(ex.SISTEMAS)), "eixos": ex.EIXO_Y_PARA_CIMA,
                 "geometria": None, "eixo_vertical": "Y", "temperatura_referencia": gs.TEMPERATURA_DE_REFERENCIA,
                 "anglo": False, "incluir_sobrecarga_base": False, "incluir_temperatura_anglo": False,
                 "grade_referencia": None}
        opcoes = {"codigo": list(pc.CODIGOS_POR_NOME), "unidade": list(pc.UNIDADES),
                  "direcao": list(pc.DIRECOES), "sistema": list(ex.SISTEMAS),
                  "estados": [*comb.ESTADOS_PADRAO, comb.ELU_ESPECIAL, comb.ELU_EXCEPCIONAL],
                  "eixos": list(ex.EIXOS),
                  "categoria": [c.rotulo for c in comb.CATEGORIAS_NBR8800]}
        linhas = {"acoes": asdict(pc.nova_acao("PE")), "cargas": asdict(pc.CargaDoModelo("", 0.))}
        linhas.update({f"acao_{codigo}": asdict(pc.nova_acao(codigo)) for codigo in pc.CODIGOS_POR_NOME})
    else:
        dados = {"casos_carga": [], "combinacoes_carga": [], "com_casos_isolados": True}
        opcoes = {"condicao": list(lc.CONDICOES_OPERACIONAIS), "natureza": list(lc.NATUREZAS_CARGA),
                  "tipo": list(lc.TIPOS_COMBINACAO)}
        linhas = {"casos_carga": lc.criar_caso_carga(nome="Caso", caso_id="novo"),
                  "combinacoes_carga": {"id": "", "nome": "Combinação", "tipo": lc.TIPOS_COMBINACAO[0],
                                        "descricao": "", "ativo": True, "fatores": {}}}
    return s.Catalogo(padrao=dados, opcoes=opcoes, linhas=linhas)


def _validar_porte(e: Any) -> None:
    # A grade inclui as vigas secundárias. Estima seu porte antes de alocar a malha.
    if len(e.eixos_x_m) > 80 or len(e.eixos_y_m) > 80 or len(e.niveis) > 60:
        raise ValueError("A grade deve ter até 80 eixos por direção e 60 pisos.")
    if len(e.eixos_x_m) < 2 or len(e.eixos_y_m) < 2:
        return
    dx, dy = max(e.eixos_x_m) - min(e.eixos_x_m), max(e.eixos_y_m) - min(e.eixos_y_m)
    secundarias = sum(
        (dy * len(e.eixos_x_m) if n.vigas_paralelas_a == "X" else dx * len(e.eixos_y_m))
        / n.vao_maximo_piso_m for n in e.niveis if n.vao_maximo_piso_m > 0
    )
    if secundarias + len(e.eixos_x_m) * len(e.eixos_y_m) * len(e.niveis) * 3 > 15_000:
        raise ValueError("A grade excede o limite de 15.000 barras nesta estação.")


def _cena_grade(r: Any, caso: str) -> Any:
    cargas = {c.barra: c.valor_kN_m for c in ce.por_barra(r) if c.caso == caso}
    barras = tuple(c3.BarraCena(b.nome, b.inicio, b.fim, rotulo=b.nome, grupo=b.tipo) for b in r.barras)
    distribuidas = tuple(
        c3.CargaDistribuidaCena(b.inicio, b.fim, (0., 0., -cargas[b.nome]), grupo=caso)
        for b in r.barras if b.nome in cargas
    )
    return c3.Cena(barras=barras, distribuidas=distribuidas, titulo=f"Cargas do esqueleto · {caso}")


def _grade(dados: dict[str, Any]) -> Calculo:
    e = _modelo(ce.EntradaEsqueleto, dados)
    _validar_porte(e)
    r = ce.calcular(e)
    tabelas = [
        s.Tabela(titulo="Cargas por barra", colunas=["Caso", "Barra", "kN/m", "m", "kN", "Composição"],
                 linhas=ce.linhas_por_barra(r)),
        s.Tabela(titulo="Forças concentradas", colunas=["Caso", "Local", "kN", "Quantidade", "Direção", "Origem"],
                 linhas=ce.linhas_das_forcas(r)),
        _tabela("Conferência das resultantes", [asdict(item) | {"confere": item.confere} for item in r.conferencia]),
    ]
    return Calculo(
        dados, s.Resultado(valores=ce.resumo_numerico(r), tabelas=tabelas, avisos=list(r.fundacao),
                           acoes=[a.codigo for a in ce.acoes_para_o_plano(r)]),
        ce.registro_esqueleto(r), {caso: lambda caso=caso: _cena_grade(r, caso) for caso in r.casos},
        {"cargas-esqueleto.csv": ce.csv_das_cargas(r)},
    )


def geometria_importada(conteudo: bytes, nome: str) -> dict[str, Any]:
    return cast(dict[str, Any], ld.para_dicionario(ld.ler_esqueleto(conteudo, nome)))


def _ler_modelo(dados: Mapping[str, Any]) -> Any:
    if not isinstance(dados.get("modelo"), Mapping):
        raise ValueError("Importe a geometria exportada do modelo.")
    return ld.de_dicionario(dados["modelo"])


def _piso(dados: dict[str, Any], base: Any) -> tuple[Any, Any, Any, Any]:
    g = _ler_modelo(dados)
    eixo = dados.get("eixo_vertical", "Y")
    leitura = pm.ler(g, eixo)
    sc = base.sobrecarga_kN_m2 if base else 5.
    escolha = pm.escolha_inicial(leitura, dados.get("escolha"), sc_do_piso=sc,
                                 sc_da_escada=pm.sobrecarga_da_escada(bool(base and base.anglo), sc))
    if erros := pm.validar(escolha):
        raise ValueError(" ".join(erros))
    return g, leitura, escolha, pm.distribuir(g, leitura, escolha)


def _pelo_modelo(dados: dict[str, Any], base: Any) -> Calculo:
    g, leitura, escolha, r = _piso(dados, base)
    dados = {**dados, "escolha": pm.para_dicionario(escolha)}
    eixo = dados["eixo_vertical"]
    guarda, bordas, marcados = _guardas(g, eixo, dados["guarda_do_modelo"])
    pesos = gm.pesos_nas_vigas(marcados, guarda.peso_kN_m)
    barras_gc, paineis_gc = cm.guarda_corpos_da_cena(marcados, eixo, guarda.altura_m)
    tabelas = [
        _tabela("Chapas do piso", [{"chapa": c.nome, **pm.totais_da_chapa(c, escolha)} for c in leitura.chapas]),
        _tabela("Cargas nas vigas", [asdict(c) for c in r.cargas]),
        _tabela("Conferência", pm.conferencia(leitura, escolha, r)),
        _tabela("Peso do guarda-corpo por viga", [
            {**asdict(peso), "total_kN": peso.total_kN, "kN/m na viga": peso.kN_m_na_viga} for peso in pesos
        ]),
    ]
    opcoes = {"Papel": (cp.COR_POR_PAPEL, ""), "Influência": (cp.COR_POR_INFLUENCIA, "")}
    opcoes.update({caso: (cp.COR_POR_CARGA, caso) for caso in r.casos})
    return Calculo(
        dados, s.Resultado(
            tabelas=tabelas, acoes=list(r.casos), avisos=list(bordas.avisos),
            edicao={"escolha": dados["escolha"], "bordas_modelo": [
                {**asdict(t), "usado": bordas.marcado(t, guarda.trocados), "comprimento_m": t.comprimento_m}
                for t in bordas.trechos
            ]},
        ),
        _registro_do_piso(leitura, escolha, r, pesos, guarda.peso_kN_m),
        {nome: lambda modo=modo, caso=caso: _cena_piso(
            cp.cena_do_piso(g, eixo, leitura, escolha, r, cor_por=modo, caso=caso), barras_gc, paineis_gc,
        ) for nome, (modo, caso) in opcoes.items()},
        {"cargas-piso.csv": pm.csv_das_cargas(r)},
    )


def _registro_do_piso(leitura: Any, escolha: Any, r: Any, pesos: Sequence[Any], guarda_kN_m: float) -> dict[str, Any]:
    guarda_kN = sum(p.total_kN for p in pesos)
    casos = ", ".join(f"{caso} {numero(r.total(caso))} kN" for caso in r.casos)
    resumo = " ".join((
        f"{len(leitura.chapas)} chapa(s) de piso no modelo, com {casos or 'nenhuma carga'} nas vigas."
        if leitura.chapas else "O modelo não tem chapa de piso: nenhuma carga de piso foi levada às vigas.",
        f"Guarda-corpo em {len(pesos)} viga(s): {numero(guarda_kN)} kN (PE)." if pesos else "Sem guarda-corpo nas bordas do piso.",
    ))
    chapas = []
    for c in leitura.chapas:
        da_chapa, totais = escolha.da_chapa(c.nome), pm.totais_da_chapa(c, escolha)
        chapas.append([
            f"{c.codigo} · {c.nome}", da_chapa.tipo, numero(c.area_projetada_m2), numero(da_chapa.sc_kN_m2),
            *(numero(totais.get(caso)) for caso in ("SC", "PE")),
            "; ".join(f"{caso} {numero(v)}" for caso, v in totais.items() if caso not in ("SC", "PE")),
        ])
    return _registro(
        "cargas.esqueleto", "Cargas do piso e do guarda-corpo", resumo,
        {
            "Chapas de piso": len(leitura.chapas), "Peso das chapas": escolha.peso,
            "Fator do peso próprio (ligações)": numero(1 + escolha.acrescimo_ligacoes_pct / 100),
            "Peso do guarda-corpo (kN/m)": numero(guarda_kN_m) if pesos else VAZIO,
            "Variação térmica": "Sim" if escolha.temperatura else "Não",
        },
        [
            *quadro("Chapas do piso e a carga de cada uma (característica).", [
                ("Chapa", 24), ("Uso", 14), ("Área em planta (m²)", 14), ("Sobrecarga (kN/m²)", 14),
                ("SC (kN)", 11), ("PE (kN)", 11), ("Outros casos (kN)", 14),
            ], chapas),
            *quadro("Carga do piso em cada viga (característica, para baixo).", [
                ("Caso", 9), ("Viga", 26), ("Carga (kN/m)", 14), ("Onde", 24), ("Total (kN)", 12), ("Chapas", 20),
            ], [
                [c.caso, c.viga, numero(c.kN_m, 3),
                 f"de {numero(c.de_m)} a {numero(c.ate_m)} m" if c.parcial else f"viga inteira ({numero(c.comprimento_m)} m)",
                 numero(c.total_kN), ", ".join(c.chapas)] for c in r.cargas
            ]),
            *quadro("Peso do guarda-corpo em cada viga (caso PE).", [
                ("Viga", 30), ("Bordas", 16), ("Guarda-corpo (m)", 18), ("Viga (m)", 14), ("Carga na viga (kN/m)", 20), ("Total (kN)", 14),
            ], [
                [p.rotulo, ", ".join(p.trechos), numero(p.comprimento_com_guarda_corpo_m), numero(p.comprimento_da_viga_m),
                 numero(p.kN_m_na_viga, 3), numero(p.total_kN)] for p in pesos
            ]),
        ],
        [f"{linha['Caso']}: das chapas saem {numero(linha['Das chapas (kN)'])} kN e às vigas chegam "
         f"{numero(linha['Nas vigas (kN)'])} kN." for linha in pm.conferencia(leitura, escolha, r) if linha["Confere"] != "sim"],
    )


def _guardas(g: Any, eixo: str, dados: dict[str, Any]) -> tuple[Any, Any, Any]:
    escolha = _modelo(gm.EscolhaDoGuardaCorpo, {
        **dados, "a_mao": [{**t, "tipo": t["tipo_trecho"]} for t in dados.get("a_mao", ())],
    })
    bordas = gm.bordas_do_projeto(g, eixo, escolha)
    return escolha, bordas, bordas.marcados(escolha.trocados)


def _cena_piso(cena: Any, barras_gc: Sequence[Any], paineis_gc: Sequence[Any]) -> Any:
    return replace(cena, barras=(*cena.barras, *barras_gc), paineis=(*cena.paineis, *paineis_gc))


def _csv(tabela: s.Tabela) -> bytes:
    saida = StringIO()
    escritor = csv.writer(saida, delimiter=";")
    escritor.writerow(tabela.colunas)
    escritor.writerows(tabela.linhas)
    return saida.getvalue().encode("utf-8-sig")


def _contexto_vento(dados: Mapping[str, Any]) -> tuple[dict[str, str], str]:
    ident = TypeAdapter(dict[str, str]).validate_python(dados.get("identificacao") or {})
    contexto = {chave: ident[chave].strip() for chave in ("obra", "tag", "responsavel") if ident.get(chave, "").strip()}
    if ident.get("data_do_calculo"):
        contexto["data_do_calculo"] = date.fromisoformat(ident["data_do_calculo"]).isoformat()
    return contexto, contexto.get("responsavel", "")


def _geometria_vento(dados: Mapping[str, Any]) -> va.GeometriaAberta:
    geometria = dict(dados["geometria"])
    for chave, medida in (("perfil_pilares", "largura_pilar_m"), ("perfil_vigas", "altura_viga_m")):
        if nome := dados.get(chave):
            perfil = sc.listar_perfis().get(nome)
            if perfil is None or ss.familia_do_perfil(perfil) not in ("w", "hp", "i", "u"):
                raise ValueError(f"Perfil indisponível para o vento em pórticos: {nome}.")
            dimensao = max(perfil.altura_mm, perfil.largura_mm) if chave == "perfil_pilares" else perfil.altura_mm
            geometria[medida] = dimensao / 1e3
    return _modelo(va.GeometriaAberta, geometria)


def _vento_aberto(dados: dict[str, Any], base: Any) -> Calculo:
    p = _modelo(va.ParametrosVento, _na_base(dados["vento"], base))
    contexto, responsavel = _contexto_vento(dados)
    avisos_base = bt.avisos(base) if base else None
    if dados["metodo"] == "barras":
        return _vento_por_barras(dados, p, contexto, responsavel, avisos_base)
    g = _geometria_vento(dados)
    if g.vaos_x > 80 or g.vaos_y > 80 or len(g.cotas_m) > 60 or (
        (g.vaos_x + 1) * (g.vaos_y + 1) * len(g.cotas_m) > 10_000
    ):
        raise ValueError("A grade aberta excede o porte máximo de 80 vãos, 60 pisos ou 10.000 nós.")
    r = va.calcular_vento_aberto(g, p)
    tabelas = [_tabela_original(t) for t in var.tabelas_para_memorial(r)]
    for tabela, chave in zip(tabelas, ("levels", "coefficients", "nodes"), strict=True):
        tabela.chave = chave
    nivel = tabelas[0]
    nivel.colunas.append("Cortante do andar (kN)")
    cortantes = {d.direcao: dict(zip((str(n.nivel) for n in d.niveis), d.cortantes_dos_andares_kN, strict=True))
                 for d in (r.x, r.y)}
    for linha in nivel.linhas:
        direcao, numero = linha[:2]
        cortante = cortantes[direcao].get(numero)
        linha.append(None if cortante is None else round(cortante, 2))
    tabelas.append(_tabela("Cargas distribuídas", [asdict(c) for d in (r.x, r.y) for c in va.cargas_distribuidas(g, d)]))
    tabelas[-1].chave = "members"
    tabelas.append(_tabela("Aplicação simplificada por nível", [
        {**asdict(c), "kN/m": c.q_kN_m} for d in (r.x, r.y) for c in va.cargas_simplificadas(g, d)
    ]))
    tabelas[-1].chave = "simplified"
    for chave in ("perfil_pilares", "perfil_vigas"):
        if dados[chave]:
            contexto[chave] = dados[chave]
    return Calculo(
        {**dados, "vento": asdict(p), "geometria": asdict(g)},
        s.Resultado(
            valores={"X (kN)": r.x.total_kN, "Y (kN)": r.y.total_kN, "M X (kN·m)": r.x.momento_na_base_kNm,
                     "M Y (kN·m)": r.y.momento_na_base_kNm, "q (kN/m²)": r.vento_no_topo.q_kN_m2},
            tabelas=tabelas, avisos=[*r.avisos, *r.vento_no_topo.memoria],
            memoria=[*r.vento_no_topo.memoria, *r.x.detalhes_equipamentos, *r.y.detalhes_equipamentos],
            acoes=list(pc.CODIGOS_DE_VENTO_PERPENDICULARES),
            edicao={"vento": asdict(p), "geometria": asdict(g)},
            imagens_2d={"Forças por nível": _svg_desenho(vad.desenho_das_forcas_por_nivel(vad.forcas_da_grade(r)))},
        ),
        var.registro_vento_aberto(r, contexto=contexto, responsavel=responsavel, avisos_da_base=avisos_base),
        {d: lambda d=d: vad.cena_dos_porticos(g, r.direcao(d)) for d in ("X", "Y")},
        {"vento-nos.csv": var.csv_nos_nos(r), "vento-barras.csv": var.csv_distribuidas(g, r)},
    )


def _usa_modelo_no_vento(dados: Mapping[str, Any]) -> bool:
    origem = dados.get("origem_barras")
    return origem == "modelo" or (not origem and not dados["barras"] and bool(dados.get("modelo")))


def _barras_do_modelo(dados: Mapping[str, Any]) -> list[Any]:
    if not dados.get("modelo"):
        raise ValueError("Importe um esqueleto para calcular o vento pelo modelo.")
    return list(vpb.barras_do_esqueleto(_ler_modelo(dados), dados["eixo_vertical"]))


def _entrada_por_barras(dados: dict[str, Any], p: Any) -> Any:
    usa_modelo = _usa_modelo_no_vento(dados)
    if usa_modelo:
        eixo = dados["eixo_vertical"]
        barras = vento_barras.aplicar(_barras_do_modelo(dados), dados.get("ajustes_barras"), eixo)
    else:
        barras = tuple(_modelo(vpb.BarraAoVento, b) for b in dados["barras"])
    if len(barras) > 2500:
        raise ValueError("O cálculo barra a barra aceita até 2.500 barras.")
    elementos = tuple(_modelo(vpb.ElementoAoVento, e) for e in dados["elementos"])
    if (usa_modelo or not dados.get("origem_barras") and dados.get("modelo")) and dados["incluir_guarda_modelo"]:
        eixo = dados["eixo_vertical"]
        escolha, _, marcados = _guardas(_ler_modelo(dados), eixo, {})
        existentes = {b.nome for b in barras}
        elementos += tuple(
            el for el in gm.elementos_ao_vento(marcados, eixo, altura_m=escolha.altura_m, phi=escolha.phi)
            if el.barra in existentes
        )
    return vpb.EntradaPorBarras(
        barras, p, elementos,
        tuple(dict.fromkeys(int(x) for x in dados["direcoes"])), dados["cota_do_terreno_m"], dados["protecao"],
    )


def _vento_por_barras(
    dados: dict[str, Any], p: Any, contexto: dict[str, str], responsavel: str,
    avisos_base: list[str] | None,
) -> Calculo:
    r = vpb.calcular(_entrada_por_barras(dados, p))
    niveis = vpn.vento_por_nivel(r)
    eixo = dados["eixo_vertical"]
    edicao: dict[str, Any] = {"vento": asdict(p)}
    origem, avisos = "Digitadas", list(r.avisos)
    if _usa_modelo_no_vento(dados):
        do_modelo, ajustes = _barras_do_modelo(dados), dados.get("ajustes_barras")
        edicao["barras_modelo"] = vento_barras.para_a_tela(do_modelo, ajustes, eixo)
        mudancas, perdidas = vento_barras.resumo(do_modelo, ajustes)
        origem = f"Esqueleto, com mudanças do usuário — {mudancas}" if mudancas else "Esqueleto"
        avisos += [perdidas] if perdidas else []
    tabelas = [
        _tabela("Resultantes por direção", [
            {"Ângulo": d.angulo, "Classe": d.classe, "Estrutura (kN)": d.estrutura_kN,
             "Elementos (kN)": d.elementos_kN, "Total (kN)": d.total_kN, "Fx (kN)": d.fx_kN,
             "Fy (kN)": d.fy_kN, "Tombamento (kN·m)": d.momento_tombamento_kNm, "Torção (kN·m)": d.torcao_kNm}
            for d in r.direcoes
        ]),
        _tabela("Forças nas barras", [
            {"Ângulo": d.angulo, **asdict(b)} for d in r.direcoes for b in d.barras
        ]),
        _tabela("Forças nos elementos", [
            {"Ângulo": d.angulo, **asdict(e)} for d in r.direcoes for e in d.elementos
        ]),
        _tabela("Coeficientes dos planos", [
            {"Ângulo": d.angulo, **asdict(plano)} for d in r.direcoes for plano in d.planos
        ]),
        _tabela("Forças por nível", vpn.tabela_por_nivel(niveis, eixo)),
        _tabela("Aplicação simplificada por nível", vpn.tabela_simplificada(niveis, eixo)),
    ]
    for tabela, chave in zip(tabelas, ("directions", "members", "elements", "coefficients", "levels", "simplified"), strict=True):
        tabela.chave = chave
    return Calculo(
        {**dados, "vento": asdict(p)},
        s.Resultado(valores={"Ângulo governante": r.governante.angulo, "Total (kN)": r.governante.total_kN,
                             "Tombamento (kN·m)": max(d.momento_tombamento_kNm for d in r.direcoes),
                             "q (kN/m²)": r.vento_no_topo.q_kN_m2},
                    tabelas=tabelas, avisos=avisos, acoes=[d.codigo for d in r.direcoes], edicao=edicao,
                    imagens_2d={"Forças por nível": _svg_desenho(
                        vad.desenho_das_forcas_por_nivel(vad.forcas_do_barra_a_barra(niveis)),
                    )}),
        vpr.registro_vento_por_barras(
            r, origem_das_barras=origem,
            contexto=contexto, responsavel=responsavel, avisos_da_base=avisos_base, eixo_vertical=eixo,
        ),
        {d.codigo: lambda d=d: vad.cena_do_vento(r, d.angulo, eixo_vertical=eixo)
         for d in sorted(r.direcoes, key=lambda d: d.angulo != r.governante.angulo)},
        {"vento-por-barras.csv": vpb.csv_das_cargas(r), "vento-simplificado.csv": vpn.csv_simplificado(niveis, eixo)},
        {"O que o vento vê": lambda vista: vento_barras.desenho_da_frente(r, int(vista.removeprefix("W")))},
    )


def _edificacao(dados: dict[str, Any], base: Any) -> Calculo:
    entrada = _na_base(dados, base)
    abertura = entrada.get("abertura", {})
    if abertura.get("posicao"):
        cpi = coef.cpi_abertura_dominante(**abertura)
        entrada = {**entrada, "cpis_informados": (cpi.valor,)}
    if entrada.get("classe") == "":
        entrada = {**entrada, "classe": None}
    r = ve.calcular_edificacao(_modelo(ve.EntradaEdificio, entrada))
    casos = vp.casos_do_portico(r)
    p = dados["portico"]
    pilar, cobertura = (_modelo(vp.SecaoDoElemento, p[chave]) for chave in ("pilar", "rafter"))
    if min(pilar.area_mm2, pilar.inercia_mm4, pilar.modulo_elasticidade_MPa,
           cobertura.area_mm2, cobertura.inercia_mm4, cobertura.modulo_elasticidade_MPa) <= 0:
        raise ValueError("A área, a inércia e o módulo de elasticidade do pórtico devem ser positivos.")
    rotulos = {vd.rotulo_do_caso_do_portico(caso): caso for caso in casos}
    caso = rotulos.get(dados["caso_portico"]) or vd.pior_caso_do_portico(casos)
    g = vp.geometria_do_portico(r.geometria)
    engastes = bool(p["bases_engastadas"])
    solucao = vp.resolver_portico(g, caso, pilar=pilar, rafter=cobertura, bases_engastadas=engastes)
    portico = vd.modelo_do_portico(
        g, caso, pilar=vd.secao_do_portico("Pilar", pilar),
        rafter=vd.secao_do_portico("Travessa", cobertura), bases_engastadas=engastes,
    )
    resultado_portico = pp.resolver(portico)
    reg = vr.registro_edificacao(r, casos_do_portico=casos, solucao=solucao, modelo_do_portico=portico)
    pressoes = _tabela("Pressões por zona", [
        {"Ângulo": c.alpha, "cpi": c.cpi.valor, **linha} for c in r.casos for linha in ve.tabela_de_pressoes(c)
    ])
    tabelas = [
        pressoes, _tabela_original(vr.tabela_de_vedacoes(r)),
        _tabela("Forças globais", [{"ângulo": a, **v} for a, v in reg["resultados"]["arrasto_global"].items()]),
        _tabela("Casos do pórtico", vp.tabela_compacta_do_portico(casos)),
        _tabela("Reações do pórtico", solucao.reacoes), _tabela("Esforços do pórtico", solucao.esforcos),
        _tabela("Deslocamentos do pórtico", solucao.deslocamentos),
        _tabela("Verificações", reg["resultados"]["verificações"]),
    ]
    return Calculo(
        entrada, s.Resultado(
            valores={"q a 0° (kN/m²)": r.vento_por_alpha[0].q_kN_m2,
                     "q a 90° (kN/m²)": r.vento_por_alpha[90].q_kN_m2,
                     "Pórtico: deslocamento horizontal (mm)": solucao.deslocamento_horizontal_max_mm},
            tabelas=tabelas, avisos=[*r.avisos, *r.memoria, *solucao.avisos],
            imagens_2d={f"Diagrama {e}": _diagrama_portico(resultado_portico, e) for e in ("N", "V", "M")},
            edicao={**{chave: entrada[chave] for chave in ("v0_m_s", "s1", "categoria", "grupo_s3", "s3")},
                    "opcoes_portico": list(rotulos)},
        ), reg,
        {f"{c.alpha}° · cpi {c.cpi.valor:+g}": lambda c=c: vd.cena_das_zonas(r, c) for c in r.casos},
        {"pressoes-por-zona.csv": _csv(pressoes), "vedacoes.csv": _csv(tabelas[1]), "forcas-globais.csv": _csv(tabelas[2])},
    )


def _combinar(dados: dict[str, Any]) -> Calculo:
    casos = [lc.normalizar_caso_carga(c) for c in dados["casos_carga"]]
    combinacoes = [lc.normalizar_combinacao_carga(c) for c in dados["combinacoes_carga"]]
    ids = {c["id"] for c in casos}
    if len(ids) != len(casos) or len({c["id"] for c in combinacoes}) != len(combinacoes):
        raise ValueError("Os identificadores de casos e combinações precisam ser únicos.")
    if any(c["fatores"].keys() - ids for c in combinacoes):
        raise ValueError("Uma combinação referencia um caso de carga que não existe.")
    dados = {**dados, "casos_carga": casos, "combinacoes_carga": combinacoes}
    env = lc.calcular_envelope(casos, combinacoes, incluir_casos_isolados=dados["com_casos_isolados"])
    tabelas = [
        _tabela("Combinações", [{"Nome": x["nome"], "Tipo": x["tipo"], **x["vetor"]} for x in env["resultados"]]),
        _tabela("Envelope de esforços", list(env["componentes"].values())),
        _tabela("Fatores", [{"Nome": c["nome"], "Fatores": lc.fatores_legiveis(c, casos)} for c in combinacoes]),
    ]
    return Calculo(
        dados, s.Resultado(valores={"Cenários": env["total_cenarios"]}, tabelas=tabelas,
                           avisos=[env["aviso"]] if env.get("aviso") else []),
        _registro_dos_casos(casos, combinacoes, env),
        arquivos={"combinacoes.csv": _csv(tabelas[0]), "envelope.csv": _csv(tabelas[1])},
    )


def _registro_dos_casos(casos: list[Any], combinacoes: list[Any], env: Mapping[str, Any]) -> dict[str, Any]:
    componentes = env["componentes"]
    return _registro(
        "cargas.casos", "Casos e combinações de carga",
        f"{len(casos)} caso(s) e {len(combinacoes)} combinação(ões): {env['total_cenarios']} cenário(s) no envelope.",
        {"Casos de carga": len(casos), "Combinações": len(combinacoes), "Cenários no envelope": env["total_cenarios"]},
        [
            *quadro("Fatores de cada combinação.", [("Combinação", 30), ("Fatores", 70)],
                    [[c["nome"], _virgula(lc.fatores_legiveis(c, casos))] for c in combinacoes]),
            *quadro("Esforços de cada cenário.", [
                ("Cenário", 24), ("Tipo", 16), *((f"{c['rotulo']} ({c['unidade']})", 10) for c in componentes.values()),
            ], [[x["nome"], x["tipo"], *(numero(x["vetor"][chave]) for chave in componentes)] for x in env["resultados"]]),
            *quadro("Envelope: o menor e o maior valor de cada esforço.", [
                ("Esforço", 22), ("Mínimo", 12), ("Cenário do mínimo", 20), ("Máximo", 12), ("Cenário do máximo", 20),
                ("Que governa", 12), ("Cenário que governa", 20),
            ], [[f"{c['rotulo']} ({c['unidade']})", numero(c["minimo"]), c["cenario_minimo"], numero(c["maximo"]),
                 c["cenario_maximo"], numero(c["valor_governante"]), c["cenario_governante"]] for c in componentes.values()]),
        ],
        [str(env["aviso"])] if env.get("aviso") else [],
    )


def _normalizar_plano(dados: dict[str, Any]) -> Any:
    bruto = dados["plano"]
    plano = pc.com_fator_peso_proprio(pc.PlanoDeCargas(), float(bruto["fator_peso_proprio"]))
    codigos = set()
    for item in bruto["acoes"]:
        acao = _modelo(pc.Acao, item)
        if acao.codigo in codigos:
            raise ValueError(f"Código de ação repetido: {acao.codigo}.")
        codigos.add(acao.codigo)
        plano = pc.com_acao(plano, acao)
    return plano


def _cena_plano(dados: dict[str, Any], plano: Any, codigo: str) -> Any:
    if not dados.get("geometria"):
        e = _modelo(ce.EntradaEsqueleto, dados["grade_referencia"])
        _validar_porte(e)
        barras = ce.esqueleto(e)
        acao = plano.acao(codigo)
        cargas = {c.elemento: c.valor for c in acao.cargas
                  if c.unidade == "kN/m" and c.direcao.startswith("Z")}
        return c3.Cena(
            barras=tuple(c3.BarraCena(b.nome, b.inicio, b.fim, grupo=b.tipo) for b in barras),
            distribuidas=tuple(
                c3.CargaDistribuidaCena(b.inicio, b.fim, (0., 0., -cargas[b.nome]), grupo=codigo)
                for b in barras if b.nome in cargas
            ), titulo=f"Plano de cargas · {codigo}",
        )
    g = ld.de_dicionario(dados["geometria"])
    eixo = dados["eixo_vertical"]
    barras, _, _ = cm.barras_da_cena(g, eixo)
    cargas = cm.cargas_do_caso(plano, codigo, g, eixo, cm.Nomes({}))
    return c3.Cena(barras=tuple(barras), setas=tuple(cargas.setas), distribuidas=tuple(cargas.distribuidas),
                   avisos=tuple(cargas.nao_localizadas), titulo=f"Plano de cargas · {codigo}", eixo_vertical_do_modelo=eixo)


def _virgula(texto: str) -> str:
    return re.sub(r"(?<=\d)\.(?=\d)", ",", texto)


#: Quantas ações cabem lado a lado no quadro das cargas do memorial.
ACOES_POR_QUADRO = 6


def _quadros_das_cargas(plano: Any) -> list[dict[str, Any]]:
    """As cargas do plano com uma linha por elemento e uma coluna por ação (a lista do modelo tem uma linha
    por carga e passaria de dez páginas numa estrutura comum)."""
    quadros = []
    for unidade in dict.fromkeys(c.unidade for a in plano.acoes for c in a.cargas):
        acoes = [(a, [c for c in a.cargas if c.unidade == unidade]) for a in plano.acoes]
        acoes = [(a, cargas) for a, cargas in acoes if cargas]
        for k in range(0, len(acoes), ACOES_POR_QUADRO):
            grupo = acoes[k:k + ACOES_POR_QUADRO]
            direcoes = [list(dict.fromkeys(c.direcao.split(" (")[0].strip() for c in cargas)) for _, cargas in grupo]
            por_elemento: dict[str, list[list[Any]]] = {}
            for coluna, (_, cargas) in enumerate(grupo):
                for c in cargas:
                    por_elemento.setdefault(c.elemento, [[] for _ in grupo])[coluna].append(c)

            def celula(cargas: list[Any], direcoes_da_acao: list[str]) -> str:
                return "; ".join(
                    numero(c.valor, 3) + (f" × {c.quantidade}" if c.quantidade > 1 else "")
                    + (f" em {c.direcao.split(' (')[0].strip()}" if len(direcoes_da_acao) > 1 else "")
                    + (f" (de {numero(c.inicio_m)} a {numero(c.inicio_m + c.comprimento_m)} m)" if c.inicio_m else "")
                    for c in cargas)

            linhas = []
            for elemento, colunas in por_elemento.items():
                comprimentos = dict.fromkeys(numero(c.comprimento_m) for cargas in colunas for c in cargas if c.comprimento_m)
                linhas.append([elemento, " / ".join(comprimentos),
                               *(celula(cargas, d) for cargas, d in zip(colunas, direcoes, strict=True))])
            sentido = "; Z positivo é para baixo" if any(d == "Z" for lista in direcoes for d in lista) else ""
            quadros += quadro(
                f"Cargas lançadas no modelo ({unidade}, características): uma coluna por ação{sentido}.",
                [("Elemento", 24), ("Comprimento carregado (m)", 15), *(
                    (f"{a.codigo} ({d[0]})" if len(d) == 1 and d[0] not in ("", VAZIO) else a.codigo, 12)
                    for (a, _), d in zip(grupo, direcoes, strict=True))], linhas)
    return quadros


#: Começo do aviso dos cálculos feitos sem todos os casos do plano (modelo.py); com ele não há conclusão a sugerir.
FALTAM_CASOS = "Do plano de cargas, ainda sem resultado do SolidWorks"
#: A base de projeto do memorial já traz este quadro quando o modelo tem resultados do SolidWorks.
COMBINACOES_DO_PLANO = "Combinações do plano de cargas"


def _registro_do_plano(plano: Any, combinacoes: Sequence[Any], estados: Sequence[str], eixos: str, anglo: bool) -> dict[str, Any]:
    fator = numero(plano.fator_peso_proprio)
    return _registro(
        "cargas.plano", "Plano de cargas",
        f"{len(plano.acoes)} ação(ões) ({', '.join(plano.codigos) or 'nenhuma'}) e {len(combinacoes)} combinação(ões) "
        "pela NBR 8800 e pela NBR 8681. Cada ação vai ao modelo como um caso de carga, com o valor característico.",
        {"Ações": len(plano.acoes), "Combinações": len(combinacoes), "Fator do peso próprio": fator,
         "Eixos dos casos exportados": eixos, "Estados-limite": "; ".join(estados)},
        [
            *quadro("Ações do projeto.", [("Código", 9), ("Ação", 22), ("Categoria", 25), ("Origem", 18), ("Resumo", 34)], [
                [a.codigo, a.nome, a.categoria, a.origem,
                 a.resumo or (f"Gravidade no modelo, com fator {fator}" if a.codigo == "PP" else "")] for a in plano.acoes
            ]),
            *_quadros_das_cargas(plano),
            *quadro(f"{COMBINACOES_DO_PLANO} e seus fatores.", [("Combinação", 34), ("Estado-limite", 18), ("Definição", 48)],
                    [[c.nome, c.estado_limite, _virgula(c.expressao)] for c in combinacoes]),
            *(quadro("Combinações mínimas do critério Anglo (item 5.9).", [
                ("Combinação", 40), ("Situação", 14), ("Falta no plano", 23), ("Só com o equipamento", 23),
            ], [[c.combinacao, "Coberta" if c.coberta else "Falta ação", ", ".join(c.faltantes), ", ".join(c.opcionais_ausentes)]
                for c in pc.cobertura_das_combinacoes_anglo(plano)]) if anglo else []),
        ],
        [i.texto for i in pc.conferir_plano(plano, anglo=anglo) if i.nivel in (pc.NIVEL_ERRO, pc.NIVEL_ATENCAO)],
    )


def _plano(dados: dict[str, Any], base: Any) -> Calculo:
    plano = _normalizar_plano(dados)
    sc = plano.acao("SC")
    if dados["incluir_sobrecarga_base"] or (base and sc and sc.origem == "Base técnica do projeto"):
        if base is None:
            raise ValueError("Vincule a base técnica para incluir a sobrecarga do projeto.")
        plano = pc.com_acao(plano, pc.nova_acao(
            "SC", origem="Base técnica do projeto",
            cargas=(pc.CargaDoModelo("Todos os pisos", base.sobrecarga_kN_m2, "kN/m²", "Z (vertical)",
                                    base.sobrecarga_local),),
        ))
    if dados["incluir_temperatura_anglo"]:
        for codigo, sinal in (("T+", 1.), ("T−", -1.)):
            plano = pc.com_acao(plano, pc.nova_acao(
                codigo, origem=ca.item("5.8"),
                cargas=(pc.CargaDoModelo("Toda a estrutura", sinal * ca.TEMPERATURA_VARIACAO_C, "°C", "—"),),
            ))
    acoes = [asdict(a) for a in plano.acoes]
    estados = tuple(dados["estados"])
    sistema = ex.SISTEMAS.get(dados["sistema"])
    eixos = dados["eixos"]
    if sistema is None or eixos not in ex.EIXOS:
        raise ValueError("Escolha um sistema de unidades e uma convenção de eixos válidos.")
    if not estados or not set(estados) <= set(comb.ESTADOS_PADRAO) | {comb.ELU_ESPECIAL, comb.ELU_EXCEPCIONAL}:
        raise ValueError("Escolha os estados limite das combinações.")
    if len(acoes) > 70:
        raise ValueError("O plano aceita até 70 ações.")
    anglo = bool(base.anglo if base else dados["anglo"])
    combinacoes = pc.combinacoes(plano, estados)
    tabelas = [
        _tabela("Ações", [{k: a[k] for k in ("codigo", "nome", "categoria", "grupo", "origem", "resumo")} for a in acoes]),
        _tabela("Cargas para o modelo", [{"ação": a.codigo, **asdict(c)} for a in plano.acoes for c in a.cargas]),
        _tabela("Combinações normativas", [{**asdict(c), "fatores": c.expressao} for c in combinacoes]),
        _tabela("Conferência do plano", [asdict(x) for x in pc.conferir_plano(plano, anglo=anglo)]),
    ]
    if anglo:
        tabelas.append(_tabela("Combinações mínimas Anglo", [asdict(x) for x in pc.cobertura_das_combinacoes_anglo(plano)]))
    cenario = ex.cenario_de_carga(plano, sistema, eixos, estados)
    cabecalhos, linhas = ex.tabela_do_cenario(cenario)
    tabelas.append(s.Tabela(titulo="Casos no SolidWorks", colunas=cabecalhos, linhas=linhas))
    solidworks, avisos = gs.do_plano(plano, eixos, estados, dados["temperatura_referencia"])
    dados = {**dados, "plano": pc.para_dicionario(plano), "anglo": anglo,
             "incluir_sobrecarga_base": False, "incluir_temperatura_anglo": False}
    return Calculo(
        dados, s.Resultado(valores={"Ações": len(acoes), "Combinações": len(combinacoes)}, tabelas=tabelas,
                           avisos=avisos, edicao={k: dados[k] for k in (
                               "anglo", "plano", "incluir_sobrecarga_base", "incluir_temperatura_anglo",
                           )}),
        _registro_do_plano(plano, combinacoes, estados, eixos, anglo),
        {a.codigo: lambda a=a: _cena_plano(dados, plano, a.codigo) for a in plano.acoes
         if dados.get("geometria") or dados.get("grade_referencia")},
        {"acoes.csv": pc.csv_das_acoes(plano), "cargas.csv": ex.csv_de_cargas(plano, sistema, eixos),
         "combinacoes-nbr.csv": _csv(tabelas[2]), "solidworks-casos.csv": gs.csv_do_gerenciador(solidworks),
         "plano-de-cargas.xlsx": ex.xlsx_do_plano(plano, sistema=sistema, eixos=eixos, estados=estados, anglo=anglo)},
    )


def calcular(
    ferramenta: s.Ferramenta, dados: dict[str, Any], opcao: str = "", base: dict[str, Any] | None = None,
) -> Calculo:
    padrao = catalogo(ferramenta).padrao
    dados = {chave: dados.get(chave, valor) for chave, valor in padrao.items()}
    b = bt.de_dicionario(base)
    try:
        if ferramenta == "cargas_esqueleto":
            if dados["metodo"] == "modelo":
                calculo = _pelo_modelo(dados, b)
            else:
                e = dados
                if b:
                    e = {**dados, "niveis": [
                        {**n, "sobrecarga_kN_m2": b.sobrecarga_kN_m2} for n in dados["niveis"]
                    ]}
                calculo = _grade(e)
                if b:
                    calculo.resultado.edicao = {"niveis": e["niveis"]}
        elif ferramenta == "vento_estrutura_aberta":
            calculo = _vento_aberto(dados, b)
        elif ferramenta == "vento_nbr6123":
            calculo = _edificacao(dados, b)
        elif ferramenta == "plano_cargas":
            calculo = _plano(dados, b)
        else:
            calculo = _combinar(dados)
        capacidade = {
            "cargas_esqueleto": "cargas.esqueleto", "vento_estrutura_aberta": "cargas.vento_aberto",
            "vento_nbr6123": "cargas.vento_edificio", "plano_cargas": "cargas.plano", "casos_carga": "cargas.casos",
        }[ferramenta]
        calculo.registro["capacidade_id"] = capacidade
        return _finalizar(calculo, opcao)
    except (TypeError, KeyError, IndexError, OverflowError) as erro:
        raise ValueError(f"Entradas inválidas para {s.NOMES[s.TIPOS[ferramenta]]}: {erro}") from erro


def enviar_ao_plano(
    ferramenta: s.Ferramenta, dados: dict[str, Any], atuais: dict[str, Any], forma: str,
) -> tuple[dict[str, Any], list[str]]:
    plano = pc.de_dicionario(atuais.get("plano"))
    if ferramenta == "cargas_esqueleto":
        if dados["metodo"] == "modelo":
            g, leitura, escolha, distribuicao = _piso(dados, None)
            novo = pm.aplicar_no_plano(plano, leitura, escolha, distribuicao)
            guarda, _, marcados = _guardas(g, dados["eixo_vertical"], dados["guarda_do_modelo"])
            pesos = gm.pesos_nas_vigas(marcados, guarda.peso_kN_m)
            novo = gm.aplicar_peso_no_plano(novo, pesos)
            codigos = list(dict.fromkeys([*distribuicao.casos, *(["PE"] if pesos else [])]))
            atuais = {**atuais, "geometria": dados["modelo"], "eixo_vertical": dados["eixo_vertical"]}
        else:
            r = ce.calcular(_modelo(ce.EntradaEsqueleto, dados))
            novo = ce.aplicar_no_plano(r, plano)
            codigos = [x.codigo for x in ce.acoes_para_o_plano(r)]
            atuais = {**atuais, "grade_referencia": ce.para_dicionario(r.entrada)}
    elif ferramenta == "vento_estrutura_aberta":
        p = _modelo(va.ParametrosVento, dados["vento"])
        if dados["metodo"] == "barras":
            r = vpb.calcular(_entrada_por_barras(dados, p))
            if forma == vpn.FORMA_SIMPLIFICADA:
                niveis = vpn.vento_por_nivel(r)
                if not niveis.simplificada_possivel:
                    raise ValueError("A geometria não admite a aplicação simplificada. Use a opção barra a barra.")
                acoes = vpn.acoes_simplificadas(niveis)
            else:
                acoes = vpb.acoes_para_o_plano(r)
        else:
            forma = forma or var.FORMA_NOS
            if forma not in var.FORMAS:
                raise ValueError("Escolha uma forma de aplicação do vento.")
            r = va.calcular_vento_aberto(_geometria_vento(dados), p)
            acoes = var.acoes_para_o_plano(r, forma=forma)
        novo = plano
        for acao in acoes:
            novo = pc.com_acao(novo, acao)
        codigos = [x.codigo for x in acoes]
    else:
        raise ValueError("O resultado desta ferramenta não alimenta o plano de cargas.")
    return {**atuais, "plano": pc.para_dicionario(novo)}, codigos


def situacao_do_plano(projeto: Mapping[str, Any]) -> tuple[list[str], list[str], int]:
    """Os códigos das ações do plano do projeto (as do vento à parte) e quantos erros a conferência acha."""
    plano = pc.plano_do_projeto(projeto)
    base = bt.de_dicionario(projeto.get("base_tecnica"))
    itens = pc.conferir_plano(plano, anglo=bool(base and base.anglo))
    return ([c for c in plano.codigos if c not in pc.CODIGOS_DE_VENTO], [c for c in plano.codigos if c in pc.CODIGOS_DE_VENTO],
            sum(i.nivel == pc.NIVEL_ERRO for i in itens))


def avisos_do_plano(projeto: Mapping[str, Any]) -> list[str]:
    """O que a conferência do plano aponta, os erros na frente (o modelo não os aceita); vazio sem ações."""
    plano = pc.plano_do_projeto(projeto)
    if not plano.acoes:
        return []
    base = bt.de_dicionario(projeto.get("base_tecnica"))
    itens = pc.conferir_plano(plano, anglo=bool(base and base.anglo))
    return [i.texto for nivel in (pc.NIVEL_ERRO, pc.NIVEL_ATENCAO) for i in itens if i.nivel == nivel]


def com_o_esqueleto(ferramenta: s.Ferramenta, dados: dict[str, Any], geometria: Mapping[str, Any], eixo: str) -> dict[str, Any]:
    """Os dados da ferramenta com o esqueleto do projeto no lugar do arquivo que ela pediria."""
    match ferramenta:
        case "cargas_esqueleto":
            return {**dados, "metodo": "modelo", "modelo": geometria, "eixo_vertical": eixo}
        case "vento_estrutura_aberta":
            trazido = {**dados, "metodo": "barras", "modelo": geometria, "eixo_vertical": eixo}
            # Sem isto, as barras digitadas antes seguiriam na conta e o esqueleto aceito não valeria nada.
            return trazido if _usa_modelo_no_vento(trazido) else {**trazido, "origem_barras": "modelo"}
        case "plano_cargas":
            return {**dados, "geometria": geometria, "eixo_vertical": eixo, "eixos": EIXOS_DO_PLANO[eixo]}
    return dados


def preencher_solidworks(conteudo: bytes, dados: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str], bytes]:
    bruto = {**catalogo("plano_cargas").padrao, **dados}
    plano = _normalizar_plano(bruto)
    atual = gs.ler(conteudo)
    resultado = gs.preencher(atual, plano, bruto["eixos"], bruto["estados"], bruto["temperatura_referencia"])
    return [asdict(ligacao) for ligacao in resultado.ligacoes], resultado.avisos, gs.csv_do_gerenciador(resultado.arquivo)
