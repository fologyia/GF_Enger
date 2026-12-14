"""Análise estática e transformações do tensor de tensões."""

from base64 import b64encode
from dataclasses import asdict
from math import hypot
from typing import Any

from app.schemas import analises as s
from app.schemas.maquinas import GraficoMaquina, TabelaMaquina
from core import failure_criteria as criterios
from core import mohr_analysis as mohr
from core import static_analysis as est
from core.desenho_tensoes import figura_dos_elementos


def _plano(e: s.TensoesPlanas, theta: float = 0) -> mohr.ResultadoEstadoPlano:
    return mohr.analisar_estado_plano(e.sigma_x_MPa, e.sigma_y_MPa, e.tau_xy_MPa, theta)


def _figura(e: s.TensoesPlanas, theta: float = 0) -> tuple[str, str, str]:
    f = figura_dos_elementos(e.sigma_x_MPa, e.sigma_y_MPa, e.tau_xy_MPa, theta)
    return f.titulo, b64encode(f.png).decode("ascii"), f.legenda


def _circulo_plano(e: s.TensoesPlanas, r: mohr.ResultadoEstadoPlano) -> tuple[list[s.CirculoAnalise], list[s.MarcadorTensao]]:
    pontos = (
        ("X", e.sigma_x_MPa, e.tau_xy_MPa),
        ("Y", e.sigma_y_MPa, -e.tau_xy_MPa),
        ("X′", r.transformacao.sigma_x_linha, r.transformacao.tau_x_linha_y_linha),
        ("Y′", r.transformacao.sigma_y_linha, -r.transformacao.tau_x_linha_y_linha),
    )
    return [s.CirculoAnalise(nome="Estado plano", centro=r.centro, raio=r.raio)], [
        s.MarcadorTensao(nome=n, normal=x, cisalhamento=y) for n, x, y in pontos
    ]


def estatica(e: s.Estatica) -> tuple[s.ResultadoAnalise, dict[str, Any]]:
    vm = est.tensao_von_mises_plana(e.sigma_x_MPa, e.sigma_y_MPa, e.tau_xy_MPa)
    s1, s2 = est.tensoes_principais_planas(e.sigma_x_MPa, e.sigma_y_MPa, e.tau_xy_MPa)
    escoamento = est.fator_seguranca_escoamento(vm, e.Sy_MPa)
    ruptura = est.fator_seguranca_ruptura(vm, e.Sut_MPa)
    status = "Não atende" if escoamento < 1 else "Atenção" if escoamento < 1.5 else "Atende"
    resumo = "Tensões principais e margem à tração estática pelo critério de von Mises."
    circulos, marcadores = _circulo_plano(e, _plano(e))
    resultado = s.ResultadoAnalise(
        titulo="Análise estática", resumo=resumo, status=status,
        circulos=circulos, marcadores=marcadores, figuras=[_figura(e)],
        referencias=["Critério de energia de distorção de von Mises"],
        hipoteses=["Estado plano de tensões, com tração positiva."],
    )
    dados = {
        "von_mises_MPa": vm, "sigma_1_MPa": s1, "sigma_2_MPa": s2,
        "fator_escoamento": escoamento, "fator_ruptura": ruptura,
        "utilizacao_escoamento_pct": 100 * vm / e.Sy_MPa, "utilizacao_ruptura_pct": 100 * vm / e.Sut_MPa,
    }
    return resultado, dados


def _linhas_criterios(e: s.Mohr, principais: tuple[float, float, float], vm: float) -> list[dict[str, Any]]:
    linhas: list[dict[str, Any]] = []
    if e.Sy_MPa is not None:
        linhas.extend((
            {"Critério": "Von Mises", "Fator": criterios.fator_seguranca_von_mises(vm, e.Sy_MPa)},
            {"Critério": "Tresca", "Fator": criterios.fator_seguranca_tresca(principais, e.Sy_MPa)},
        ))
    if e.Sut_MPa is not None:
        rankine = criterios.fator_seguranca_rankine(principais, e.Sut_MPa, e.Suc_MPa)
        linhas.append({
            "Critério": "Rankine", "Fator": rankine.fator_seguranca,
            "Tração": rankine.fator_tracao, "Compressão": rankine.fator_compressao, "Modo": rankine.modo_critico,
        })
    return linhas


def _plano_mohr(e: s.Mohr, resultado: s.ResultadoAnalise) -> tuple[tuple[float, float, float], float, dict[str, Any]]:
    r = _plano(e, e.theta)
    resultado.circulos, resultado.marcadores = _circulo_plano(e, r)
    resultado.figuras = [_figura(e, e.theta)]
    angulos = sorted({*range(-90, 91, 5), e.theta, r.theta_p1_graus, r.theta_tau_positivo_graus})
    mapa = [mohr.transformar_tensoes_planas(e.sigma_x_MPa, e.sigma_y_MPa, e.tau_xy_MPa, a) for a in angulos]
    resultado.graficos.append(GraficoMaquina(
        titulo="Transformação das componentes", rotulo_x="Ângulo (°)", rotulo_y="Tensão (MPa)",
        pontos=[(p.angulo_graus, v, nome) for p in mapa for nome, v in (
            ("σx′", p.sigma_x_linha), ("σy′", p.sigma_y_linha), ("τx′y′", p.tau_x_linha_y_linha),
        )],
    ))
    resultado.tabelas.append(TabelaMaquina(titulo="Transformações", linhas=[
        {"Ângulo (°)": p.angulo_graus, "σx′ (MPa)": p.sigma_x_linha,
         "σy′ (MPa)": p.sigma_y_linha, "τx′y′ (MPa)": p.tau_x_linha_y_linha} for p in mapa
    ]))
    return r.tensoes_principais_3d, r.von_mises, asdict(r)


def _espacial(e: s.Mohr, resultado: s.ResultadoAnalise) -> tuple[tuple[float, float, float], float, dict[str, Any]]:
    r = mohr.analisar_estado_tridimensional(
        e.sigma_x_MPa, e.sigma_y_MPa, e.sigma_z_MPa, e.tau_xy_MPa, e.tau_xz_MPa, e.tau_yz_MPa,
    )
    norma = hypot(*e.normal)
    if not norma or norma > 1e9:
        raise ValueError("Informe uma normal não nula com componentes de até 10⁹.")
    tracao = mohr.tracao_em_plano(r.tensor, e.normal)
    resultado.circulos = [s.CirculoAnalise(nome=c.par, centro=c.centro, raio=c.raio) for c in r.circulos]
    resultado.marcadores = [s.MarcadorTensao(nome="Tração no plano", normal=tracao.sigma_normal,
                                            cisalhamento=tracao.tau_resultante)]
    dados = {k: getattr(r, k) for k in ("I1", "I2", "I3", "J2", "J3", "tau_octaedrica", "tensao_media")}
    dados.update(tensor=r.tensor.tolist(), direcoes=r.direcoes_principais.tolist(), normal=tracao.normal_unitaria.tolist(),
                 tracao=tracao.vetor_tracao.tolist(), cisalhamento=tracao.vetor_cisalhamento.tolist(),
                 sigma_normal=tracao.sigma_normal, tau_resultante=tracao.tau_resultante)
    resultado.tabelas.extend((
        TabelaMaquina(titulo="Direções principais", linhas=[
            {"Principal": i + 1, "Tensão (MPa)": valor,
             **dict(zip(("x", "y", "z"), r.direcoes_principais[:, i].tolist(), strict=True))}
            for i, valor in enumerate(r.tensoes_principais)
        ]),
        TabelaMaquina(titulo="Vetor de tração no plano", linhas=[
            {"Componente": nome, "Normal": tracao.normal_unitaria[i].item(),
             "Tração (MPa)": tracao.vetor_tracao[i].item(), "Cisalhamento (MPa)": tracao.vetor_cisalhamento[i].item()}
            for i, nome in enumerate(("x", "y", "z"))
        ]),
    ))
    return r.tensoes_principais, r.von_mises, dados


def circulo(e: s.Mohr) -> tuple[s.ResultadoAnalise, dict[str, Any]]:
    resultado = s.ResultadoAnalise(
        titulo="Círculo de Mohr", resumo="Transformação das tensões e determinação das direções principais.",
        status="Calculado", hipoteses=["Tensor simétrico de tensões, com tração positiva."],
    )
    principais, vm, dados = (_plano_mohr if e.estado == "plano" else _espacial)(e, resultado)
    tresca = criterios.tensao_equivalente_tresca(principais)
    dados.update(principais=principais, von_mises_MPa=vm, tresca_MPa=tresca, tau_max_absoluta=tresca / 2)
    dados["criterios"] = _linhas_criterios(e, principais, vm)
    return resultado, dados
