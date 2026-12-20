"""A faixa testada na folha, no memorial em Word e na planilha."""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from typing import Any

import numpy as np
from openpyxl import Workbook
from openpyxl.chart import Reference, ScatterChart, Series
from openpyxl.chart.shapes import GraphicalProperties
from openpyxl.drawing.line import LineProperties
from openpyxl.styles import Font, PatternFill
from PIL import Image, ImageDraw

from app.calculo.formulas.artigos import faixa, folha
from app.calculo.formulas.artigos.arvore import ErroDeLeitura
from app.calculo.formulas.artigos.escrita import texto_da_formula
from app.calculo.formulas.artigos.painel import Painel
from core.beam_charts import DENSIDADE, _fonte, _formatar, _passo_agradavel, figura_final
from core.word_documento import DocumentoWord

Pontos = list[tuple[float, float]]

_MAXIMO = 8
_AZUL, _VERDE, _AMARELO = (37, 99, 235), (15, 118, 110), (202, 138, 4)
_SOZINHAS = "Cada incógnita foi testada sozinha, com as outras no valor da folha."


def n(valor: float | None) -> str:
    """Cinco algarismos, como a tela mostra."""
    if valor is None:
        return "—"
    return str(np.format_float_positional(float(f"{valor:.5g}"), trim="-")).replace(".", ",")


def _com(texto: str, unidade: str) -> str:
    return f"{texto} {unidade}".strip()


def _rotulo(nome: str, unidade: str) -> str:
    return f"{nome} ({unidade})" if unidade else nome


# ---------------------------------------------------------------------------
# O teste guardado na folha
# ---------------------------------------------------------------------------


def testada(p: Painel, sistema: str, guardada: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """Refaz o teste da aba Testar faixa. Nada, se falta dizer o resultado ou não há incógnita."""
    if not guardada:
        return None

    def valor(dono: Mapping[str, Any], ponta: str) -> tuple[float, str] | None:
        v = dono.get(ponta)
        return None if v is None else (v["valor"], v["unidade"])

    tipo, de, ate = guardada["tipo"], valor(guardada, "de"), valor(guardada, "ate")
    minimo, maximo = {
        "igual": (de, de), "min": (de, None), "max": (None, ate), "entre": (de, ate),
    }[tipo]
    if (tipo == "entre" and (de is None or ate is None)) or (minimo is None and maximo is None):
        return None
    nomes = [
        v["nome"] for v in p.variaveis()
        if v["papel"] == "entrada" and v["nome"] not in guardada["fora"]
    ][:_MAXIMO]
    # O resultado escolhido; sem ele, o que a folha procura; sem esse, o último da conta.
    nos = [
        x for x in folha.em_ordem(p.grafo)
        if str(x["id"]) in folha.formulas(p.grafo) or str(x["id"]) in folha.comparacoes(p.grafo)
    ]
    achado = p.resultado()
    no = next((x for x in nos if str(x["id"]) == guardada["no"]), None) or next(
        (x for x in nos if achado and folha.nome_da_saida(x) == achado["nome"]), nos[-1] if nos else None,
    )
    if no is None or not nomes:
        return None
    limites = guardada["limites"]
    pedidas = [
        faixa.Pedida(x, valor(limites.get(x) or {}, "de"), valor(limites.get(x) or {}, "ate"))
        for x in nomes
    ]
    par = guardada["par"]
    junto = (par[0], par[1]) if par and par[0] != par[1] and set(par) <= set(nomes) else None
    try:
        dados = faixa.testar(p, sistema, str(no["id"]), minimo, maximo, pedidas, junto)
    except (folha.ErroDaFolha, ErroDeLeitura) as erro:
        return {"erro": str(erro)}
    dados["nome"] = dados["resultado"] or (
        "uso de " + texto_da_formula(folha.leitura(no).formula).replace("<=", "≤").replace(">=", "≥")
    )
    dados["limites"] = {
        x.nome: " ".join(filter(None, [
            f"de {_com(n(x.de[0]), x.de[1])}" if x.de else "",
            f"até {_com(n(x.ate[0]), x.ate[1])}" if x.ate else "",
        ])) or "livre"
        for x in pedidas
    }
    return dados


def desejado(dados: Mapping[str, Any]) -> str:
    menor, maior, unidade = dados["minimo"], dados["maximo"], dados["unidade"]
    if menor is None:
        dito = f"no máximo {_com(n(maior), unidade)}"
    elif maior is None:
        dito = f"no mínimo {_com(n(menor), unidade)}"
    elif menor == maior:
        dito = f"igual a {_com(n(menor), unidade)}"
    else:
        dito = f"entre {n(menor)} e {_com(n(maior), unidade)}"
    return f"{dados['nome']} {dito}"


def _trecho(t: Mapping[str, Any]) -> str:
    if t["de"] == t["ate"]:
        return n(t["de"])
    if t["aberto_de"] and t["aberto_ate"]:
        return "qualquer valor testado"
    if t["aberto_de"]:
        return f"até {n(t['ate'])}"
    return f"a partir de {n(t['de'])}" if t["aberto_ate"] else f"{n(t['de'])} a {n(t['ate'])}"


def _sem_valor(x: Mapping[str, Any], unidade: str) -> str:
    """Por que a incógnita não tem valor que sirva; vazio quando tem."""
    if x["faltam"]:
        return f"Não testada: falta preencher {', '.join(x['faltam'])}."
    if not x["muda"]:
        return "Não influi neste resultado."
    if x["trechos"]:
        return ""
    alcance = x["alcance"]
    if alcance and all(abs(v) < 1e9 for v in alcance):
        return f"Não chega: o resultado vai de {n(alcance[0])} a {_com(n(alcance[1]), unidade)}."
    return "Não chega nesse resultado."


def pode_valer(x: Mapping[str, Any], unidade: str) -> str:
    return _sem_valor(x, unidade) or _com(
        " ou ".join(map(_trecho, x["trechos"])) + (" e outros" if x["mais"] else ""), x["unidade"]
    )


def _par_sem_desenho(dados: Mapping[str, Any]) -> str:
    par = dados["par"]
    if par["faltam"]:
        return f"Não testado: falta preencher {', '.join(par['faltam'])}."
    if par["aviso"]:
        return str(par["aviso"])
    if not any(c["trechos"] for c in par["colunas"]):
        return "Nenhuma combinação testada chega nesse resultado."
    return ""


def _regioes(colunas: Sequence[Mapping[str, Any]]) -> tuple[list[Pontos], tuple[float, float]]:
    """O contorno de cada ramo de soluções, com o que não tem fim parado na altura do quadro."""
    firmes = sorted(
        t[ponta] for c in colunas for t in c["trechos"] for ponta in ("de", "ate")
        if not t[f"aberto_{ponta}"]
    )
    meio = abs(firmes[len(firmes) // 2]) if firmes else 0.0
    perto = [v for v in firmes if abs(v) <= 8 * meio]
    baixo, alto = min([*perto, 0.0]) * 1.15, max([*perto, 0.0]) * 1.15
    if baixo == alto:
        alto = 1.0
    saida: list[Pontos] = []
    ramos: list[tuple[Pontos, Pontos]] = []
    for c in [*colunas, None]:
        trechos = c["trechos"] if c else []
        if c is None or len(trechos) != len(ramos):
            saida += [[*de, *reversed(ate)] for de, ate in ramos]
            ramos = [([], []) for _ in trechos]
        for t, (de, ate) in zip(trechos, ramos, strict=True):
            assert c is not None
            de.append((c["x"], min(max(t["de"], baixo), alto)))
            ate.append((c["x"], min(max(t["ate"], baixo), alto)))
    return saida, (baixo, alto)


# ---------------------------------------------------------------------------
# As figuras do Word
# ---------------------------------------------------------------------------

_LARGURA, _ALTURA = 560, 400


def _quadro(
    imagem: Image.Image, canto: tuple[int, int], largura: int, eixos: tuple[str, str],
    x: tuple[float, float], y: tuple[float, float],
    pintar: Callable[[ImageDraw.ImageDraw, Callable[[float, float], tuple[float, float]]], None],
) -> None:
    """Um gráfico com grade, eixos e o que ``pintar`` desenha, numa parte da imagem."""
    d = DENSIDADE
    quadro = Image.new("RGB", (largura * d, _ALTURA * d), "white")
    desenho = ImageDraw.Draw(quadro, "RGBA")
    letra = _fonte(18 * d)
    esq, dir_, topo, base = 92 * d, 22 * d, 40 * d, 66 * d
    area_l, area_a = quadro.width - esq - dir_, quadro.height - topo - base

    def em(a: float, b: float) -> tuple[float, float]:
        return (
            esq + (min(max(a, x[0]), x[1]) - x[0]) / (x[1] - x[0]) * area_l,
            topo + (y[1] - min(max(b, y[0]), y[1])) / (y[1] - y[0]) * area_a,
        )

    for (inicio, fim), vertical in ((x, True), (y, False)):
        passo = _passo_agradavel(fim - inicio, alvo=5)
        for i in range(math.ceil(inicio / passo - 1e-9), math.floor(fim / passo + 1e-9) + 1):
            marca = i * passo
            escrito = _formatar(marca, passo).replace(".", ",")
            tamanho = desenho.textlength(escrito, font=letra)
            if vertical:
                a, _ = em(marca, y[0])
                desenho.line([(a, topo), (a, topo + area_a)], fill="#e2e8f0", width=d)
                desenho.text((a - tamanho / 2, topo + area_a + 6 * d), escrito, fill="#475569", font=letra)
            else:
                _, b = em(x[0], marca)
                desenho.line([(esq, b), (esq + area_l, b)], fill="#e2e8f0", width=d)
                desenho.text((esq - 8 * d - tamanho, b - 12 * d), escrito, fill="#475569", font=letra)
    pintar(desenho, em)
    desenho.line([(esq, topo), (esq, topo + area_a), (esq + area_l, topo + area_a)], fill="#334155", width=d)
    desenho.text((6 * d, 6 * d), eixos[1], fill="#0f172a", font=letra)
    desenho.text(
        (esq + area_l - desenho.textlength(eixos[0], font=letra), topo + area_a + 32 * d),
        eixos[0], fill="#0f172a", font=letra,
    )
    imagem.paste(quadro, canto)


def _curva(x: Mapping[str, Any]) -> Pontos:
    return [(a, b) for a, b in x["curva"] if b is not None]


def _da_curva(dados: Mapping[str, Any], x: Mapping[str, Any], imagem: Image.Image,
              canto: tuple[int, int], largura: int) -> None:
    pontos = _curva(x)
    ys = [b for _, b in pontos]
    menor, maior = dados["minimo"], dados["maximo"]
    ditos = [v for v in (menor, maior) if v is not None]
    baixo, alto = min([*ys, *ditos]), max([*ys, *ditos])
    folga = (alto - baixo or abs(alto) or 1.0) * 0.06
    eixo_x, eixo_y = (x["curva"][0][0], x["curva"][-1][0]), (baixo - folga, alto + folga)

    def pintar(desenho: ImageDraw.ImageDraw, em: Callable[[float, float], tuple[float, float]]) -> None:
        d = DENSIDADE

        def faixa_de(a: tuple[float, float], b: tuple[float, float], cor: tuple[int, int, int]) -> None:
            (x0, y0), (x1, y1) = em(*a), em(*b)
            if abs(x1 - x0) < 1 or abs(y1 - y0) < 1:
                desenho.line([(x0, y0), (x1, y1)], fill=cor, width=2 * d)
            else:
                desenho.rectangle((min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)), fill=(*cor, 55))

        faixa_de(
            (eixo_x[0], eixo_y[0] if menor is None else menor),
            (eixo_x[1], eixo_y[1] if maior is None else maior), _AMARELO,
        )
        for t in x["trechos"]:
            if t["de"] <= eixo_x[1] and t["ate"] >= eixo_x[0]:
                faixa_de((t["de"], eixo_y[0]), (t["ate"], eixo_y[1]), _VERDE)
        # Onde a conta não existe, a linha se interrompe.
        parte: Pontos = []
        for a, b in [*x["curva"], (0.0, None)]:
            if b is not None:
                parte.append(em(a, b))
                continue
            if len(parte) > 1:
                desenho.line(parte, fill=_AZUL, width=3 * d, joint="curve")
            parte = []

    _quadro(
        imagem, canto, largura,
        (_rotulo(x["nome"], x["unidade"]), _rotulo(dados["nome"], dados["unidade"])),
        eixo_x, eixo_y, pintar,
    )


def _figuras(dados: Mapping[str, Any]) -> list[bytes]:
    """As curvas, duas por linha e quatro por figura, para caberem na página."""
    com_curva = [x for x in dados["incognitas"] if len(_curva(x)) > 1]
    saida = []
    for i in range(0, len(com_curva), 4):
        grupo = com_curva[i:i + 4]
        linhas = math.ceil(len(grupo) / 2)
        imagem = Image.new("RGB", (2 * _LARGURA * DENSIDADE, linhas * _ALTURA * DENSIDADE), "white")
        for k, x in enumerate(grupo):
            sozinha = k == len(grupo) - 1 and k % 2 == 0
            canto = (k % 2 * _LARGURA * DENSIDADE, k // 2 * _ALTURA * DENSIDADE)
            _da_curva(dados, x, imagem, canto, 2 * _LARGURA if sozinha else _LARGURA)
        saida.append(figura_final(imagem, "Faixa testada", "").png)
    return saida


def _figura_do_par(dados: Mapping[str, Any]) -> bytes:
    par = dados["par"]
    por_nome = {x["nome"]: x for x in dados["incognitas"]}
    x, y = por_nome[par["x"]], por_nome[par["y"]]
    regioes, quadro = _regioes(par["colunas"])
    largura = (par["colunas"][0]["x"], par["colunas"][-1]["x"])

    def pintar(desenho: ImageDraw.ImageDraw, em: Callable[[float, float], tuple[float, float]]) -> None:
        d = DENSIDADE
        for regiao in regioes:
            contorno = [em(*ponto) for ponto in regiao]
            if len(contorno) > 2:
                desenho.polygon(contorno, fill=(*_VERDE, 60))
            desenho.line([*contorno, contorno[0]], fill=_VERDE, width=2 * d, joint="curve")
        if (
            x["agora"] is not None and y["agora"] is not None
            and largura[0] <= x["agora"] <= largura[1] and quadro[0] <= y["agora"] <= quadro[1]
        ):
            a, b = em(x["agora"], y["agora"])
            desenho.ellipse((a - 6 * d, b - 6 * d, a + 6 * d, b + 6 * d), outline="#0f172a", width=2 * d)

    imagem = Image.new("RGB", (2 * _LARGURA * DENSIDADE, _ALTURA * DENSIDADE), "white")
    _quadro(
        imagem, (0, 0), 2 * _LARGURA,
        (_rotulo(x["nome"], x["unidade"]), _rotulo(y["nome"], y["unidade"])), largura, quadro, pintar,
    )
    return bytes(figura_final(imagem, "Duas juntas", "").png)


# ---------------------------------------------------------------------------
# Word
# ---------------------------------------------------------------------------


def _com_niveis(dados: Mapping[str, Any]) -> list[tuple[int, Mapping[str, Any]]]:
    return [(i, x) for i, x in enumerate(dados["incognitas"]) if x["trechos"]] if dados["niveis"] else []


def no_word(documento: DocumentoWord, dados: Mapping[str, Any]) -> None:
    documento.titulo("Faixa testada", 2)
    if "erro" in dados:
        documento.paragrafo(f"A faixa não pôde ser testada: {dados['erro']}")
        return
    documento.paragrafo(f"Resultado desejado: {desejado(dados)}.", negrito=True)
    documento.paragrafo(_SOZINHAS)
    documento.tabela(
        ("Incógnita", "Na folha", "Busca", "Pode valer"),
        [
            [
                x["nome"], "—" if x["agora"] is None else _com(n(x["agora"]), x["unidade"]),
                dados["limites"][x["nome"]], pode_valer(x, dados["unidade"]),
            ]
            for x in dados["incognitas"]
        ],
        (25.0, 35.0, 45.0, 75.0),
    )
    for png in _figuras(dados):
        documento.figura(png, f"{dados['nome']} contra cada incógnita. Amarelo: o resultado desejado. "
                              "Verde: os valores que chegam nele.")
    colunas = _com_niveis(dados)
    if colunas:
        documento.paragrafo("Como cada incógnita varia dentro da faixa:")
        documento.tabela(
            [_rotulo(dados["nome"], dados["unidade"]), *(_rotulo(x["nome"], x["unidade"]) for _, x in colunas)],
            [
                [n(nivel["resultado"]), *(" ou ".join(map(n, nivel["valores"][i])) or "—" for i, _ in colunas)]
                for nivel in dados["niveis"]
            ],
        )
    if dados["par"]:
        par = dados["par"]
        titulo = documento.paragrafo(f"Duas juntas: {par['y']} para cada {par['x']}.", negrito=True)
        titulo.paragraph_format.keep_with_next = True
        if motivo := _par_sem_desenho(dados):
            documento.paragrafo(motivo)
            return
        documento.figura(
            _figura_do_par(dados),
            f"{par['y']} que serve para cada {par['x']}. Verde: as combinações que chegam no resultado. "
            "Círculo: os valores da folha.",
        )


# ---------------------------------------------------------------------------
# Excel
# ---------------------------------------------------------------------------

_CABECALHO = PatternFill("solid", fgColor="24577A")


def _grafico(titulo: str, x: str, y: str, de: float, ate: float) -> ScatterChart:
    g = ScatterChart()
    g.title, g.x_axis.title, g.y_axis.title = titulo, x, y
    g.style, g.width, g.height, g.scatterStyle = 13, 16, 8.5, "lineMarker"
    g.varyColors = False
    g.legend.position, g.legend.overlay, g.title.overlay = "b", False, False
    for eixo in (g.x_axis, g.y_axis):
        eixo.delete, eixo.title.overlay, eixo.number_format = False, False, "General"
        eixo.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill="E2E8F0"))
    # Marcas redondas: o Excel conta a partir do mínimo, que raramente é um número redondo.
    passo = _passo_agradavel(ate - de)
    g.x_axis.majorUnit = passo
    g.x_axis.scaling.min, g.x_axis.scaling.max = (
        float(f"{conta * passo:.10g}") for conta in (math.floor(de / passo + 1e-9), math.ceil(ate / passo - 1e-9))
    )
    return g


def no_excel(livro: Workbook, dados: Mapping[str, Any]) -> None:
    """Uma aba com o teste e os gráficos, e outra com os pontos deles."""
    aba = livro.create_sheet("Faixa")
    linha = 0

    def escrever(*valores: Any, forte: bool = False, titulo: bool = False) -> None:
        nonlocal linha
        linha += 1
        for coluna, valor in enumerate(valores, 1):
            celula = aba.cell(linha, coluna)
            celula.value = float(f"{valor:.6g}") if isinstance(valor, float) else valor
            if isinstance(valor, str) and valor:
                celula.data_type = "s"  # texto é texto, mesmo começando por "="
            if titulo:
                celula.fill, celula.font = _CABECALHO, Font(bold=True, color="FFFFFF")
            elif forte:
                celula.font = Font(bold=True)

    escrever("Faixa testada", forte=True)
    if "erro" in dados:
        escrever(f"A faixa não pôde ser testada: {dados['erro']}")
        return
    escrever(f"Resultado desejado: {desejado(dados)}", forte=True)
    escrever(_SOZINHAS)
    escrever("Valores do teste feito no programa: mudar a aba Calculo não refaz esta aba.")
    linha += 1
    escrever("Incógnita", "Unidade", "Na folha", "Busca", "Pode valer de", "Pode valer até", "Observação", titulo=True)
    for x in dados["incognitas"]:
        comum = (x["nome"], x["unidade"], x["agora"], dados["limites"][x["nome"]])
        if not x["trechos"]:
            escrever(*comum, None, None, _sem_valor(x, dados["unidade"]))
        for t in x["trechos"]:
            notas = ["Sem limite inferior na busca"] * t["aberto_de"] + ["Sem limite superior na busca"] * t["aberto_ate"]
            escrever(*comum, None if t["aberto_de"] else t["de"], None if t["aberto_ate"] else t["ate"],
                     "; ".join(notas))
    colunas = _com_niveis(dados)
    if colunas:
        linha += 1
        escrever("Como cada incógnita varia dentro da faixa", forte=True)
        # Uma coluna por solução: assim cada célula é um número.
        quantas = {i: max(1, *(len(x["valores"][i]) for x in dados["niveis"])) for i, _ in colunas}
        escrever(
            _rotulo(dados["nome"], dados["unidade"]),
            *(
                _rotulo(x["nome"], x["unidade"]) + (f", solução {k + 1}" if quantas[i] > 1 else "")
                for i, x in colunas for k in range(quantas[i])
            ), titulo=True,
        )
        for nivel in dados["niveis"]:
            escrever(nivel["resultado"], *(
                nivel["valores"][i][k] if k < len(nivel["valores"][i]) else None
                for i, _ in colunas for k in range(quantas[i])
            ))
    if dados["par"] and (motivo := _par_sem_desenho(dados)):
        linha += 1
        escrever(f"Duas juntas, {dados['par']['y']} para cada {dados['par']['x']}: {motivo}")
    for letra, largura in zip("ABCDEFG", (26, 16, 16, 24, 18, 18, 44), strict=True):
        aba.column_dimensions[letra].width = largura
    _graficos(livro, dados)


def _graficos(livro: Workbook, dados: Mapping[str, Any]) -> None:
    aba, pontos = livro["Faixa"], livro.create_sheet("Pontos da faixa")
    coluna, quantos = 1, 0

    def serie(nome: str, xy: Pontos, cor: str, tracejada: bool = False) -> Series:
        nonlocal coluna
        for k, titulo in enumerate((f"{nome}: x", nome)):
            celula = pontos.cell(1, coluna + k)
            celula.value, celula.data_type = titulo, "s"
        for i, (a, b) in enumerate(xy, 2):
            pontos.cell(i, coluna, a)
            pontos.cell(i, coluna + 1, b)
        ultima = len(xy) + 1
        s = Series(
            Reference(pontos, min_col=coluna + 1, min_row=2, max_row=ultima),
            Reference(pontos, min_col=coluna, min_row=2, max_row=ultima), title=nome,
        )
        s.marker.symbol, s.smooth = "none", False
        s.graphicalProperties.line.solidFill, s.graphicalProperties.line.width = cor, 22000
        if tracejada:
            s.graphicalProperties.line.dashStyle = "dash"
        coluna += 2
        return s

    def por(g: ScatterChart) -> None:
        nonlocal quantos
        aba.add_chart(g, f"I{2 + 18 * quantos}")
        quantos += 1

    resultado = _rotulo(dados["nome"], dados["unidade"])
    for x in dados["incognitas"]:
        curva = _curva(x)
        if len(curva) < 2:
            continue
        g = _grafico(f"{dados['nome']} contra {x['nome']}", _rotulo(x["nome"], x["unidade"]), resultado,
                     curva[0][0], curva[-1][0])
        g.series.append(serie(dados["nome"], curva, "2563EB"))
        pontas = {"Desejado": dados["minimo"]} if dados["minimo"] == dados["maximo"] else {
            "Menor desejado": dados["minimo"], "Maior desejado": dados["maximo"],
        }
        for nome, valor in pontas.items():
            if valor is not None:
                g.series.append(serie(nome, [(curva[0][0], valor), (curva[-1][0], valor)], "CA8A04", True))
        por(g)
    if not dados["par"] or _par_sem_desenho(dados):
        return
    par = dados["par"]
    unidades = {x["nome"]: x["unidade"] for x in dados["incognitas"]}
    g = _grafico(
        f"{par['y']} que serve para cada {par['x']}",
        _rotulo(par["x"], unidades[par["x"]]), _rotulo(par["y"], unidades[par["y"]]),
        par["colunas"][0]["x"], par["colunas"][-1]["x"],
    )
    g.legend = None
    regioes, _quadro_dela = _regioes(par["colunas"])
    for i, regiao in enumerate(regioes, 1):
        nome = "Contorno do que serve" + (f" {i}" if len(regioes) > 1 else "")
        g.series.append(serie(nome, [*regiao, regiao[0]], "0F766E"))
    por(g)
