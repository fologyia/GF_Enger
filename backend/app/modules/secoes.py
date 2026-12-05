"""Desenhar seção: a parte de conta da tela, extraída de ``components/desenhar_secao_ui.py``.

Origem: ``fologyia/engenering@7d2e5b2``. Cada função leva no docstring a função de origem. O que a
tela guardava em ``st.session_state`` (o esboço, as partes, os problemas) chega aqui como
argumento; o que ela desenhava (cartões, tabelas) volta como dados com o mesmo conteúdo.

Os números vêm de dois motores do núcleo, e a resposta diz qual gerou cada valor:

* **exato** (``core/esboco_regioes.py``, teorema de Green nos contornos): área, centroide e
  inércias — o que a página usava em "Testar o desenho" e o Montador usa;
* **malha** (``core/secao_desenhada.py``): os cartões, a tabela de propriedades, J, Cw, centro de
  cisalhamento — o que a página mostrava nos cartões e gravava no catálogo.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from functools import lru_cache
from typing import Any

import numpy as np

from core import esboco as eb
from core import esboco_regioes as er
from core import secao_desenhada as sd
from core import secao_relatorio as sr

MOTOR_EXATO = "exato"
MOTOR_MALHA = "malha"


def esboco_vazio() -> dict[str, Any]:
    """``_esboco_vazio`` (linha 97)."""
    return dict(eb.Esboco({eb.ORIGEM: (0.0, 0.0)}).como_dicionario())


def derivar_partes(esboco: Mapping[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """``_derivar_partes`` (linha 111): as partes e os problemas que saem do esboço."""
    partes: list[dict[str, Any]] = []
    problemas: list[dict[str, Any]] = []
    try:
        lido = eb.esboco_de_dicionario(esboco)
        regioes = er.Regioes(eb.Sistema(lido))
        for problema in regioes.problemas:
            if problema.tipo == "vazio" and not lido.curvas:
                continue
            problemas.append({"mensagem": problema.mensagem, "onde": problema.onde})
        if regioes.ok:
            partes = [p.como_dicionario() for p in regioes.partes(regioes.q_base)]
    except (eb.ErroDeEsboco, er.ErroDeRegiao, sd.ErroDeSecao, ValueError) as erro:
        problemas.append({"mensagem": str(erro), "onde": None})
    return partes, problemas


def medidas(modelo: sd.Modelo, valores: Mapping[str, float] | None = None) -> dict[str, float]:
    """``_medidas`` (linha 147): o valor digitado de cada medida, ou o padrão do modelo."""
    valores = valores or {}
    return {m.chave: float(valores.get(m.chave, m.padrao)) for m in modelo.medidas}


def esboco_do_modelo(modelo_id: str, valores: Mapping[str, float] | None = None) -> dict[str, Any]:
    """``_aplicar_modelo`` (linha 154): o esboço de um modelo pronto com as medidas dadas.

    Levanta ``sd.ErroDeSecao`` com a mensagem que a tela mostrava (``ERRO_MODELO``).
    """
    modelo = sd.MODELOS_POR_ID.get(modelo_id)
    if modelo is None:
        raise sd.ErroDeSecao(f"Modelo de seção desconhecido: {modelo_id}.")
    partes = sd.partes_do_modelo(modelo.id, medidas(modelo, valores))
    return dict(eb.esboco_das_partes(partes).como_dicionario())


def impressao(partes: Sequence[Mapping[str, Any]]) -> str:
    """``_impressao`` (linha 343)."""
    return json.dumps(list(partes), sort_keys=True)


@lru_cache(maxsize=64)
def analisar(impressao_: str) -> sd.Analise:
    """``_analisar`` (linha 348), com o mesmo cache por impressão das partes."""
    return sd.analisar(sd.partes_de_lista(json.loads(impressao_)))


def numero(valor: float, casas: int = 1) -> str:
    """``_numero`` (linha 359): 1.234,5."""
    return f"{valor:,.{casas}f}".replace(",", "§").replace(".", ",").replace("§", ".")


def marcas(analise: sd.Analise | None) -> dict[str, Any] | None:
    """``_marcas`` (linha 394): o centro de gravidade, o de cisalhamento e os eixos no desenho."""
    if analise is None:
        return None
    p = analise.prop
    tamanho = max(p.largura, p.altura)
    return {
        "xc": p.xc,
        "yc": p.yc,
        "xs": p.xc + p.x_s,
        "ys": p.yc + p.y_s,
        "angulo": p.angulo,
        "girado": p.eixos_girados,
        "mostrar_cc": p.pedacos == 1 and float(abs(p.x_s) + abs(p.y_s)) > 0.01 * tamanho,
    }


def quadro(analise: sd.Analise, forma: sd.Forma) -> dict[str, Any]:
    """``_quadro`` (linha 410): o selo da forma, os oito cartões e os alertas."""
    p = analise.prop
    valores = (
        ("Área", numero(p.area / 100, 2), "cm²", "Área da figura final, sem contar sobreposições."),
        ("Massa", numero(p.massa(), 2), "kg/m", "Massa por metro, com aço de 7850 kg/m³."),
        ("Ix", numero(p.ix / 1e4), "cm⁴", "Inércia em torno do eixo horizontal que passa por G."),
        ("Iy", numero(p.iy / 1e4), "cm⁴", "Inércia em torno do eixo vertical que passa por G."),
        ("W em x", numero(p.wx / 1e3), "cm³", "Módulo elástico da fibra mais afastada de G."),
        ("Z em x", numero(p.zx / 1e3), "cm³", "Módulo plástico em torno do eixo horizontal."),
        ("J", numero(p.j / 1e4, 2), "cm⁴", "Constante de torção de Saint-Venant."),
        ("r mínimo", numero(p.r_min, 1), "mm", "Raio de giração do eixo principal mais fraco."),
    )
    return {
        "forma": {
            "nome": forma.nome,
            "familia": forma.familia,
            "reconhecida": forma.familia != sd.FAMILIA_LIVRE,
        },
        "cartoes": [
            {"rotulo": r, "valor": v, "unidade": u, "ajuda": a, "motor": MOTOR_MALHA}
            for r, v, u, a in valores
        ],
        "alertas": list(sd.alertas_da_secao(analise, forma)),
    }


def tabela(partes: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """``_tabela`` (linha 513): as partes que saem do esboço."""
    return [sr.linha_da_parte(p) for p in partes]


def propriedades(analise: sd.Analise) -> list[dict[str, Any]]:
    """``_propriedades`` (linha 521): a tabela de todas as propriedades, com o valor formatado."""
    linhas = sr.linhas_de_propriedades(analise.prop, 7850.0)
    return [
        {**linha, "Valor": numero(float(linha["Valor"]), 2), "motor": MOTOR_MALHA}
        for linha in linhas
    ]


LEGENDA_DAS_PROPRIEDADES = (
    "Área, inércias e módulos saem da figura final. J, Cw e o centro de cisalhamento saem de "
    "elementos finitos sobre a função de empenamento. Conferidos contra soluções exatas: J com "
    "erro abaixo de 0,5 % em retângulos, barras e tubos."
)


def exatas(esboco: Mapping[str, Any]) -> dict[str, float] | None:
    """As propriedades do motor exato (contornos), como "Testar o desenho" e o Montador as leem."""
    try:
        regioes = er.Regioes(eb.Sistema(eb.esboco_de_dicionario(esboco)))
    except (eb.ErroDeEsboco, er.ErroDeRegiao, ValueError):
        return None
    if not regioes.ok:
        return None
    integrais = regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas
    nomes = ("area", "xc", "yc", "ix", "iy", "ixy", "i1", "i2")
    return {n: float(getattr(integrais, n)[0]) for n in nomes if hasattr(integrais, n)}


def avaliar(esboco: Mapping[str, Any]) -> dict[str, Any]:
    """Uma rodada da tela (``tela``, linha 866), sem desenhar: partes, problemas e propriedades."""
    partes, problemas = derivar_partes(esboco)
    analise: sd.Analise | None = None
    falha = ""
    try:
        if partes:
            analise = analisar(impressao(partes))
    except sd.ErroDeSecao as erro:
        falha = str(erro)
    resultado: dict[str, Any] = {
        "partes": partes,
        "problemas": problemas,
        "tabela": tabela(partes),
        "falha": falha,
        "marcas": marcas(analise),
        "quadro": None,
        "propriedades": [],
        "legenda": LEGENDA_DAS_PROPRIEDADES,
        "exatas": exatas(esboco) if partes else None,
        "pedacos": None,
    }
    if analise is not None:
        resultado["quadro"] = quadro(analise, sd.reconhecer(analise.partes))
        resultado["propriedades"] = propriedades(analise)
        resultado["pedacos"] = analise.prop.pedacos
        p = analise.prop
        resultado["nome_automatico"] = f"{sd.reconhecer(analise.partes).nome} {p.altura:g}×{p.largura:g}"
    return resultado


def modelos() -> list[dict[str, Any]]:
    """Os modelos prontos da lista "Começar de um modelo", com as medidas de cada um."""
    return [
        {
            "id": m.id,
            "nome": m.nome,
            "medidas": [
                {"chave": x.chave, "rotulo": x.rotulo, "ajuda": x.ajuda, "padrao": x.padrao}
                for x in m.medidas
            ],
        }
        for m in sd.MODELOS
    ]


# ---------------------------------------------------------------------------
# Entradas: catálogo de perfis, seções salvas e DXF (DS-003)
# ---------------------------------------------------------------------------


def perfis() -> list[str]:
    """A lista do botão "Perfil do catálogo" (``_inicio_do_esboco``, linha 951)."""
    from core import section_catalog as catalogo

    return sorted(catalogo.listar_perfis())


def salvas() -> list[str]:
    """A lista do botão "Abrir salva" (linha 975): seções do catálogo com desenho."""
    from core import section_catalog as catalogo

    return sorted(n for n, i in catalogo.listar_cadastrados().items() if i.desenho)


def lados() -> list[str]:
    return list(sd.LADOS)


def por_perfil(
    esboco: Mapping[str, Any] | None, nome: str, lado: str | None = None
) -> tuple[dict[str, Any], str]:
    """``_por_perfil`` (linha 186): o perfil entra encostado no desenho, no lado escolhido.

    Devolve o esboço novo e o aviso que a tela mostrava (vazio quando não havia aviso). Levanta
    ``sd.ErroDeSecao`` com a mensagem da tela.
    """
    from core import esboco_uniao as eu
    from core import section_catalog as catalogo

    lado = lado or sd.LADOS[0]
    perfil = catalogo.obter_perfil(nome)
    partes_atuais = derivar_partes(esboco)[0] if esboco else []
    atuais = sd.partes_de_lista(partes_atuais)
    novas = sd.partes_do_perfil(perfil, grupo=1)
    if atuais:
        novas = sd.encostar(novas, atuais, lado)
    contorno = eb.esboco_das_partes(novas).como_dicionario()
    base = dict(esboco) if esboco else esboco_vazio()
    novo = dict(eu.anexar(base, contorno) if atuais else contorno)
    avisos = []
    if atuais:
        avisos.append(
            f"{nome} entrou encostado no desenho: para virar uma peça só com o resto, use Unir "
            "(tecla U, no menu do Aparar)."
        )
    area = sd.analisar(novas).prop.area
    diferenca = (1.0 - area / perfil.area_mm2) * 100.0
    if abs(diferenca) >= 0.5:
        menos_ou_mais = "menos" if diferenca > 0 else "mais"
        avisos.append(
            f"{nome} entrou com {abs(diferenca):.1f} % {menos_ou_mais} de área que o catálogo: os "
            "raios de concordância do laminado não entram no desenho."
        )
    return novo, " ".join(avisos)


def abrir_salva(nome: str) -> tuple[dict[str, Any], list[Any], str]:
    """``_abrir_salva`` (linha 223): esboço, configurações e aviso de uma seção do catálogo."""
    from core import section_catalog as catalogo

    item = catalogo.obter(nome)
    if item.esboco:
        esboco = dict(item.esboco)
        configuracoes = list(esboco.pop("configuracoes", None) or [])
        return esboco, configuracoes, ""
    esboco_antigo = eb.esboco_das_partes(sd.partes_de_lista(item.desenho))
    aviso = (
        f"{nome} foi desenhada na prancheta antiga, de chapas: virou esboço de um contorno só, "
        "sem cotas. Ponha cotas e letras para testar as medidas."
    )
    return dict(esboco_antigo.como_dicionario()), [], aviso


def camadas_do_dxf(conteudo: bytes) -> list[str]:
    """``_ao_escolher_dxf`` (linha 249): as camadas com geometria do arquivo."""
    from core import esboco_dxf as ed

    return list(ed.camadas(conteudo))


def resumo_do_dxf(nome: str, leitura: Any) -> str:
    """``_resumo_do_dxf`` (linha 291)."""
    from core import esboco_dxf as ed

    lidas = sum(leitura.lidas.values())
    entrou = "entidade entrou" if lidas == 1 else "entidades entraram"
    escala = "" if leitura.fator_mm == 1.0 else f" (× {numero(leitura.fator_mm, 4)} para mm)"
    partes = [
        f"{nome}: {lidas} {entrou} ({len(leitura.esboco.curvas)} curvas), em "
        f"{leitura.unidade}{escala}."
    ]
    if leitura.ignoradas:
        nomes = ed.NOMES_DAS_IGNORADAS
        fora = ", ".join(
            f"{n} {nomes.get(t, (t.lower(), t.lower()))[0 if n == 1 else 1]}"
            for t, n in sorted(leitura.ignoradas.items())
        )
        partes.append(f"Ficaram de fora: {fora}.")
    partes += list(leitura.avisos)
    partes.append(
        "Sem cotas: ponha cotas e restrições para prender a forma. Se um contorno não fechar, junte "
        "as pontas arrastando uma sobre a outra."
    )
    return " ".join(partes)


def abrir_dxf(
    nome: str, conteudo: bytes, usar: Sequence[str], levar_para_origem: bool = True
) -> tuple[dict[str, Any], str]:
    """``_abrir_dxf`` (linha 267). Levanta ``ed.ErroDeDxf`` com a mensagem da tela."""
    from core import esboco_dxf as ed

    if not usar:
        raise ed.ErroDeDxf("Escolha ao menos uma camada.")
    leitura = ed.ler_dxf(conteudo, usar=list(usar), levar_para_origem=levar_para_origem)
    return dict(leitura.esboco.como_dicionario()), resumo_do_dxf(nome, leitura)


def esboco_para_salvar(esboco: Mapping[str, Any], configuracoes: Sequence[Any]) -> dict[str, Any]:
    """``_esboco_para_salvar`` (linha 1046)."""
    saida = dict(esboco)
    if configuracoes:
        saida["configuracoes"] = list(configuracoes)
    return saida


def salvar_no_catalogo(
    nome: str, esboco: Mapping[str, Any], configuracoes: Sequence[Any] = ()
) -> str:
    """``_salvar`` (linha 314): grava no catálogo. Devolve a mensagem de erro, ou texto vazio."""
    from core import section_catalog as catalogo

    existente = catalogo.listar_cadastrados().get(nome)
    if existente is not None and not existente.editavel:
        return f"{nome} já é um perfil de referência do catálogo: escolha outro nome."
    partes = derivar_partes(esboco)[0]
    if not partes:
        return "Feche um contorno no esboço antes de salvar."
    try:
        analise = analisar(impressao(partes))
        dados = sd.perfil_da_secao(nome, analise)
        catalogo.salvar_perfil(
            dados,
            desenho=tuple(p.como_dicionario() for p in analise.partes),
            esboco=esboco_para_salvar(esboco, configuracoes),
        )
    except (sd.ErroDeSecao, catalogo.ErroDeCatalogo) as erro:
        return str(erro)
    return ""


def nome_automatico(esboco: Mapping[str, Any]) -> str | None:
    """O nome sugerido em "Usar esta seção" (``_uso``, linha 443): forma altura×largura."""
    partes = derivar_partes(esboco)[0]
    if not partes:
        return None
    analise = analisar(impressao(partes))
    p = analise.prop
    return f"{sd.reconhecer(analise.partes).nome} {p.altura:g}×{p.largura:g}"


# ---------------------------------------------------------------------------
# Tensões na seção, junções e pontos de análise (DS-004)
# ---------------------------------------------------------------------------

MAPAS = {"σ normal": "sigma", "τ cisalhamento": "tau", "von Mises": "mises"}
PELO_CC = "Centro de cisalhamento"
PELO_CG = "Centro de gravidade"
#: Os valores iniciais dos campos de ``_esforcos_da_secao`` (linha 541).
ESFORCOS_PADRAO: dict[str, Any] = {
    "n": 0.0, "mx": 10.0, "my": 0.0, "t": 0.0, "vx": 0.0, "vy": 0.0,
    "pelo": PELO_CC, "fy": 250.0, "fs": 1.5,
}


@lru_cache(maxsize=32)
def campos_de_cortante(impressao_: str) -> sd.CamposDeCortante:
    """``_campos_de_cortante`` (linha 355)."""
    return sd.campos_de_cortante(analisar(impressao_))


def geometria_das_partes(analise: sd.Analise) -> Any:
    """``_geometria_das_partes`` (linha 608)."""
    from core import geometria_da_secao as gs

    cheios = tuple(tuple(p.cantos) for p in analise.partes if p.forma != sd.CIRC and not p.furo)
    vazados = tuple(tuple(p.cantos) for p in analise.partes if p.forma != sd.CIRC and p.furo)
    circulos = tuple((p.x, p.y, p.b / 2.0, p.furo) for p in analise.partes if p.forma == sd.CIRC)
    return gs.Geometria(cheios, vazados, circulos=circulos)


def juncoes(analise: sd.Analise, vx: float, vy: float) -> list[dict[str, str]]:
    """``_juncoes`` (linha 615): q nas junções (alma e mesa), o que a solda precisa levar."""
    from core import geometria_da_secao as gs

    geometria = geometria_das_partes(analise)
    linhas = []
    for cortante, eixo, geo in ((vy, "y", geometria), (vx, "x", geometria.deitada())):
        if not cortante:
            continue
        try:
            faixas = gs.faixas_da_secao(geo)
        except ValueError:
            continue
        for i in gs.niveis_de_juncao(faixas.y, faixas.b):
            q = abs(cortante) * 1e3 * abs(float(faixas.q[i])) / faixas.inercia  # N/mm = kN/m
            posicao = float(faixas.y[i]) + faixas.y_centro
            linhas.append(
                {
                    "Junção": f"{eixo} = {numero(posicao)} mm",
                    "Largura (mm)": numero(float(faixas.b[i])),
                    "q (kN/m)": numero(q),
                }
            )
    return linhas


def posicoes_dos_pontos_de_analise(esboco: Any) -> list[tuple[str, float, float]]:
    """``posicoes_dos_pontos_de_analise`` (linha 742): nome, x e y de cada ponto K do esboço."""
    try:
        lido = eb.esboco_de_dicionario(esboco or {})
        sistema = eb.Sistema(lido)
    except (eb.ErroDeEsboco, ValueError):
        return []
    q = sistema.q0[None, :]
    saida = []
    for a in lido.analises:
        x, y = eb.posicao_da_analise(sistema, a, q)
        saida.append((a.nome, float(x[0]), float(y[0])))
    return saida


def nos_pontos_de_analise(
    esboco: Any, analise: sd.Analise, mapa: sd.MapaDeTensoes
) -> list[dict[str, Any]]:
    """``_nos_pontos_de_analise`` (linha 757): σ, τ e von Mises em cada ponto de análise."""
    pontos = posicoes_dos_pontos_de_analise(esboco)
    if not pontos or not len(mapa.no_x):
        return []
    linhas = []
    for nome, x, y in pontos:
        p = sd.tensao_no_ponto(analise, mapa, x, y)
        linhas.append(
            {
                "Ponto": nome,
                "x (mm)": x,
                "y (mm)": y,
                "σ (MPa)": p.sigma,
                "τ (MPa)": p.tau,
                "von Mises (MPa)": p.mises,
            }
        )
    return linhas


def tensoes(esboco: Mapping[str, Any], esforcos: Mapping[str, Any]) -> dict[str, Any]:
    """``_tensoes`` (linha 648): o mapa, os cartões, as verificações, as junções e os pontos.

    As figuras são as do original (``core.desenho_estatica.figura_de_tensoes``), uma por mapa.
    """
    import base64
    from dataclasses import asdict

    from core.desenho_estatica import figura_de_tensoes

    e = {**ESFORCOS_PADRAO, **esforcos}
    partes = derivar_partes(esboco)[0]
    if not partes:
        raise sd.ErroDeSecao("Feche um contorno no esboço para calcular as tensões.")
    impressao_ = impressao(partes)
    analise = analisar(impressao_)
    vx, vy = float(e["vx"]), float(e["vy"])
    avisos: list[str] = []
    campos = None
    if vx or vy:
        try:
            campos = campos_de_cortante(impressao_)
        except sd.ErroDeSecao as erro:
            avisos.append(str(erro))
            vx = vy = 0.0
    mapa = sd.tensoes(
        analise, float(e["n"]), float(e["mx"]), float(e["my"]), float(e["t"]), vx, vy,
        campos=campos, pelo_centro_de_gravidade=e["pelo"] == PELO_CG,
    )
    figuras = {}
    for rotulo, campo in MAPAS.items():
        figura = figura_de_tensoes(analise, mapa, campo)
        figuras[rotulo] = {
            "png": "data:image/png;base64," + base64.b64encode(figura.png).decode("ascii"),
            "legenda": figura.legenda,
        }
    fs_real = float(e["fy"]) / mapa.mises if mapa.mises > 0 else float("inf")
    cartoes = [
        ("Maior tração", numero(mapa.sigma_max), "MPa", "Maior σ da seção."),
        ("Maior compressão", numero(mapa.sigma_min), "MPa", "Menor σ da seção."),
        ("τ máximo", numero(mapa.tau_max), "MPa", "Cortante e torção somados como vetores, ponto a ponto."),
        ("τ só do cortante", numero(mapa.tau_cortante), "MPa", "Sem a torção."),
        ("τ de torção", numero(mapa.tau_torcao), "MPa", "T dividido por Wt."),
        ("von Mises", numero(mapa.mises), "MPa", "Maior valor de √(σ² + 3τ²) na seção."),
        ("f_y ÷ von Mises", numero(fs_real, 2), "", "Só a tensão, sem flambagem."),
    ]
    if mapa.torcao_extra:
        avisos.append(
            f"Pelo centro de gravidade, o cortante soma {numero(mapa.torcao_extra, 2)} kN·m de "
            "torção. A conta é de torção livre: com o empenamento impedido o valor real é outro. "
            "Se puder, leve a carga ao centro de cisalhamento."
        )
    if mapa.erro_cortante > 0.03:
        avisos.append(
            f"A integral das tensões ficou {mapa.erro_cortante * 100:.1f} % longe do cortante: a "
            "parede está fina demais para a malha, e o τ desta seção é uma estimativa."
        )
    linhas, avisos_da_norma = sr.verificacoes_de_tensao(
        analise, mapa, float(e["fy"]), float(e["fs"]), vx, vy
    )
    return {
        "esforcos": e,
        "figuras": figuras,
        "cartoes": [
            {"rotulo": r, "valor": v, "unidade": u, "ajuda": a, "motor": MOTOR_MALHA}
            for r, v, u, a in cartoes
        ],
        "avisos": avisos,
        "verificacoes": [asdict(v) for v in linhas],
        "avisos_da_norma": list(avisos_da_norma),
        "juncoes": juncoes(analise, vx, vy) if (vx or vy) else [],
        "pontos": nos_pontos_de_analise(esboco, analise, mapa),
        "critico": {
            "x": float(mapa.ponto_mises[0]),
            "y": float(mapa.ponto_mises[1]),
            "sigma": float(mapa.sigma_no_ponto),
            "tau": float(mapa.tau_no_ponto),
        } if mapa.mises > 0 else None,
    }
