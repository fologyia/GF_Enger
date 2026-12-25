"""Adaptadores dos motores originais de ligações e bases."""

from base64 import b64encode
from collections.abc import Callable, Mapping, Sequence
from csv import writer
from dataclasses import asdict, dataclass, field, fields, is_dataclass
from functools import partial
from io import BytesIO, StringIO
from math import cos, isfinite, radians, sin
from typing import Any, cast

import numpy as np
from PIL import Image
from pydantic import TypeAdapter

from app.calculo import cargas, cenas
from app.calculo.memoriais import PE_A_PE
from app.calculo.metalica import barras_vigas, estruturas_aco, padrao
from app.calculo.metalica.opcoes_das_ligacoes import opcoes_das_ligacoes
from app.schemas import verificacoes_metalicas as s
from app.schemas.cargas import Tabela
from core import (
    base_de_pilar as bp,
)
from core import (
    bolt_design as bd,
)
from core import (
    bolted_connection,
    cena_3d,
    column_buckling,
    desenho_4es,
    desenho_ligacao_contraventamento,
    desenho_parafusos,
    desenho_placa_base,
    desenho_placa_base_contas,
    emendas_do_modelo,
    emendas_padronizadas,
    enrijecedor_4es,
    fadiga_estrutural,
    incendio,
    ligacao_barra_parafusada,
    ligacao_chapa_de_cabeca,
    ligacao_contorno,
    ligacao_rigida,
    ligacoes,
    ligacoes_soldadas,
    load_combinations,
    nos_tubulares,
    perfil_i,
    placa_base_pilares,
    placa_flexivel,
    record_charts,
    section_catalog,
    verificacao,
    verificacao_modulo,
)
from core import (
    bolted_joint_check as bj,
)
from core import (
    contraventamento_chapa as cc,
)
from core import (
    contraventamento_dimensionamento as cd,
)
from core import (
    contraventamento_ligacao as cl,
)
from core import (
    contraventamento_registro as cr,
)
from core import (
    desenho_emenda_pilar as de,
)
from core import (
    desenho_ligacao_rigida as dr,
)
from core import (
    desenho_nos_tubulares as dn,
)
from core import (
    emenda_pilar as ep,
)
from core.desenho_da_secao import figura_da_secao


def serializar(valor: Any) -> Any:
    """Conserva as grandezas não finitas como os símbolos que o original mostra."""
    if is_dataclass(valor) and not isinstance(valor, type):
        return serializar(asdict(valor))
    if isinstance(valor, Mapping):
        return {str(k): serializar(v) for k, v in valor.items()}
    if isinstance(valor, (tuple, list)):
        return [serializar(v) for v in valor]
    if isinstance(valor, float) and not isfinite(valor):
        return "∞" if valor > 0 else "−∞" if valor < 0 else None
    return valor


def imagem(imagem: Any) -> tuple[str, str]:
    return imagem.titulo, "data:image/png;base64," + b64encode(imagem.png).decode("ascii")


def desenho(titulo: str, objeto: Any) -> tuple[str, str]:
    return titulo, cargas._svg_desenho(objeto)


def editavel(titulo: str, objeto: Any) -> tuple[str, dict[str, Any]]:
    """O desenho vetorial do núcleo, para a tela desenhar e deixar editar as cotas nele."""
    return titulo, cena_3d.desenho_para_dicionario(objeto)


@dataclass
class Calculo:
    registro: dict[str, Any]
    linhas: Sequence[Any]
    tabelas: list[Tabela] = field(default_factory=list)
    imagens: list[tuple[str, str]] = field(default_factory=list)
    vistas: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    cena: Any = None
    arquivos: dict[str, Callable[[], bytes]] = field(default_factory=dict)
    apresentacao: padrao.Conta | None = None
    indicadores: list[tuple[str, str]] = field(default_factory=list)
    imagens_png: Callable[[], Sequence[Any]] = lambda: ()
    forcas_para_chapa: s.ForcasParaChapaDeNo | None = None
    desenhos: Sequence[Any] = ()
    cotas_do_esqueleto: list[float] = field(default_factory=list)
    dispensaveis: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Modo:
    titulo: str
    padrao: Any
    calcular: Callable[[Any], Calculo]
    opcoes: dict[str, list[str]] = field(default_factory=dict)
    predefinicoes: dict[str, dict[str, dict[str, Any]]] = field(default_factory=dict)


@dataclass(frozen=True)
class JuntaMecanica:
    rosca: str = "M16"
    classe: str = "8.8"
    numero_parafusos: int = 4
    diametro_circulo_mm: float = 100.
    coordenadas_mm: tuple[tuple[float, float], ...] = ()
    carga_axial_kN: float = 30.
    carga_cortante_kN: float = 10.
    momento_tombamento_Nm: float = 0.
    torque_grupo_Nm: float = 0.
    fracao_pre_carga_prova: float = .75
    fator_porcar_K: float = .2
    incerteza_pre_carga: float = .2
    perda_pre_carga: float = .05
    constante_rigidez_C: float = .25
    rosca_no_plano_corte: bool = True
    coeficiente_atrito_junta: float = .2
    numero_interfaces_atrito: int = 1
    espessura_chapa_mm: float = 10.
    diametro_furo_mm: float = 18.
    distancia_centro_borda_mm: float = 30.
    limite_esmagamento_MPa: float = 370.
    escoamento_chapa_MPa: float = 250.
    fator_minimo: float = 1.5
    fadiga_axial: bool = False
    carga_axial_min_kN: float = 5.
    carga_axial_max_kN: float = 20.
    momento_min_Nm: float = 0.
    momento_max_Nm: float = 0.
    fator_concentracao_fadiga_Kf: float = 2.
    limite_fadiga_parafuso_MPa: float = 120.


@dataclass(frozen=True)
class Ligacao4ES:
    ligacao: ligacao_rigida.EntradaRigida = field(default_factory=ligacao_rigida.EntradaRigida)
    aco_enrijecedor: str = "ASTM A36"
    espessura_enrijecedor_mm: float = 12.5
    comprimento_enrijecedor_mm: float = 160.
    borda_mesa_pilar_mm: float = 40.


def _secao_i(p: Any) -> Any:
    return cena_3d.Secao(cena_3d.FORMA_I, p.d / 1000, p.bf / 1000, p.tw / 1000, p.tf / 1000)


def _cena_complementar(titulo: str, barras: Sequence[Any], paineis: Sequence[Any] = ()) -> Any:
    return cena_3d.Cena(barras=tuple(barras), paineis=tuple(paineis), titulo=titulo, eixo_vertical_do_modelo="Z")


def _com_cena(registro: dict[str, Any], cena: Any) -> dict[str, Any]:
    azimute, elevacao = cena_3d.VISTAS[cena_3d.VISTA_ISOMETRICA]
    return {**registro, "resultados": {**registro["resultados"], "figura_3d": {
        "cena": cena_3d.cena_para_dicionario(cena), "azimute": azimute, "elevacao": elevacao,
        "perfil_real": True, "legenda": cena.titulo,
    }}}


def _ligacao(entrada: Any) -> Calculo:
    r = ligacoes.calcular(entrada)
    png = ligacoes.figura(r)
    return Calculo(ligacoes.registro_ligacao(r), r.verificacoes,
                   imagens=[imagem(png)] if png else [])


def _parafusos(entrada: JuntaMecanica) -> Calculo:
    rosca = bd.obter_rosca(entrada.rosca)
    classe = bd.obter_classe(entrada.classe, rosca.diametro_mm)
    coord = entrada.coordenadas_mm or None
    if entrada.numero_parafusos > 200 or coord and len(coord) > 200:
        raise ValueError("Informe até 200 parafusos por junta.")
    r = bd.avaliar_junta(
        rosca, classe, len(coord) if coord else entrada.numero_parafusos, entrada.diametro_circulo_mm / 2,
        entrada.carga_axial_kN * 1000, entrada.carga_cortante_kN * 1000,
        entrada.momento_tombamento_Nm * 1000, entrada.torque_grupo_Nm * 1000,
        entrada.fracao_pre_carga_prova, entrada.fator_porcar_K, entrada.incerteza_pre_carga,
        entrada.perda_pre_carga, entrada.constante_rigidez_C, entrada.rosca_no_plano_corte,
        entrada.coeficiente_atrito_junta, entrada.numero_interfaces_atrito, entrada.espessura_chapa_mm,
        entrada.diametro_furo_mm, entrada.distancia_centro_borda_mm, entrada.limite_esmagamento_MPa,
        entrada.escoamento_chapa_MPa, coordenadas_mm=coord,
    )
    fadiga = None
    if entrada.fadiga_axial:
        pontos = coord or bd.coordenadas_circulares(entrada.numero_parafusos, entrada.diametro_circulo_mm / 2)
        minimo = bd.distribuir_cargas_grupo(pontos, entrada.carga_axial_min_kN * 1000,
                                          momento_tombamento_Nmm=entrada.momento_min_Nm * 1000)
        maximo = bd.distribuir_cargas_grupo(pontos, entrada.carga_axial_max_kN * 1000,
                                          momento_tombamento_Nmm=entrada.momento_max_Nm * 1000)
        fadigas = [
            bd.avaliar_fadiga_axial(
                rosca, classe, r.pre_carga_nominal_N, entrada.constante_rigidez_C, min(a, b), max(a, b),
                entrada.fator_concentracao_fadiga_Kf, entrada.limite_fadiga_parafuso_MPa,
            )
            for a, b in zip(minimo.forcas_axiais_N, maximo.forcas_axiais_N, strict=True)
        ]
        fadiga = min(fadigas, key=lambda f: f.fator_goodman)
    linhas = bd.diagnostico_junta(r, rosca, classe, entrada.constante_rigidez_C, entrada.fator_minimo, fadiga)
    saida = serializar(r)
    registro = verificacao_modulo.registro_padrao(
        modulo_id="parafusos_mecanicos", modulo_titulo="Projeto de parafusos", titulo="Junta mecânica",
        grupos=[verificacao_modulo.Grupo("Parafusos", linhas)], entradas=serializar(entrada),
        metodo="Pré-carga, distribuição elástica no grupo e critérios de falha", premissas=(),
        referencias=(), objeto="A junta",
        resultados_extras={"Torque (N·m)": saida["torque_nominal_Nm"], "Pre-carga (N)": saida["pre_carga_nominal_N"]},
    )
    return Calculo(registro, linhas, tabelas=[
        Tabela(titulo="steel.aperto", colunas=["steel.item", "steel.valor"],
               linhas=[[k, v] for k, v in saida.items() if not isinstance(v, dict)]),
        Tabela(titulo="steel.distribuicao", colunas=["steel.parafuso", "N (N)", "V (N)"],
               linhas=[[i, n, v] for i, (n, v) in enumerate(zip(
                   r.distribuicao.forcas_axiais_N, r.distribuicao.forcas_cisalhantes_N, strict=True,
               ), 1)]),
    ])


def _parafusos_estruturais(entrada: Any) -> Calculo:
    r = bj.verificar_ligacao(entrada)
    figura = desenho_parafusos.figura_parafusos(r)
    return Calculo(bj.registro_ligacao(entrada, r, bj.menor_parafuso_que_atende(entrada)), r.verificacoes,
                   imagens=[imagem(figura)] if figura else [])


#: A tabela da emenda padronizada: cada emenda do modelo com a tala da página.
EMENDA_A_EMENDA = "Emenda a emenda: a mesma tala em cada emenda do modelo"
COLUNAS_EMENDA_A_EMENDA = ["Emenda", "Combinações", "N máx. (kN)", "M_x máx. (kN·m)", "V máx. (kN)",
                           "Aproveitamento (%)", "Situação", "Observação"]


@dataclass(frozen=True)
class EntradaDaEmenda(ep.EntradaEmenda):  # type: ignore[misc]
    """A emenda do original e, do Studio, as emendas do modelo da emenda padronizada (o nome e os
    perfis, o pilar e as combinações de cada uma), para conferir cada uma com a tala da página."""

    emendas_do_grupo: tuple[dict[str, Any], ...] = ()


def _so_a_emenda(entrada: Any) -> ep.EntradaEmenda:
    return ep.EntradaEmenda(**{f.name: getattr(entrada, f.name) for f in fields(ep.EntradaEmenda)})


def _uma_a_uma(pagina: ep.EntradaEmenda, emendas: Sequence[Mapping[str, Any]]) -> tuple[list[list[Any]], list[str]]:
    """Cada emenda com a tala, o parafuso e o tipo de emenda da página e os próprios esforços,
    como a seção Emenda a emenda do original (:func:`core.emendas_padronizadas.verificar_com`)."""
    linhas: list[list[Any]] = []
    alertas: list[str] = []
    adaptador = TypeAdapter(ep.EntradaEmenda)
    for dados in emendas:
        nome = str(dados.get("nome", ""))
        campos = {k: v for k, v in dados.items() if k in emendas_padronizadas.CAMPOS_DO_MODELO}
        entrada = adaptador.validate_python({**serializar(pagina), **campos})
        casos = entrada.casos
        esforcos = [len(casos), max((c.N for c in casos), default=None),
                    max((abs(c.Mx) for c in casos), default=None), max((abs(c.V) for c in casos), default=None)]
        erros = ep.validar(entrada)
        if erros:
            alertas.append(f"{nome}: {' '.join(erros)}")
            linhas.append([nome, *esforcos, None, emendas_do_modelo.NOMES_DO_STATUS[emendas_do_modelo.STATUS_PENDENTE],
                           " ".join(erros)])
            continue
        r = ep.calcular(entrada)
        status = "NÃO OK" if r.situacao != "ATENDE" else "ALERTA" if r.itens_a_verificar else "OK"
        if r.situacao != "ATENDE":
            observacao = r.governante.nome if r.governante else ""
            alertas.append(f"{nome}: não atende com esta tala")
        else:
            observacao = "; ".join(x.nome for x in r.itens_a_verificar)
        linhas.append([nome, *esforcos, round(100 * r.utilizacao_maxima, 1),
                       emendas_do_modelo.NOMES_DO_STATUS[status], observacao])
    return linhas, alertas


def _emenda(entrada: Any) -> Calculo:
    grupo = tuple(getattr(entrada, "emendas_do_grupo", ()))
    entrada = _so_a_emenda(entrada)
    r = ep.calcular(entrada)
    vistas = [("steel.secao", de.secao_da_emenda(r)), ("steel.mesas", de.vista_da_mesa(r)),
              ("steel.alma", de.vista_da_alma(r))]
    meia_altura = max(entrada.a, entrada.bp, entrada.bw) / 1000.
    gap = entrada.gap / 2000.
    cena = _cena_complementar("Perfis da emenda de pilar", [
        cena_3d.BarraCena(entrada.perfil_superior, (0., 0., gap), (0., 0., meia_altura + gap), _secao_i(r.superior)),
        cena_3d.BarraCena(entrada.perfil_inferior, (0., 0., -meia_altura - gap), (0., 0., -gap), _secao_i(r.inferior)),
    ])
    registro = _com_cena(ep.registro(r, figuras=de.figuras_para_o_registro(r)), cena)
    tabelas: list[Tabela] = []
    if grupo:
        linhas, alertas = _uma_a_uma(entrada, grupo)
        nomes = [str(e.get("nome", "")) for e in grupo]
        registro["titulo"] = f"{registro.get('titulo', 'Emenda de pilar')} — padronizada ({len(nomes)} emendas)"
        registro["entradas"] = {**registro.get("entradas", {}), "emendas_com_esta_tala": "; ".join(nomes)}
        resultados = dict(registro.get("resultados", {}))
        resultados["tabelas_memorial"] = [*resultados.get("tabelas_memorial", []), {
            "legenda": EMENDA_A_EMENDA, "cabecalhos": COLUNAS_EMENDA_A_EMENDA,
            "linhas": [["" if v is None else _mm(v) if isinstance(v, float) else str(v) for v in linha]
                       for linha in linhas],
        }]
        registro["resultados"] = resultados
        if alertas:
            registro["alertas"] = [*registro.get("alertas", []), *alertas]
        tabelas.append(Tabela(titulo=EMENDA_A_EMENDA, colunas=COLUNAS_EMENDA_A_EMENDA, linhas=serializar(linhas)))
    return Calculo(registro, [*r.mesa, *r.alma, *r.disposicoes], tabelas=tabelas,
                   vistas=[editavel(nome, vista) for nome, vista in vistas], cena=cena)


def _rigida(entrada: Any) -> Calculo:
    r = ligacao_rigida.calcular(entrada)
    vista = dr.vista_chapa(entrada)
    registro = verificacao_modulo.com_desenhos(ligacao_rigida.registro(r), [vista])
    cena = _cena_rigida(entrada)
    return Calculo(_com_cena(registro, cena), verificacao_modulo.decisivas(r.grupos),
                   vistas=[editavel("steel.chapa", vista)], cena=cena)


def _cena_rigida(entrada: Any) -> Any:
    v, p = entrada.viga.perfil(), entrada.pilar.perfil()
    x = p.d / 2000.
    altura = (v.d / 2 + entrada.pfo + entrada.de) / 1000.
    inf = -altura if entrada.simetrica else -v.d / 2000.
    largura = entrada.bp / 2000.
    face = x + entrada.tp / 1000.
    return _cena_complementar("Perfis e chapa da ligação", [
        cena_3d.BarraCena("Pilar", (0., 0., -2 * altura), (0., 0., 2 * altura), _secao_i(p), alma=(1., 0., 0.)),
        cena_3d.BarraCena("Viga", (face, 0., 0.), (face + 4 * altura, 0., 0.), _secao_i(v), alma=(0., 0., 1.)),
    ], [cena_3d.PainelCena("Chapa", ((x, -largura, inf), (x, largura, inf),
                                    (x, largura, altura), (x, -largura, altura)))])


def _rigida_4es(pedido: Ligacao4ES) -> Calculo:
    from dataclasses import replace

    e = replace(pedido.ligacao, simetrica=True, solda_mesa=ligacao_rigida.PENETRACAO)
    v, p = e.viga.perfil(), e.pilar.perfil()
    aco = perfil_i.ACOS
    nomes = (e.aco_viga, e.aco_pilar, e.aco_chapa, pedido.aco_enrijecedor)
    if any(nome not in aco for nome in nomes):
        raise ValueError("Selecione os aços da ligação no catálogo.")
    esp = pedido.espessura_enrijecedor_mm
    comprimento = pedido.comprimento_enrijecedor_mm
    altura = e.pfo + e.de
    en = enrijecedor_4es
    furo = bolted_connection.dados_parafuso(e.diametro)["d_h"]
    if e.g <= max(v.tw, esp) + furo:
        raise ValueError("O gabarito deve deixar os furos fora da alma e do enrijecedor.")
    if min(e.bp - e.g, p.bf - e.g) <= furo or min(e.pfo, e.pfi, e.de) <= furo / 2:
        raise ValueError("Confira a folga dos furos na chapa e na mesa do pilar.")
    entrada = en.EntradaEnrijecedor(v.tw, aco[e.aco_viga][0], aco[pedido.aco_enrijecedor][0], esp, altura)
    chapa = en.Chapa4ES(e.bp, e.g, e.pfo, e.pfi, e.de, v.d, v.tf, e.tp, aco[e.aco_chapa][0], e.M)
    linhas = [
        en.verificar_comprimento(altura, comprimento), *en.verificar(entrada), en.verificar_chapa(chapa),
        *en.verificar_parafusos(chapa, e.diametro, e.grau, e.V, e.rosca_no_plano),
        en.verificar_contato_chapa_simetrica(chapa, e.diametro, aco[e.aco_chapa][1], e.V),
        *en.verificar_pilar_sem_continuidade(e), *en.verificar_soldas_viga(e),
        en.verificar_contato_pilar(chapa, e.diametro, p.tf, aco[e.aco_pilar][1], pedido.borda_mesa_pilar_mm, e.V),
    ]
    vistas = [dr.vista_chapa(e, esp_enrijecedor=esp), desenho_4es.vista_lateral(altura, comprimento, e.tp, v.tf)]
    registro = verificacao_modulo.registro_padrao(
        modulo_id="ligacao_rigida", modulo_titulo="Ligação rígida viga–pilar", titulo="Chapa de extremidade 4ES",
        grupos=[verificacao_modulo.Grupo("Verificações 4ES", linhas)], entradas=serializar(pedido),
        metodo="Verificações da chapa estendida com enrijecedor", premissas=(),
        referencias=ligacao_rigida.REFERENCIAS, objeto="A ligação 4ES",
    )
    cena = _cena_rigida(e)
    return Calculo(_com_cena(verificacao_modulo.com_desenhos(registro, vistas), cena), linhas,
                   vistas=[editavel(nome, vista) for nome, vista in zip(("steel.chapa", "steel.enrijecedor"), vistas,
                                                                        strict=True)], cena=cena)


def _tubular(entrada: Any) -> Calculo:
    r = nos_tubulares.calcular(entrada)
    vista = dn.elevacao(entrada)
    registro = verificacao_modulo.com_desenhos(nos_tubulares.registro(r), [vista])
    cena = _cena_tubular(entrada)
    return Calculo(_com_cena(registro, cena), verificacao_modulo.decisivas(r.grupos),
                   vistas=[editavel("steel.elevacao", vista)], cena=cena)


def _cena_tubular(e: Any) -> Any:
    nt = nos_tubulares
    circular = e.forma == nt.CIRCULAR
    forma = cena_3d.FORMA_TUBO_CIRCULAR if circular else cena_3d.FORMA_TUBO_RETANGULAR

    def secao(t: Any) -> Any:
        altura = t.b if circular else t.h
        return cena_3d.Secao(forma, altura / 1000., t.b / 1000., t.t / 1000., t.t / 1000.)

    banzo = secao(e.banzo)
    comprimento = 2.3 * banzo.d
    dist = e.g / 2000.
    ramos = [(e.diagonal1, e.theta1, 0., 1., 1.)]
    if e.tipo == nt.NO_K:
        ramos = [(e.diagonal1, e.theta1, -dist, -1., 1.), (e.diagonal2, e.theta2, dist, 1., 1.)]
    elif e.tipo == nt.NO_X:
        ramos.append((e.diagonal1, e.theta1, 0., -1., -1.))
    barras = [cena_3d.BarraCena("Banzo", (-2 * comprimento - dist, 0., 0.),
                               (2 * comprimento + dist, 0., 0.), banzo)]
    for i, (tubo, angulo, x, dx, dz) in enumerate(ramos, 1):
        angulo = radians(angulo)
        z = dz * banzo.d / 2.
        fim = (x + dx * comprimento * cos(angulo), 0., z + dz * comprimento * sin(angulo))
        barras.append(cena_3d.BarraCena(f"Diagonal {i}", (x, 0., z), fim, secao(tubo), cor="#287969"))
    return _cena_complementar("Eixos e perfis do nó tubular", barras)


def _contraventamento(entrada: Any, dimensionar: bool = False) -> Calculo:
    adotado = cd.dimensionar_ligacao(entrada) if dimensionar else None
    r = adotado.resultado if adotado else cl.calcular_ligacao(entrada)
    extras = [Tabela(titulo="steel.dimensoes", colunas=["steel.item"],
                    linhas=[[linha] for linha in adotado.passos])] if adotado else []
    vista = desenho_ligacao_contraventamento.desenho(r)
    return Calculo(cr.registro_ligacao(r), r.verificacoes, tabelas=extras,
                   vistas=[editavel("steel.chapa", vista)])


@dataclass(frozen=True)
class EntradaDaBase(bp.EntradaBase):  # type: ignore[misc]
    """A base do original e, do Studio, os pés do modelo que usam esta placa (o nome de Reações nas
    bases: um pé ou os da placa padronizada) e o memorial com a tabela de todas as combinações."""

    pes: tuple[str, ...] = ()
    combinacoes_completas: bool = False


def _rotulo_do_pe(nome: str) -> str:
    return nome.split(placa_base_pilares.SEPARADOR_DO_PE, 1)[0]


def _pct(valor: float | None) -> str:
    return f"{100 * valor:.0f} %" if valor is not None and isfinite(valor) else "—"


def _mm(valor: float | None, casas: int = 1) -> str:
    return "—" if valor is None else f"{valor:.{casas}f}".replace(".", ",")


def _registro_da_base(r: Any, e: EntradaDaBase) -> dict[str, Any]:
    """O registro do original, com o pé (ou os pés da placa padronizada) no título e nas entradas
    e, na padronizada, o quadro pé a pé no memorial (a mesma placa em cada pé)."""
    pes = list(e.pes)
    contexto: dict[str, Any] = {}
    if len(pes) > 1:
        contexto = {"pés_com_esta_placa": "; ".join(pes)}
    elif pes:
        contexto = {"pé": pes[0]}
    registro: dict[str, Any] = bp.registro_base(r, contexto=contexto, combinacoes_completas=e.combinacoes_completas)
    if len(pes) > 1:
        rotulos = [_rotulo_do_pe(n) for n in pes]
        registro["titulo"] = f"{registro.get('titulo', '')} — {len(pes)} pés ({', '.join(rotulos)})"
    elif pes:
        registro["titulo"] = f"{registro.get('titulo', '')} — {pes[0]}"
    if len(pes) > 1 and r.envoltoria:
        pilares = {_rotulo_do_pe(n): n.split(placa_base_pilares.SEPARADOR_DO_PE, 1)[-1].removeprefix("pilar ")
                   for n in pes}
        resumo = placa_base_pilares.resumo_por_pe(r)
        linhas = [[p.pe, pilares.get(p.pe, "—") if p.pe in pilares and pilares[p.pe] != p.pe else "—",
                   p.situacao, _pct(p.aproveitamento), p.combinacao, p.governa or "—", _mm(p.t_p_min_mm)]
                  for p in resumo]
        reprovados = [p.pe for p in resumo if p.status == "NÃO OK"]
        quadro = {
            "legenda": PE_A_PE
            + (f" (não passa em {', '.join(reprovados)})" if reprovados else ""),
            "cabecalhos": ["Pé", "Pilar", "Situação", "Aproveitamento", "Combinação que manda", "Governa",
                           "t_p,min (mm)"],
            "linhas": linhas,
        }
        registro.setdefault("resultados", {}).setdefault("tabelas_memorial", []).insert(0, quadro)
    return registro


def _indicadores_da_base(r: Any) -> list[tuple[str, str]]:
    e = r.entrada
    caso = r.caso + (f" — «{r.combinacao_governante}»" if r.envoltoria else "")
    espessura = (f"{_mm(r.t_p_min, 2)} mm (adotada {_mm(e.t_placa_mm)} mm)" if r.equilibrio_valido
                 else "indeterminada (sem equilíbrio)")
    saida = [("steel.baseStatus", r.situacao), ("steel.baseCase", caso),
             ("steel.baseUtilization", _pct(r.aproveitamento_maximo)), ("steel.baseMinThickness", espessura)]
    if r.governante is not None:
        saida.append(("steel.baseGoverns", r.governante.nome))
    return saida


def _dispensaveis(r: Any) -> list[str]:
    return list(dict.fromkeys(v.nome for v in r.verificacoes if bp.dispensavel(v) or bp.dispensada(v)))


def _base(entrada: Any) -> Calculo:
    r = bp.calcular(entrada)
    registro = _registro_da_base(r, entrada)
    # Na tela, o pé a pé vem logo depois do resumo, como no original (no memorial, abre as tabelas).
    pe_a_pe = [Tabela(titulo=q["legenda"], colunas=q["cabecalhos"], linhas=serializar(q["linhas"]))
               for q in registro["resultados"].get("tabelas_memorial", [])[:1] if q["legenda"].startswith(PE_A_PE)]
    contas = desenho_placa_base_contas.figuras_das_contas(r)
    visuais = [desenho_placa_base.figura_da_base(r), *(i for grupo in contas.values() for i in grupo)]
    return Calculo(
        registro, r.verificacoes, tabelas=pe_a_pe, imagens=[imagem(i) for i in visuais],
        arquivos={"memorial_placa_de_base.pdf": lambda: bp.memorial_da_base(
            r, formato="pdf", registro_preparado=registro)},
        indicadores=_indicadores_da_base(r), dispensaveis=_dispensaveis(r),
    )


def base_mais_leve(entrada: EntradaDaBase) -> s.BaseMaisLeve:
    """A busca do original (todas as combinações, e todos os pés da placa padronizada): para cada
    chumbador, a primeira espessura comercial que passa; vale a placa de menor massa."""
    atual = bp.calcular(entrada)
    leve, historico = bp.buscar_base_mais_leve(entrada)
    tentativas = [s.TentativaDaBase(chumbador=c.chumbador, espessura_mm=c.espessura_mm, status=c.status,
                                    aproveitamento=c.aproveitamento if c.aproveitamento is None
                                    or isfinite(c.aproveitamento) else None, pendencias=list(c.motivos))
                  for c in historico]
    if leve is None:
        return s.BaseMaisLeve(encontrada=False, massa_atual_kg=round(atual.massa_da_placa_kg, 2), tentativas=tentativas)
    g, e = leve.geometria, leve.entrada
    adotar: dict[str, Any] = {}
    if e.chumbador != entrada.chumbador:
        adotar["chumbador"] = e.chumbador
        if entrada.por_formula:
            adotar["d_f_mm"] = 0.0  # o furo informado era do outro diâmetro
    if e.t_placa_mm != entrada.t_placa_mm:
        adotar["t_placa_mm"] = e.t_placa_mm
    descricao = (f"Ø {bp.nome_do_chumbador(e)} com placa {g.lx:.0f} × {g.ly:.0f} × {_mm(e.t_placa_mm)} mm — "
                 f"{_mm(leve.massa_da_placa_kg)} kg (a atual: {_mm(atual.massa_da_placa_kg)} kg), aproveitamento "
                 f"{_pct(leve.aproveitamento_maximo)}.")
    return s.BaseMaisLeve(
        encontrada=True, descricao=descricao, chumbador=bp.nome_do_chumbador(e), comprimento_mm=round(g.lx, 1),
        largura_mm=round(g.ly, 1), espessura_mm=e.t_placa_mm, adotar=adotar, massa_kg=round(leve.massa_da_placa_kg, 2),
        massa_atual_kg=round(atual.massa_da_placa_kg, 2), aproveitamento=leve.aproveitamento_maximo,
        tentativas=tentativas,
    )


def _base_flexivel(entrada: Any) -> Calculo:
    r = bp.calcular(entrada)
    if not r.equilibrio_valido:
        raise ValueError("A combinação precisa ter equilíbrio para comparar as placas.")
    flexivel = placa_flexivel.placa_flexivel(r)
    r0 = _registro_da_base(r, entrada)
    tabela = _quadro("steel.flexCompare", placa_flexivel.comparacao_com_a_rigida(r, flexivel))
    r0["resultados"].setdefault("tabelas_memorial", []).append({
        "legenda": "Comparação com a placa deformável", "cabecalhos": tabela.colunas, "linhas": tabela.linhas,
    })
    figura = desenho_placa_base_contas.figura_da_placa_flexivel(r, flexivel)
    return Calculo(r0, r.verificacoes, imagens=[imagem(desenho_placa_base.figura_da_base(r)), imagem(figura)])


def _quadro(titulo: str, linhas: Sequence[Mapping[str, Any]]) -> Tabela:
    chaves = list(dict.fromkeys(chave for linha in linhas for chave in linha))
    return Tabela(titulo=titulo, colunas=chaves, linhas=[[serializar(linha.get(k)) for k in chaves] for linha in linhas])


def _fadiga(entrada: Any) -> Calculo:
    erros = fadiga_estrutural.validar(entrada)
    if erros:
        raise ValueError(" ".join(erros))
    r = fadiga_estrutural.calcular(entrada)
    registro = fadiga_estrutural.registro(r)
    graficos = record_charts.grafico_da_fadiga(registro["resultados"].get("grafico_fadiga"))
    tabela = Tabela(titulo="steel.ciclos", colunas=["steel.item", "steel.valor"],
                    linhas=[["steel.vidaUtil", entrada.N], ["f_y (MPa)", r.fy]])
    return Calculo(registro, verificacao_modulo.decisivas(r.grupos),
                   tabelas=[tabela], imagens=[imagem(figura) for figura, _ in graficos])


def _incendio(entrada: Any) -> Calculo:
    erros = incendio.validar(entrada)
    if erros:
        raise ValueError(" ".join(erros))
    r = incendio.calcular(entrada)
    registro = incendio.registro(r)
    graficos = record_charts.graficos_do_incendio(registro["resultados"].get("grafico_incendio"))
    tabela = Tabela(titulo="steel.resistenciaFogo", colunas=["steel.item", "steel.valor"], linhas=[
        ["steel.temperaturaAco", r.theta], ["k_y,θ", r.ky], ["k_E,θ", r.kE], ["u/A (m⁻¹)", r.u_A],
    ])
    return Calculo(registro, verificacao_modulo.decisivas(r.grupos),
                   tabelas=[tabela], imagens=[imagem(figura) for figura, _ in graficos])


def _perfil_no() -> Any:
    return cc.PerfilDoNo("Perfil I", 400., 8., 13., 180., 24., 345., 1_070_000., 189_000_000.)


MODOS: dict[str, dict[str, Modo]] = {
    "ligacoes_estruturais": {
        "chapa_simples": Modo("steel.chapa_simples", ligacoes.EntradaChapaSimples(), _ligacao),
        "cantoneira_dupla": Modo("steel.cantoneira_dupla", ligacoes.EntradaCantoneiraDupla(), _ligacao),
        "barra_parafusada": Modo("steel.barra_parafusada", ligacao_barra_parafusada.EntradaBarraParafusada(), _ligacao),
        "chapa_cabeca": Modo("steel.chapa_cabeca", ligacao_chapa_de_cabeca.EntradaChapaDeCabeca(), _ligacao),
        "perfil_frio": Modo("steel.perfil_frio", ligacoes.EntradaPerfilFrio(), _ligacao),
        "solda": Modo("steel.solda", ligacoes.EntradaSolda(), _ligacao),
        "barra_soldada": Modo("steel.barra_soldada", ligacoes_soldadas.EntradaBarraSoldada(), _ligacao),
        "chapa_apoio": Modo("steel.chapa_apoio", ligacoes_soldadas.EntradaChapaNoApoio(), _ligacao),
        "contorno": Modo("steel.contorno", ligacao_contorno.EntradaPerfilNoContorno(), _ligacao),
    },
    "projeto_parafusos": {
        "mecanico": Modo("steel.mecanico", JuntaMecanica(), _parafusos,
                         {"rosca": list(bd.ROSCAS_METRICAS), "classe": list(bd.CLASSES_PARAFUSO)}),
        "estrutural": Modo("steel.estrutural", bj.EntradaLigacao(), _parafusos_estruturais),
    },
    "emenda_pilar": {"verificar": Modo("steel.verificar", EntradaDaEmenda(), _emenda)},
    "ligacao_rigida": {
        "verificar": Modo("4E", ligacao_rigida.EntradaRigida(), _rigida),
        "enrijecida": Modo("4ES", Ligacao4ES(), _rigida_4es),
    },
    "nos_tubulares": {"verificar": Modo("steel.verificar", nos_tubulares.EntradaNo(), _tubular, {
        "forma": list(nos_tubulares.FORMAS), "tipo": list(nos_tubulares.TIPOS),
        "aco_banzo": list(nos_tubulares.ACOS_TUBOS), "aco_diagonais": list(nos_tubulares.ACOS_TUBOS),
    })},
    "ligacao_contraventamento": {
        "verificar": Modo("steel.verificar", cl.EntradaLigacao(_perfil_no(), _perfil_no()), _contraventamento),
        "dimensionar": Modo("steel.dimensionar", cl.EntradaLigacao(_perfil_no(), _perfil_no()),
                             lambda entrada: _contraventamento(entrada, dimensionar=True)),
    },
    "placa_de_base": {
        "verificar": Modo("steel.verificar", EntradaDaBase(), _base, {
            "tipo": list(bp.TIPOS), "cortante": list(bp.CORTANTES), "ancoragem": list(bp.ANCORAGENS),
        }),
        "flexivel": Modo("steel.flexCompare", EntradaDaBase(), _base_flexivel, {
            "tipo": list(bp.TIPOS), "cortante": list(bp.CORTANTES), "ancoragem": list(bp.ANCORAGENS),
        }),
    },
    "fadiga_estrutural": {"verificar": Modo(
        "steel.verificar", fadiga_estrutural.EntradaFadiga(), _fadiga,
        {"caso": list(fadiga_estrutural.ROTULOS)},
    )},
    "incendio": {"verificar": Modo(
        "steel.verificar", incendio.EntradaIncendio(), _incendio,
        {"elemento": list(incendio.ELEMENTOS), "familia": list(perfil_i.FAMILIAS),
         "exposicao": list(incendio.EXPOSICOES), "protecao": list(incendio.PROTECOES),
         "ocupacao": list(incendio.OCUPACOES)},
        {"protecao": {nome: {"lambda_m": lam, "rho_m": rho, "c_m": calor}
                      for nome, (lam, rho, calor) in incendio.PROTECOES.items()}},
    )},
}


def _verificar_barras(ferramenta: str, entrada: Any) -> Calculo:
    r = barras_vigas.executar(ferramenta, entrada)
    calculo = Calculo(
        r.registro, r.linhas, imagens=[desenho(objeto.titulo, objeto) for objeto in r.desenhos], cena=r.cena,
        arquivos=r.arquivos, apresentacao=r.apresentacao, indicadores=r.indicadores, imagens_png=r.png,
        forcas_para_chapa=r.forcas_para_chapa, desenhos=r.desenhos, cotas_do_esqueleto=r.cotas_do_esqueleto,
    )
    if nome_pdf := barras_vigas.MEMORIAIS_PDF.get(ferramenta):
        calculo.arquivos[nome_pdf] = lambda: verificacao_modulo.memorial(
            serializar(calculo.registro), formato="pdf", nome_padrao=calculo.registro["modulo"],
        )
    return calculo


def _barra_isolada(entrada: estruturas_aco.Barra) -> Calculo:
    registro, linhas = estruturas_aco.verificar_barra(entrada)
    secao = figura_da_secao(column_buckling.secao_de_perfil(section_catalog.obter_perfil(entrada.perfil)))
    return Calculo(registro, linhas, imagens=[(entrada.perfil, _sem_a_linha_do_titulo(secao))])


def _sem_a_linha_do_titulo(figura: Any) -> str:
    """A seção sem a primeira linha, "Seção da coluna — …": aqui a barra pode ser uma viga ou uma diagonal."""
    with Image.open(BytesIO(figura.png)) as inteira:
        pontos = np.asarray(inteira.convert("L"))
        com_tinta = (pontos != pontos[0, 0]).any(axis=1)
        inicio = int(com_tinta.argmax())  # onde a linha do título começa
        fim = inicio + int((~com_tinta[inicio:]).argmax())  # e onde volta o fundo
        saida = BytesIO()
        inteira.crop((0, fim, inteira.width, inteira.height)).save(saida, "PNG")
    return "data:image/png;base64," + b64encode(saida.getvalue()).decode("ascii")


def _estrutura_plana(entrada: estruturas_aco.Trelica | estruturas_aco.Portico) -> Calculo:
    registro, linhas, figura = estruturas_aco.analisar(entrada)
    tabelas = registro["resultados"]["tabelas_memorial"]
    nomes = ("deslocamentos", "reacoes", "esforcos")
    arquivos: dict[str, Callable[[], bytes]] = {
        f"estrutura_aco_2d_{nome}.csv": partial(_csv_estrutura_plana, tabela)
        for nome, tabela in zip(nomes, tabelas, strict=True)
    }
    return Calculo(registro, linhas, imagens=[desenho(figura.titulo, figura)], arquivos=arquivos)


def _csv_estrutura_plana(tabela: Mapping[str, Any]) -> bytes:
    def em_kilo(coluna: str) -> tuple[str, float]:
        if coluna.endswith("_Nmm"):
            return coluna.removesuffix("_Nmm") + "_kNm", 1e6
        if coluna.endswith("_N"):
            return coluna.removesuffix("_N") + "_kN", 1e3
        return coluna, 1.0

    colunas, fatores = zip(*(em_kilo(coluna) for coluna in tabela["cabecalhos"]), strict=True)
    texto = StringIO(newline="")
    saida = writer(texto, lineterminator="\n")
    saida.writerow(colunas)
    saida.writerows(
        [valor / fator if fator != 1.0 else valor for valor, fator in zip(linha, fatores, strict=True)]
        for linha in tabela["linhas"]
    )
    return texto.getvalue().encode("utf-8-sig")


MODOS.update({
    ferramenta: {"verificar": Modo("steel.verificar", spec.entrada, partial(_verificar_barras, ferramenta), spec.opcoes)}
    for ferramenta, spec in barras_vigas.VERIFICACOES.items()
})
MODOS["estruturas_aco"] = {
    "barra": Modo("steel.member", estruturas_aco.Barra(), _barra_isolada),
    "trelica": Modo("steel.truss2d", estruturas_aco.Trelica(), _estrutura_plana),
    "portico": Modo("steel.frame2d", estruturas_aco.Portico(), _estrutura_plana),
}


def _modo(ferramenta: str, modo: str) -> Modo:
    configuracao = MODOS.get(ferramenta, {}).get(modo)
    if configuracao is None:
        raise ValueError("Selecione um modo disponível para esta ferramenta.")
    return configuracao


def catalogo(ferramenta: str) -> list[s.ModoDaVerificacao]:
    perfis = list(section_catalog.listar_perfis())
    acos = list(perfil_i.ACOS)
    padrao = {
        "perfil": perfis, "perfil_superior": perfis, "perfil_inferior": perfis, "viga": perfis, "pilar": perfis,
        "aco": acos, "aco_viga": acos, "aco_pilar": acos, "aco_chapa": acos, "aco_perfis": acos,
        "aco_talas": acos, "aco_enrijecedor": acos,
        "apoio": list(ligacoes.APOIOS), "arranjo": list(ligacoes.ARRANJOS),
        "norma": list(ligacoes.NORMAS_ROTULOS),
    }
    proprias = opcoes_das_ligacoes().get(ferramenta, {})
    return [s.ModoDaVerificacao(
        modo=chave, titulo=modo.titulo, entrada=serializar(modo.padrao),
        esquema=TypeAdapter(type(modo.padrao)).json_schema(), opcoes={**padrao, **modo.opcoes, **proprias.get(chave, {})},
        predefinicoes=modo.predefinicoes,
    ) for chave, modo in MODOS[ferramenta].items()]


def entrada_validada(ferramenta: str, pedido: s.PedidoDaVerificacaoMetalica) -> Any:
    modo = _modo(ferramenta, pedido.modo)
    return TypeAdapter(type(modo.padrao)).validate_python({**serializar(modo.padrao), **pedido.entrada})


def executar(ferramenta: str, pedido: s.PedidoDaVerificacaoMetalica) -> Calculo:
    modo = _modo(ferramenta, pedido.modo)
    entrada = entrada_validada(ferramenta, pedido)
    calculo = modo.calcular(entrada)
    calculo.registro["capacidade_id"] = f"metalica.{ferramenta}"
    return calculo


def apresentar(calculo: Calculo) -> s.ResultadoDaVerificacaoMetalica:
    r = calculo.registro
    dados = r.get("resultados", {})
    tabelas = list(calculo.tabelas)
    linhas = serializar(verificacao.linhas_para_registro(calculo.linhas))
    if linhas:
        colunas = list(dict.fromkeys(k for linha in linhas for k in linha))
        tabelas.append(Tabela(titulo="steel.verificacoes", colunas=colunas,
                              linhas=[[linha.get(c) for c in colunas] for linha in linhas]))
    na_tela = {tabela.titulo for tabela in tabelas}
    tabelas += [
        Tabela(titulo=tabela["legenda"], colunas=tabela["cabecalhos"], linhas=serializar(tabela["linhas"]))
        for tabela in dados.get("tabelas_memorial", [])
        if {"legenda", "cabecalhos", "linhas"} <= tabela.keys() and tabela["legenda"] not in na_tela
    ]
    valores = [[chave, serializar(v)] for chave, v in dados.items() if isinstance(v, (int, float, str))]
    if valores:
        tabelas.insert(0, Tabela(titulo="steel.resumo", colunas=["steel.item", "steel.valor"], linhas=valores))
    return s.ResultadoDaVerificacaoMetalica(
        status=str(r.get("status", "")), resumo=str(r.get("resumo", "")),
        aproveitamento=serializar(verificacao_modulo.utilizacao_maxima(calculo.linhas)),
        tabelas=tabelas, avisos=[str(a) for a in r.get("alertas", [])],
        imagens=[*calculo.imagens, *(imagem(figura) for figura in calculo.imagens_png())],
        vistas=[s.DesenhoDaVerificacao(titulo=titulo, desenho=d) for titulo, d in calculo.vistas],
        cena=cenas.preparar(calculo.cena) if calculo.cena else None,
        arquivos=list(calculo.arquivos), indicadores=calculo.indicadores, forcas_para_chapa=calculo.forcas_para_chapa,
        desenhos=[cena_3d.desenho_para_dicionario(objeto) for objeto in calculo.desenhos],
        cotas_do_esqueleto=calculo.cotas_do_esqueleto, dispensaveis=calculo.dispensaveis,
        resultado_padrao=padrao.resultado(calculo.apresentacao) if calculo.apresentacao else None,
    )


def csv(calculo: Calculo) -> bytes:
    dados = cast(bytes, verificacao.csv_verificacoes(calculo.linhas))
    if calculo.registro.get("modulo_id") != "estruturas_aco":
        return dados
    tabelas = calculo.registro.get("resultados", {}).get("tabelas_memorial", [])
    if not tabelas:
        return dados
    arquivo = StringIO(newline="")
    if calculo.linhas:
        arquivo.write(dados.decode("utf-8-sig"))
    saida = writer(arquivo, delimiter=";")
    for tabela in tabelas:
        saida.writerow([])
        saida.writerow([tabela["legenda"]])
        saida.writerow(tabela["cabecalhos"])
        saida.writerows(tabela["linhas"])
    return arquivo.getvalue().encode("utf-8-sig")


def repasses(ferramenta: str, projeto: Mapping[str, Any]) -> list[s.Repasse]:
    if ferramenta == "placa_de_base":
        return repasses_da_base(projeto)
    if ferramenta == "emenda_pilar":
        return repasses_da_emenda(projeto)
    return []


def _campos_da_emenda(entrada: ep.EntradaEmenda) -> dict[str, Any]:
    dados = serializar(entrada)
    return {k: dados[k] for k in emendas_padronizadas.CAMPOS_DO_MODELO}


def repasses_da_emenda(projeto: Mapping[str, Any]) -> list[s.Repasse]:
    """As emendas do modelo (Robot ou SolidWorks) para a Emenda de pilar, em cada família de
    combinações últimas que o modelo tem: uma emenda de cada vez ou a emenda padronizada (a mesma
    tala em todas as emendas com o mesmo par de perfis, como no original). A chave do ELU normal é
    a da emenda, como antes."""
    padrao = ep.EntradaEmenda()
    saida: list[s.Repasse] = []
    for estado in load_combinations.COMBINACOES_ULTIMAS:
        normal = estado == load_combinations.ELU_NORMAL
        emendas = emendas_padronizadas.emendas_do_projeto(projeto, [estado], padrao)
        if not normal and not emendas.com_entrada:
            continue  # o modelo não tem esta família de combinações
        sufixo = "" if normal else f"|{estado}"
        rotulo = "" if normal else f" · {estado}"
        for m in emendas.montadas:
            saida.append(s.Repasse(
                chave=m.emenda.chave + sufixo, titulo=m.emenda.nome + rotulo,
                motivo="" if m.entrada is not None else m.motivo or "A emenda não tem perfis e esforços.",
                campos=_campos_da_emenda(m.entrada) if m.entrada is not None else {},
                detalhes={"tipo": "emenda", "estado": estado, "origem": emendas.origem},
            ))
        for grupo in emendas_padronizadas.agrupar(emendas.montadas):
            envoltoria = emendas_padronizadas.entrada_do_grupo(grupo, padrao)
            try:
                sugestao: ep.Sugestao | None = ep.sugerir_talas(envoltoria)
            except ValueError:
                sugestao = None
            talas = serializar(emendas_padronizadas.talas(sugestao.entrada)) if sugestao and sugestao.cabe else {}
            saida.append(s.Repasse(
                chave=PADRONIZADA + grupo.chave + sufixo,
                titulo=f"Padronizada: {grupo.perfis} — {len(grupo.montadas)} emendas{rotulo}",
                campos={**_campos_da_emenda(envoltoria), "emendas_do_grupo": [
                    {"nome": m.emenda.nome, **_campos_da_emenda(m.entrada)}
                    for m in grupo.montadas if m.entrada is not None]},
                detalhes={"tipo": "padronizada", "estado": estado, "origem": emendas.origem,
                          "perfis": grupo.perfis, "perfil_superior": grupo.perfil_superior,
                          "perfil_inferior": grupo.perfil_inferior, "emendas": [m.emenda.nome for m in grupo.montadas],
                          "talas_sugeridas": talas},
            ))
    return saida


#: A placa padronizada: a chave do repasse com o perfil dos pilares.
PADRONIZADA = "padronizada:"


def _casos(base: Any, com_o_pe: bool = False) -> list[dict[str, Any]]:
    linhas = base.casos_com_o_pe() if com_o_pe else base.casos
    return [serializar(bp.caso_de_dicionario(c)) for c in linhas]


def _do_pe(base: Any) -> dict[str, Any]:
    normais = [float(c["n_sd_kN"]) for c in base.casos]
    return {"pe": base.pe, "nome": base.nome, "pilar": base.pilar, "perfil": base.perfil, "combinacoes": len(base.casos),
            "n_max_kN": round(max(normais), 2) if normais else None,
            "n_min_kN": round(min(normais), 2) if normais else None, "motivo": base.motivo}


def repasses_da_base(projeto: Mapping[str, Any]) -> list[s.Repasse]:
    """Os pés do modelo para a placa de base, em cada família de combinações últimas que o modelo
    tem: um pé de cada vez ou a placa padronizada (a mesma placa em todos os pés com o mesmo perfil
    de pilar, como no original). A chave do ELU normal é o nome do pé, como antes."""
    catalogo = set(bp.perfis_do_pilar())
    saida: list[s.Repasse] = []
    for estado in load_combinations.COMBINACOES_ULTIMAS:
        bases = placa_base_pilares.bases_do_projeto(projeto, estado)
        normal = estado == load_combinations.ELU_NORMAL
        if not normal and not any(b.casos for b in bases):
            continue  # o modelo não tem esta família de combinações
        sufixo = "" if normal else f"|{estado}"
        for b in bases:
            motivo = b.motivo or ("" if b.perfil and b.casos else "O pé precisa de perfil e combinações de cálculo.")
            saida.append(s.Repasse(
                chave=b.pe + sufixo, titulo=b.nome, motivo=motivo,
                campos={"perfil": b.perfil, "casos": _casos(b), "pes": [b.nome]},
                detalhes={"tipo": "pe", "estado": estado, **_do_pe(b)},
            ))
        com_casos = [b for b in bases if b.casos and b.perfil in catalogo]
        fora = [_do_pe(b) | {"motivo": b.motivo or (f"perfil {b.perfil} fora do catálogo" if b.perfil
                                                    else "perfil não informado")}
                for b in bases if b not in com_casos]
        for perfil in sorted({b.perfil for b in com_casos}):
            pes = [b for b in com_casos if b.perfil == perfil]
            saida.append(s.Repasse(
                chave=PADRONIZADA + perfil + sufixo, titulo=f"{perfil} — {len(pes)} pés",
                campos={"perfil": perfil, "casos": [c for b in pes for c in _casos(b, com_o_pe=True)],
                        "pes": [b.nome for b in pes]},
                detalhes={"tipo": "padronizada", "estado": estado, "perfil": perfil,
                          "pes": [_do_pe(b) for b in pes], "fora": fora},
            ))
    return saida
