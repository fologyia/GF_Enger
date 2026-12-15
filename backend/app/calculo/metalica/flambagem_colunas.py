"""Flambagem de colunas (EM-002): a página original sem a tela, sobre ``core.column_buckling``.

Procedência: ``components/column_ui.py`` do commit 7d2e5b2 de ``fologyia/engenering``. Daqui saem
as listas da página, os valores iniciais e a montagem da entrada do motor — a seção de cada tipo,
os travamentos e o K de cada trecho, os espaçadores da barra composta, a força de cálculo, a
mão-francesa e as espessuras da Anglo —, que a página refaz a cada interação. Os formulários
devolvem as mesmas estruturas da página (``DadosMaterial``, ``DadosSecao``…), com os mesmos campos.
A conta, as figuras, a tabela, o CSV, o registro técnico e o Word são do núcleo, sem mudança.
"""

import math
from base64 import b64encode
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass
from typing import Any, Literal, cast

from PIL import Image, ImageDraw

from app.calculo.capacidades import REGISTRO
from app.calculo.metalica.comum import linha_de_verificacao, numero
from app.schemas import metalica as s
from core import cantoneiras as ct
from core import column_buckling as cb
from core import contencao_lateral as cl
from core import material_catalog as mat
from core import perfis_compostos as pc
from core import section_catalog as sc
from core import travamentos_da_coluna as tc
from core.beam_charts import DENSIDADE, MARGEM_DA_FIGURA, ImagemDiagrama, _fonte
from core.column_design import ESPESSURA_MIN_ANGLO, Secao
from core.coluna_word import gerar_word_coluna
from core.desenho_da_coluna import (
    ColunaEmPe,
    MaoFrancesaNoDesenho,
    coluna_para_o_registro,
    figura_da_coluna,
)
from core.desenho_da_secao import figura_da_secao
from core.materials_registry import avaliar_material, resumir_fonte
from core.record_charts import imagens_flambagem
from core.technical_records import normalizar_registro_tecnico
from core.verificacao import csv_verificacoes

CAPACIDADE = "metalica.flambagem_colunas"

# components/column_ui.py, linhas 45-101: os tipos de seção, as paredes e as opções da página.
SEC_CATALOGO = "Perfil de aço (catálogo)"
SEC_COMPOSTA = "Perfil composto (2 cantoneiras ou 2 perfis U)"
SEC_CIRC = "Barra circular maciça"
SEC_RET = "Barra retangular maciça"
SEC_TUBO_C = "Tubo circular"
SEC_TUBO_R = "Tubo retangular"
SEC_I = "Perfil I (por dimensões)"
SEC_U = "Perfil U (por dimensões)"
SEC_DIRETA = "Área e raio de giração"
SEC_GENERICA = "Seção genérica (propriedades)"
TIPOS_SECAO = (
    SEC_CATALOGO, SEC_COMPOSTA, SEC_CIRC, SEC_RET, SEC_TUBO_C, SEC_TUBO_R, SEC_I, SEC_U, SEC_DIRETA,
    SEC_GENERICA,
)
APOIO_MANUAL = "Informar K"
CANTONEIRA_INFORMADA = "Informar as medidas (abas desiguais)"
CANTONEIRA_PADRAO = 'L 3" × 1/4"'
PAREDES: dict[str, tuple[str, int]] = {
    "AA · grupo 1 — parede de tubo retangular": ("AA", 1),
    "AA · grupo 2 — alma": ("AA", 2),
    "AL · grupo 3 — aba de cantoneira": ("AL", 3),
    "AL · grupo 4 — mesa de perfil laminado": ("AL", 4),
    "AL · grupo 5 — mesa de perfil soldado": ("AL", 5),
    "AL · grupo 6 — talão de T": ("AL", 6),
}
MAX_PAREDES = 6
MODO_CARACTERISTICO = "Cargas características majoradas aqui (γ_g·N_g + γ_q·N_q)"
MODO_CALCULO = "N_Sd já de cálculo (vindo das combinações)"
DIAG_LIVRE = "Não informado (C_m = 1,0)"
DIAG_PONTAS = "Momentos nas pontas (informar M₁/M₂)"
DIAG_TRANSVERSAL = "Força transversal entre os apoios (C_m = 1,0)"
DIAGRAMAS = (DIAG_LIVRE, DIAG_PONTAS, DIAG_TRANSVERSAL)
CB_INFORMAR = "Informar C_b"
CB_DIAGRAMA = "Calcular pelo diagrama de momentos"
MAJORACOES_DA_MAO_FRANCESA: dict[str, float] = {"Já é de cálculo (γ = 1,00)": 1.0, **cb.COEFICIENTES_VARIAVEL}
TRAVAMENTOS_MAXIMOS = 50


# ---------------------------------------------------------------------------------------------
# O que os formulários da página devolvem (os mesmos campos de components/column_ui.py)
# ---------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class DadosMaterial:
    norma: str
    fy_MPa: float
    E_MPa: float
    G_MPa: float
    material_id: str | None


@dataclass(frozen=True)
class DadosSecao:
    secao: Secao
    tipo_escolhido: str
    soldado: bool
    confirmada: bool


@dataclass(frozen=True)
class DadosComprimentos:
    L_total_mm: float
    Lx_mm: float
    Ly_mm: float
    kx: float
    ky: float
    apoio_x: str
    apoio_y: str
    k_recomendado: bool
    Lz_mm: float | None
    kz: float | None
    deslocavel_x: bool = False
    deslocavel_y: bool = False
    segunda_ordem: bool = False
    travamentos: tuple[tc.Travamento, ...] = ()
    trechos_x: tc.EixoTravado | None = None
    trechos_y: tc.EixoTravado | None = None

    def alturas(self, eixo: str) -> tuple[float, ...]:
        trechos = self.trechos_x if eixo == "x" else self.trechos_y
        return () if trechos is None else trechos.alturas_mm

    @property
    def k_pela_coluna_continua(self) -> tuple[str, ...]:
        return tuple(t.eixo for t in (self.trechos_x, self.trechos_y) if t and t.governa.pela_coluna_inteira)


@dataclass(frozen=True)
class DadosLigacoes:
    ligacoes: pc.LigacoesDaComposta
    avaliacao: pc.AvaliacaoDasLigacoes


@dataclass(frozen=True)
class DadosCargas:
    N_Sd_kN: float
    permanente_kN: float | None
    variavel_kN: float | None
    gamma_g: float | None
    gamma_q: float | None
    equacao: str


@dataclass(frozen=True)
class DadosFlexao:
    Mx_kNm: float
    My_kNm: float
    ex_mm: float
    ey_mm: float
    diagrama_x: str
    diagrama_y: str
    razao_x: float | None
    razao_y: float | None
    Lb_mm: float | None
    Cb: float
    momentos_cb: tuple[float, float, float, float] | None
    MRd_x_kNm: float | None
    MRd_y_kNm: float | None


@dataclass(frozen=True)
class DadosMaoFrancesa:
    esforcos: cb.EsforcosMaoFrancesa | None
    eixo: str | None
    somar_v: bool
    forca_kN: float | None
    gamma: float | None


@dataclass(frozen=True)
class Montagem:
    """Tudo o que a página monta antes de chamar o motor, e a entrada que sai disso."""

    material: DadosMaterial
    referencia_do_material: tuple[float, str] | None
    secao: DadosSecao
    comprimentos: DadosComprimentos
    fora: tuple[str, ...]
    ligacoes: DadosLigacoes | None
    cargas: DadosCargas
    flexao: DadosFlexao
    mao_francesa: DadosMaoFrancesa
    espessuras: dict[str, float]
    coluna_em_pe: ColunaEmPe
    giro: float
    entrada: cb.EntradaColuna
    padroes: s.PadroesDaColuna


# ---------------------------------------------------------------------------------------------
# Listas e valores iniciais
# ---------------------------------------------------------------------------------------------


def _perfis() -> list[str]:
    return list(sc.listar_perfis())


def _perfis_u() -> list[str]:
    return cast(list[str], cb.nomes_de_perfis_U(sc.listar_perfis()))


def _cantoneiras() -> list[str]:
    return [*ct.CATALOGO_CANTONEIRAS, CANTONEIRA_INFORMADA]


def _material_do_catalogo(nome: str) -> s.MaterialDaColuna:
    dados = mat.obter_material(nome)
    sy = dados.get("Sy_MPa")
    return s.MaterialDaColuna(
        valor=f"catalogo::{nome}", rotulo=f"Catálogo orientativo · {nome}",
        fy_MPa=None if sy is None else float(sy), observacao=dados.get("observacao"),
    )


def materiais_do_projeto(materiais: Sequence[Mapping[str, Any]]) -> list[s.MaterialDaColuna]:
    """As opções ``projeto::id`` da página: o nome, o nível de evidência e a fonte resumida."""
    opcoes = []
    for item in materiais:
        sy = (item.get("propriedades") or {}).get("Sy_MPa") or 0.0
        nivel = avaliar_material(item)["nivel"]
        opcoes.append(s.MaterialDaColuna(
            valor=f"projeto::{item['id']}", rotulo=f"Projeto · {item.get('nome')} · {nivel}",
            fy_MPa=float(sy) if sy else None, observacao=resumir_fonte(item), nivel=nivel,
        ))
    return opcoes


def padrao() -> s.EntradaDaColuna:
    """A página aberta pela primeira vez, com os perfis do topo das listas."""
    return s.EntradaDaColuna(perfil=_perfis()[0], cmp_u=_perfis_u()[0])


def catalogo() -> s.CatalogoDaColuna:
    return s.CatalogoDaColuna(
        normas=[s.NormaDeCalculo(valor=n, rotulo=cb.NORMAS_ROTULOS[n]) for n in cb.NORMAS],
        gamma_a1=cb.GAMMA_A1,
        materiais=[_material_do_catalogo(nome) for nome in mat.listar_nomes()],
        tipos_de_secao=list(TIPOS_SECAO),
        perfis=_perfis(),
        perfis_u=_perfis_u(),
        cantoneiras=_cantoneiras(),
        cantoneira_informada=CANTONEIRA_INFORMADA,
        arranjos=list(pc.ARRANJOS),
        arranjos_de_cantoneira=list(pc.ARRANJOS_DE_CANTONEIRA),
        ligacoes=list(pc.LIGACOES),
        pontas=[pc.LIGACAO_RIGIDA, pc.LIGACAO_APERTO_NORMAL],
        espacadores_minimos=pc.ESPACADORES_MINIMOS,
        paredes=[s.ParedeDaLista(rotulo=r, tipo=t, grupo=g) for r, (t, g) in PAREDES.items()],
        apoios=[
            s.ApoioDaColuna(
                rotulo=apoio, k_teorico=k, k_recomendado=cb.CONDICOES_APOIO_RECOMENDADAS[apoio],
                deslocavel=apoio in cb.APOIOS_DESLOCAVEIS, vinculo_da_mao_francesa=cb.vinculo_do_apoio(apoio),
            )
            for apoio, k in cb.CONDICOES_APOIO.items()
        ],
        apoio_manual=APOIO_MANUAL,
        vinculos_da_mao_francesa=list(cb.VINCULOS_MAO_FRANCESA),
        majoracoes_da_mao_francesa=[s.OpcaoComFator(rotulo=r, valor=v) for r, v in MAJORACOES_DA_MAO_FRANCESA.items()],
        categorias_permanente=[s.OpcaoComFator(rotulo=r, valor=v) for r, v in cb.COEFICIENTES_PERMANENTE.items()],
        categorias_variavel=[s.OpcaoComFator(rotulo=r, valor=v) for r, v in cb.COEFICIENTES_VARIAVEL.items()],
        modos_de_carga=[MODO_CARACTERISTICO, MODO_CALCULO],
        diagramas=list(DIAGRAMAS),
        modos_de_cb=[CB_INFORMAR, CB_DIAGRAMA],
        textos=s.TextosDaColuna(
            fora_do_escopo=list(cb.FORA_DO_ESCOPO),
            regras_b1=list(cb.REGRAS_B1),
            explicacao_flt=dict(cb.EXPLICACAO_FLT),
            regras_composta=list(cb.REGRAS_COMPOSTA),
            espessuras_anglo=[
                s.EspessuraDaAnglo(categoria=c, rotulo=r, minimo_mm=ESPESSURA_MIN_ANGLO[c])
                for c, r in cb.ROTULOS_ESPESSURA_ANGLO.items()
            ],
            conferidos_nbr8800_2008=list(cb.CONFERIDOS_NBR8800_2008),
        ),
        padrao=padrao(),
    )


# ---------------------------------------------------------------------------------------------
# Os limites dos campos da página (``st.number_input``), que o motor não confere
# ---------------------------------------------------------------------------------------------


def _br(valor: float) -> str:
    return f"{valor:g}".replace(".", ",")


class _Limites:
    def __init__(self) -> None:
        self.erros: list[str] = []

    def valor(self, rotulo: str, valor: float | None, minimo: float | None = 0.001,
              maximo: float | None = None) -> None:  # fmt: skip
        if valor is None:
            return
        if (minimo is None or valor >= minimo) and (maximo is None or valor <= maximo):
            return
        if minimo is not None and maximo is not None:
            self.erros.append(f"{rotulo}: o valor precisa estar entre {_br(minimo)} e {_br(maximo)}.")
        elif minimo == 0.0:
            self.erros.append(f"{rotulo}: o valor não pode ser negativo.")
        elif minimo is not None:
            self.erros.append(f"{rotulo}: o valor precisa ser maior que zero.")
        else:
            self.erros.append(f"{rotulo}: o valor não pode passar de {_br(cast(float, maximo))}.")

    def opcao(self, rotulo: str, valor: str | None, opcoes: Sequence[str]) -> None:
        if valor is not None and valor not in opcoes:
            self.erros.append(f"{rotulo}: opção desconhecida ({valor!r}).")


def _fora_dos_campos(e: s.EntradaDaColuna) -> list[str]:
    """Os campos que a página mostra com a escolha atual, nos limites dos campos dela."""
    lim = _Limites()
    lim.opcao("Norma", e.norma, cb.NORMAS)
    lim.valor("Resistência ao escoamento f_y (MPa)", e.fy)
    lim.valor("Módulo de elasticidade E (MPa)", e.E)
    lim.valor("Módulo de cisalhamento G (MPa)", e.G)
    lim.opcao("Tipo de seção", e.tipo_secao, TIPOS_SECAO)
    tipo = e.tipo_secao
    if tipo == SEC_CATALOGO:
        lim.opcao("Perfil", e.perfil, _perfis())
    elif tipo == SEC_COMPOSTA:
        lim.opcao("Arranjo dos dois perfis", e.cmp_arranjo, pc.ARRANJOS)
        lim.valor("Afastamento s (mm)", e.cmp_s, 0.0)
        if e.cmp_arranjo in pc.ARRANJOS_DE_CANTONEIRA:
            lim.opcao("Cantoneira de cada perfil", e.cmp_cantoneira, _cantoneiras())
            if e.cmp_cantoneira == CANTONEIRA_INFORMADA:
                lim.valor("Aba a (mm)", e.cmp_a)
                lim.valor("Aba b (mm)", e.cmp_b)
                lim.valor("Espessura t (mm)", e.cmp_t)
        else:
            lim.opcao("Perfil U de cada peça", e.cmp_u, _perfis_u())
    elif tipo == SEC_CIRC:
        lim.valor("Diâmetro d (mm)", e.circ_d)
    elif tipo == SEC_RET:
        lim.valor("Largura b (mm)", e.ret_b)
        lim.valor("Altura h (mm)", e.ret_h)
    elif tipo == SEC_TUBO_C:
        lim.valor("Diâmetro externo D (mm)", e.tc_D)
        lim.valor("Espessura t (mm)", e.tc_t)
    elif tipo == SEC_TUBO_R:
        lim.valor("Largura B (mm)", e.tr_B)
        lim.valor("Altura H (mm)", e.tr_H)
        lim.valor("Espessura t (mm)", e.tr_t)
    elif tipo in (SEC_I, SEC_U):
        letra = "I" if tipo == SEC_I else "U"
        for rotulo, campo in (
            ("Altura total d (mm)", "d"), ("Largura da mesa b_f (mm)", "bf"),
            ("Espessura da mesa t_f (mm)", "tf"), ("Espessura da alma t_w (mm)", "tw"),
        ):
            lim.valor(rotulo, getattr(e, f"{letra}_{campo}"))
    elif tipo == SEC_DIRETA:
        lim.valor("Área A (mm²)", e.direta_A)
        lim.valor("Raio de giração rx (mm)", e.direta_rx)
        if not e.direta_mesmo_raio:
            lim.valor("Raio de giração ry (mm)", e.direta_ry)
        lim.valor("c em x — centroide à fibra extrema (mm, só para flexão)", e.direta_cx, 0.0)
        lim.valor("c em y — centroide à fibra extrema (mm, só para flexão)", e.direta_cy, 0.0)
    elif tipo == SEC_GENERICA:
        lim.valor("Área A (mm²)", e.gen_A)
        lim.valor("I_x (mm⁴)", e.gen_Ix)
        lim.valor("I_y (mm⁴)", e.gen_Iy)
        for rotulo, valor in (("J (mm⁴)", e.gen_J), ("C_w (mm⁶)", e.gen_Cw), ("W_x (mm³)", e.gen_Wx),
                              ("W_y (mm³)", e.gen_Wy), ("Z_x (mm³)", e.gen_Zx), ("Z_y (mm³)", e.gen_Zy)):  # fmt: skip
            lim.valor(rotulo, valor, 0.0)
        for i, parede in enumerate(e.paredes, start=1):
            lim.opcao(f"Parede {i} — tipo e grupo", parede.tipo, list(PAREDES))
            lim.valor(f"b da parede {i} (mm)", parede.b)
            lim.valor(f"t da parede {i} (mm)", parede.t)
            lim.valor(f"Quantidade {i}", parede.n, 1)
            if PAREDES.get(parede.tipo, ("", 0))[1] == 5:
                lim.valor(f"k_c da parede {i}", parede.kc, 0.35, 0.76)
    lim.valor("Comprimento total da coluna L (mm)", e.L)
    if e.trav_ativar:
        for i, linha in enumerate(e.travamentos or [], start=1):
            lim.valor(f"Altura da base (mm), linha {i}", linha.altura_mm, 0.0)
    elif not e.mesmo_L:
        lim.valor("Comprimento destravado Lx (mm)", e.Lx)
        lim.valor("Comprimento destravado Ly (mm)", e.Ly)
    apoios = [*cb.CONDICOES_APOIO, APOIO_MANUAL]
    for eixo, apoio, k in (("x", e.apoio_x, e.kx_manual), ("y", e.apoio_y, e.ky_manual)):
        lim.opcao(f"Condição de apoio — flexão em torno de {eixo} (Tabela E.1)", apoio, apoios)
        if apoio == APOIO_MANUAL:
            lim.valor(f"K{eixo}", k, 0.01)
    if e.kz_ativar:
        lim.valor("K_z (torção)", e.Kz, 0.01)
        lim.valor("L_z (mm)", e.Lz)
    if tipo == SEC_COMPOSTA:
        lim.opcao("Ligação nos espaçadores", e.cmp_ligacao, pc.LIGACOES)
        lim.opcao("Ligação nas pontas da barra", e.cmp_pontas, (pc.LIGACAO_RIGIDA, pc.LIGACAO_APERTO_NORMAL))
        if not e.cmp_auto:
            lim.valor("Quantidade de espaçadores entre as pontas", e.cmp_n, pc.ESPACADORES_MINIMOS, 100)
    lim.opcao("Como informar a força de compressão", e.modo_carga, (MODO_CARACTERISTICO, MODO_CALCULO))
    if e.modo_carga == MODO_CARACTERISTICO:
        lim.valor("Permanente N_g (kN)", e.ng, 0.0)
        lim.opcao("Categoria da permanente (Tabela 1)", e.cat_g, list(cb.COEFICIENTES_PERMANENTE))
        lim.valor("Variável N_q (kN)", e.nq, 0.0)
        lim.opcao("Categoria da variável (Tabela 1)", e.cat_q, list(cb.COEFICIENTES_VARIAVEL))
    else:
        lim.valor("Força de compressão de cálculo N_Sd (kN)", e.nsd, 0.0)
    for eixo, momento, exc, diagrama, razao in (
        ("x", e.Mx, e.ex, e.diag_x, e.razao_x), ("y", e.My, e.ey, e.diag_y, e.razao_y),
    ):
        lim.valor(f"M{eixo},Sd (kN·m)", momento, 0.0)
        lim.valor(f"Excentricidade e{eixo} (mm)", exc, 0.0)
        lim.opcao(f"Diagrama de momentos em {eixo} (para C_m)", diagrama, DIAGRAMAS)
        if diagrama == DIAG_PONTAS:
            lim.valor(f"M₁/M₂ em {eixo}", razao, -1.0, 1.0)
    lim.valor("L_b para FLT (mm, 0 = igual a Ly)", e.Lb, 0.0)
    lim.opcao("Como obter o C_b", e.cb_modo, (CB_INFORMAR, CB_DIAGRAMA))
    if e.cb_modo == CB_INFORMAR:
        lim.valor("C_b", e.cb, 1.0, 3.0)
    else:
        lim.valor("M_max (kN·m)", e.cb_Mmax)
        lim.valor("M_A, a ¼ (kN·m)", e.cb_MA, 0.0)
        lim.valor("M_B, no meio (kN·m)", e.cb_MB, 0.0)
        lim.valor("M_C, a ¾ (kN·m)", e.cb_MC, 0.0)
    if e.mrd_x_ativar:
        lim.valor("M_x,Rd (kN·m)", e.mrd_x)
    if e.mrd_y_ativar:
        lim.valor("M_y,Rd (kN·m)", e.mrd_y)
    if e.mf_incluir:
        lim.valor("Força na mão-francesa F (kN)", e.mf_forca, 0.0)
        lim.opcao("Majoração de F", e.mf_gamma, list(MAJORACOES_DA_MAO_FRANCESA))
        lim.valor("Ângulo θ com a coluna (°)", e.mf_angulo, 1.0, 89.0)
        if e.mf_altura is not None and e.L > 0:
            lim.valor("Altura do nó a (mm, medida da base)", min(e.mf_altura, e.L), min(1.0, e.L))
        lim.opcao("Eixo que ela flete", e.mf_eixo, ("x", "y"))
        lim.opcao("Vínculo da coluna no plano da mão-francesa", e.mf_vinculo, cb.VINCULOS_MAO_FRANCESA)
        lim.valor("e da ligação (mm)", e.mf_e_x if e.mf_eixo == "x" else e.mf_e_y, 0.0)
    lim.valor("Girar o desenho da seção", e.giro, -180.0, 180.0)
    for rotulo, valor in (("Chapa de ligação ou enrijecedor (mm)", e.esp_chapa),
                          ("Cantoneira (mm)", e.esp_cantoneira), ("Placa de base (mm)", e.esp_placa)):  # fmt: skip
        lim.valor(rotulo, valor, 0.0)
    return lim.erros


# ---------------------------------------------------------------------------------------------
# Os formulários da página
# ---------------------------------------------------------------------------------------------


def _material(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]]) -> tuple[DadosMaterial, tuple[float, str] | None, float]:
    """1. Norma e material (``formulario_material``): uma escolha que sumiu volta a "manual"."""
    escolha = e.material_escolha
    projeto = {f"projeto::{item['id']}": item for item in materiais}
    catalogo_ = {f"catalogo::{nome}" for nome in mat.listar_nomes()}
    if escolha != "manual" and escolha not in projeto and escolha not in catalogo_:
        escolha = "manual"
    material_id: str | None = None
    dados: Mapping[str, Any] | None = None
    if escolha in projeto:
        material_id = escolha.split("::", 1)[1]
        props = projeto[escolha].get("propriedades", {})
        dados = {"Sy_MPa": props.get("Sy_MPa") or 0.0, "observacao": resumir_fonte(projeto[escolha])}
    elif escolha in catalogo_:
        dados = mat.obter_material(escolha.split("::", 1)[1])
    sy_padrao = float(dados["Sy_MPa"]) if dados and dados.get("Sy_MPa") else 250.0
    fy = sy_padrao if e.fy is None else float(e.fy)
    referencia = (sy_padrao, str(dados.get("observacao", "catálogo orientativo"))) if dados else None
    return DadosMaterial(e.norma, fy, float(e.E), float(e.G), material_id), referencia, sy_padrao


def _paredes(e: s.EntradaDaColuna) -> list[dict[str, Any]]:
    paredes: list[dict[str, Any]] = []
    for linha in e.paredes[:MAX_PAREDES]:
        tipo, grupo = PAREDES[linha.tipo]
        parede: dict[str, Any] = {"tipo": tipo, "grupo": grupo, "b": float(linha.b), "t": float(linha.t), "n": int(linha.n)}
        if grupo == 5:
            parede["kc"] = float(linha.kc)
        paredes.append(parede)
    return paredes


def _composta(e: s.EntradaDaColuna, perfil_u: str) -> Secao:
    if e.cmp_arranjo in pc.ARRANJOS_DE_CANTONEIRA:
        if e.cmp_cantoneira == CANTONEIRA_INFORMADA:
            peca = pc.cantoneira(float(e.cmp_a), float(e.cmp_b), float(e.cmp_t))
        else:
            peca = pc.cantoneira_do_catalogo(ct.obter_cantoneira(e.cmp_cantoneira), e.cmp_cantoneira)
        return cast(Secao, pc.duas_cantoneiras(peca, e.cmp_arranjo, float(e.cmp_s)))
    perfis = sc.listar_perfis()
    return cast(Secao, pc.dois_U(cb.secao_de_perfil(perfis[perfil_u]), e.cmp_arranjo, float(e.cmp_s), perfil_u))


def _campos_da_secao(e: s.EntradaDaColuna, perfil: str, perfil_u: str) -> tuple[Secao, bool]:
    """``_campos_da_secao`` da página: a seção do tipo escolhido e se o perfil é soldado."""
    tipo = e.tipo_secao
    if tipo == SEC_COMPOSTA:
        return _composta(e, perfil_u), False
    if tipo == SEC_CATALOGO:
        return cb.secao_de_perfil(sc.obter_perfil(perfil), soldado=e.soldado), e.soldado
    if tipo == SEC_CIRC:
        return cb.secao_por_dimensoes("circular_macica", d=float(e.circ_d)), False
    if tipo == SEC_RET:
        return cb.secao_por_dimensoes("retangular_macica", b=float(e.ret_b), h=float(e.ret_h)), False
    if tipo == SEC_TUBO_C:
        return cb.secao_por_dimensoes("tubo_circular", D=float(e.tc_D), t=float(e.tc_t)), False
    if tipo == SEC_TUBO_R:
        return cb.secao_por_dimensoes("tubo_retangular", B=float(e.tr_B), H=float(e.tr_H), t=float(e.tr_t)), False
    if tipo in (SEC_I, SEC_U):
        letra = "I" if tipo == SEC_I else "U"
        soldado = e.soldado_I if letra == "I" else e.soldado_U
        dims = {campo: float(getattr(e, f"{letra}_{campo}")) for campo in ("d", "bf", "tf", "tw")}
        return cb.secao_por_dimensoes(letra, soldado=soldado, **dims), soldado
    if tipo == SEC_DIRETA:
        rx = float(e.direta_rx)
        ry = rx if e.direta_mesmo_raio else float(e.direta_ry if e.direta_ry is not None else rx)
        secao = cb.secao_direta(float(e.direta_A), rx, ry, distancia_fibra_x_mm=float(e.direta_cx),
                                distancia_fibra_y_mm=float(e.direta_cy))  # fmt: skip
        return secao, False
    secao = cb.secao_informada(
        e.gen_nome, float(e.gen_A), float(e.gen_Ix), float(e.gen_Iy), J_mm4=float(e.gen_J), Cw_mm6=float(e.gen_Cw),
        x0_mm=float(e.gen_x0), y0_mm=float(e.gen_y0), Wx_mm3=float(e.gen_Wx), Wy_mm3=float(e.gen_Wy),
        Zx_mm3=float(e.gen_Zx), Zy_mm3=float(e.gen_Zy), elementos=_paredes(e), torcao_relevante=e.gen_torcao,
    )
    return secao, False


def _secao(e: s.EntradaDaColuna, perfil: str, perfil_u: str) -> DadosSecao:
    """2. Seção (``formulario_secao``): um erro de geometria para a página ali, com a mensagem."""
    secao, soldado = _campos_da_secao(e, perfil, perfil_u)
    confirmada = bool(e.confirma) if secao.tipo == "generica" else False
    return DadosSecao(secao, e.tipo_secao, soldado, confirmada)


def _linhas_de_travamento(e: s.EntradaDaColuna) -> list[s.TravamentoDaColuna]:
    """A tabela de travamentos; na primeira vez, um exemplo no meio da altura (como a página)."""
    if e.travamentos is None:
        return [s.TravamentoDaColuna(altura_mm=float(round(e.L / 2.0)))]
    return list(e.travamentos)


def _apoio(apoio: str, k_manual: float, k_recomendado: bool) -> float:
    if apoio == APOIO_MANUAL:
        return float(k_manual)
    tabela = cb.CONDICOES_APOIO_RECOMENDADAS if k_recomendado else cb.CONDICOES_APOIO
    return float(tabela[apoio])


def _deslocavel(apoio: str, k: float) -> bool:
    """Uma ponta se desloca no plano: balanço ou translação (Tabela E.1 d a f) ou K > 1."""
    return apoio in cb.APOIOS_DESLOCAVEIS or (apoio == APOIO_MANUAL and k > 1.0)


def _comprimentos(e: s.EntradaDaColuna) -> tuple[DadosComprimentos, tuple[str, ...]]:
    """3. Comprimentos e apoio (``formulario_comprimentos``), com o que os travamentos deixaram de
    fora (os avisos que a página mostra acima da tabela de trechos)."""
    comprimento = float(e.L)
    pelos_travamentos = e.trav_ativar
    informados: list[tc.Travamento] = []
    if pelos_travamentos:
        informados = [
            tc.Travamento(float(linha.altura_mm), linha.trava_x, linha.trava_y, linha.descricao)
            for linha in _linhas_de_travamento(e)
            if linha.altura_mm is not None
        ]
        lx = ly = comprimento
    elif e.mesmo_L:
        lx = ly = comprimento
    else:
        lx = float(e.Lx if e.Lx is not None else comprimento)
        ly = float(e.Ly if e.Ly is not None else comprimento)
    k_recomendado = e.k_recomendado
    kx = _apoio(e.apoio_x, e.kx_manual, k_recomendado)
    ky = _apoio(e.apoio_y, e.ky_manual, k_recomendado)
    deslocavel_x, deslocavel_y = _deslocavel(e.apoio_x, kx), _deslocavel(e.apoio_y, ky)
    trechos_x: tc.EixoTravado | None = None
    trechos_y: tc.EixoTravado | None = None
    fora: list[str] = []
    if pelos_travamentos:
        em_x, em_y, fora = tc.organizar(informados, comprimento)
        try:
            trechos_x = tc.trechos_do_eixo("x", comprimento, em_x, e.apoio_x, kx, k_recomendado)
            trechos_y = tc.trechos_do_eixo("y", comprimento, em_y, e.apoio_y, ky, k_recomendado)
        except ValueError as erro:
            raise ValueError(f"Não foi possível dividir a coluna nos trechos: {erro}") from erro
        lx, kx = trechos_x.governa.comprimento_mm, trechos_x.governa.k
        ly, ky = trechos_y.governa.comprimento_mm, trechos_y.governa.k
    segunda_ordem = bool(e.segunda_ordem) if deslocavel_x or deslocavel_y else False
    kz: float | None = None
    lz: float | None = None
    if e.kz_ativar:
        kz = float(e.Kz)
        lz = float(e.Lz) if e.Lz is not None else max(lx, ly)
    dados = DadosComprimentos(
        comprimento, lx, ly, kx, ky, e.apoio_x, e.apoio_y, k_recomendado, lz, kz,
        deslocavel_x, deslocavel_y, segunda_ordem,
        travamentos=tuple(t for t in informados if tc.aceito(t, comprimento)),
        trechos_x=trechos_x, trechos_y=trechos_y,
    )  # fmt: skip
    return dados, tuple(fora)


def _ligacoes(e: s.EntradaDaColuna, secao: Secao, comprimentos: DadosComprimentos) -> DadosLigacoes | None:
    """3.1 Espaçadores da barra composta (``formulario_ligacoes``); ``None`` nas outras seções."""
    if secao.tipo != pc.TIPO:
        return None
    ligacoes = pc.LigacoesDaComposta(
        comprimentos.L_total_mm, e.cmp_ligacao, e.cmp_pontas == pc.LIGACAO_RIGIDA,
        None if e.cmp_auto else int(e.cmp_n),
    )
    avaliacao = pc.avaliar(
        secao, ligacoes, comprimentos.kx * comprimentos.Lx_mm / secao.rx,
        comprimentos.ky * comprimentos.Ly_mm / secao.ry, e.norma,
    )
    return DadosLigacoes(ligacoes, avaliacao)


def _cargas(e: s.EntradaDaColuna) -> DadosCargas:
    """4. A força de compressão (``_cargas``): majorada aqui ou já de cálculo."""
    if e.modo_carga == MODO_CARACTERISTICO:
        ng, nq = float(e.ng), float(e.nq)
        gamma_g = cb.COEFICIENTES_PERMANENTE[e.cat_g]
        gamma_q = cb.COEFICIENTES_VARIAVEL[e.cat_q]
        n_sd = cb.forca_de_calculo(ng * 1e3, nq * 1e3, gamma_g=gamma_g, gamma_q=gamma_q) / 1e3
        equacao = (
            f"N_Sd = γ_g·N_g + γ_q·N_q = {gamma_g:.2f}·{ng:.2f} + {gamma_q:.2f}·{nq:.2f} "
            f"= {n_sd:.2f} kN"
        )
        return DadosCargas(n_sd, ng, nq, gamma_g, gamma_q, equacao)
    n_sd = float(e.nsd)
    return DadosCargas(n_sd, None, None, None, None, f"N_Sd = {n_sd:.2f} kN (de cálculo)")


def _flexao(e: s.EntradaDaColuna) -> DadosFlexao:
    """4. A flexocompressão (``_flexao``): momentos, diagramas, L_b, C_b e M_Rd informado."""
    razao_x = float(e.razao_x) if e.diag_x == DIAG_PONTAS else None
    razao_y = float(e.razao_y) if e.diag_y == DIAG_PONTAS else None
    cb_valor = 1.0
    momentos: tuple[float, float, float, float] | None = None
    if e.cb_modo == CB_INFORMAR:
        cb_valor = float(e.cb)
    else:
        momentos = (float(e.cb_Mmax), float(e.cb_MA), float(e.cb_MB), float(e.cb_MC))
    return DadosFlexao(
        float(e.Mx), float(e.My), float(e.ex), float(e.ey), e.diag_x, e.diag_y, razao_x, razao_y,
        float(e.Lb) if e.Lb > 0 else None, cb_valor, momentos,
        float(e.mrd_x) if e.mrd_x_ativar else None, float(e.mrd_y) if e.mrd_y_ativar else None,
    )


def _distancia_fibra(secao: Secao, eixo: str) -> float:
    modulo = secao.Wx if eixo == "x" else secao.Wy
    inercia = secao.Ix if eixo == "x" else secao.Iy
    return float(inercia / modulo) if modulo else 0.0


def _altura_da_mao_francesa(e: s.EntradaDaColuna) -> float:
    """A altura do nó: até 800 mm na primeira vez; acima da coluna, a página a traz para o topo."""
    comprimento = float(e.L)
    altura = min(comprimento, 800.0) if e.mf_altura is None else float(e.mf_altura)
    return min(altura, comprimento)


def _mao_francesa(e: s.EntradaDaColuna, secao: Secao, comprimentos: DadosComprimentos) -> DadosMaoFrancesa:
    """5. Mão-francesa (``formulario_mao_francesa``). Com uma condição da Tabela E.1, o vínculo no
    plano dela é o do apoio; com o K informado, é o escolhido."""
    if not e.mf_incluir:
        return DadosMaoFrancesa(None, None, False, None, None)
    forca = float(e.mf_forca)
    gamma = MAJORACOES_DA_MAO_FRANCESA[e.mf_gamma]
    eixo = e.mf_eixo
    apoio = comprimentos.apoio_x if eixo == "x" else comprimentos.apoio_y
    vinculo = cb.vinculo_do_apoio(apoio) or e.mf_vinculo
    informada = e.mf_e_x if eixo == "x" else e.mf_e_y
    excentricidade = round(_distancia_fibra(secao, eixo), 1) if informada is None else float(informada)
    esforcos = cb.esforcos_mao_francesa(
        forca * 1e3 * gamma, float(e.mf_angulo), _altura_da_mao_francesa(e), comprimentos.L_total_mm,
        vinculo, excentricidade, travamentos_mm=comprimentos.alturas(eixo), pontas=tc.PONTAS.get(apoio),
    )
    return DadosMaoFrancesa(esforcos, eixo, bool(e.mf_somar_v), forca, gamma)


def _espessuras(e: s.EntradaDaColuna, secao: Secao, soldado: bool) -> dict[str, float]:
    """6. Critério Anglo (``formulario_anglo``): a menor parede do perfil e as outras partes."""
    espessuras: dict[str, float] = {}
    categoria, espessura = cb.categoria_espessura_anglo(secao, soldado)
    if categoria and espessura:
        espessuras[categoria] = espessura
    for valor, categoria_extra in (
        (e.esp_chapa, "chapa_ligacao_enrijecedor"), (e.esp_cantoneira, "cantoneira"), (e.esp_placa, "placa_base"),
    ):
        if valor > 0:
            espessuras[categoria_extra] = float(valor)
    return espessuras


def _coluna_em_pe(secao: Secao, comprimentos: DadosComprimentos, mao_francesa: DadosMaoFrancesa,
                  ligacoes: DadosLigacoes | None) -> ColunaEmPe:  # fmt: skip
    mf = None
    if mao_francesa.esforcos is not None and mao_francesa.eixo:
        f = mao_francesa.esforcos
        mf = MaoFrancesaNoDesenho(f.forca_N / 1e3, f.angulo_graus, f.altura_no_mm, mao_francesa.eixo, f.excentricidade_mm)
    return ColunaEmPe(
        secao, comprimentos.L_total_mm, comprimentos.Lx_mm, comprimentos.Ly_mm, comprimentos.kx, comprimentos.ky,
        comprimentos.apoio_x, comprimentos.apoio_y, mf, () if ligacoes is None else ligacoes.avaliacao.posicoes_mm,
        None if comprimentos.trechos_x is None else comprimentos.trechos_x.alturas_mm,
        None if comprimentos.trechos_y is None else comprimentos.trechos_y.alturas_mm,
    )


def _maior_trecho(trechos: tc.EixoTravado | None) -> float | None:
    return None if trechos is None else float(trechos.maior_trecho_mm)


def montar_entrada(
    material: DadosMaterial, secao: DadosSecao, comprimentos: DadosComprimentos, cargas: DadosCargas,
    flexao: DadosFlexao, mao_francesa: DadosMaoFrancesa, espessuras: Mapping[str, float],
    ligacoes: DadosLigacoes | None = None,
) -> cb.EntradaColuna:
    """``montar_entrada`` da página: a mão-francesa soma o momento ao eixo dela (e V a N_Sd, se
    pedido) e conta como força transversal; L_b em branco, com travamentos, é o maior trecho em y."""
    mf = mao_francesa.esforcos
    momento_mf = mf.momento_Nmm / 1e6 if mf is not None else 0.0
    n_sd = cargas.N_Sd_kN
    if mf is not None and mao_francesa.somar_v:
        n_sd += mf.componente_vertical_N / 1e3
    mf_em_x = mf is not None and mao_francesa.eixo == "x"
    mf_em_y = mf is not None and mao_francesa.eixo == "y"
    return cb.EntradaColuna(
        secao=secao.secao, fy_MPa=material.fy_MPa, norma=material.norma, E_MPa=material.E_MPa,
        G_MPa=material.G_MPa, Lx_mm=comprimentos.Lx_mm, Ly_mm=comprimentos.Ly_mm, kx=comprimentos.kx,
        ky=comprimentos.ky, Lz_mm=comprimentos.Lz_mm, kz=comprimentos.kz, N_Sd_kN=n_sd, Mx_kNm=flexao.Mx_kNm,
        My_kNm=flexao.My_kNm, ex_mm=flexao.ex_mm, ey_mm=flexao.ey_mm,
        Mx_mao_francesa_kNm=momento_mf if mf_em_x else 0.0, My_mao_francesa_kNm=momento_mf if mf_em_y else 0.0,
        razao_m1_m2_x=flexao.razao_x, razao_m1_m2_y=flexao.razao_y,
        forcas_transversais_x=flexao.diagrama_x == DIAG_TRANSVERSAL or mf_em_x,
        forcas_transversais_y=flexao.diagrama_y == DIAG_TRANSVERSAL or mf_em_y,
        Lb_mm=flexao.Lb_mm or _maior_trecho(comprimentos.trechos_y), Cb=flexao.Cb, momentos_cb_kNm=flexao.momentos_cb,
        MRd_x_informado_kNm=flexao.MRd_x_kNm, MRd_y_informado_kNm=flexao.MRd_y_kNm,
        secao_compacta_confirmada=secao.confirmada, espessuras_anglo=dict(espessuras) or None,
        com_mao_francesa=mf is not None, deslocavel_x=comprimentos.deslocavel_x,
        deslocavel_y=comprimentos.deslocavel_y, momentos_de_segunda_ordem=comprimentos.segunda_ordem,
        ligacoes=None if ligacoes is None else ligacoes.ligacoes,
        Lx_B1_mm=_maior_trecho(comprimentos.trechos_x), Ly_B1_mm=_maior_trecho(comprimentos.trechos_y),
        k_pela_coluna_continua=comprimentos.k_pela_coluna_continua,
    )


def montar(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]] = ()) -> Montagem:
    """A página de cima para baixo. Um erro que a página mostra e para nele vira ``ValueError``
    com a mesma mensagem; os limites dos campos, um por linha."""
    if erros := _fora_dos_campos(e):
        raise ValueError("\n".join(erros))
    perfil = e.perfil if e.perfil is not None else _perfis()[0]
    perfil_u = e.cmp_u if e.cmp_u is not None else _perfis_u()[0]
    material, referencia, sy_padrao = _material(e, materiais)
    secao = _secao(e, perfil, perfil_u)
    comprimentos, fora = _comprimentos(e)
    ligacoes = _ligacoes(e, secao.secao, comprimentos)
    cargas, flexao = _cargas(e), _flexao(e)
    mao_francesa = _mao_francesa(e, secao.secao, comprimentos)
    coluna = _coluna_em_pe(secao.secao, comprimentos, mao_francesa, ligacoes)
    espessuras = _espessuras(e, secao.secao, secao.soldado)
    entrada = montar_entrada(material, secao, comprimentos, cargas, flexao, mao_francesa, espessuras, ligacoes)
    padroes = s.PadroesDaColuna(
        fy=sy_padrao, perfil=perfil, cmp_u=perfil_u, Lx=float(e.L), Ly=float(e.L),
        direta_ry=float(e.direta_rx), Lz=max(comprimentos.Lx_mm, comprimentos.Ly_mm),
        mf_altura=_altura_da_mao_francesa(e) if e.mf_altura is not None else min(float(e.L), 800.0),
        mf_e_x=round(_distancia_fibra(secao.secao, "x"), 1), mf_e_y=round(_distancia_fibra(secao.secao, "y"), 1),
        travamentos=_linhas_de_travamento(e.model_copy(update={"travamentos": None})),
    )
    return Montagem(
        material, referencia, secao, comprimentos, fora, ligacoes, cargas, flexao, mao_francesa, espessuras,
        coluna, float(e.giro), entrada, padroes,
    )


def _montar(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]]) -> tuple[Montagem, cb.ResultadoColuna]:
    m = montar(e, materiais)
    try:
        resultado = cb.verificar_coluna(m.entrada)
    except ValueError as erro:
        raise ValueError(f"Não foi possível calcular: {erro}") from erro
    return m, resultado


# ---------------------------------------------------------------------------------------------
# O registro e o Word (o contexto que só a página sabe)
# ---------------------------------------------------------------------------------------------


def contexto_do_registro(m: Montagem) -> dict[str, Any]:
    """``_contexto_do_registro`` da página: o tipo de seção, os apoios, os travamentos, as ações
    características e a mão-francesa."""
    comprimentos, cargas, flexao, mao_francesa = m.comprimentos, m.cargas, m.flexao, m.mao_francesa
    contexto: dict[str, Any] = {
        "tipo_secao_escolhido": m.secao.tipo_escolhido,
        "perfil_soldado": m.secao.soldado,
        "comprimento_total_mm": comprimentos.L_total_mm,
        "condicao_apoio_x": comprimentos.apoio_x,
        "condicao_apoio_y": comprimentos.apoio_y,
        "k_recomendado_de_norma": comprimentos.k_recomendado,
        "travamentos": tc.texto_dos_travamentos(comprimentos.travamentos) or None,
        "trechos_em_x": None if comprimentos.trechos_x is None else tc.texto_dos_trechos(comprimentos.trechos_x),
        "trechos_em_y": None if comprimentos.trechos_y is None else tc.texto_dos_trechos(comprimentos.trechos_y),
        "permanente_kN": cargas.permanente_kN,
        "variavel_kN": cargas.variavel_kN,
        "gamma_g": cargas.gamma_g,
        "gamma_q": cargas.gamma_q,
        "diagrama_momentos_x": flexao.diagrama_x,
        "diagrama_momentos_y": flexao.diagrama_y,
    }
    mf = mao_francesa.esforcos
    if mf is None:
        contexto["mao_francesa"] = "não incluída"
    else:
        contexto.update({
            "mao_francesa_forca_kN": mao_francesa.forca_kN,
            "mao_francesa_gamma_f": mao_francesa.gamma,
            "mao_francesa_forca_calculo_kN": mf.forca_N / 1e3,
            "mao_francesa_angulo_graus": mf.angulo_graus,
            "mao_francesa_altura_no_mm": mf.altura_no_mm,
            "mao_francesa_vinculo": mf.vinculo,
            "mao_francesa_eixo": mao_francesa.eixo,
            "mao_francesa_excentricidade_mm": mf.excentricidade_mm,
            "mao_francesa_H_kN": mf.componente_horizontal_N / 1e3,
            "mao_francesa_V_kN": mf.componente_vertical_N / 1e3,
            "mao_francesa_momento_kNm": mf.momento_Nmm / 1e6,
            "mao_francesa_expressao": mf.expressao,
            "mao_francesa_V_somado_a_NSd": mao_francesa.somar_v,
        })
    return contexto


def equacoes_de_carga(m: Montagem) -> list[str]:
    """``_equacoes_de_carga`` da página: a combinação (se majorada aqui) e a mão-francesa."""
    equacoes = [m.cargas.equacao] if m.cargas.gamma_g is not None else []
    mf = m.mao_francesa.esforcos
    if mf is not None:
        equacoes.append(
            f"Mão-francesa: H = F_Sd·sen θ = {mf.forca_N / 1e3:.2f}·sen {mf.angulo_graus:.0f}° = "
            f"{mf.componente_horizontal_N / 1e3:.2f} kN;  "
            f"V = F_Sd·cos θ = {mf.componente_vertical_N / 1e3:.2f} kN;  {mf.expressao} = "
            f"{mf.momento_Nmm / 1e6:.3f} kN·m no eixo {m.mao_francesa.eixo}"
        )
    return equacoes


def _registro(m: Montagem, resultado: cb.ResultadoColuna) -> dict[str, Any]:
    return cast(dict[str, Any], cb.registro_coluna(
        m.entrada, resultado, contexto=contexto_do_registro(m),
        materiais_ids=[m.material.material_id] if m.material.material_id else [],
        equacoes_de_carga=equacoes_de_carga(m),
        figura_da_coluna=coluna_para_o_registro(m.coluna_em_pe, giro_da_secao=m.giro),
    ))


def registrar(dados: Mapping[str, Any], materiais: Sequence[Mapping[str, Any]] = ()) -> dict[str, Any]:
    """O registro técnico da página (``cb.registro_coluna``), com a capacidade que fez a conta."""
    m, resultado = _montar(s.EntradaDaColuna.model_validate(dados), materiais)
    registro = _registro(m, resultado)
    capacidade = REGISTRO[CAPACIDADE]
    registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
    return cast(dict[str, Any], normalizar_registro_tecnico(registro))


def word(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]] = ()) -> bytes:
    """“Gerar o Word desta coluna”: o .docx com tudo o que a página mostra."""
    m, resultado = _montar(e, materiais)
    return cast(bytes, gerar_word_coluna(
        m.entrada, resultado, contexto=contexto_do_registro(m), equacoes_de_carga=equacoes_de_carga(m),
        projeto=None, giro_da_secao=m.giro, coluna_em_pe=m.coluna_em_pe,
    ))


def csv(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]] = ()) -> bytes:
    """“Baixar verificações em CSV”: UTF-8 com BOM, as oito colunas."""
    _m, resultado = _montar(e, materiais)
    return cast(bytes, csv_verificacoes(resultado.verificacoes))


# ---------------------------------------------------------------------------------------------
# O que a tela mostra
# ---------------------------------------------------------------------------------------------


def _figura(imagem: ImagemDiagrama) -> s.FiguraDaColuna:
    return s.FiguraDaColuna(
        titulo=imagem.titulo, legenda=imagem.legenda,
        png="data:image/png;base64," + b64encode(imagem.png).decode("ascii"),
        largura_px=imagem.largura_px, altura_px=imagem.altura_px,
    )


def _celula(valor: Any) -> s.Numero | bool | int:
    if isinstance(valor, bool | int | str) or valor is None:
        return valor
    return numero(float(valor))


def _tabela(linhas: Sequence[Mapping[str, Any]], sem: tuple[str, ...] = ()) -> s.TabelaDaColuna:
    colunas = [c for c in linhas[0] if c not in sem]
    return s.TabelaDaColuna(colunas=colunas, linhas=[[_celula(linha.get(c)) for c in colunas] for linha in linhas])


def _secao_da_tela(secao: Secao) -> s.SecaoDaColuna:
    composta = secao.tipo == pc.TIPO
    aviso = secao.dims.get("aviso") if secao.tipo == "generica" else None
    return s.SecaoDaColuna(
        nome=secao.nome, tipo=secao.tipo, A=secao.A, rx=secao.rx, ry=secao.ry, J=secao.J, I_x=secao.Ix,
        I_y=secao.Iy, W_x=secao.Wx, W_y=secao.Wy, composta=composta,
        r_min=float(secao.dims["r_min"]) if composta else None,
        k_i=float(secao.dims["k_i"]) if composta else None,
        y0=float(secao.y0) if composta and secao.y0 else None,
        generica=secao.tipo == "generica", aviso=str(aviso).capitalize() if aviso else None,
    )


def _trechos(comprimentos: DadosComprimentos) -> list[s.TrechoDaColuna] | None:
    if comprimentos.trechos_x is None or comprimentos.trechos_y is None:
        return None
    linhas = []
    for eixo in (comprimentos.trechos_x, comprimentos.trechos_y):
        governa = eixo.indice_que_governa
        for i, trecho in enumerate(eixo.trechos):
            linhas.append(s.TrechoDaColuna(
                eixo=eixo.eixo, de_mm=trecho.de_mm, ate_mm=trecho.ate_mm, comprimento_mm=trecho.comprimento_mm,
                k=trecho.k, kl_mm=trecho.kl_mm, como=trecho.como, governa=i == governa,
                pela_coluna_inteira=trecho.pela_coluna_inteira,
            ))
    return linhas


def _contencao(entrada: cb.EntradaColuna, comprimentos: DadosComprimentos) -> s.ContencaoDaColuna | None:
    """``_travamentos_exigidos`` do original, no botão: a linha de maior rigidez (a primeira, no
    empate), com os valores sem arredondar a rigidez."""
    if entrada.N_Sd_kN <= 0:
        return None
    maior: tuple[float, float, int] | None = None
    for trechos in (comprimentos.trechos_x, comprimentos.trechos_y):
        if trechos is None or not trechos.alturas_mm:
            continue
        n = len(trechos.alturas_mm)
        _, rigidez = cl.exigencia_pilar(entrada.N_Sd_kN * 1000, trechos.maior_trecho_mm, n)
        if maior is None or rigidez > maior[1]:
            maior = (trechos.maior_trecho_mm, rigidez, n)
    if maior is None:
        return None
    return s.ContencaoDaColuna(caso=cl.PILAR, N_Sd=float(entrada.N_Sd_kN), L_b=float(round(maior[0])), n=int(maior[2]))


def _travamentos_exigidos(entrada: cb.EntradaColuna, comprimentos: DadosComprimentos) -> list[s.TravamentoExigido]:
    """NBR 8800:2025, 4.12.2: a força e a rigidez que cada linha de travamento precisa ter."""
    if entrada.N_Sd_kN <= 0:
        return []
    linhas = []
    for rotulo, trechos in (("x", comprimentos.trechos_x), ("y", comprimentos.trechos_y)):
        if trechos is None or not trechos.alturas_mm:
            continue
        n = len(trechos.alturas_mm)
        comprimento = trechos.maior_trecho_mm
        forca, rigidez = cl.exigencia_pilar(entrada.N_Sd_kN * 1000, comprimento, n)
        linhas.append(s.TravamentoExigido(
            eixo=rotulo, travamentos=n, maior_trecho_mm=round(comprimento), forca_kN=round(forca / 1000, 2),
            rigidez_kN_mm=round(rigidez / 1000, 3),
        ))
    return linhas


def _curvas(entrada: cb.EntradaColuna, resultado: cb.ResultadoColuna) -> list[s.FiguraDaColuna]:
    """A curva de flambagem do memorial (``record_charts``), com a coluna marcada."""
    if resultado.compressao is None:
        return []
    registro = cb.registro_coluna(entrada, resultado)
    try:
        figuras = imagens_flambagem(registro["entradas"], registro["resultados"])
    except (KeyError, TypeError, ValueError):
        return []
    return [_figura(f) for f in figuras]


def calcular(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]] = ()) -> s.ResultadoDaColuna:
    m, r = _montar(e, materiais)
    entrada, secao, comprimentos = m.entrada, m.secao.secao, m.comprimentos
    comp = r.compressao
    ligacoes = None if m.ligacoes is None else m.ligacoes.avaliacao
    mf = m.mao_francesa.esforcos
    categoria, espessura = cb.categoria_espessura_anglo(secao, m.secao.soldado)
    flexao = [
        s.FlexaoDaColuna(eixo=eixo, b1=numero(b1), b2=numero(b2), amplificado_kNm=numero(amplificado),
                         mrd_kNm=numero(mrd), da_norma=da_norma)  # fmt: skip
        for eixo, tem, b1, b2, amplificado, mrd, da_norma in (
            ("x", r.momento_x_primeira_ordem_kNm > 0, r.b1_x, r.b2_x, r.momento_x_amplificado_kNm, r.mrd_x_kNm,
             r.flexao_x is not None),
            ("y", r.momento_y_primeira_ordem_kNm > 0, r.b1_y, r.b2_y, r.momento_y_amplificado_kNm, r.mrd_y_kNm,
             r.flexao_y is not None),
        )  # fmt: skip
        if tem
    ]
    paredes = None
    if comp is not None and secao.elementos:
        linhas = cb.tabela_elementos(secao, entrada.fy_MPa, entrada.norma, comp, entrada.E_MPa)
        paredes = _tabela(linhas, sem=("nome",)) if linhas else None
    opcoes = cb.opcoes_de_espacadores(entrada)
    return s.ResultadoDaColuna(
        secao=_secao_da_tela(secao),
        referencia_do_material=None if m.referencia_do_material is None else s.ReferenciaDoMaterial(
            fy_MPa=m.referencia_do_material[0], observacao=m.referencia_do_material[1],
        ),
        comprimentos=s.ComprimentosDaColuna(
            L_mm=comprimentos.L_total_mm, Lx_mm=comprimentos.Lx_mm, Ly_mm=comprimentos.Ly_mm, kx=comprimentos.kx,
            ky=comprimentos.ky, deslocavel_x=comprimentos.deslocavel_x, deslocavel_y=comprimentos.deslocavel_y,
            segunda_ordem=comprimentos.segunda_ordem, trechos=_trechos(comprimentos), fora=list(m.fora),
            travamentos_aceitos=[s.TravamentoDaColuna(**asdict(t)) for t in comprimentos.travamentos],
            Lz_mm=comprimentos.Lz_mm, kz=comprimentos.kz,
        ),
        espacadores=None if ligacoes is None else s.EspacadoresDaColuna(
            quantidade=ligacoes.quantidade, quantidade_minima=ligacoes.quantidade_minima,
            espacamento_mm=ligacoes.espacamento_mm, espacamento_maximo_mm=ligacoes.espacamento_maximo_mm,
            espacamento_sem_reducao_mm=ligacoes.espacamento_sem_reducao_mm,
            esbeltez_da_peca=ligacoes.esbeltez_da_peca, limite_da_peca=ligacoes.limite_da_peca,
            fator_de_reducao=ligacoes.fator_de_reducao, formula_da_reducao=ligacoes.formula_da_reducao,
            atende_o_limite=ligacoes.atende_o_limite, pede_pontas_rigidas=ligacoes.pede_pontas_rigidas,
            pontas_rigidas=ligacoes.pontas_rigidas,
        ),
        carga=s.CargaDaColuna(**asdict(m.cargas)),
        mao_francesa=None if mf is None else s.MaoFrancesaDaColuna(
            forca_kN=cast(float, m.mao_francesa.forca_kN), gamma=cast(float, m.mao_francesa.gamma),
            forca_calculo_kN=mf.forca_N / 1e3, angulo_graus=mf.angulo_graus, H_kN=mf.componente_horizontal_N / 1e3,
            V_kN=mf.componente_vertical_N / 1e3, momento_kNm=mf.momento_Nmm / 1e6,
            momento_H_kNm=mf.momento_horizontal_Nmm / 1e6, momento_excentricidade_kNm=mf.momento_excentricidade_Nmm / 1e6,
            altura_no_mm=mf.altura_no_mm, comprimento_mm=mf.comprimento_mm, excentricidade_mm=mf.excentricidade_mm,
            eixo=cast(str, m.mao_francesa.eixo), vinculo=mf.vinculo,
            vinculo_pelo_apoio=cb.vinculo_do_apoio(
                comprimentos.apoio_x if m.mao_francesa.eixo == "x" else comprimentos.apoio_y
            ) is not None,
            expressao=mf.expressao,
        ),
        anglo=s.AngloDaColuna(
            categoria=categoria, rotulo=cb.ROTULOS_ESPESSURA_ANGLO[categoria], espessura_mm=espessura,
            minimo_mm=ESPESSURA_MIN_ANGLO[categoria],
        ) if categoria and espessura else None,
        padroes=m.padroes,
        status=r.status_geral,
        aproveitamento_maximo=r.aproveitamento_max,
        governante=r.governante,
        N_Sd_kN=entrada.N_Sd_kN,
        lambda_x=entrada.kx * entrada.Lx_mm / secao.rx,
        lambda_y=entrada.ky * entrada.Ly_mm / secao.ry,
        compressao=None if comp is None else s.CompressaoDaColuna(
            Nc_Rd=comp["Nc_Rd"], Ne=comp["Ne"], chi=comp["chi"], Q=comp["Q"], modo=comp["modo"],
        ),
        espacadores_adotados=None if r.composta is None else (
            f"{r.composta.quantidade} a cada {r.composta.espacamento_mm:.0f} mm"
        ),
        flexao=flexao,
        indice_interacao=numero(r.indice_interacao),
        bloqueios=list(r.bloqueios),
        avisos=list(r.avisos),
        verificacoes=[linha_de_verificacao(v) for v in r.verificacoes],
        curvas=_curvas(entrada, r),
        paredes=paredes,
        opcoes_de_espacadores=_tabela(opcoes) if len(opcoes) >= 2 else None,
        travamentos_exigidos=_travamentos_exigidos(entrada, comprimentos),
        contencao=_contencao(entrada, comprimentos),
    )


def desenhos(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]] = ()) -> s.DesenhosDaColuna:
    """“Ver os desenhos”: a seção, girada, e a coluna em pé com os apoios e a mão-francesa."""
    m = montar(e, materiais)
    coluna = _figura(figura_da_coluna(m.coluna_em_pe))
    return s.DesenhosDaColuna(
        secao=_figura(figura_da_secao(m.secao.secao, giro_graus=m.giro)),
        coluna=coluna.model_copy(update={"cotas": _cotas_da_coluna(m.coluna_em_pe, coluna)}),
    )


def _cotas_da_coluna(c: ColunaEmPe, figura: s.FiguraDaColuna) -> list[s.CotaNaFigura]:
    """Onde o desenho da coluna escreveu L, L_x e L_y, para a tela deixar editá-los ali.

    As posições são as de ``core/desenho_da_coluna.figura_da_coluna``. O núcleo apara o branco em
    volta antes de gravar; o que fica mais à esquerda e mais acima é o título (18, 14) e a frase
    embaixo dele, e é por eles que se acha o corte.
    """
    if not figura.largura_px or not figura.altura_px:
        return []
    esc = DENSIDADE
    regua = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    titulo = regua.textbbox((18 * esc, 14 * esc), f"Coluna em pé — {c.secao.nome}", font=_fonte(16 * esc))
    frase = regua.textbbox(
        (18 * esc, 38 * esc),
        "As duas vistas da coluna, com os apoios, os travamentos e a mão-francesa. Cotas em mm.",
        font=_fonte(11 * esc),
    )
    corte_x, corte_y = min(titulo[0], frase[0]), titulo[1]

    def cota(chave: Literal["L", "x", "y"], texto: str, x: float, y: float) -> s.CotaNaFigura:
        return s.CotaNaFigura(
            chave=chave, texto=texto,
            x=((x * esc - corte_x) / esc + MARGEM_DA_FIGURA) / figura.largura_px,
            y=((y * esc - corte_y) / esc + MARGEM_DA_FIGURA) / figura.altura_px,
        )  # fmt: skip

    def mm(valor: float) -> str:
        return f"{round(valor)}" if abs(valor - round(valor)) < 1e-6 else f"{valor:.0f}"

    # A altura fica escrita à esquerda da linha de cota (x = 88), terminando 7 px antes dela; as
    # linhas "K · L" de cada plano ficam centradas embaixo da sua vista.
    altura = f"L = {mm(c.comprimento_mm)}"
    meio = regua.textlength(altura, font=_fonte(11 * esc)) / esc / 2

    def plano(eixo: str, k: float, destravado: float) -> str:
        return f"K_{eixo} = {k:.2f}".replace(".", ",") + f" · L_{eixo} = {mm(destravado)} mm"

    return [
        cota("L", altura, 81 - meio, 366),
        cota("y", plano("y", c.ky, c.ly_mm), 205, 606),
        cota("x", plano("x", c.kx, c.lx_mm), 485, 606),
    ]


def comparar(e: s.EntradaDaColuna, materiais: Sequence[Mapping[str, Any]] = ()) -> list[s.NormaComparada]:
    """“Comparar normas”: a mesma coluna nas três normas."""
    m = montar(e, materiais)
    return [
        s.NormaComparada(
            norma=item.get("norma", ""), rotulo=item["rotulo"], status=item["status"],
            aproveitamento_max=item.get("aproveitamento_max"), governante=item.get("governante", ""),
            Nc_Rd_kN=item.get("Nc_Rd_kN"), fator_Q=item.get("fator_Q"), chi=item.get("chi"),
            MRd_x_kNm=item.get("MRd_x_kNm"), MRd_y_kNm=item.get("MRd_y_kNm"),
            indice_interacao=item.get("indice_interacao"), erro=item.get("erro", ""),
        )
        for item in cb.comparar_normas(m.entrada)
    ]


def resumo(e: s.EntradaDaColuna, r: s.ResultadoDaColuna) -> s.ResumoDaColuna:
    return s.ResumoDaColuna(
        secao=r.secao.nome, norma=e.norma, status=r.status, aproveitamento_maximo=r.aproveitamento_maximo,
    )


def em_dicionario(valor: Any) -> Any:
    """Uma estrutura da página (dataclass) como o oráculo a guarda: ``asdict``, sem infinito."""
    bruto = asdict(valor) if not isinstance(valor, Mapping) else dict(valor)
    return _sem_infinito(bruto)


def _sem_infinito(valor: Any) -> Any:
    if isinstance(valor, Mapping):
        return {str(k): _sem_infinito(v) for k, v in valor.items()}
    if isinstance(valor, list | tuple):
        return [_sem_infinito(v) for v in valor]
    if isinstance(valor, float) and math.isnan(valor):
        return None
    return valor
