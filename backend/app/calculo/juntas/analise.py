"""Motor da junta aparafusada: snapshot da junta → ``ResultadoDaJunta``, puro e determinístico.

Pipeline: validar → normalizar → geometria → rigidez → pré-carga → distribuir cargas → estado de
contato → verificações → agregar. Nada aqui depende da interface. Unidades: N, mm, MPa, N·mm.

Regra que vale em tudo: resultado incompleto ou fora de domínio nunca recebe aprovação. A conclusão
``APROVADO`` exige todas as verificações obrigatórias calculadas e aprovadas.
"""

import hashlib
import json
from dataclasses import dataclass
from math import atan2, ceil, degrees, hypot, inf, sqrt
from typing import Any

from app.calculo.juntas import axial, catalogo, contato, fadiga, grupo, pretensao, rigidez
from app.schemas import juntas as s

VERSAO_DO_MOTOR = "1.0.0"
METODO = "Analítico (Shigley, Elementos de Máquinas, cap. 8) e resistência dos materiais"
REFERENCIAS = [
    "Shigley, Elementos de Máquinas, cap. 8, pp. 421–469 (parafusos.pdf).",
    "Rigidez dos membros: troncos de cone (eq. 8-20) com semiângulo de 30°; ajuste empírico (eq. 8-23, tab. 8-8).",
    "Pré-carga, torque, tração e separação: eqs. 8-24 a 8-31; fadiga: eqs. 8-34 a 8-48; "
    "cisalhamento e grupo: eqs. 8-49 a 8-54.",
]
_EPS = 1e-9
_UTIL_MAXIMA = 1e6  # capacidade nula: utilização enorme, mas finita (o JSON não leva infinito)


@dataclass
class _Linha:
    util: float
    parafuso: str
    caso: str
    demanda: float
    capacidade: float
    fs: float
    extras: dict[str, float | str]


def _fs(capacidade: float, demanda: float) -> float:
    return inf if demanda <= 0 else capacidade / demanda


def _num(x: float | None) -> float | None:
    if x is None or x != x or x in (inf, -inf):
        return None
    return float(x)


def _verificacao(
    id_: str, grupo_: str, titulo: str, linha: _Linha | None, unidade: str, req: float, equacao: str,
    referencia: str, hipoteses: list[str] | None = None, obrigatoria: bool = True, aviso: str = "",
    detalhes: dict[str, Any] | None = None,
) -> s.Verificacao:
    if linha is None:
        return s.Verificacao(
            id=id_, grupo=grupo_, titulo=titulo, status="NOT_APPLICABLE", obrigatoria=False, unidade=unidade,
            equacao=equacao, referencia=referencia, hipoteses=hipoteses or [], aviso=aviso or "Sem demanda.",
        )
    util = linha.util
    return s.Verificacao(
        id=id_, grupo=grupo_, titulo=titulo, status="PASS" if util <= 1 + _EPS else "FAIL",
        obrigatoria=obrigatoria, parafuso=linha.parafuso, caso=linha.caso, demanda=_num(linha.demanda),
        capacidade=_num(linha.capacidade), unidade=unidade, utilizacao=_num(util), fs=_num(linha.fs),
        fs_requerido=req, equacao=equacao, referencia=referencia, hipoteses=hipoteses or [], aviso=aviso,
        detalhes={**(detalhes or {}), **{k: v for k, v in linha.extras.items()}},
    )


def _ausente(id_: str, grupo_: str, titulo: str, motivo: str, *, obrigatoria: bool = True,
             status: str = "NOT_EVALUATED", equacao: str = "", referencia: str = "") -> s.Verificacao:
    return s.Verificacao(
        id=id_, grupo=grupo_, titulo=titulo, status=status, obrigatoria=obrigatoria, aviso=motivo,  # type: ignore[arg-type]
        equacao=equacao, referencia=referencia,
    )


def _pior(linhas: list[_Linha]) -> _Linha | None:
    return max(linhas, key=lambda x: x.util) if linhas else None


def _linha(demanda: float, capacidade: float, req: float, parafuso: str, caso: str,
           **extras: float | str) -> _Linha:
    fs = _fs(capacidade, demanda)
    util = 0.0 if fs == inf else (_UTIL_MAXIMA if fs <= 0 else min(req / fs, _UTIL_MAXIMA))
    return _Linha(util, parafuso, caso, demanda, capacidade, fs, dict(extras))


def _hash(junta: s.Junta) -> str:
    texto = json.dumps(junta.model_dump(mode="json"), sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(texto.encode()).hexdigest()


def _bloqueado(junta: s.Junta, motivos: list[str]) -> s.ResultadoDaJunta:
    return s.ResultadoDaJunta(
        conclusao="BLOQUEADO", resumo="Cálculo bloqueado: " + motivos[0], bloqueios=motivos,
        referencias=REFERENCIAS, motor={"versao": VERSAO_DO_MOTOR, "metodo": METODO}, hash_entrada=_hash(junta),
    )


def _arredondar_comprimento(familia: str, valor: float) -> float:
    if familia in {"unc", "unf"}:
        passo = 0.125 * catalogo.POL
    else:
        passo = 5.0
    return ceil(valor / passo - 1e-9) * passo


@dataclass
class _Fixacao:
    thread: catalogo.ThreadGeometry
    Sp: float | None
    Sy: float | None
    Sut: float | None
    Se: float | None
    origem: dict[str, str]
    classe_id: str
    fonte: str
    L: float
    LT: float
    L_grip: float
    l_ef: float
    Ld: float
    Lt: float
    dh: float
    D_cabeca: float
    D_porca: float
    camadas: list[rigidez.Camada]
    h: float  # espessura apertada até o membro roscado (furo roscado)


def _montar_fixador(j: s.Junta, bloqueios: list[str], avisos: list[str]) -> _Fixacao | None:
    f = j.fixador
    try:
        th = catalogo.geometria_da_rosca(f.rosca.familia, f.rosca.designacao, f.rosca.d_mm, f.rosca.p_mm)
    except ValueError as erro:
        bloqueios.append(str(erro))
        return None
    d, p = th.d, th.p
    origem: dict[str, str] = {}
    classe = None if f.classe.strip().lower() in {"", "personalizada"} else catalogo.achar_classe(f.classe, d)
    if classe is None and f.classe.strip().lower() not in {"", "personalizada"}:
        bloqueios.append(f"Classe de resistência {f.classe!r} não encontrada no catálogo.")
        return None
    valores: dict[str, float | None] = {"Sp": None, "Sy": None, "Sut": None, "Se": None}
    fonte = "usuário"
    if classe is not None:
        fonte = classe.fonte
        if catalogo.classe_cobre_diametro(classe, d):
            valores = {"Sp": classe.Sp, "Sy": classe.Sy, "Sut": classe.Sut, "Se": classe.Se}
            for k in valores:
                origem[k] = f"catálogo: {classe.id} ({classe.fonte})" if valores[k] is not None else "ausente"
        else:
            avisos.append(
                f"{classe.id} não tem propriedades tabeladas para d = {d:g} mm (faixa {classe.faixa}): "
                "informe Sp, Sy e Sut do fornecedor."
            )
    for chave, dado in (("Sp", f.Sp_MPa), ("Sy", f.Sy_MPa), ("Sut", f.Sut_MPa), ("Se", f.Se_MPa)):
        if dado is not None:
            valores[chave] = dado
            origem[chave] = "usuário"
    for chave in ("Sp", "Sut"):
        if valores[chave] is None:
            bloqueios.append(
                f"Falta {chave} do fixador ({classe.id if classe else 'personalizada'}, d = {d:g} mm): "
                "propriedade não deduzida da classe; informe o valor."
            )
    if valores["Sp"] and valores["Sut"] and valores["Sp"] > valores["Sut"]:
        bloqueios.append("Sp maior que Sut: confira as propriedades do fixador.")

    membros = j.membros
    passante = j.fixacao == "passante"
    if passante:
        h = sum(m.espessura_mm for m in membros)
        L_grip = h
        l_ef = h
    else:
        if len(membros) < 2:
            bloqueios.append("Furo roscado: cadastre ao menos um membro apertado e o membro roscado (o último).")
            return None
        h = sum(m.espessura_mm for m in membros[:-1])
        t2 = membros[-1].espessura_mm
        L_grip = h + t2
        l_ef = h + (t2 / 2 if t2 < d else d / 2)
    L = f.comprimento_mm
    if L is None:
        L = _arredondar_comprimento(
            th.familia, (h + 0.8 * d + 2 * p) if passante else (h + 1.5 * d),
        )
        avisos.append(f"Comprimento do parafuso não informado: adotado {L:g} mm (agarre + porca + 2 fios).")
    LT = f.comprimento_roscado_mm if f.comprimento_roscado_mm is not None else catalogo.comprimento_roscado_padrao(
        th.familia, d, L)
    LT = min(LT, L)
    if (L - LT) > h + _EPS:
        bloqueios.append("A rosca não alcança o agarre: o comprimento roscado é curto para esta pilha.")
    if passante and L < h + 0.8 * d - _EPS:
        bloqueios.append("Parafuso curto: não sobra comprimento para a porca (altura ≈ 0,8 d).")
    if not passante:
        engajado = L - h
        if engajado <= 0:
            bloqueios.append("Parafuso curto: não chega ao membro roscado.")
        elif engajado < d - _EPS:
            avisos.append(f"Engajamento de {engajado:g} mm é menor que 1·d: rosca interna fica comprometida.")
    Ld = max(0.0, min(L - LT, l_ef))
    Lt = l_ef - Ld
    dh = f.furo_mm if f.furo_mm is not None else (catalogo.furo_de_passagem(d) if th.familia.startswith("iso")
                                                   else d * 1.07)
    if dh < d - _EPS:
        bloqueios.append("O furo de passagem é menor que o diâmetro do parafuso.")
    camadas = [rigidez.Camada(m.nome, m.espessura_mm, m.E_MPa) for m in membros]
    if not passante:
        camadas = rigidez.cortar_camadas(camadas, l_ef)
    return _Fixacao(
        th, valores["Sp"], valores["Sy"], valores["Sut"], valores["Se"], origem,
        classe.id if classe else "personalizada", fonte, L, LT, L_grip, l_ef, Ld, Lt, dh,
        f.apoio_cabeca_mm or 1.5 * d, f.apoio_porca_mm or 1.5 * d, camadas, h,
    )


@dataclass
class _Rigidez:
    kb: float | None
    km: float | None
    C: float | None
    metodo: str
    segmentos: list[dict[str, Any]]
    fonte: str


def _montar_rigidez(j: s.Junta, fx: _Fixacao, bloqueios: list[str], avisos: list[str]) -> _Rigidez:
    r = j.rigidez
    th = fx.thread
    E = j.fixador.E_MPa
    try:
        kb = r.kb_fornecido_N_mm or rigidez.rigidez_do_fixador(th.Ad, th.At, E, fx.Ld, fx.Lt)
    except ValueError as erro:
        bloqueios.append(str(erro))
        return _Rigidez(None, None, None, r.metodo, [], "")
    segmentos: list[dict[str, Any]] = []
    fonte = ""
    try:
        if r.metodo == "fornecido":
            if r.km_fornecido_N_mm is None:
                raise ValueError("Rigidez dos membros fornecida: informe km e a fonte.")
            km = r.km_fornecido_N_mm
            fonte = r.fonte_fornecida or "fornecida pelo engenheiro (fonte não registrada)"
            if not r.fonte_fornecida:
                avisos.append("km fornecido sem fonte registrada: informe a fonte do valor.")
        elif r.metodo == "empirico":
            modulos = {c.E for c in fx.camadas}
            if max(modulos) - min(modulos) > 0.01 * max(modulos):
                raise ValueError("O ajuste empírico (Tabela 8-8) vale para membros do mesmo material.")
            km = rigidez.rigidez_empirica(fx.camadas[0].E, th.d, fx.l_ef, r.material_empirico)
            fonte = f"Eq. 8-23, Tabela 8-8 ({r.material_empirico})"
        else:
            d_int = fx.dh if r.metodo == "cones_dh" else th.d
            km, segs = rigidez.rigidez_dos_membros(fx.camadas, fx.D_cabeca, fx.D_porca, d_int, r.semiangulo_deg)
            segmentos = [{"membro": g.nome, "cone": g.cone, "de_mm": g.de, "ate_mm": g.ate,
                          "D_menor_mm": g.D_menor, "k_N_mm": g.k} for g in segs]
            fonte = (f"Troncos de cone, semiângulo {r.semiangulo_deg:g}°, "
                     f"diâmetro interno = {'dh (variante)' if r.metodo == 'cones_dh' else 'd (Shigley)'}")
            if r.metodo == "cones_dh":
                avisos.append("Rigidez dos membros com diâmetro interno dh: variante do método original (usa d).")
            _avisos_de_cone(j, fx, avisos)
        C = rigidez.constante_da_junta(kb, km)
    except ValueError as erro:
        bloqueios.append(str(erro))
        return _Rigidez(kb, None, None, r.metodo, segmentos, fonte)
    return _Rigidez(kb, km, C, r.metodo, segmentos, fonte)


def _avisos_de_cone(j: s.Junta, fx: _Fixacao, avisos: list[str]) -> None:
    from math import radians, tan

    t = tan(radians(j.rigidez.semiangulo_deg))
    topo = 0.0
    for m, c in zip(j.membros, fx.camadas, strict=False):
        if m.largura_mm:
            alcance = max(fx.D_cabeca + 2 * (topo + c.t) * t if topo + c.t <= fx.l_ef / 2 else 0.0,
                          fx.D_porca + 2 * (fx.l_ef - topo) * t if topo >= fx.l_ef / 2 else 0.0)
            if alcance > m.largura_mm:
                avisos.append(f"O cone de pressão ({alcance:.0f} mm) passa da largura de {m.nome} "
                              f"({m.largura_mm:g} mm): a rigidez dos membros fica superestimada.")
        topo += c.t
    if len(j.membros) > 1 and any(a.E_MPa != b.E_MPa for a, b in zip(j.membros, j.membros[1:], strict=False)):
        avisos.append("Membros de materiais diferentes: o cone é dividido nas interfaces (série de troncos).")


def _montar_pre_carga(j: s.Junta, fx: _Fixacao, bloqueios: list[str]) -> s.Preparo | None:
    th = fx.thread
    if fx.Sp is None:
        return None
    pc = j.pretensao
    Fp = pretensao.forca_de_prova(fx.Sp, th.At)
    Db = pc.Db_mm if pc.Db_mm is not None else 1.25 * th.d  # Shigley: 0,625·d na eq. 8-26 ⇒ Db = 1,25·d
    T_nominal: float | None = None
    try:
        if pc.metodo == "direta":
            if pc.Fi_N is None:
                raise ValueError("Pré-carga direta: informe Fi.")
            Fi = pc.Fi_N
        elif pc.metodo == "percentual_prova":
            Fi = pc.fracao_prova * Fp
        else:
            if pc.torque_Nmm is None:
                raise ValueError("Pré-carga por torque: informe o torque de aperto.")
            T_nominal = pc.torque_Nmm
            if pc.modelo_torque == "simplificado":
                Fi = pretensao.pre_carga_do_torque_simplificado(T_nominal, pc.K, th.d)
            else:
                Fi = pretensao.pre_carga_do_torque_detalhado(
                    T_nominal, th.d2, th.p, pc.semiangulo_perfil_deg, pc.mu_rosca, pc.mu_apoio, Db)
        T_simples = pretensao.torque_simplificado(pc.K, Fi, th.d)
        T_det, T_rosca, _ = pretensao.torque_detalhado(Fi, th.d2, th.p, pc.semiangulo_perfil_deg,
                                                       pc.mu_rosca, pc.mu_apoio, Db)
        K_eq = (T_nominal / (Fi * th.d)) if (T_nominal is not None and Fi > 0) else (
            pc.K if pc.metodo == "torque" else (T_det / (Fi * th.d) if Fi > 0 else None))
        env = pretensao.envelope_de_pre_carga(pc.metodo, Fi, pc.dispersao_pct, T_nominal, th.d, K_eq)
        perda = 1 - pc.perda_pct / 100
        _, t_rosca_max, _ = pretensao.torque_detalhado(env.maximo, th.d2, th.p, pc.semiangulo_perfil_deg,
                                                       pc.mu_rosca, pc.mu_apoio, Db)
        d_critico = catalogo.diametro_equivalente_da_area(th.At)
        sigma, tau, sigma_eq = pretensao.tensao_de_montagem(env.maximo, th.At, t_rosca_max, d_critico)
    except ValueError as erro:
        bloqueios.append(str(erro))
        return None
    return s.Preparo(
        Fi_nominal_N=Fi, Fi_min_N=env.minimo, Fi_max_N=env.maximo, Fi_servico_min_N=env.minimo * perda,
        Fi_servico_nominal_N=Fi * perda, Fp_N=Fp, torque_simplificado_Nmm=T_simples,
        torque_detalhado_Nmm=T_det, K_equivalente=K_eq, sigma_i_MPa=Fi / th.At, sigma_eq_montagem_MPa=sigma_eq,
        tau_torcao_MPa=tau, fracao_da_prova=Fi / Fp if Fp > 0 else None,
    )


def analisar(j: s.Junta) -> s.ResultadoDaJunta:
    """A análise completa da junta. Nunca levanta por dado inválido: devolve ``BLOQUEADO`` com os motivos."""
    bloqueios: list[str] = []
    avisos: list[str] = []
    try:
        parafusos = grupo.gerar(j.grupo)
        props = grupo.propriedades(parafusos)
    except ValueError as erro:
        return _bloqueado(j, [str(erro)])
    fx = _montar_fixador(j, bloqueios, avisos)
    if fx is None:
        return _bloqueado(j, bloqueios)
    rg = _montar_rigidez(j, fx, bloqueios, avisos)
    pre = _montar_pre_carga(j, fx, bloqueios)
    th = fx.thread
    geometria = s.Geometria(
        familia=th.familia, designacao=th.designacao, d_mm=th.d, p_mm=th.p, d2_mm=th.d2, d3_mm=th.d3,
        Ad_mm2=th.Ad, At_mm2=th.At, Ar_mm2=th.Ar, Sp_MPa=fx.Sp, Sy_MPa=fx.Sy, Sut_MPa=fx.Sut, Se_MPa=fx.Se,
        E_MPa=j.fixador.E_MPa, classe=fx.classe_id, fonte=fx.fonte, edicao=catalogo.EDICAO, L_mm=fx.L,
        LT_mm=fx.LT, L_grip_mm=fx.L_grip, furo_mm=fx.dh, origem_das_propriedades=fx.origem,
    )
    s_rigidez = s.Rigidezes(
        metodo=rg.metodo, kb_N_mm=rg.kb, km_N_mm=rg.km, C=rg.C, l_efetivo_mm=fx.l_ef, Ld_mm=fx.Ld, Lt_mm=fx.Lt,
        segmentos=rg.segmentos, fonte=rg.fonte,
    )
    s_grupo = s.Grupo(
        n=props.n, xc_mm=props.xc, yc_mm=props.yc, J_mm2=props.J, Ix_mm2=props.Ix, Iy_mm2=props.Iy,
        Ixy_mm2=props.Ixy, parafusos=[s.ParafusoNormalizado(id=p.id, x_mm=p.x, y_mm=p.y) for p in parafusos],
    )
    base = dict(
        geometria=geometria, rigidez=s_rigidez, pretensao=pre, grupo=s_grupo, referencias=REFERENCIAS,
        motor={"versao": VERSAO_DO_MOTOR, "metodo": METODO, "dados": catalogo.EDICAO}, hash_entrada=_hash(j),
    )
    if bloqueios or rg.C is None or pre is None:
        return s.ResultadoDaJunta(
            conclusao="BLOQUEADO", resumo="Cálculo bloqueado: " + (bloqueios[0] if bloqueios else "dados insuficientes"),
            bloqueios=bloqueios, avisos=avisos, **base,  # type: ignore[arg-type]
        )
    return _verificar(j, fx, rg, pre, props, parafusos, avisos, base)


def _verificar(
    j: s.Junta, fx: _Fixacao, rg: _Rigidez, pre: s.Preparo, props: grupo.PropriedadesDoGrupo,
    parafusos: list[grupo.Parafuso], avisos: list[str], base: dict[str, Any],
) -> s.ResultadoDaJunta:
    th = fx.thread
    C = rg.C or 0.0
    d, At = th.d, th.At
    req = j.fs_requerido
    Sp, Sy, Sut = fx.Sp or 0.0, fx.Sy, fx.Sut
    Sy_ef = Sy if Sy is not None else Sp
    assert pre.Fi_max_N is not None and pre.Fi_servico_min_N is not None and pre.Fi_servico_nominal_N is not None
    Fi_max, Fi_min, Fi_nom = pre.Fi_max_N, pre.Fi_servico_min_N, pre.Fi_servico_nominal_N
    hipoteses = [
        "Fixadores idênticos e membros suficientemente rígidos (sem prying nem chapas flexíveis).",
        "Material elástico; extrapolação além do escoamento não é previsão de comportamento plástico.",
        f"Fator de segurança requerido n = {req:g} aplicado uma só vez, nas capacidades por mecanismo.",
        "Pré-carga mínima (com perda) governa separação, deslizamento e fadiga; a máxima governa prova e montagem.",
        "Cargas externas axiais por fixador vêm da distribuição elástica do grupo; C só reparte a carga "
        "entre parafuso e membros do mesmo fixador.",
    ]
    ns = j.cisalhamento.planos
    ssy_base = (Sp if j.cisalhamento.base_resistencia == "Sp" or Sy is None else Sy)
    Ssy = j.cisalhamento.fator_cisalhamento * ssy_base
    prof = sum(m.espessura_mm for m in j.membros[: j.cisalhamento.plano_apos_membro])
    if j.cisalhamento.plano_apos_membro > len(j.membros):
        avisos.append("O plano de cisalhamento aponta para depois do último membro: usada a última interface.")
        prof = sum(m.espessura_mm for m in j.membros)
    if j.cisalhamento.rosca_no_plano == "auto":
        rosca_no_plano = prof > (fx.L - fx.LT) + _EPS
    else:
        rosca_no_plano = j.cisalhamento.rosca_no_plano == "sim"
    As = th.Ar if rosca_no_plano else th.Ad
    hipoteses.append(
        f"Plano de cisalhamento na {'rosca (área Ar)' if rosca_no_plano else 'haste (área Ad)'}; "
        f"{ns} plano(s) equivalente(s); Ssy = {j.cisalhamento.fator_cisalhamento:g}·{'Sp' if ssy_base == Sp else 'Sy'}."
    )
    bloqueios: list[str] = []
    equilibrios: list[s.Equilibrio] = []
    linhas: list[s.LinhaPorParafuso] = []
    estados: dict[tuple[str, str], tuple[float, float, float, float, str]] = {}
    momento_fora = False
    cisalhamento_linhas: list[_Linha] = []
    sep_linhas: list[_Linha] = []
    prova_linhas: list[_Linha] = []
    prova_total: list[_Linha] = []
    interacao: list[_Linha] = []
    escorregamento: list[_Linha] = []
    esm_fix: dict[int, list[_Linha]] = {i: [] for i in range(len(j.membros))}
    esm_mem: dict[int, list[_Linha]] = {i: [] for i in range(len(j.membros))}
    rasg: dict[int, list[_Linha]] = {i: [] for i in range(len(j.membros))}
    bruta: dict[int, list[_Linha]] = {i: [] for i in range(len(j.membros))}
    liquida: dict[int, list[_Linha]] = {i: [] for i in range(len(j.membros))}
    ruptura: dict[int, list[_Linha]] = {i: [] for i in range(len(j.membros))}
    eng_linhas: list[_Linha] = []
    tem_cisalhamento = False
    tem_axial = False
    contatos: list[s.ResultadoDoContato] = []
    contato_pressao: list[_Linha] = []
    contato_aberto: list[tuple[str, int]] = []
    carga_axial_por_parafuso: dict[str, list[float]] = {p.id: [] for p in parafusos}
    forca_no_plano_max = 0.0

    for caso in j.cargas:
        F = (caso.Fx_N, caso.Fy_N, caso.Fz_N)
        M = (caso.Mx_Nmm, caso.My_Nmm, caso.Mz_Nmm)
        try:
            Mc = grupo.transportar_ao_centroide(F, M, (caso.ponto_x_mm, caso.ponto_y_mm, caso.ponto_z_mm),
                                                (props.xc, props.yc, 0.0))
            plano = grupo.cisalhamento_no_plano(props, caso.Fx_N, caso.Fy_N, Mc[2])
            P = grupo.tracao_excentrica(props, caso.Fz_N, Mc[0], Mc[1])
        except ValueError as erro:
            bloqueios.append(f"{caso.nome}: {erro}")
            continue
        escala_f = max(1.0, abs(caso.Fx_N), abs(caso.Fy_N), abs(caso.Fz_N))
        escala_m = max(1.0, *(abs(v) for v in Mc))
        tol_f, tol_m = 1e-6 * escala_f, 1e-6 * escala_m
        rx, ry, rmz = grupo.equilibrio_no_plano(props, plano, caso.Fx_N, caso.Fy_N, Mc[2])
        raz, rmx, rmy = grupo.equilibrio_axial(props, P, caso.Fz_N, Mc[0], Mc[1])
        fb_max_contato: list[float] | None = None
        if j.contato.ativo and (abs(Mc[0]) > tol_m or abs(Mc[1]) > tol_m):
            tres = _resolver_contato(j, rg, props, (Fi_nom, Fi_min, Fi_max), caso.Fz_N, Mc, avisos)
            if tres is not None:
                nominal, minimo, maximo = tres
                P = [d / C for d in nominal.delta_Fb_N] if C > 1e-9 else P
                fb_max_contato = [Fi_max + d for d in maximo.delta_Fb_N]
                raz, rmx, rmy = nominal.residuo_N, nominal.residuo_Nmm, nominal.residuo_Nmm
                contatos.append(_para_schema(caso.nome, "nominal", nominal, Fi_nom))
                contatos.append(_para_schema(caso.nome, "mínima", minimo, Fi_min))
                contatos.append(_para_schema(caso.nome, "máxima", maximo, Fi_max))
                contato_pressao.append(_linha(
                    maximo.p_max_MPa, min((m.Sy_MPa for m in j.membros if m.Sy_MPa), default=inf), req,
                    "—", caso.nome, p_max_MPa=maximo.p_max_MPa, fracao_em_contato=minimo.fracao_em_contato))
                contato_aberto.append((caso.nome, minimo.parafusos_na_zona_aberta))
        ok = max(abs(rx), abs(ry), abs(raz)) <= tol_f and max(abs(rmz), abs(rmx), abs(rmy)) <= tol_m
        equilibrios.append(s.Equilibrio(caso=caso.nome, residuo_Fx_N=rx, residuo_Fy_N=ry, residuo_Mz_Nmm=rmz,
                                        residuo_Fz_N=raz, residuo_Mx_Nmm=rmx, residuo_My_Nmm=rmy,
                                        tolerancia=1e-6, ok=ok))
        if not ok:
            bloqueios.append(f"{caso.nome}: o equilíbrio vetorial/de momentos do grupo não fecha (geometria singular?).")
        if (abs(Mc[0]) > tol_m or abs(Mc[1]) > tol_m) and fb_max_contato is None:
            momento_fora = True
        forca_no_plano_max = max(forca_no_plano_max, hypot(caso.Fx_N, caso.Fy_N))
        for idx, (p, (vxd, vyd, vxs, vys), Pi) in enumerate(zip(props.centrados, plano, P, strict=True)):
            real = next(q for q in parafusos if q.id == p.id)
            V = hypot(vxd + vxs, vyd + vys)
            est_n = axial.estado(Fi_nom, C, Pi)
            est_min = axial.estado(Fi_min, C, Pi)
            est_max = axial.estado(Fi_max, C, Pi)
            estados[(caso.nome, p.id)] = (est_n.Fb, est_n.Fclamp, est_min.Fclamp, est_max.Fb, est_n.estado)
            carga_axial_por_parafuso[p.id].append(Pi)
            if V > 1e-6:
                tem_cisalhamento = True
            if Pi > 1e-6:
                tem_axial = True
            # --- axial
            fb_max_p = fb_max_contato[idx] if fb_max_contato is not None else est_max.Fb
            if fb_max_contato is not None:
                prova_total.append(_linha(fb_max_p, Sp * At, 1.0, p.id, caso.nome, Fb_N=fb_max_p))
            elif Pi > 1e-6:
                psep = axial.separacao(Fi_min, C)
                sep_linhas.append(_linha(Pi, psep, req, p.id, caso.nome, P_N=Pi, Psep_N=psep))
                fator = axial.fator_de_prova_com_regime(Sp, At, Fi_max, C, Pi)
                prova_linhas.append(_Linha(req / fator if fator > 0 else inf, p.id, caso.nome, Pi,
                                           Pi * fator, fator, {"P_N": Pi, "n_p_regime_fechado":
                                                               axial.fator_de_prova_fechada(Sp, At, Fi_max, C, Pi)}))
                prova_total.append(_linha(fb_max_p, Sp * At, 1.0, p.id, caso.nome, Fb_N=fb_max_p))
            # --- cisalhamento
            if V > 1e-6:
                tau = V / (ns * As)
                cisalhamento_linhas.append(_linha(tau, Ssy, req, p.id, caso.nome, V_N=V, As_mm2=As))
                for i, m in enumerate(j.membros):
                    if m.tipo != "chapa" or m.fracao_da_carga <= 0:
                        continue
                    sb = m.fracao_da_carga * V / (m.espessura_mm * d)
                    base_f = Sp if j.cisalhamento.base_resistencia == "Sp" or Sy is None else Sy
                    esm_fix[i].append(_linha(sb, base_f, req, p.id, caso.nome, sigma_MPa=sb))
                    if m.Sy_MPa:
                        esm_mem[i].append(_linha(sb, m.Sy_MPa, req, p.id, caso.nome, sigma_MPa=sb))
                    if m.borda_mm:
                        a = m.borda_mm - fx.dh / 2
                        if a > 0:
                            rasg[i].append(_linha(m.fracao_da_carga * V, 2 * a * m.espessura_mm * j.cisalhamento.fator_cisalhamento
                                                  * (m.Sy_MPa or 0.0), req, p.id, caso.nome, a_mm=a))
                        else:
                            rasg[i].append(_Linha(inf, p.id, caso.nome, V, 0.0, 0.0, {"a_mm": a}))
                if j.atrito.considerar:
                    cap = j.atrito.mu * j.atrito.n_interfaces * est_min.Fclamp
                    escorregamento.append(_linha(V, cap, req, p.id, caso.nome, Fclamp_min_N=est_min.Fclamp))
            if V > 1e-6 and Pi > 1e-6 and (Sy is not None or Sp):
                sig_t = fb_max_p / At
                tau = V / (ns * As)
                eq = sqrt(sig_t**2 + 3 * tau**2)
                interacao.append(_linha(eq, Sy_ef, 1.0, p.id, caso.nome, sigma_t_MPa=sig_t, tau_MPa=tau))
            if Pi > 1e-6 and j.fixacao == "furo_roscado":
                eng = _engajamento(j, fx, fb_max_p)
                if eng is not None:
                    eng_linhas.append(_linha(fb_max_p, eng[0], req, p.id, caso.nome, Le_mm=eng[1]))
            azimute = degrees(atan2(vyd + vys, vxd + vxs))
            linhas.append(s.LinhaPorParafuso(
                caso=caso.nome, parafuso=p.id, x_mm=real.x, y_mm=real.y, Vx_dir_N=vxd, Vy_dir_N=vyd,
                Vx_sec_N=vxs, Vy_sec_N=vys, V_N=V, angulo_V_deg=azimute, P_N=Pi, Fb_N=est_n.Fb,
                Fclamp_N=est_n.Fclamp, estado=est_n.estado,  # type: ignore[arg-type]
            ))
        # seção dos membros: N = fração × resultante no plano
        N = hypot(caso.Fx_N, caso.Fy_N)
        if N > 1e-6:
            for i, m in enumerate(j.membros):
                if m.tipo != "chapa" or m.fracao_da_carga <= 0 or not m.largura_mm:
                    continue
                Nm = m.fracao_da_carga * N
                bruto = m.largura_mm * m.espessura_mm
                net = (m.largura_mm - m.n_furos_na_secao * fx.dh) * m.espessura_mm
                if m.Sy_MPa:
                    bruta[i].append(_linha(Nm / bruto, m.Sy_MPa, req, "—", caso.nome, N_N=Nm))
                    liquida[i].append(_linha(Nm / net if net > 0 else inf, m.Sy_MPa, req, "—", caso.nome, N_N=Nm))
                if m.Sut_MPa:
                    ruptura[i].append(_linha(Nm / net if net > 0 else inf, m.Sut_MPa, req, "—", caso.nome, N_N=Nm))

    # --- fadiga (parafuso mais carregado)
    diagrama = None
    fad_linha: _Linha | None = None
    fad_ausente = ""
    if j.fadiga.ativa:
        if not tem_axial and j.fadiga.P_max_N is None:
            fad_ausente = "Fadiga ativada sem carga axial por parafuso."
        elif fx.Se is None or Sut is None or Sy is None:
            fad_ausente = "Falta Se (resistência à fadiga totalmente corrigida), Sy ou Sut do fixador."
        else:
            critico = max(carga_axial_por_parafuso, key=lambda k: max(carga_axial_por_parafuso[k]))
            P_max = j.fadiga.P_max_N if j.fadiga.P_max_N is not None else max(carga_axial_por_parafuso[critico])
            if j.fadiga.P_min_N is not None:
                P_min = j.fadiga.P_min_N
            else:
                P_min = min(carga_axial_por_parafuso[critico]) if len(j.cargas) > 1 else 0.0
                if len(j.cargas) == 1:
                    avisos.append("Fadiga com um só caso: ciclo assumido de zero até a carga (0 → Pmax).")
            if P_max < P_min:
                fad_ausente = "Fadiga: Pmax menor que Pmin."
            else:
                try:
                    d_f = fadiga.DadosDeFadiga(Fi_nom, C, At, Sut, Sy, Sp, fx.Se, P_min, P_max, j.fadiga.criterio,
                                               j.fadiga.asme_resistencia)
                    rf = fadiga.analisar(d_f)
                    fs_c = rf.fs_carga if rf.fs_carga is not None else inf
                    fad_linha = _linha(1.0, fs_c, req, critico, "ciclo", sigma_a_MPa=rf.sigma_a,
                                       sigma_m_MPa=rf.sigma_m, P_min_N=P_min, P_max_N=P_max,
                                       fs_proporcional=_num(rf.fs_proporcional) or 0.0,
                                       fs_prova=_num(rf.fs_prova) or 0.0)
                    diagrama = s.DiagramaDeFadiga(
                        sigma_i_MPa=rf.sigma_i, sigma_a_MPa=rf.sigma_a, sigma_m_MPa=rf.sigma_m, Se_MPa=fx.Se,
                        Sut_MPa=Sut, Sp_MPa=Sp, Sy_MPa=Sy, criterio=j.fadiga.criterio,
                        curva_criterio=rf.curva_criterio, reta_de_prova=rf.reta_de_prova,
                        reta_de_carga=rf.reta_de_carga, interseccao=rf.interseccao, fs_carga=_num(rf.fs_carga),
                        fs_proporcional=_num(rf.fs_proporcional), fs_prova=_num(rf.fs_prova), parafuso=critico,
                    )
                except ValueError as erro:
                    fad_ausente = str(erro)

    verificacoes: list[s.Verificacao] = []
    # --- pré-carga e montagem
    verificacoes.append(_verificacao(
        "pre_carga_prova", "Pré-carga e montagem", "Pré-carga máxima contra a carga de prova",
        _linha(Fi_max, pre.Fp_N, 1.0, "todos", "montagem"), "N", 1.0, "Fi,máx ≤ Fp = Sp·At",
        "Shigley eq. 8-31; pré-carga acima da prova é falha inicial",
        ["Fi,máx inclui a dispersão do método de aperto; sem perda por acomodação."],
    ))
    sigma_eq = pre.sigma_eq_montagem_MPa or 0.0
    verificacoes.append(_verificacao(
        "tensao_de_montagem", "Pré-carga e montagem", "Tensão equivalente na montagem (tração + torção)",
        _linha(sigma_eq, Sy_ef, 1.0, "todos", "montagem", sigma_MPa=pre.sigma_i_MPa or 0.0,
               tau_MPa=pre.tau_torcao_MPa or 0.0), "MPa", 1.0, "σeq = √(σ² + 3τ²) ≤ Sy; σ = Fi/At; τ = 16·T/(π·dt³)",
        "Shigley §8-8 (tensão na montagem)",
        ["Torção de seção circular maciça idealizada de diâmetro dt = √(4At/π); T = torque de rosca do modelo "
         "detalhado com Fi,máx.", "Sy ausente: usada Sp." if Sy is None else "Resistência de referência: Sy."],
    ))
    # --- axial
    sep = _pior(sep_linhas)
    verificacoes.append(_verificacao(
        "separacao", "Tração e separação", "Separação da junta (nsep = Psep/P)", sep, "N", req,
        "nsep = Psep/P; Psep = Fi/(1 − C); com Fi mínima e perda por acomodação", "Shigley eq. 8-29",
        ["P é a carga externa de abertura de cada fixador."],
    ))
    verificacoes.append(_verificacao(
        "prova_fator_de_carga", "Tração e separação", "Prova do parafuso (fator de carga externa np)",
        _pior(prova_linhas), "N", req, "np = (Sp·At − Fi)/(C·P) no regime fechado; resolve o regime aberto",
        "Shigley eq. 8-28", ["np multiplica a carga externa; não é razão entre forças totais."],
    ))
    verificacoes.append(_verificacao(
        "prova_forca_total", "Tração e separação", "Força total no parafuso contra a prova",
        _pior(prova_total), "N", 1.0, "nproof,total = Sp·At/Fb; Fb com Fi máxima", "Shigley eq. 8-24",
        ["Razão entre resistência e força total: comparar com 1,0 (o fator n já entra no np)."],
    ))
    # --- fora do plano / contato
    if momento_fora:
        verificacoes.append(_ausente(
            "contato_unilateral", "Tração e separação", "Contato unilateral com momento fora do plano",
            "Com Mx/My há compressão residual desigual e possível abertura parcial. Ative o contato "
            "unilateral e informe as dimensões do apoio (largura e altura) para resolver o equilíbrio de "
            "contato. As forças por parafuso acima são idealizadas; não aprovar por fórmula simplificada.",
            referencia="Spec §9: sem o contato unilateral resolvido não se aprova abertura parcial, prying ou chapa flexível",
        ))
    elif contatos:
        verificacoes.append(_verificacao(
            "contato_pressao", "Tração e separação", "Pressão máxima no apoio (contato unilateral)",
            _pior(contato_pressao), "MPa", req, "p = máx(0, p0 − kc·δ) ≤ Sy do membro, com Fi máxima",
            "Modelo de placa rígida sobre apoio unilateral (Winkler)",
            ["Pressão média sobre a malha de contato; concentrações locais e a tensão sob a cabeça não entram."],
        ))
        abertos = [(c, n) for c, n in contato_aberto if n > 0]
        verificacoes.append(s.Verificacao(
            id="contato_abertura", grupo="Tração e separação", titulo="Abertura do contato nos parafusos",
            status="FAIL" if abertos else "PASS", obrigatoria=True, equacao="parafusos em zona sem contato, Fi mínima",
            referencia="Modelo de placa rígida sobre apoio unilateral (Winkler)",
            aviso=("Há parafuso na região aberta em: " + "; ".join(f"{c} ({n})" for c, n in abertos)) if abertos else "",
            hipoteses=["Parafuso na região aberta perdeu a compressão local dos membros; a pré-carga mínima é a pior."],
        ))
    elif tem_axial and not j.membros_rigidos:
        verificacoes.append(_ausente(
            "contato_unilateral", "Tração e separação", "Membros flexíveis (prying)",
            "Membros declarados flexíveis: a partição por C e a distribuição do grupo não valem.",
            status="OUT_OF_DOMAIN",
        ))
    # --- cisalhamento
    verificacoes.append(_verificacao(
        "cisalhamento_fixador", "Cisalhamento", "Cisalhamento do fixador (haste ou rosca)",
        _pior(cisalhamento_linhas), "MPa", req, "τ = V/(ns·As) ≤ Ssy", "Shigley eqs. 8-49 a 8-51 e ex. 8-6",
        [f"As = {As:.1f} mm² ({'raiz Ar' if rosca_no_plano else 'haste Ad'}); ns = {ns}."],
    ))
    verificacoes.append(_media_de_membros(
        "esmagamento_fixador", "Esmagamento no fixador", esm_fix, j, req, "σ = F/(t·d) ≤ resistência do fixador",
        "Shigley eq. 8-52", tem_cisalhamento, "MPa", "contra"))
    verificacoes.extend(_por_membro("esmagamento_membro", "Esmagamento no membro", esm_mem, j, req,
                                    "σ = F/(t·d) ≤ Sy do membro", "Shigley eq. 8-52 e ex. 8-6", "MPa",
                                    tem_cisalhamento, "Sy"))
    verificacoes.extend(_por_membro(
        "rasgamento", "Rasgamento de borda", rasg, j, req, "F ≤ 2·a·t·0,577·Sy, a = e − dh/2",
        "Shigley fig. 8-25 e ex. 8-6", "N", tem_cisalhamento, "borda_mm",
        faltante="Informe a distância do centro do furo à borda (e) na direção da força.",
    ))
    verificacoes.extend(_por_membro(
        "secao_bruta", "Escoamento da seção bruta", bruta, j, req, "σ = N/(w·t) ≤ Sy", "Shigley ex. 8-6", "MPa",
        tem_cisalhamento, "largura_mm", faltante="Informe a largura da seção do membro (w)."))
    verificacoes.extend(_por_membro(
        "secao_liquida", "Escoamento da seção líquida", liquida, j, req, "σ = N/[(w − n·dh)·t] ≤ Sy",
        "Shigley ex. 8-6", "MPa", tem_cisalhamento, "largura_mm",
        faltante="Informe a largura da seção do membro (w)."))
    verificacoes.extend(_por_membro(
        "ruptura_liquida", "Ruptura da seção líquida (estimativa nominal)", ruptura, j, req,
        "σ = N/[(w − n·dh)·t] ≤ Sut", "Resistência dos materiais; estimativa nominal", "MPa",
        tem_cisalhamento, "largura_mm", faltante="Informe a largura da seção do membro (w)."))
    verificacoes.append(_verificacao(
        "interacao_tracao_cisalhamento", "Interação", "Tração + cisalhamento no fixador (von Mises)",
        _pior(interacao), "MPa", 1.0, "σeq = √(σt² + 3τ²) ≤ Sy; σt = Fb/At; τ = V/(ns·As)",
        "Critério de escoamento (modo clássico)",
        ["von Mises é critério de escoamento dúctil, não equação universal de ruptura nem substituto das "
         "interações normativas."],
    ))
    if j.atrito.considerar:
        verificacoes.append(_verificacao(
            "deslizamento", "Atrito", "Deslizamento da interface (ligação por atrito)",
            _pior(escorregamento), "N", req, "V ≤ μ·ni·Fclamp, por parafuso, com Fi mínima",
            "Shigley §8-12 (Vfr = μ·Fclamp); extensão de implementação",
            ["Verificação parafuso a parafuso: a força global de atrito não prova resistência ao torque.",
             "Atrito e contato nos furos não são somados: o contato é verificação de reserva."],
        ))
    else:
        verificacoes.append(_ausente("deslizamento", "Atrito", "Deslizamento da interface",
                                     "Ligação do tipo contato: atrito não considerado.", obrigatoria=False,
                                     status="NOT_APPLICABLE"))
    if j.fixacao == "furo_roscado":
        if not tem_axial:
            verificacoes.append(_ausente("engajamento_rosca", "Engajamento", "Arrancamento da rosca",
                                         "Sem carga axial.", obrigatoria=False, status="NOT_APPLICABLE"))
        elif th.familia not in {"iso_grossa", "iso_fina"}:
            verificacoes.append(_ausente(
                "engajamento_rosca", "Engajamento", "Arrancamento da rosca",
                "O método de engajamento (SAND2008-0371) está validado só para rosca métrica ISO.",
                status="OUT_OF_DOMAIN"))
        elif not j.membros[-1].Sut_MPa or not Sut:
            verificacoes.append(_ausente("engajamento_rosca", "Engajamento", "Arrancamento da rosca",
                                         "Falta a resistência à ruptura (Sut) do membro roscado ou do parafuso."))
        else:
            verificacoes.append(_verificacao(
                "engajamento_rosca", "Engajamento", "Arrancamento da rosca (parafuso e rosca interna)",
                _pior(eng_linhas), "N", req,
                "F ≤ 0,5·Sut·As,rosca·Le para o parafuso e para a peça; Le = engrenado − 3 passos",
                "SAND2008-0371 (como no módulo de parafuso axial), eqs. 34 a 40",
                ["Tolerâncias ISO 965-1 de mínimo material; Le desconta chanfro (1 passo) e ponta (2 passos)."],
            ))
    # --- fadiga
    if j.fadiga.ativa:
        if fad_linha is not None:
            verificacoes.append(_verificacao(
                "fadiga", "Fadiga", f"Fadiga axial ({j.fadiga.criterio}, carga externa escala; Fi fixa)",
                fad_linha, "—", req, "Goodman: σa/Se + σm/Sut ≤ 1 (Gerber e ASME-elíptico conforme escolhido)",
                "Shigley eqs. 8-34 a 8-48", ["Se totalmente corrigida (tab. 8-17): não corrigir de novo.",
                                              "Sem curva S-N: não se estima vida em ciclos."]))
        else:
            verificacoes.append(_ausente("fadiga", "Fadiga", "Fadiga axial", fad_ausente))
    else:
        verificacoes.append(_ausente("fadiga", "Fadiga", "Fadiga axial", "Não ativada.", obrigatoria=False,
                                     status="NOT_APPLICABLE"))

    # --- agregação
    ausentes = [v.titulo + ": " + v.aviso for v in verificacoes
                if v.obrigatoria and v.status in {"NOT_EVALUATED", "OUT_OF_DOMAIN"}]
    if not tem_axial and not tem_cisalhamento:
        ausentes.append("Sem carga externa: só a pré-carga foi verificada (nada a aprovar além da montagem).")
    falhas = [v for v in verificacoes if v.status == "FAIL"]
    if bloqueios:
        conclusao: s.Conclusao = "BLOQUEADO"
    elif falhas:
        conclusao = "REPROVADO"
    elif ausentes:
        conclusao = "INCOMPLETO"
    else:
        conclusao = "APROVADO"
    avaliadas = [v for v in verificacoes if v.status in {"PASS", "FAIL"} and v.utilizacao is not None]
    gov = max(avaliadas, key=lambda v: v.utilizacao or 0.0, default=None)
    governante = s.Governante(
        verificacao_id=gov.id, titulo=gov.titulo, parafuso=gov.parafuso, caso=gov.caso,
        utilizacao=gov.utilizacao, fs=gov.fs,
    ) if gov else None
    membro_critico = _membro_critico(verificacoes, j)
    curvas = _montar_curvas(fx, rg, pre, linhas, th, Sp, Sy, Sut)
    texto = _resumo(conclusao, governante, falhas, ausentes, bloqueios)
    return s.ResultadoDaJunta(
        conclusao=conclusao, resumo=texto, bloqueios=bloqueios, avisos=list(dict.fromkeys(avisos)),
        ausentes=ausentes, equilibrio=equilibrios, contato=contatos, por_parafuso=linhas, verificacoes=verificacoes, curvas=curvas,
        fadiga=diagrama, governante=governante, parafuso_critico=governante.parafuso if governante else "",
        membro_critico=membro_critico, hipoteses=hipoteses, **base,
    )


def _resolver_contato(
    j: s.Junta, rg: _Rigidez, props: grupo.PropriedadesDoGrupo, pre_cargas: tuple[float, float, float],
    Fz: float, Mc: tuple[float, float, float], avisos: list[str],
) -> tuple[contato.ResultadoDoContato, contato.ResultadoDoContato, contato.ResultadoDoContato] | None:
    ct = j.contato
    if not ct.largura_x_mm or not ct.altura_y_mm:
        avisos.append("Contato unilateral ativo sem as dimensões do apoio (largura e altura): não resolvido.")
        return None
    if rg.kb is None or rg.km is None:
        return None
    xy = [(p.x, p.y) for p in props.centrados]
    # os momentos já estão no centroide dos parafusos; o apoio é dado em relação a ele
    resultados = []
    for Fi in pre_cargas:
        r = contato.resolver(xy, rg.kb, rg.km, Fi, ct.largura_x_mm, ct.altura_y_mm, (ct.centro_x_mm, ct.centro_y_mm),
                             Fz, Mc[0], Mc[1])
        if not r.convergiu:
            avisos.append(f"Contato unilateral: {r.motivo or 'sem convergência'}; tratado como não avaliado.")
            return None
        resultados.append(r)
    return resultados[0], resultados[1], resultados[2]


def _para_schema(caso: str, pre_carga: str, r: contato.ResultadoDoContato, Fi: float) -> s.ResultadoDoContato:
    return s.ResultadoDoContato(
        caso=caso, pre_carga=pre_carga, convergiu=r.convergiu, fracao_em_contato=r.fracao_em_contato,
        p_max_MPa=r.p_max_MPa, p0_MPa=r.p0_MPa, parafusos_na_zona_aberta=r.parafusos_na_zona_aberta,
        Fb_N=[Fi + d for d in r.delta_Fb_N], residuo_N=r.residuo_N, residuo_Nmm=r.residuo_Nmm, motivo=r.motivo,
    )


def _engajamento(j: s.Junta, fx: _Fixacao, F: float) -> tuple[float, float] | None:
    """(capacidade em N, Le efetivo em mm) do arrancamento das roscas, pelo módulo de parafuso axial."""
    from core import elementos_parafusos as ep

    th = fx.thread
    Sut_m = j.membros[-1].Sut_MPa
    if not Sut_m or not fx.Sut:
        return None
    r = ep.dimensoes_por_diametro(th.d, th.p)
    Le = max(0.0, (fx.L - fx.h) - 3 * th.p)
    cap_parafuso = 0.5 * fx.Sut * ep.area_de_arrancamento_do_parafuso(r) * Le
    cap_peca = 0.5 * Sut_m * ep.area_de_arrancamento_da_peca(r) * Le
    return min(cap_parafuso, cap_peca), Le


def _media_de_membros(id_: str, titulo: str, tabela: dict[int, list[_Linha]], j: s.Junta, req: float,
                      equacao: str, referencia: str, tem: bool, unidade: str, _quem: str) -> s.Verificacao:
    todos = [(i, linha) for i, linhas in tabela.items() for linha in linhas]
    if not todos:
        if tem:
            return _ausente(id_, "Cisalhamento", titulo, "Nenhum membro carrega o cortante (fração da carga = 0).")
        return _verificacao(id_, "Cisalhamento", titulo, None, unidade, req, equacao, referencia)
    i, linha = max(todos, key=lambda x: x[1].util)
    v = _verificacao(id_, "Cisalhamento", titulo, linha, unidade, req, equacao, referencia,
                     [f"Governa o esmagamento contra {j.membros[i].nome}."])
    v.detalhes["membro"] = j.membros[i].nome
    return v


def _por_membro(
    id_: str, titulo: str, tabela: dict[int, list[_Linha]], j: s.Junta, req: float, equacao: str,
    referencia: str, unidade: str, tem_demanda: bool, dado: str, faltante: str = "",
) -> list[s.Verificacao]:
    saida = []
    for i, m in enumerate(j.membros):
        if m.tipo != "chapa" or m.fracao_da_carga <= 0:
            continue
        nome = f"{titulo}: {m.nome}"
        chave = f"{id_}__{i + 1}"
        linhas = tabela.get(i, [])
        if not tem_demanda:
            saida.append(_verificacao(chave, "Cisalhamento", nome, None, unidade, req, equacao, referencia))
            continue
        if not linhas:
            falta = faltante or (f"Informe {'Sy' if dado == 'Sy' else 'os dados'} do membro {m.nome}.")
            saida.append(_ausente(chave, "Cisalhamento", nome, falta, equacao=equacao, referencia=referencia))
            continue
        pior = _pior(linhas)
        v = _verificacao(chave, "Cisalhamento", nome, pior, unidade, req, equacao, referencia)
        v.detalhes["membro"] = m.nome
        saida.append(v)
    return saida


def _membro_critico(verificacoes: list[s.Verificacao], j: s.Junta) -> str:
    candidatos = [v for v in verificacoes if v.status in {"PASS", "FAIL"} and v.detalhes.get("membro")]
    if not candidatos:
        return ""
    melhor = max(candidatos, key=lambda v: v.utilizacao or 0.0)
    return str(melhor.detalhes["membro"])


def _montar_curvas(
    fx: _Fixacao, rg: _Rigidez, pre: s.Preparo, linhas: list[s.LinhaPorParafuso], th: catalogo.ThreadGeometry,
    Sp: float, Sy: float | None, Sut: float | None,
) -> s.Curvas | None:
    if rg.C is None or pre.Fi_servico_nominal_N is None:
        return None
    Fi = pre.Fi_servico_nominal_N
    C = rg.C
    if linhas:
        alvo = max(linhas, key=lambda x: x.P_N)
    else:
        alvo = None
    P_op = alvo.P_N if alvo else 0.0
    Fy = Sy * th.At if Sy else None
    Fu = Sut * th.At if Sut else None
    P, Fb, Fc = axial.curvas(Fi, C, Sp * th.At, P_op, Fy, Fu)
    op = axial.estado(Fi, C, P_op)
    return s.Curvas(
        P_N=P, Fb_N=Fb, Fclamp_N=Fc, Fi_N=Fi, P_separacao_N=axial.separacao(Fi, C),
        P_prova_N=axial.carga_para_forca_no_parafuso(Sp * th.At, Fi, C),
        P_escoamento_N=axial.carga_para_forca_no_parafuso(Fy, Fi, C) if Fy else None,
        P_ruptura_N=axial.carga_para_forca_no_parafuso(Fu, Fi, C) if Fu else None,
        P_operacional_N=P_op, Fb_operacional_N=op.Fb, Fclamp_operacional_N=op.Fclamp,
        parafuso=alvo.parafuso if alvo else "", caso=alvo.caso if alvo else "",
    )


def _resumo(conclusao: str, gov: s.Governante | None, falhas: list[s.Verificacao], ausentes: list[str],
            bloqueios: list[str]) -> str:
    if conclusao == "BLOQUEADO":
        return "Cálculo bloqueado: " + bloqueios[0]
    base = f"Governa: {gov.titulo} (utilização {100 * (gov.utilizacao or 0):.1f} %)." if gov else "Sem verificação com demanda."
    if conclusao == "REPROVADO":
        return f"REPROVADA: {len(falhas)} verificação(ões) não atendem. {base}"
    if conclusao == "INCOMPLETO":
        return f"INCOMPLETA: {len(ausentes)} verificação(ões) obrigatória(s) sem cálculo válido. {base}"
    return f"APROVADA nas verificações calculadas. {base}"

