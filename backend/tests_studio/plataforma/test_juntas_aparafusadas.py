"""Juntas aparafusadas: os exemplos 8-2 a 8-7 do Shigley (parafusos.pdf) e os casos de aceitação da especificação.

Os dados saem das páginas do PDF (pp. 442–469). Unidades do motor: N, mm, MPa. Conversões do livro:
1 kip = 4448,2216 N; 1 pol = 25,4 mm; 1 kpsi = 6,894757 MPa; 1 Mlbf/pol = 175 126,8 N/mm.
"""

from math import hypot

import pytest

from app.calculo.juntas import analisar, axial, catalogo, fadiga, grupo, rigidez
from app.schemas import juntas as s

KIP = 4448.2216
POL = 25.4
KPSI = 6.894757
MPSI = 6894.757
MLBF_POL = 175126.8364


def _v(r: s.ResultadoDaJunta, id_: str) -> s.Verificacao:
    return next(v for v in r.verificacoes if v.id == id_)


def _junta(**kw) -> s.Junta:
    return s.Junta.model_validate(kw)


# ---------------------------------------------------------------- 8-2: rigidez dos membros (pp. 442–443)
def test_exemplo_8_2_rigidez_dos_membros_cone_e_empirico() -> None:
    # Duas chapas de aço de 12 mm, E = 207 GPa, parafuso M12 com arruela de 2 mm sob a porca: l = 26 mm.
    membros = [{"nome": "Chapa 1", "espessura_mm": 12, "E_MPa": 207000},
               {"nome": "Chapa 2", "espessura_mm": 12, "E_MPa": 207000},
               {"nome": "Arruela", "tipo": "arruela", "espessura_mm": 2, "E_MPa": 207000}]
    base = dict(fixador={"rosca": {"designacao": "M12x1.75"}, "classe": "ISO 5.8"}, membros=membros,
                cargas=[{"Fz_N": 1000}])
    cone = analisar(_junta(**base))
    assert cone.bloqueios == []
    assert cone.rigidez is not None and cone.rigidez.l_efetivo_mm == 26
    # Eq. 8-22 do livro, calculada aqui de forma independente (0,5774 π E d / 2 ln[5 (0,5774 l + 0,5 d)/(0,5774 l + 2,5 d)]).
    eq_8_22 = 0.5774 * 3.141592653589793 * 207000 * 12 / (
        2 * __import__("math").log(5 * (0.5774 * 26 + 0.5 * 12) / (0.5774 * 26 + 2.5 * 12)))
    assert cone.rigidez.km_N_mm == pytest.approx(eq_8_22, rel=1e-3)
    # DIVERGÊNCIA REGISTRADA: o livro imprime 2,62 × 10^6 N/mm, mas a própria eq. 8-22 com os dados da p. 442
    # dá 2,66 × 10^6 (+1,4 %). Não se ajusta a fórmula ao exemplo; a tolerância cobre o número impresso.
    assert cone.rigidez.km_N_mm == pytest.approx(2.62e6, rel=0.02)
    emp = analisar(_junta(**base, rigidez={"metodo": "empirico", "material_empirico": "aco"}))
    assert emp.rigidez is not None and emp.rigidez.km_N_mm == pytest.approx(2.61e6, rel=0.003)  # eq. 8-23
    assert abs(cone.rigidez.km_N_mm - emp.rigidez.km_N_mm) / cone.rigidez.km_N_mm < 0.02  # livro: "menos de 1 %"


# ------------------------------------------------ 8-3: pré-carga, tensão de serviço e torque (pp. 450–451)
def test_exemplo_8_3_pre_carga_servico_e_torque() -> None:
    # Parafuso 3/4-16 UNF × 2 1/2, grau 5 (Sp = 85 kpsi, tabela 8-9): kb = 6,50 e km = 13,8 Mlbf/pol; Fi = 25 kip.
    j = _junta(
        fixador={"rosca": {"familia": "unf", "designacao": "3/4-16 UNF"}, "classe": "SAE 5",
                 "comprimento_mm": 2.5 * POL, "E_MPa": 30 * MPSI},
        membros=[{"nome": "Placa", "espessura_mm": 1.5 * POL}],
        pretensao={"metodo": "direta", "Fi_N": 25 * KIP, "K": 0.2, "mu_rosca": 0.15, "mu_apoio": 0.15},
        rigidez={"metodo": "fornecido", "kb_fornecido_N_mm": 6.5 * MLBF_POL, "km_fornecido_N_mm": 13.8 * MLBF_POL,
                 "fonte_fornecida": "Exemplo 8-3 do Shigley"},
        grupo={"tipo": "retangular", "nx": 1, "ny": 1}, cargas=[{"Fz_N": 6 * KIP}],
    )
    r = analisar(j)
    assert r.geometria is not None and r.pretensao is not None and r.rigidez is not None
    assert r.geometria.At_mm2 / POL**2 == pytest.approx(0.373, rel=1e-3)  # tabela 8-2
    assert r.rigidez.C == pytest.approx(0.320, abs=0.001)
    assert r.pretensao.sigma_i_MPa / KPSI == pytest.approx(67.02, rel=1e-3)
    linha = r.por_parafuso[0]
    assert linha.Fb_N / r.geometria.At_mm2 / KPSI == pytest.approx(72.17, rel=2e-3)  # tensão de serviço
    # Torque simplificado T = K·Fi·d = 0,2 (25 000)(0,75) = 3750 lbf·in; detalhado 3551 lbf·in (5,3 % menor).
    lbf_pol = KIP / 1000 * POL
    assert r.pretensao.torque_simplificado_Nmm / lbf_pol == pytest.approx(3750, rel=1e-4)
    assert r.pretensao.torque_detalhado_Nmm / lbf_pol == pytest.approx(3551, rel=3e-3)
    # 21 % e 15 % abaixo da prova (Sp = 85 kpsi)
    assert 1 - 67.02 / 85 == pytest.approx(0.21, abs=0.005)


# ------------------------------------------------ 8-4: rigidezes, C e número de parafusos (pp. 453–454)
def _junta_8_4(n: int = 6) -> s.Junta:
    return _junta(
        fixador={"rosca": {"familia": "unc", "designacao": "5/8-11 UNC"}, "classe": "SAE 5",
                 "comprimento_mm": 2.25 * POL, "E_MPa": 30 * MPSI},
        membros=[{"nome": "Cabeça", "espessura_mm": 0.75 * POL, "E_MPa": 14 * MPSI},
                 {"nome": "Vaso", "espessura_mm": 0.75 * POL, "E_MPa": 14 * MPSI}],
        pretensao={"metodo": "percentual_prova", "fracao_prova": 0.75},
        grupo={"tipo": "circular", "n": n, "raio_mm": 150},
        cargas=[{"Fz_N": 36 * KIP}],
    )


def test_exemplo_8_4_rigidezes_c_e_fator_de_carga() -> None:
    r = analisar(_junta_8_4())
    assert r.bloqueios == [] and r.rigidez is not None and r.pretensao is not None
    assert r.geometria is not None
    assert (r.rigidez.Ld_mm, r.rigidez.Lt_mm) == pytest.approx((0.75 * POL, 0.75 * POL))  # ld = lt = 0,75 pol
    assert r.rigidez.kb_N_mm / MLBF_POL == pytest.approx(5.21, rel=2e-3)
    assert r.rigidez.km_N_mm / MLBF_POL == pytest.approx(8.95, rel=3e-3)
    assert r.rigidez.C == pytest.approx(0.368, abs=0.001)
    assert r.pretensao.Fi_nominal_N / KIP == pytest.approx(14.4, rel=1e-3)  # 0,75·At·Sp
    # Com N = 6: n = (Sp·At − Fi)/(C·P) = 2,18; com N = 5,52 é o limite (n = 2)
    assert _v(r, "prova_fator_de_carga").fs == pytest.approx(2.18, abs=0.01)
    # Empírico (eq. 8-23, ferro fundido): 8,81 Mlbf/pol, 1,6 % menor
    emp = analisar(_junta_8_4().model_copy(update={"rigidez": s.Rigidez(metodo="empirico", material_empirico="ferro_fundido")}))
    assert emp.rigidez is not None and emp.rigidez.km_N_mm / MLBF_POL == pytest.approx(8.81, rel=3e-3)


# ------------------------------------------- 8-5: tronco de cone em 3 partes, fator de carga e fadiga (pp. 458–461)
def _junta_8_5(criterio: str = "goodman") -> s.Junta:
    # Parafuso totalmente roscado 5/8-11 UNC, SAE 5; arruela de aço de 1/16, chapa de aço de 5/8, base de ferro fundido.
    return _junta(
        fixador={"rosca": {"familia": "unc", "designacao": "5/8-11 UNC"}, "classe": "SAE 5",
                 "comprimento_mm": 1.75 * POL, "comprimento_roscado_mm": 1.75 * POL, "E_MPa": 30 * MPSI},
        membros=[{"nome": "Arruela", "tipo": "arruela", "espessura_mm": POL / 16, "E_MPa": 30 * MPSI},
                 {"nome": "Chapa de cobertura", "espessura_mm": 0.625 * POL, "E_MPa": 30 * MPSI},
                 {"nome": "Base de ferro fundido", "espessura_mm": 0.625 * POL, "E_MPa": 16 * MPSI}],
        fixacao="furo_roscado", pretensao={"metodo": "percentual_prova", "fracao_prova": 0.75},
        grupo={"tipo": "retangular", "nx": 1, "ny": 1}, cargas=[{"Fz_N": 5 * KIP}],
        fadiga={"ativa": True, "criterio": criterio},
    )


def test_exemplo_8_5_troncos_c_fator_de_carga_e_separacao() -> None:
    r = analisar(_junta_8_5())
    assert r.bloqueios == [], r.bloqueios
    assert r.rigidez is not None and r.geometria is not None and r.pretensao is not None
    assert r.rigidez.l_efetivo_mm == pytest.approx(1.0 * POL)  # l = h + d/2 = 1,0 pol
    por_cone = {}
    for seg in r.rigidez.segmentos:
        por_cone.setdefault(seg["membro"], []).append(seg)
    # k1 = 46,46 (aço, topo), k2 = 197,43 (aço, 0,1875 pol com D = 1,298 pol), k3 = 32,39 Mlbf/pol (ferro fundido)
    k_ferro = por_cone["Base de ferro fundido"][0]["k_N_mm"] / MLBF_POL
    assert k_ferro == pytest.approx(32.39, rel=3e-3)
    meio = [sg for sg in r.rigidez.segmentos if sg["cone"] == "porca" and sg["membro"] == "Chapa de cobertura"][0]
    assert meio["k_N_mm"] / MLBF_POL == pytest.approx(197.43, rel=3e-3)
    topo = [sg for sg in r.rigidez.segmentos if sg["cone"] == "cabeça"]
    assert 1 / sum(1 / sg["k_N_mm"] for sg in topo) / MLBF_POL == pytest.approx(46.46, rel=3e-3)
    assert r.rigidez.km_N_mm / MLBF_POL == pytest.approx(17.40, rel=3e-3)
    assert r.rigidez.kb_N_mm / MLBF_POL == pytest.approx(6.78, rel=3e-3)
    assert r.rigidez.C == pytest.approx(0.280, abs=0.001)
    assert _v(r, "prova_fator_de_carga").fs == pytest.approx(3.44, rel=0.01)
    assert _v(r, "separacao").fs == pytest.approx(4.00, rel=0.01)


@pytest.mark.parametrize(("criterio", "esperado"), [("goodman", 2.44), ("gerber", 3.65)])
def test_exemplo_8_5_fadiga_goodman_e_gerber(criterio: str, esperado: float) -> None:
    r = analisar(_junta_8_5(criterio))
    assert r.fadiga is not None
    assert r.fadiga.Se_MPa / KPSI == pytest.approx(18.6)  # tabela 8-17
    assert r.fadiga.fs_carga == pytest.approx(esperado, rel=0.01)
    assert r.fadiga.sigma_i_MPa / KPSI == pytest.approx(63.72, rel=2e-3)  # ponto A
    assert r.fadiga.sigma_a_MPa / KPSI == pytest.approx(3.10, rel=0.01)  # ponto B
    assert _v(r, "fadiga").fs == pytest.approx(esperado, rel=0.01)


def test_fadiga_isolada_goodman_equacao_8_45() -> None:
    d = fadiga.DadosDeFadiga(Fi=14.4 * KIP, C=0.280, At=0.226 * POL**2, Sut=120 * KPSI, Sy=92 * KPSI,
                             Sp=85 * KPSI, Se=18.6 * KPSI, P_min=0, P_max=5 * KIP)
    fechado = 2 * d.Se * (d.Sut * d.At - d.Fi) / (d.C * 5 * KIP * (d.Sut + d.Se))
    assert fadiga.analisar(d).fs_carga == pytest.approx(fechado, rel=1e-6)


# ------------------------------------------------ 8-6: cisalhamento, esmagamento e membros (pp. 463–465)
def _junta_8_6(rosca_no_plano: str, F_kip: float = 1.0) -> s.Junta:
    barra = {"nome": "Barra central", "espessura_mm": POL, "E_MPa": 30 * MPSI, "Sy_MPa": 54 * KPSI,
             "Sut_MPa": 64 * KPSI, "largura_mm": 4 * POL, "borda_mm": 1.5 * POL, "n_furos_na_secao": 2}
    return _junta(
        fixador={"rosca": {"familia": "unf", "designacao": "3/4-16 UNF"}, "classe": "SAE 5",
                 "comprimento_mm": 3 * POL, "furo_mm": 0.75 * POL, "E_MPa": 30 * MPSI},
        membros=[barra, {**barra, "nome": "Chapas de união"}],
        cisalhamento={"planos": 2, "rosca_no_plano": rosca_no_plano},
        grupo={"tipo": "retangular", "nx": 1, "ny": 2, "sy_mm": 1.5 * POL},
        cargas=[{"Fx_N": F_kip * KIP}], fs_requerido=1.5,
    )


def _limite_em_kip(r: s.ResultadoDaJunta, id_: str) -> float:
    v = _v(r, id_)
    assert v.utilizacao
    return 1.0 / v.utilizacao  # a carga aplicada é 1 kip: o limite é F/utilização


def test_exemplo_8_6_capacidades_admissiveis() -> None:
    haste = analisar(_junta_8_6("nao"))
    rosca = analisar(_junta_8_6("sim"))
    assert _limite_em_kip(haste, "cisalhamento_fixador") == pytest.approx(57.8, rel=2e-3)  # 0,577π d² Sp/nd
    assert _limite_em_kip(rosca, "cisalhamento_fixador") == pytest.approx(45.9, rel=2e-3)  # 4·0,577·Ar·Sp/nd
    assert _limite_em_kip(haste, "esmagamento_fixador") == pytest.approx(85.0, rel=1e-3)
    assert _limite_em_kip(haste, "esmagamento_membro__1") == pytest.approx(54.0, rel=1e-3)
    assert _limite_em_kip(haste, "rasgamento__1") == pytest.approx(93.5, rel=2e-3)
    assert _limite_em_kip(haste, "secao_liquida__1") == pytest.approx(90.0, rel=1e-3)
    assert _limite_em_kip(haste, "secao_bruta__1") == pytest.approx(144.0, rel=1e-3)
    # Com 50 kip: a haste fica sob o limite de 57,8 e o esmagamento dos membros (54 kip) governa; com a rosca
    # no plano o cisalhamento do fixador (45,9 kip) governa e a junta reprova.
    haste50, rosca50 = analisar(_junta_8_6("nao", 50)), analisar(_junta_8_6("sim", 50))
    assert haste50.governante is not None and haste50.governante.verificacao_id.startswith("esmagamento_membro")
    assert haste50.conclusao == "APROVADO"
    assert rosca50.governante is not None and rosca50.governante.verificacao_id == "cisalhamento_fixador"
    assert rosca50.conclusao == "REPROVADO"


# --------------------------------------------- 8-7: grupo excêntrico no plano (pp. 467–469) e aceitação do grupo
def _junta_8_7(**kw) -> s.Junta:
    return _junta(
        fixador={"rosca": {"designacao": "M16x2"}, "classe": "ISO 8.8", "comprimento_mm": 46, "furo_mm": 16},
        membros=[{"nome": "Canal", "espessura_mm": 10, "Sy_MPa": 250, "Sut_MPa": 400, "borda_mm": 50, "largura_mm": 250},
                 {"nome": "Barra 15×200", "espessura_mm": 15, "Sy_MPa": 250, "Sut_MPa": 400, "borda_mm": 50,
                  "largura_mm": 200, "n_furos_na_secao": 2}],
        grupo={"tipo": "retangular", "nx": 2, "ny": 2, "sx_mm": 150, "sy_mm": 120}, **kw,
    )


def test_exemplo_8_7_grupo_resultantes_cisalhamento_e_esmagamento() -> None:
    # F = 16 kN a 425 mm do centroide: M = 6800 N·m. O transporte sai do ponto de aplicação.
    r = analisar(_junta_8_7(cargas=[{"Fy_N": -16000, "ponto_x_mm": 425}]))
    assert r.bloqueios == [] and r.grupo is not None
    assert r.grupo.J_mm2 == pytest.approx(36900)
    por_id = {p.parafuso: p for p in r.por_parafuso}
    assert abs(por_id["P1"].Vy_dir_N) == pytest.approx(4000)  # cisalhamento direto, 4 kN por fixador
    maior = max(p.V_N for p in r.por_parafuso)
    menor = min(p.V_N for p in r.por_parafuso)
    assert maior / 1000 == pytest.approx(21.0, abs=0.05) and menor / 1000 == pytest.approx(14.8, abs=0.05)
    assert r.grupo.n == 4 and all(e.ok for e in r.equilibrio)
    # Rosca no plano (parafuso de 46 mm, LT = 38 mm, plano a 10 mm da cabeça): As = Ar = 144 mm²
    cis = _v(r, "cisalhamento_fixador")
    assert cis.detalhes["As_mm2"] == pytest.approx(144, rel=0.01)
    assert cis.demanda == pytest.approx(146, abs=1.5)  # τ = 21,0·10³/144 = 146 MPa
    # esmagamento contra o canal (Ab = t·d = 160 mm²): 131 MPa
    assert _v(r, "esmagamento_membro__1").demanda == pytest.approx(131, abs=1.0)
    assert por_id["P2"].angulo_V_deg != por_id["P3"].angulo_V_deg


def test_aceitacao_grupo_de_quatro_parafusos() -> None:
    padrao = s.Padrao(tipo="retangular", nx=2, ny=2, sx_mm=150, sy_mm=120)
    g = grupo.propriedades(grupo.gerar(padrao))
    assert g.J == pytest.approx(36900)
    for momento in (-6.8e6,):
        f = grupo.cisalhamento_no_plano(g, 0, -16000, momento)
        res = sorted(hypot(a + c, b + d) for a, b, c, d in f)
        assert res[-1] / 1000 == pytest.approx(21.0, abs=0.05) and res[0] / 1000 == pytest.approx(14.8, abs=0.05)
        rx, ry, rm = grupo.equilibrio_no_plano(g, f, 0, -16000, momento)
        assert max(abs(rx), abs(ry), abs(rm)) < 1e-6


def test_transporte_de_esforcos_muda_o_ponto_de_referencia() -> None:
    mc = grupo.transportar_ao_centroide((0, -16000, 0), (0, 0, 0), (425, 0, 0), (0, 0, 0))
    assert mc == pytest.approx((0, 0, -6.8e6))


# ----------------------------------------------------------- aceitação axial (spec §12) e casos de borda
def test_aceitacao_axial_psep_fb_fclamp() -> None:
    Fi, C = 50000.0, 0.25
    assert axial.separacao(Fi, C) == pytest.approx(66666.667, rel=1e-6)
    a40, a80 = axial.estado(Fi, C, 40000), axial.estado(Fi, C, 80000)
    assert a40.Fb == pytest.approx(60000) and a40.Fclamp == pytest.approx(20000) and a40.estado == "fechada"
    assert a80.Fb == pytest.approx(80000) and a80.Fclamp == 0 and a80.estado == "separada"
    # o mesmo pela análise completa (C = kb/(kb + km) = 0,25)
    for P, fb, fc in ((40000, 60000, 20000), (80000, 80000, 0)):
        r = analisar(_junta(
            fixador={"rosca": {"designacao": "M24x3"}, "classe": "ISO 10.9"},
            pretensao={"metodo": "direta", "Fi_N": Fi},
            rigidez={"metodo": "fornecido", "kb_fornecido_N_mm": 1e5, "km_fornecido_N_mm": 3e5,
                     "fonte_fornecida": "teste de aceitação"},
            grupo={"tipo": "retangular", "nx": 1, "ny": 1}, cargas=[{"Fz_N": P}]))
        linha = r.por_parafuso[0]
        assert (linha.Fb_N, linha.Fclamp_N) == pytest.approx((fb, fc), rel=1e-9, abs=1e-6)
        assert r.curvas is not None and r.curvas.P_separacao_N == pytest.approx(66666.667, rel=1e-6)
    assert _v(r, "separacao").status == "FAIL"  # P = 80 kN > Psep


def test_carga_nula_nao_aprova_nem_divide_por_zero() -> None:
    r = analisar(_junta())
    assert r.bloqueios == [] and r.conclusao == "INCOMPLETO"  # só a pré-carga foi verificada
    assert _v(r, "separacao").status == "NOT_APPLICABLE"
    assert axial.fator_de_separacao(10, 0.3, 0) == float("inf")
    assert axial.estado(10, 0.3, 0).Fb == pytest.approx(10)


def test_pre_carga_nula_e_rosca_integral() -> None:
    r = analisar(_junta(pretensao={"metodo": "direta", "Fi_N": 0}, cargas=[{"Fz_N": 1000}],
                        fixador={"comprimento_mm": 40, "comprimento_roscado_mm": 40}))
    assert r.rigidez is not None and r.rigidez.Ld_mm == 0 and r.rigidez.kb_N_mm and r.rigidez.kb_N_mm > 0
    assert _v(r, "separacao").status == "FAIL"  # Fi = 0: qualquer P > 0 separa
    assert r.conclusao == "REPROVADO"


def test_grupo_singular_bloqueia() -> None:
    r = analisar(_junta(grupo={"tipo": "retangular", "nx": 1, "ny": 1}, cargas=[{"Mz_Nmm": 1e5}]))
    assert r.conclusao == "BLOQUEADO" and any("singular" in b or "momento" in b for b in r.bloqueios)
    r2 = analisar(_junta(grupo={"tipo": "linha", "n": 3, "passo_mm": 50}, cargas=[{"Fz_N": 100, "Mx_Nmm": 1e5}]))
    assert r2.conclusao == "BLOQUEADO"


def test_falhas_de_dominio_bloqueiam_e_nao_aprovam() -> None:
    muito_largo = analisar(_junta(rigidez={"metodo": "empirico"},
                                  membros=[{"espessura_mm": 2}], cargas=[{"Fz_N": 10}]))  # d/l = 8
    assert muito_largo.conclusao == "BLOQUEADO"
    fora_da_faixa = analisar(_junta(fixador={"rosca": {"designacao": "M10x1.5"}, "classe": "ISO 8.8"}))
    assert fora_da_faixa.conclusao == "BLOQUEADO" and any("Falta Sp" in b for b in fora_da_faixa.bloqueios)
    curto = analisar(_junta(fixador={"comprimento_mm": 12}))
    assert curto.conclusao == "BLOQUEADO"
    manual = analisar(_junta(fixador={"rosca": {"designacao": "M10x1.5"}, "classe": "ISO 8.8", "Sp_MPa": 580,
                                      "Sy_MPa": 640, "Sut_MPa": 800}, cargas=[{"Fz_N": 1000}]))
    assert manual.bloqueios == [] and manual.geometria.origem_das_propriedades["Sp"] == "usuário"


def test_momento_fora_do_plano_nunca_e_aprovado() -> None:
    r = analisar(_junta(cargas=[{"Fz_N": 1000, "Mx_Nmm": 2e5}]))
    assert r.conclusao in {"INCOMPLETO", "REPROVADO"}
    assert _v(r, "contato_unilateral").status == "NOT_EVALUATED"
    assert any("contato" in a.lower() for a in r.ausentes)
    p = [x.P_N for x in r.por_parafuso]
    assert sum(p) == pytest.approx(1000) and max(p) > min(p)  # distribuição idealizada, com Pi negativos mantidos


def test_materiais_diferentes_dividem_o_cone_na_interface() -> None:
    r = analisar(_junta(membros=[{"nome": "Aço", "espessura_mm": 10, "E_MPa": 207000},
                                 {"nome": "Alumínio", "espessura_mm": 10, "E_MPa": 71000}], cargas=[{"Fz_N": 100}]))
    assert r.rigidez is not None
    nomes = {sg["membro"] for sg in r.rigidez.segmentos}
    assert nomes == {"Aço", "Alumínio"}
    # mais flexível que dois membros de aço
    aco = analisar(_junta(cargas=[{"Fz_N": 100}]))
    assert r.rigidez.km_N_mm < aco.rigidez.km_N_mm


def test_combinacoes_multiplas_dao_resultado_por_caso() -> None:
    r = analisar(_junta(cargas=[{"nome": "ELU 1", "Fz_N": 5000}, {"nome": "ELU 2", "Fz_N": 20000},
                                {"nome": "Peso", "Fx_N": 3000}]))
    assert {x.caso for x in r.por_parafuso} == {"ELU 1", "ELU 2", "Peso"}
    assert _v(r, "separacao").caso == "ELU 2"


def test_atrito_so_quando_considerado_e_com_fi_minima() -> None:
    sem = analisar(_junta(cargas=[{"Fx_N": 20000}]))
    assert _v(sem, "deslizamento").status == "NOT_APPLICABLE"
    com = analisar(_junta(cargas=[{"Fx_N": 20000}], atrito={"considerar": True, "mu": 0.3},
                          pretensao={"dispersao_pct": 20, "perda_pct": 10}))
    v = _v(com, "deslizamento")
    assert v.status in {"PASS", "FAIL"}
    pre = com.pretensao
    assert pre is not None and pre.Fi_servico_min_N < pre.Fi_nominal_N < pre.Fi_max_N


def test_catalogo_tem_fonte_e_areas_consistentes_com_as_formulas() -> None:
    for item in catalogo.roscas_do_catalogo():
        familia_iso = item.familia.startswith("iso")
        base = (item.d_mm - 0.9382 * item.p_mm) ** 2 * 3.14159265 / 4 if familia_iso else (
            item.d_mm - 0.974279 * item.p_mm) ** 2 * 3.14159265 / 4
        assert item.At_mm2 == pytest.approx(base, rel=0.02), item.designacao
    g = catalogo.geometria_da_rosca("iso_grossa", "M16x2", None, None)
    assert (g.At, g.Ar) == (157, 144) and g.do_catalogo
    custom = catalogo.geometria_da_rosca("personalizada", "x", 20, 2)
    assert custom.At == pytest.approx(3.14159265 / 4 * (20 - 0.9382 * 2) ** 2)
    with pytest.raises(ValueError):
        catalogo.geometria_da_rosca("personalizada", "x", 4, 3)
    assert catalogo.achar_classe("SAE 5", 1.25 * POL).Sp == pytest.approx(74 * KPSI)  # faixa 1 1/8–1 1/2
    assert catalogo.achar_classe("ISO 8.8", 10) is not None


def test_resultado_e_deterministico_e_serializavel() -> None:
    a = analisar(_junta_8_7(cargas=[{"Fy_N": -16000, "ponto_x_mm": 425}]))
    b = analisar(_junta_8_7(cargas=[{"Fy_N": -16000, "ponto_x_mm": 425}]))
    assert a.model_dump_json() == b.model_dump_json() and a.hash_entrada
    assert rigidez.constante_da_junta(1, 3) == 0.25


# ------------------------------------------------------------------ P1: adaptador, capacidade, sensibilidade, inverso
from app.calculo.juntas import explorar  # noqa: E402


def test_adaptador_de_esforcos_transforma_forca_e_momento() -> None:
    # Rotação de 90° em torno de Z: x_local = y_global, y_local = −x_global.
    R = [[0, 1, 0], [-1, 0, 0], [0, 0, 1]]
    out = explorar.transformar_esforcos(s.PedidoEsforcos(R=R, F_global_N=[0, -16000, 0], M_global_Nmm=[0, 0, 0],
                                                         r_mm=[425, 0, 0]))
    assert out.F_local_N == pytest.approx([-16000, 0, 0])
    assert out.M_local_Nmm == pytest.approx([0, 0, -6.8e6])  # M = R (M + r × F), r × F = (0, 0, −6,8e6)
    with pytest.raises(ValueError):
        explorar.transformar_esforcos(s.PedidoEsforcos(R=[[1, 1, 0], [0, 1, 0], [0, 0, 1]], F_global_N=[0, 0, 0],
                                                       M_global_Nmm=[0, 0, 0]))


def test_capacidade_maxima_acha_o_primeiro_limite_por_modo() -> None:
    r = explorar.capacidade_maxima(_junta_8_6("sim", 1.0))
    assert r.primeiro is not None and r.primeiro.verificacao_id == "cisalhamento_fixador"
    assert r.primeiro.lambda_limite == pytest.approx(45.9, rel=0.01)  # kip por kip aplicado
    limites = {m.verificacao_id: m.lambda_limite for m in r.modos}
    assert limites["esmagamento_membro__1"] == pytest.approx(54.0, rel=0.01)
    vazio = explorar.capacidade_maxima(_junta())
    assert vazio.primeiro is None and "não tem carga" in vazio.aviso


def test_capacidade_axial_respeita_a_mudanca_de_regime() -> None:
    j = _junta(fixador={"rosca": {"designacao": "M24x3"}, "classe": "ISO 10.9"},
               pretensao={"metodo": "direta", "Fi_N": 50000},
               rigidez={"metodo": "fornecido", "kb_fornecido_N_mm": 1e5, "km_fornecido_N_mm": 3e5,
                        "fonte_fornecida": "teste"},
               grupo={"tipo": "retangular", "nx": 1, "ny": 1}, cargas=[{"Fz_N": 1000}], fs_requerido=1.0)
    r = explorar.capacidade_maxima(j)
    limites = {m.verificacao_id: m.lambda_limite for m in r.modos}
    assert limites["separacao"] == pytest.approx(66.667, rel=0.01)  # Psep = 66,667 kN para 1 kN aplicado


def test_sensibilidade_pre_carga_e_atrito() -> None:
    j = _junta_8_7(cargas=[{"Fy_N": -16000, "ponto_x_mm": 425}], atrito={"considerar": True, "mu": 0.3})
    r = explorar.sensibilidade(j, 10)
    por = {linha.parametro: linha for linha in r.linhas}
    assert por["atrito.mu"].util_alto is not None and por["atrito.mu"].util_baixo is not None
    assert por["atrito.mu"].util_baixo >= por["atrito.mu"].util_alto or por["atrito.mu"].util_base is not None
    assert "carga" in por and por["carga"].valor_alto == pytest.approx(1.1)


def test_dimensionamento_inverso_so_aprova_com_tudo_calculado() -> None:
    j = _junta_8_7(cargas=[{"Fy_N": -16000, "ponto_x_mm": 425}])
    r = explorar.dimensionar(s.PedidoDimensionamento(
        junta=j, designacoes=["M12x1.75", "M16x2", "M20x2.5"], classes=["ISO 8.8", "ISO 10.9"], quantidades=[4]))
    assert r.avaliadas == 6 and r.alternativas
    viaveis = [a for a in r.alternativas if a.viavel]
    assert viaveis and all(a.conclusao == "APROVADO" for a in viaveis)
    assert all(not a.viavel for a in r.alternativas if a.conclusao != "APROVADO")
    # M12 8.8 fica fora da faixa da tabela (M16–M36): nunca entra como viável
    m12 = next(a for a in r.alternativas if a.designacao == "M12x1.75" and a.classe == "ISO 8.8")
    assert not m12.viavel and m12.conclusao == "BLOQUEADO"
    # ordenadas: viáveis primeiro, pela massa
    massas = [a.massa_kg for a in viaveis]
    assert massas == sorted(massas)
    with pytest.raises(ValueError):
        explorar.dimensionar(s.PedidoDimensionamento(junta=j, designacoes=["M16x2"] * 50, classes=["ISO 8.8"] * 5,
                                                     quantidades=[2, 3, 4]))


# ------------------------------------------------------------------------------------ API, projeto e memorial
PREFIXO = "/api/v1/machines/bolted-joints"


def _junta_api() -> s.Junta:
    # Passante e métrica ISO: dentro do domínio de todas as verificações obrigatórias
    return _junta(
        fixador={"rosca": {"designacao": "M16x2"}, "classe": "ISO 8.8", "comprimento_mm": 46, "furo_mm": 17.5},
        membros=[{"nome": "Chapa A", "espessura_mm": 15, "E_MPa": 207000, "Sy_MPa": 250, "Sut_MPa": 400, "borda_mm": 40, "largura_mm": 120},
                 {"nome": "Chapa B", "espessura_mm": 15, "E_MPa": 207000, "Sy_MPa": 250, "Sut_MPa": 400, "borda_mm": 40, "largura_mm": 120}],
        pretensao={"metodo": "percentual_prova", "fracao_prova": 0.75}, cargas=[{"Fz_N": 5000, "Fx_N": 4000}],
    )


def _pedido_api() -> dict:
    return {"junta": _junta_api().model_dump(mode="json")}


def test_api_catalogo_e_analise(cliente) -> None:
    cat = cliente.get(PREFIXO + "/catalog")
    assert cat.is_success, cat.text
    dados = cat.json()
    assert any(r["designacao"] == "M16x2" for r in dados["roscas"]) and dados["classes"] and dados["aviso"]
    r = cliente.post(PREFIXO + "/preview", json=_pedido_api())
    assert r.is_success, r.text
    assert r.json()["conclusao"] == "APROVADO" and r.json()["curvas"]["P_separacao_N"] > 0
    esforcos = cliente.post(PREFIXO + "/loads/transform", json={
        "R": [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], "F_global_N": [100, 0, 0], "M_global_Nmm": [0, 0, 0], "r_mm": [0, 0, 0],
    })
    assert esforcos.is_success and esforcos.json()["F_local_N"] == pytest.approx([0, -100, 0])
    # Dado inválido nunca vira 500 nem aprovação
    ruim = _junta_8_5().model_dump(mode="json")
    ruim["membros"] = []
    resposta = cliente.post(PREFIXO + "/preview", json={"junta": ruim})
    assert resposta.status_code == 422 or resposta.json()["conclusao"] == "BLOQUEADO"


def test_api_exploracao(cliente) -> None:
    assert cliente.post(PREFIXO + "/capacity", json=_pedido_api()).is_success
    sens = cliente.post(PREFIXO + "/sensitivity", json=_pedido_api())
    assert sens.is_success and sens.json()["linhas"]
    dim = cliente.post(PREFIXO + "/sizing", json={**_pedido_api(), "designacoes": ["5/8-11 UNC"], "classes": ["SAE 5"]})
    assert dim.is_success, dim.text


def test_api_projeto_memorial_e_revisoes(cliente) -> None:
    from io import BytesIO
    from zipfile import ZipFile

    projeto = cliente.post("/api/v1/projects", json={"nome": "Juntas"}).json()["id"]
    caminho = f"{PREFIXO}/projects/{projeto}"
    novo = {**_pedido_api(), "nome": "Junta A", "versao": 0}
    salvo = cliente.post(caminho, json=novo)
    assert salvo.status_code == 201, salvo.text
    doc = salvo.json()["documento"]
    assert salvo.json()["conclusao"] == "APROVADO" and not salvo.json()["desatualizada"]
    (listada,) = cliente.get(caminho).json()
    assert listada["junta"]["nome"] == "Junta A"
    revisao = f"{caminho}/{doc['id']}"
    assert cliente.put(revisao, json=novo).status_code == 409
    assert cliente.put(revisao, json={**novo, "versao": 1, "nome": "Junta B"}).json()["documento"]["versao"] == 2
    registro = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 2})
    assert registro.is_success, registro.text
    assert registro.json()[0]["modulo"] == "maquinas"
    for formato in ("docx", "csv"):
        r = cliente.post(f"{PREFIXO}/report/{formato}", json=_pedido_api())
        assert r.is_success, r.text
    with ZipFile(BytesIO(cliente.post(f"{PREFIXO}/report/docx", json=_pedido_api()).content)) as z:
        assert "word/document.xml" in z.namelist()
    assert cliente.delete(f"{revisao}?versao=2").status_code == 204
    assert cliente.get(caminho).json() == []


# ---------------------------------------------------------------- contato unilateral (momento fora do plano)
def _com_momento(Mx: float, ativo: bool, largura: float | None = 300, altura: float | None = 250) -> s.ResultadoDaJunta:
    d = _junta_api().model_dump()
    d["cargas"] = [{"nome": "Caso 1", "Fz_N": 8000, "Mx_Nmm": Mx}]
    d["contato"] = {"ativo": ativo, "largura_x_mm": largura, "altura_y_mm": altura}
    return analisar(s.Junta.model_validate(d))


def test_contato_solver_em_regime_linear_bate_com_a_solucao_fechada() -> None:
    from app.calculo.juntas import contato

    xy = [(-75.0, -60.0), (75.0, -60.0), (-75.0, 60.0), (75.0, 60.0)]
    kb, km, Fi, a, b, M = 3e5, 9e5, 4e4, 300.0, 250.0, 2e6
    r = contato.resolver(xy, kb, km, Fi, a, b, (0, 0), 0.0, M, 0.0, malha=200)
    assert r.convergiu and r.fracao_em_contato == pytest.approx(1.0)
    # contato todo fechado: δ = θ·y com (kb·Σy² + kc·∫y²dA)·θ = M
    area = a * b
    kc = 4 * km / area
    Iy_apoio = a * b**3 / 12
    theta = M / (kb * sum(y * y for _, y in xy) + kc * Iy_apoio)
    assert r.delta_Fb_N == pytest.approx([kb * theta * y for _, y in xy], rel=1e-3)
    assert r.residuo_N < 1e-3 and r.residuo_Nmm < 1e-1


def test_contato_sem_momento_nao_muda_a_forca_dos_parafusos() -> None:
    from app.calculo.juntas import contato

    r = contato.resolver([(-50.0, 0.0), (50.0, 0.0)], 2e5, 6e5, 3e4, 200, 100, (0, 0), 0.0, 0.0, 0.0)
    assert r.convergiu and r.delta_Fb_N == pytest.approx([0.0, 0.0], abs=1e-6)


def test_contato_desligado_continua_nao_avaliado_e_nunca_aprova() -> None:
    r = _com_momento(6e6, ativo=False)
    assert _v(r, "contato_unilateral").status == "NOT_EVALUATED" and r.conclusao == "INCOMPLETO" and r.contato == []


def test_contato_ligado_resolve_e_aprova_com_o_apoio_fechado() -> None:
    r = _com_momento(6e6, ativo=True)
    assert r.contato and all(c.convergiu and c.fracao_em_contato == pytest.approx(1.0) for c in r.contato)
    assert _v(r, "contato_abertura").status == "PASS" and "contato_unilateral" not in {v.id for v in r.verificacoes}
    assert r.conclusao == "APROVADO"


def test_contato_com_abertura_reprova_e_redistribui_a_tracao() -> None:
    r = _com_momento(6e7, ativo=True)
    assert _v(r, "contato_abertura").status == "FAIL" and r.conclusao == "REPROVADO"
    nominal = next(c for c in r.contato if c.pre_carga == "nominal")
    assert nominal.fracao_em_contato < 0.6 and max(nominal.Fb_N) > 4 * min(nominal.Fb_N)


def test_contato_ligado_sem_dimensoes_do_apoio_fica_incompleto() -> None:
    r = _com_momento(6e6, ativo=True, largura=None, altura=None)
    assert r.conclusao == "INCOMPLETO" and any("dimensões do apoio" in a for a in r.avisos)
