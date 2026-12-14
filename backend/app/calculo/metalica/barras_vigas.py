"""Motores das verificações de barras, vigas e escada fixa da F1."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from functools import partial
from math import isfinite
from typing import Any, cast

from app.calculo.metalica import padrao
from app.schemas.verificacoes_metalicas import ForcasParaChapaDeNo
from core import (
    aberturas_alma,
    bolted_connection,
    cena_do_modelo,
    cena_escada,
    contraventamento_estrutura_registro,
    contraventamento_plataforma,
    degrau_escada,
    degrau_registro,
    degrau_relatorio,
    desenho_aberturas_alma,
    desenho_contraventamento,
    desenho_escada_marinheiro,
    desenho_forcas_localizadas,
    desenho_monovia,
    desenho_tercas,
    desenho_viga_mista,
    escada_lances,
    escada_marinheiro,
    forcas_localizadas,
    longarina_escada,
    monovia,
    perfil_i,
    portico_figuras,
    tercas,
    vento_por_barras,
    verificacao,
    verificacao_modulo,
    viga_mista,
)
from core.beam_charts import ImagemDiagrama
from core.cena_3d import Cena, Desenho2D
from core.verificacao import Verificacao


@dataclass(frozen=True)
class VerificacaoDeBarras:
    entrada: Any
    validar: Callable[[Any], list[str]]
    calcular: Callable[[Any], Any]
    registrar: Callable[[Any], dict[str, Any]]
    desenhos: Callable[[Any], Sequence[Desenho2D]]
    opcoes: dict[str, list[str]] = field(default_factory=dict)
    verifica: Callable[[Any], Sequence[Verificacao]] | None = None
    cena: Callable[[Any], Cena] | None = None
    registra_desenhos: bool = False
    exportacoes: Callable[[Any], dict[str, Callable[[], bytes]]] = lambda r: {}
    indicadores: Callable[[Any], list[tuple[str, str]]] = lambda r: []
    normalizar: Callable[[Any], Any] = lambda e: e
    png: Callable[[Any], Sequence[ImagemDiagrama]] = lambda r: ()


MEMORIAIS_PDF = {
    "forcas_localizadas": "memorial_forcas_localizadas.pdf",
    "monovia": "memorial_viga_de_monovia.pdf",
    "viga_mista": "memorial_viga_mista.pdf",
    "aberturas_alma": "memorial_aberturas_na_alma.pdf",
    "tercas": "memorial_terca.pdf",
}


_FAMILIAS = {
    "familia": list(perfil_i.FAMILIAS),
    **{f"perfil:{f}": perfil_i.nomes(f) for f in perfil_i.FAMILIAS if f != perfil_i.FAMILIA_SOLDADO},
}


def _registro_marinheiro(r: Any) -> dict[str, Any]:
    return cast(dict[str, Any], escada_marinheiro.registro(r, figuras=desenho_escada_marinheiro.figuras_para_o_registro(r)))


@dataclass
class EntradaEscadaGrade:
    degrau: degrau_escada.EntradaDegrau = field(default_factory=degrau_escada.EntradaDegrau)
    patamares: list[escada_lances.PatamarInformado] = field(default_factory=list)
    lances_em_u: bool = False
    ajustar_ao_espelho: bool = True
    verificar_longarina: bool = False
    longarina: longarina_escada.EntradaLongarina = field(default_factory=longarina_escada.EntradaLongarina)
    modo_3d: str = cena_escada.MODO_DETALHADO


@dataclass
class EscadaGrade:
    registro: dict[str, Any]
    linhas: Sequence[Verificacao]
    cena: Cena
    exportacoes: dict[str, Callable[[], bytes]]
    figuras: Callable[[], Sequence[ImagemDiagrama]]


def _validar_escada(e: EntradaEscadaGrade) -> list[str]:
    return cast(list[str], degrau_escada.validar_entrada(e.degrau))


def _escada(e: EntradaEscadaGrade) -> EscadaGrade:
    r0 = degrau_escada.calcular_escada(e.degrau)
    escada = escada_lances.montar_escada(r0, e.patamares, ajustar_ao_espelho=e.ajustar_ao_espelho,
                                         lances_em_u=e.lances_em_u)
    r = escada_lances.aplicar_na_escada(r0, escada)
    longarina = longarina_escada.calcular_longarina(r, e.longarina, escada) if e.verificar_longarina else None
    apoio_3d = {longarina_escada.ENGASTE: "engastado"}
    perfil = e.longarina.perfil if longarina else longarina_escada.EntradaLongarina().perfil
    cena = cena_escada.para_o_registro(
        escada, modo=e.modo_3d, secao_da_longarina=cena_do_modelo.secao_do_perfil(perfil),
        apoio_pe=apoio_3d.get(e.longarina.apoio_pe, "articulado") if longarina else "articulado",
        apoio_topo=apoio_3d.get(e.longarina.apoio_topo, "articulado") if longarina else "articulado",
        altura_do_guarda_corpo_m=e.degrau.gc_superior_mm / 1000,
        profundidade_do_degrau_mm=r.geometria.C_mm, canto_a_longarina_mm=e.degrau.canto_a_longarina_mm,
    )
    registro = degrau_registro.registro_degrau(r, escada=escada, longarina=longarina, escada_3d=cena)
    linhas = [*r.verificacoes, *(longarina.decisivas if longarina is not None else ())]
    return EscadaGrade(registro, linhas, cena_escada.cena_do_registro(cena), {
        "degrau_escada_verificacoes.csv": lambda: degrau_registro.csv_das_verificacoes(r),
        "degrau_escada_catalogo.csv": lambda: degrau_registro.csv_do_catalogo(r),
        "degrau_escada.pdf": lambda: degrau_relatorio.gerar_pdf_degrau(r, escada=escada, longarina=longarina, escada_3d=cena),
    }, partial(_figuras_escada, escada, longarina))


def _figuras_escada(
    escada: escada_lances.EscadaComPatamares, longarina: longarina_escada.ResultadoLongarina | None,
) -> list[ImagemDiagrama]:
    figuras = [escada_lances.figura_da_escada(escada)]
    if longarina:
        lg = longarina.governante
        figuras.extend(portico_figuras.figuras_do_portico(
            lg.elu, prefixo=lg.titulo, caso="ELU", deformada=lg.els, caso_deformada="ELS",
            apenas=("reacoes", "N", "V", "M", "deformada"),
        ))
    return figuras


def _desenhos_contraventamento(r: Any) -> list[Desenho2D]:
    return [desenho_contraventamento.planta(r.entrada), *[
        desenho_contraventamento.elevacao_da_linha(r.entrada, r.andares_da_direcao(direcao), direcao)
        for direcao in contraventamento_plataforma.DIRECOES
    ]]


def _normalizar_marinheiro(e: escada_marinheiro.EntradaMarinheiro) -> escada_marinheiro.EntradaMarinheiro:
    p = escada_marinheiro.EntradaMarinheiro()
    if e.lances == 1:
        e = replace(e, afastamento_entre_lances_mm=p.afastamento_entre_lances_mm)
    if not e.ambiente_agressivo:
        e = replace(e, protecao_contra_corrosao=p.protecao_contra_corrosao)
    if not e.gaiola:
        e = replace(
            e, tipo_gaiola=p.tipo_gaiola, inicio_gaiola_mm=p.inicio_gaiola_mm,
            gaiola_ultrapassa_mm=p.gaiola_ultrapassa_mm, diametro_gaiola_mm=p.diametro_gaiola_mm,
            verticais_mm=p.verticais_mm, arcos_mm=p.arcos_mm, arco_b_mm=p.arco_b_mm,
            arco_t_mm=p.arco_t_mm, vertical_b_mm=p.vertical_b_mm, vertical_t_mm=p.vertical_t_mm,
        )
    return e


def _indicadores_marinheiro(r: escada_marinheiro.ResultadoMarinheiro) -> list[tuple[str, str]]:
    return [
        ("steel.ladderRungs", str(r.barras_por_lance)),
        ("steel.ladderWeight", f"{r.peso_total_kg:.0f} kg"),
        ("steel.ladderSupportVertical", f"{perfil_i.numero(r.suporte_vertical_kN, 2)} kN"),
        ("steel.ladderSupportMoment", f"{perfil_i.numero(r.suporte_momento_kNm, 3)} kN·m"),
    ]


def _indicadores_monovia(r: monovia.ResultadoMonovia) -> list[tuple[str, str]]:
    return [(titulo, f"{perfil_i.numero(r.esforcos[chave], 2)} {unidade}") for titulo, chave, unidade in (
        ("M_Sd", "M_Sd_kNm", "kN·m"),
        ("V_Sd", "V_Sd_kN", "kN"),
        ("steel.monorailWheel", "F_roda_calculo_kN", "kN"),
        ("steel.monorailReaction", "R_servico_kN", "kN"),
    )]


VERIFICACOES = {
    "contraventamento_estrutura": VerificacaoDeBarras(
        contraventamento_plataforma.EntradaContraventamento(), contraventamento_plataforma.validar_entrada,
        contraventamento_plataforma.calcular, contraventamento_estrutura_registro.registro_contraventamento,
        _desenhos_contraventamento, {"tipo": list(contraventamento_plataforma.TIPOS)},
        verifica=lambda r: r.verificacoes, registra_desenhos=True,
        exportacoes=lambda r: {
            "contraventamento_vento_barra_a_barra.csv": lambda: vento_por_barras.csv_das_cargas(r.entrada.vento_do_esqueleto.resultado),
        } if r.entrada.vento_do_esqueleto else {},
    ),
    "degrau_escada": VerificacaoDeBarras(
        EntradaEscadaGrade(), _validar_escada, _escada, lambda r: r.registro, lambda r: (),
        {"enquadramento": list(degrau_escada.ENQUADRAMENTOS), "uso": list(degrau_escada.USOS),
         "superficie": list(degrau_escada.SUPERFICIES), "acabamento": list(degrau_escada.ACABAMENTOS),
         "malha_preferida": list(degrau_escada.MALHAS), "modo_3d": list(cena_escada.MODOS)},
        verifica=lambda r: r.linhas, cena=lambda r: r.cena, exportacoes=lambda r: r.exportacoes,
        png=lambda r: r.figuras(),
    ),
    "forcas_localizadas": VerificacaoDeBarras(
        forcas_localizadas.EntradaForcas(), forcas_localizadas.validar, forcas_localizadas.calcular,
        forcas_localizadas.registro,
        lambda r: [desenho_forcas_localizadas.detalhe(r.entrada, f) for f in r.entrada.forcas],
        {**_FAMILIAS, "tipo": list(forcas_localizadas.TIPOS), "posicao": list(forcas_localizadas.POSICOES),
         "eletrodo": list(forcas_localizadas.ELETRODOS)},
    ),
    "monovia": VerificacaoDeBarras(
        monovia.EntradaMonovia(), monovia.validar, monovia.calcular, monovia.registro,
        lambda r: [desenho_monovia.secao(r.entrada)],
        {**_FAMILIAS, "sistema": list(monovia.SISTEMAS), "apoio": list(monovia.APOIOS)},
        indicadores=_indicadores_monovia,
    ),
    "viga_mista": VerificacaoDeBarras(
        viga_mista.EntradaMista(), viga_mista.validar, viga_mista.calcular, viga_mista.registro,
        lambda r: [desenho_viga_mista.secao_local(r.entrada)],
        {**_FAMILIAS, "brita": list(viga_mista.BRITAS), "posicao": list(viga_mista.POSICOES)},
    ),
    "aberturas_alma": VerificacaoDeBarras(
        aberturas_alma.EntradaAberturas(), aberturas_alma.validar, aberturas_alma.calcular, aberturas_alma.registro,
        lambda r: [desenho_aberturas_alma.detalhe(r.entrada, a) for a in r.entrada.aberturas],
        {**_FAMILIAS, "forma": list(aberturas_alma.FORMAS)},
    ),
    "tercas": VerificacaoDeBarras(
        tercas.EntradaTerca(), tercas.validar, tercas.calcular, tercas.registro,
        lambda r: [desenho_tercas.secao(r.entrada)], {"uso": list(tercas.USOS), "aco": list(tercas.ACOS_FRIO)},
    ),
    "escada_marinheiro": VerificacaoDeBarras(
        escada_marinheiro.EntradaMarinheiro(), escada_marinheiro.validar, escada_marinheiro.calcular,
        _registro_marinheiro, lambda r: [desenho_escada_marinheiro.frente(r), desenho_escada_marinheiro.planta(r)],
        {"forma_do_degrau": list(escada_marinheiro.FORMAS_DO_DEGRAU),
         "tipo_gaiola": list(escada_marinheiro.TIPOS_DE_GAIOLA), "aco": list(bolted_connection.ACOS)},
        verifica=lambda r: r.verificacoes, registra_desenhos=True, indicadores=_indicadores_marinheiro,
        normalizar=_normalizar_marinheiro,
        exportacoes=lambda r: {
            "escada_marinheiro_verificacoes.csv": lambda: verificacao.csv_verificacoes(list(r.verificacoes)),
        },
    ),
}


@dataclass
class Resultado:
    registro: dict[str, Any]
    linhas: Sequence[Verificacao]
    desenhos: Sequence[Desenho2D]
    cena: Cena | None
    arquivos: dict[str, Callable[[], bytes]]
    indicadores: list[tuple[str, str]]
    png: Callable[[], Sequence[ImagemDiagrama]]
    apresentacao: padrao.Conta | None
    forcas_para_chapa: ForcasParaChapaDeNo | None
    cotas_do_esqueleto: list[float]


def executar(ferramenta: str, e: Any) -> Resultado:
    modo = VERIFICACOES[ferramenta]
    e = modo.normalizar(e)
    erros = modo.validar(e)
    if erros:
        raise ValueError("\n".join(erros))
    resultado = modo.calcular(e)
    imagens = modo.desenhos(resultado)
    registro = modo.registrar(resultado)
    linhas = modo.verifica(resultado) if modo.verifica else verificacao_modulo.decisivas(resultado.grupos)
    if imagens and not modo.registra_desenhos:
        registro = verificacao_modulo.com_desenhos(registro, imagens)
    apresentacao = None
    para_chapa = None
    cotas: list[float] = []
    if ferramenta in MEMORIAIS_PDF:
        apresentacao = padrao.Conta(grupos=resultado.grupos, avisos=resultado.avisos)
    if ferramenta == "contraventamento_estrutura":
        if vento := resultado.entrada.vento_do_esqueleto:
            cotas = [round(z, 2) for z in vento.niveis_do_esqueleto_m]
        f = contraventamento_plataforma.forcas_para_ligacao(resultado)
        if all(isfinite(v) for v in (f.tracao_kN, f.compressao_kN, f.theta_vertical_graus)):
            para_chapa = ForcasParaChapaDeNo(
                direcao=f.direcao, andar=f.andar, P_tracao_kN=round(f.tracao_kN, 1),
                P_compressao_kN=round(f.compressao_kN, 1), theta_graus=round(f.theta_vertical_graus, 2),
                criterio_anglo=resultado.entrada.criterio_anglo,
            )
    return Resultado(
        registro, linhas, imagens, modo.cena(resultado) if modo.cena else None, modo.exportacoes(resultado),
        modo.indicadores(resultado), partial(modo.png, resultado), apresentacao, para_chapa, cotas,
    )
