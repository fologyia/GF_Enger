"""O que as verificações pedem da seção além de A, I e W: o outro eixo, o cortante e a torção.

A peça guarda a seção por A, I e W, e com isso só se conferem a tensão, a flecha e a flambagem no plano. O resto
sai da fonte da seção: o perfil do catálogo (valores tabelados), o desenho (a malha da seção) ou a forma por
medidas. Na seção digitada, vale o que a pessoa informar; o que falta fica vazio e a página diz o que não conferiu.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from app.calculo import nucleo, secoes
from app.schemas import barras as b
from app.schemas import portico as p
from core import secao_desenhada as sd
from core import section_catalog as catalogo
from core.beam_sections import SecaoViga
from core.steel_sections import PerfilAco, constante_de_empenamento_estimada, familia_do_perfil

#: Diferença de A, I ou W entre a peça e o catálogo que ainda é arredondamento.
TOLERANCIA = 0.005
FAMILIAS_I = {"i", "w", "h", "hp", "hea", "heb", "hem", "ipe", "ipn", "cs", "cvs", "vs", "ve"}
TIPO_DO_DESENHO: dict[str, p.TipoParaFlambagemLateral] = {
    "I": "I", "U": "U", "barra_ret": "retangular", "caixao": "caixao", "barra_circ": "circular", "tubo_circ": "circular",
}


def _ou_vazio(valor: float) -> float | None:
    return float(valor) if valor > 0 else None


def da_analise(analise: sd.Analise) -> p.ComplementoDaSecao:
    """Do desenho da seção, com a flexão em torno do eixo x dele."""
    pr = analise.prop
    m = analise.malha
    u, v = m.ponto_x - pr.xc, m.ponto_y - pr.yc
    y_s = pr.y_s if pr.pedacos == 1 else 0.0
    assimetria = float((m.ponto_peso * v * (u * u + v * v)).sum()) / pr.ix - 2.0 * y_s
    tem_q = pr.qx > 0 and pr.bx > 0
    return p.ComplementoDaSecao(
        inercia_fora_mm4=_ou_vazio(pr.i2 if pr.eixos_girados else pr.iy),
        momento_estatico_mm3=pr.qx if tem_q else None, espessura_mm=pr.bx if tem_q else None,
        constante_torcao_mm4=_ou_vazio(pr.j), empenamento_mm6=max(pr.cw, 0.0), modulo_plastico_mm3=_ou_vazio(pr.zx),
        assimetria_mm=assimetria if abs(assimetria) > 1e-3 * pr.altura else 0.0,
        tipo=TIPO_DO_DESENHO.get(sd.reconhecer(analise.partes).tipo, "outra"), eixos_girados=pr.eixos_girados,
    )


def _tipo_do_perfil(perfil: PerfilAco) -> p.TipoParaFlambagemLateral:
    familia = perfil.familia.casefold()
    primeira = familia_do_perfil(perfil)
    if "tubo" in familia:
        return "circular" if "circ" in familia or "redond" in familia else "caixao"
    if primeira == "barra":
        return "circular" if "circ" in familia or "redond" in familia else "retangular"
    if primeira in FAMILIAS_I:
        return "I"
    return "U" if primeira in {"u", "c"} else "outra"


def do_perfil(perfil: PerfilAco, eixo: str = "x") -> p.ComplementoDaSecao:
    """Do perfil tabelado. O T e as famílias sem fórmula própria levam a assimetria do desenho deles."""
    tipo = _tipo_do_perfil(perfil)
    no_x = eixo != "y"
    assimetria = 0.0
    if tipo == "outra" and no_x:
        try:
            assimetria = da_analise(sd.analisar(sd.partes_do_perfil(perfil))).assimetria_mm
        except (sd.ErroDeSecao, ValueError):
            pass
    return p.ComplementoDaSecao(
        inercia_fora_mm4=_ou_vazio((perfil.i_min_mm4 or perfil.iy_mm4) if no_x else perfil.ix_mm4),
        area_cisalhamento_mm2=_ou_vazio(perfil.area_cisalhamento_mm2) if no_x else None,
        constante_torcao_mm4=_ou_vazio(perfil.j_mm4), empenamento_mm6=max(constante_de_empenamento_estimada(perfil), 0.0),
        modulo_plastico_mm3=_ou_vazio(perfil.zx_mm3 if no_x else perfil.zy_mm3), assimetria_mm=assimetria, tipo=tipo,
        eixos_girados=perfil.i_min_mm4 > 0,
    )


@lru_cache(maxsize=256)
def _do_catalogo(nome: str, eixo: str, marca: str, perfil: PerfilAco) -> p.ComplementoDaSecao:
    """``marca`` e ``perfil`` só separam as versões: a seção salva de novo com o mesmo nome é outra."""
    item = catalogo.obter(nome)
    if item.esboco or item.desenho:
        partes = secoes.derivar_partes(secoes.abrir_salva(nome)[0])[0]
        if partes and eixo != "y":
            return da_analise(secoes.analisar(secoes.impressao(partes)))
    return do_perfil(perfil, eixo)


def do_catalogo(nome: str, eixo: str = "x") -> p.ComplementoDaSecao | None:
    """O complemento do perfil ou da seção salva com esse nome; ``None`` se o catálogo não a tem."""
    with nucleo.TRAVA:
        nucleo.preparar()
        try:
            item = catalogo.obter(nome)
            return _do_catalogo(nome, eixo, item.atualizado_em, item.perfil)
        except (catalogo.ErroDeCatalogo, sd.ErroDeSecao, ValueError):
            return None


def completar(secao: p.SecaoDaPeca) -> p.SecaoDaPeca:
    """A peça gravada sem complemento volta ao catálogo, se a seção de lá ainda é a dela (mesmos A, I e W)."""
    if secao.complemento is not None or secao.origem not in ("catalogo", "secao") or not secao.nome:
        return secao
    with nucleo.TRAVA:
        nucleo.preparar()
        try:
            perfil = catalogo.obter_perfil(secao.nome)
        except catalogo.ErroDeCatalogo:
            return secao
    pares = [(perfil.area_mm2, secao.area_mm2), (perfil.ix_mm4, secao.inercia_mm4)]
    if secao.modulo_resistente_mm3:
        pares.append((perfil.sx_mm3, secao.modulo_resistente_mm3))
    if any(abs(a - q) > TOLERANCIA * abs(q) for a, q in pares):
        return secao
    return secao.model_copy(update={"complemento": do_catalogo(secao.nome)})


def da_forma(forma: b.SecaoDaViga, lida: SecaoViga) -> p.ComplementoDaSecao | None:
    """Da forma por medidas ou do perfil do catálogo. A seção em texto traz o que a linha dela diz."""
    if forma.tipo == "perfil":
        return do_catalogo(forma.perfil, forma.eixo)
    m = forma.medidas
    extra: dict[str, Any] = {"tipo": "outra"}
    if forma.tipo == "retangular":
        extra = {"tipo": "retangular", "modulo_plastico_mm3": m[0] * m[1] ** 2 / 4.0, "empenamento_mm6": 0.0}
    elif forma.tipo in ("circular", "tubo"):
        extra = {"tipo": "circular"}
    elif forma.tipo == "tubo_retangular":
        largura, altura, t = m[0], m[1], m[2]
        z = (largura * altura**2 - (largura - 2 * t) * (altura - 2 * t) ** 2) / 4.0
        extra = {"tipo": "caixao", "modulo_plastico_mm3": z, "empenamento_mm6": 0.0}
    elif forma.tipo == "perfil_i":
        h, bf, tw, tf = m[0], m[1], m[2], m[3]
        extra = {
            "tipo": "I", "modulo_plastico_mm3": bf * tf * (h - tf) + tw * (h - 2 * tf) ** 2 / 4.0,
            "empenamento_mm6": lida.inercia_transversal_mm4 * (h - tf) ** 2 / 4.0,
        }
    return p.ComplementoDaSecao(
        inercia_fora_mm4=_ou_vazio(lida.inercia_transversal_mm4), constante_torcao_mm4=_ou_vazio(lida.constante_torcao_mm4), **extra,
    )
