"""Memorial da junta aparafusada: o registro técnico e o Word saem do mesmo ``ResultadoDaJunta`` da tela."""

import csv
from base64 import b64encode
from io import StringIO
from typing import Any

from app.calculo import memoriais
from app.calculo.juntas import METODO, VERSAO_DO_MOTOR
from app.calculo.juntas.desenho import figura_do_memorial
from app.calculo.registros import criar_registro_tecnico
from app.schemas import juntas as s

_STATUS = {
    "PASS": "OK",
    "FAIL": "Não OK",
    "NOT_APPLICABLE": "N/A",
    "NOT_EVALUATED": "Alerta",
    "OUT_OF_DOMAIN": "Alerta",
}
_TEXTO_DO_STATUS = {
    "PASS": "atende",
    "FAIL": "não atende",
    "NOT_APPLICABLE": "não se aplica",
    "NOT_EVALUATED": "não avaliada",
    "OUT_OF_DOMAIN": "fora do domínio do método",
}


def _num(valor: float | None, casas: int | None = None) -> str:
    """Número legível: sem casas decimais demais nas grandezas grandes (N, N·mm)."""
    if valor is None:
        return "—"
    if casas is None:
        casas = 0 if abs(valor) >= 1000 else 1 if abs(valor) >= 100 else 2 if abs(valor) >= 1 else 3
    if valor != 0 and (abs(valor) >= 1e6 or abs(valor) < 1e-3):
        return f"{valor:.{casas}e}"
    return f"{valor:,.{casas}f}".replace(",", " ")


def _status(v: s.Verificacao) -> str:
    if v.status == "NOT_EVALUATED" and not v.obrigatoria:
        return "Info"
    return _STATUS[v.status]


def _entradas(j: s.Junta) -> dict[str, Any]:
    f, p, r = j.fixador, j.pretensao, j.rigidez
    entradas: dict[str, Any] = {
        "Fixador": f"{f.rosca.designacao or f'd = {f.rosca.d_mm} mm, p = {f.rosca.p_mm} mm'}, classe {f.classe or 'informada'}",
        "Fixação": "furo roscado (parafuso que rosca no membro)" if j.fixacao == "furo_roscado" else "passante com porca",
        "Membros (cabeça → porca)": "; ".join(
            f"{m.nome or m.tipo}: t = {_num(m.espessura_mm, 2)} mm"
            + (f", E = {_num(m.E_MPa, 0)} MPa" if m.E_MPa else "")
            for m in j.membros
        ),
        "Pré-carga": {
            "direta": f"Fi = {_num(p.Fi_N, 0)} N",
            "percentual_prova": f"{_num((p.fracao_prova or 0) * 100, 1)} % da carga de prova",
            "torque": f"torque T = {_num(p.torque_Nmm, 0)} N·mm ({p.modelo_torque})",
        }.get(p.metodo, p.metodo),
        "Dispersão e perda da pré-carga": f"±{_num(p.dispersao_pct, 1)} % e {_num(p.perda_pct, 1)} %",
        "Rigidez dos membros": r.metodo,
        "Padrão de parafusos": f"{j.grupo.tipo}, {len(j.grupo.parafusos) if j.grupo.parafusos else 'gerado pelo padrão'}",
        "Atrito entre membros": f"μ = {j.atrito.mu}, {j.atrito.n_interfaces} interface(s)" if j.atrito.considerar else "não considerado",
        "Fator de segurança requerido": j.fs_requerido,
        "Combinações de carga": "; ".join(
            f"{k + 1}: Fx={_num(c.Fx_N, 0)} Fy={_num(c.Fy_N, 0)} Fz={_num(c.Fz_N, 0)} N; "
            f"Mx={_num(c.Mx_Nmm, 0)} My={_num(c.My_Nmm, 0)} Mz={_num(c.Mz_Nmm, 0)} N·mm"
            for k, c in enumerate(j.cargas)
        ),
    }
    if j.fadiga.ativa:
        entradas["Fadiga"] = f"critério {j.fadiga.criterio}; P entre {_num(j.fadiga.P_min_N, 0)} e {_num(j.fadiga.P_max_N, 0)} N"
    return entradas


def _tabelas(r: s.ResultadoDaJunta) -> list[dict[str, Any]]:
    tabelas: list[dict[str, Any]] = []
    if r.geometria:
        g = r.geometria
        tabelas.append({
            "legenda": "Geometria e propriedades do parafuso",
            "cabecalhos": ["Grandeza", "Valor", "Origem"],
            "linhas": [
                ["Rosca", f"{g.designacao} (d = {_num(g.d_mm, 2)} mm, p = {_num(g.p_mm, 2)} mm)", g.fonte],
                ["At / Ar [mm²]", f"{_num(g.At_mm2, 2)} / {_num(g.Ar_mm2, 2)}", g.fonte],
                ["Sp / Sy / Sut [MPa]", f"{_num(g.Sp_MPa, 0)} / {_num(g.Sy_MPa, 0)} / {_num(g.Sut_MPa, 0)}",
                 g.origem_das_propriedades.get("Sp", g.classe)],
                ["Comprimento de aperto [mm]", _num(g.L_grip_mm, 2), "geometria dos membros"],
            ],
        })
    if r.rigidez:
        k = r.rigidez
        tabelas.append({
            "legenda": "Rigidezes e constante da junta",
            "cabecalhos": ["Grandeza", "Valor"],
            "linhas": [["kb [N/mm]", _num(k.kb_N_mm, 0)], ["km [N/mm]", _num(k.km_N_mm, 0)],
                       ["C = kb/(kb+km)", _num(k.C, 4)], ["Método", k.fonte or k.metodo]],
        })
    if r.pretensao:
        p = r.pretensao
        tabelas.append({
            "legenda": "Pré-carga (envoltória de montagem e de serviço)",
            "cabecalhos": ["Grandeza", "Valor [N]"],
            "linhas": [["Fi nominal", _num(p.Fi_nominal_N, 0)], ["Fi mínima / máxima", f"{_num(p.Fi_min_N, 0)} / {_num(p.Fi_max_N, 0)}"],
                       ["Fi mínima em serviço", _num(p.Fi_servico_min_N, 0)], ["Carga de prova Fp", _num(p.Fp_N, 0)],
                       ["Torque de montagem [N·mm]", _num(p.torque_detalhado_Nmm or p.torque_simplificado_Nmm, 0)]],
        })
    if r.grupo:
        gr = r.grupo
        tabelas.append({
            "legenda": "Grupo de parafusos: centroide e momentos polares",
            "cabecalhos": ["Grandeza", "Valor"],
            "linhas": [["n", gr.n], ["Centroide (x, y) [mm]", f"{_num(gr.xc_mm, 2)}; {_num(gr.yc_mm, 2)}"],
                       ["J = Σ(x²+y²) [mm²]", _num(gr.J_mm2, 1)],
                       ["Ix / Iy [mm²]", f"{_num(gr.Ix_mm2, 1)} / {_num(gr.Iy_mm2, 1)}"]],
        })
    if r.por_parafuso:
        tabelas.append({
            "legenda": "Esforços em cada parafuso, por combinação",
            "cabecalhos": ["Caso", "Parafuso", "x [mm]", "y [mm]", "V [N]", "P [N]", "Fb [N]", "Fclamp [N]", "Estado", "Util."],
            "linhas": [[x.caso, x.parafuso, _num(x.x_mm, 1), _num(x.y_mm, 1), _num(x.V_N, 0), _num(x.P_N, 0),
                        _num(x.Fb_N, 0), _num(x.Fclamp_N, 0), x.estado, _num(x.utilizacao, 3)] for x in r.por_parafuso],
            "fonte": 7,
        })
    if r.contato:
        tabelas.append({
            "legenda": "Contato unilateral (placa rígida sobre apoio que só comprime), por caso e pré-carga",
            "cabecalhos": ["Caso", "Pré-carga", "Área em contato", "p máx. [MPa]", "p0 [MPa]", "Parafusos na zona aberta",
                           "Fb mín. [N]", "Fb máx. [N]"],
            "linhas": [[c.caso, c.pre_carga, f"{c.fracao_em_contato * 100:.0f} %", _num(c.p_max_MPa, 2), _num(c.p0_MPa, 2),
                        c.parafusos_na_zona_aberta, _num(min(c.Fb_N), 0), _num(max(c.Fb_N), 0)] for c in r.contato],
        })
    if r.equilibrio:
        tabelas.append({
            "legenda": "Conferência do equilíbrio (resultante dos parafusos contra a carga aplicada)",
            "cabecalhos": ["Caso", "ΔFx [N]", "ΔFy [N]", "ΔMz [N·mm]", "ΔFz [N]", "Situação"],
            "linhas": [[e.caso, _num(e.residuo_Fx_N, 4), _num(e.residuo_Fy_N, 4), _num(e.residuo_Mz_Nmm, 4),
                        _num(e.residuo_Fz_N, 4), "ok" if e.ok else "fora da tolerância"] for e in r.equilibrio],
        })
    return tabelas


def _verificacoes(r: s.ResultadoDaJunta) -> list[dict[str, Any]]:
    vistos: dict[str, int] = {}
    saida: list[dict[str, Any]] = []
    for v in r.verificacoes:
        nome = v.titulo + (f" — {v.parafuso}" if v.parafuso else "") + (f" ({v.caso})" if v.caso else "")
        vistos[nome] = vistos.get(nome, 0) + 1
        if vistos[nome] > 1:
            nome += f" [{vistos[nome]}]"
        formula = "; ".join(
            x for x in (
                f"demanda = {_num(v.demanda)} {v.unidade}" if v.demanda is not None else "",
                f"capacidade = {_num(v.capacidade)} {v.unidade}" if v.capacidade is not None else "",
                f"FS = {_num(v.fs, 2)} (requerido {_num(v.fs_requerido, 2)})" if v.fs is not None else "",
                f"situação: {_TEXTO_DO_STATUS[v.status]}",
                v.aviso,
            ) if x
        )
        saida.append({
            "nome": nome, "solicitante": v.demanda, "resistente": v.capacidade, "unidade": v.unidade,
            "aproveitamento_pct": None if v.utilizacao is None else v.utilizacao * 100,
            "status": _status(v), "fórmula": formula, "referência": v.referencia,
            "equações": [v.equacao] if v.equacao else [],
        })
    return saida


def registro(junta: s.Junta, r: s.ResultadoDaJunta) -> dict[str, Any]:
    """Registro técnico da análise: o que a tela mostra e o que o Word escreve vêm daqui."""
    alertas = [*r.bloqueios, *r.avisos, *(f"Não calculado: {x}" for x in r.ausentes)]
    reg = criar_registro_tecnico(
        "maquinas.juntas_aparafusadas", modulo="maquinas", id_tecnico="juntas_aparafusadas",
        titulo_do_modulo="Elementos de máquinas", titulo=junta.nome or "Junta aparafusada",
        status="Calculado" if r.conclusao in ("APROVADO", "REPROVADO") else "Pendente",
        resumo=r.resumo, entradas=_entradas(junta),
        resultados={
            "conclusão": r.conclusao,
            "parafuso crítico": r.parafuso_critico or "—",
            "membro crítico": r.membro_critico or "—",
            "verificações": _verificacoes(r),
            "tabelas_memorial": _tabelas(r),
        },
        premissas=r.hipoteses, alertas=alertas, referencias=r.referencias,
        conclusao=f"{r.conclusao}: {r.resumo}",
        equacoes=["C = kb / (kb + km)", "Fb = Fi + C·P", "Fclamp = Fi − (1 − C)·P", "Psep = Fi / (1 − C)"],
    )
    reg["metodo"] = METODO
    reg["metodo_versao"] = VERSAO_DO_MOTOR
    reg["titulo_do_documento"] = "Junta aparafusada"
    reg["figura_studio"] = b64encode(figura_do_memorial(r)).decode("ascii")
    reg["figura_studio_legenda"] = "Vista XY do grupo, Fb(P) e Fclamp(P) do parafuso crítico e diagrama de fadiga."
    return reg


def word(junta: s.Junta, r: s.ResultadoDaJunta) -> bytes:
    return memoriais.trecho(registro(junta, r))


def csv_do_resultado(r: s.ResultadoDaJunta) -> bytes:
    arquivo = StringIO(newline="")
    w = csv.writer(arquivo)
    w.writerow(["Conclusão", r.conclusao])
    w.writerow(["Resumo", r.resumo])
    w.writerow([])
    w.writerow(["Verificação", "Parafuso", "Caso", "Status", "Demanda", "Capacidade", "Unidade", "Utilização", "FS", "Equação", "Referência"])
    w.writerows(
        [v.titulo, v.parafuso, v.caso, v.status, v.demanda, v.capacidade, v.unidade, v.utilizacao, v.fs, v.equacao, v.referencia]
        for v in r.verificacoes
    )
    w.writerow([])
    w.writerow(["Caso", "Parafuso", "x_mm", "y_mm", "V_N", "P_N", "Fb_N", "Fclamp_N", "Estado"])
    w.writerows([x.caso, x.parafuso, x.x_mm, x.y_mm, x.V_N, x.P_N, x.Fb_N, x.Fclamp_N, x.estado] for x in r.por_parafuso)
    return arquivo.getvalue().encode("utf-8-sig")
