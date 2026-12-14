"""Cálculo tensão–vida e fatores de Marin com as funções do Núcleo."""

from collections.abc import Callable
from math import isfinite, isinf
from typing import Any

import numpy as np

from app.schemas import analises as s
from app.schemas.maquinas import GraficoMaquina
from core import fatigue as fat
from core import size_effect as size


def _diametro(e: s.Fadiga) -> tuple[float, float | None]:
    if e.geometria == "diametro" or e.carga == "axial":
        return e.diametro_mm, None
    eixo = "eixo 1-1" if e.eixo == "x" else "eixo 2-2"
    areas: dict[str, Callable[[], float]] = {
        "rotativo": lambda: size.area_95_circulo_rotativo(e.diametro_mm),
        "nao_rotativo": lambda: size.area_95_circulo_nao_rotativo(e.diametro_mm),
        "retangulo": lambda: size.area_95_retangulo(e.altura_mm, e.largura_mm),
        "perfil_i": lambda: size.area_95_perfil_i(e.altura_mm, e.largura_mm, e.aba_mm, eixo),
        "canal": lambda: size.area_95_perfil_canal(e.altura_mm, e.largura_mm, e.aba_mm, e.x_mm, eixo),
        "area": lambda: e.area_mm2,
    }
    area = areas[e.geometria]()
    return size.diametro_equivalente_por_area_95(area), area


def _vida(equivalente: float, Sm: float, Se: float, N2: float, patamar: bool) -> tuple[float | None, str]:
    if Sm <= Se:
        return None, "Curva não construída: Sm ≤ resistência corrigida"
    if isinf(equivalente):
        return None, "Fora do domínio: σm ≥ Sut"
    if equivalente <= 0:
        return None, "Sem componente alternada equivalente"
    if equivalente > Sm:
        return None, "Inferior a 10³ ciclos; fora do modelo"
    if equivalente <= Se:
        return None, "Vida infinita no modelo tensão–vida" if patamar else "Superior a 5×10⁸ ciclos; sem extrapolação"
    a, b = fat.parametros_curva_sn(Sm, Se, N2, 1e3)
    ciclos = fat.ciclos_para_S(equivalente, a, b)
    return ciclos, f"{ciclos:,.0f} ciclos"


def _graficos(e: s.Fadiga, dados: dict[str, Any]) -> list[GraficoMaquina]:
    Se, Sm, N2 = (dados[k] for k in ("Se", "Sm", "N2"))
    linhas = [(0., Se, "Goodman"), (e.Sut_MPa, 0., "Goodman")]
    if dados["n_soderberg"] is not None and e.Sy_MPa is not None:
        linhas.extend([(0., Se, "Soderberg"), (e.Sy_MPa, 0., "Soderberg")])
    graficos = [GraficoMaquina(
        titulo="Diagrama de tensões médias", rotulo_x="Tensão média (MPa)", rotulo_y="Tensão alternada (MPa)",
        pontos=linhas, destaques=[(e.sigma_m_MPa, dados["sigma_a"], "Estado de tensão")],
    )]
    if Sm > Se:
        a, b = fat.parametros_curva_sn(Sm, Se, N2, 1e3)
        pontos = [(float(x), fat.resistencia_para_N(float(x), a, b), "S–N") for x in np.geomspace(1e3, N2, 180)]
        if dados["vida_infinita"]:
            pontos.append((10 * N2, Se, "S–N"))
        graficos.append(GraficoMaquina(
            titulo="Curva S–N", rotulo_x="Ciclos (escala logarítmica)", rotulo_y="Resistência (MPa)",
            pontos=pontos, escala_x="log",
        ))
    return graficos


def calcular(e: s.Fadiga) -> tuple[s.ResultadoAnalise, dict[str, Any]]:
    d, area = _diametro(e)
    Se_linha, patamar = fat.se_linha(e.Sut_MPa, e.material)
    temperatura = fat.temperatura_para_celsius(e.temperatura, e.unidade_temperatura)
    fatores = {
        "Carregamento": fat.fator_carregamento(e.carga, e.modelo),
        "Tamanho": fat.fator_tamanho(d, e.carga, e.modelo),
        "Superfície": e.superficie_informada if e.superficie_informada is not None
        else fat.fator_superficie(e.Sut_MPa, e.acabamento, material=e.material),
        "Temperatura": fat.fator_temperatura_na_unidade(e.temperatura, e.unidade_temperatura, e.modelo),
        "Confiabilidade": fat.fator_confiabilidade(e.confiabilidade),
    }
    Se = fat.calcular_se(Se_linha, *fatores.values())
    q = fat.sensibilidade_entalhe_neuber(e.a_neuber_in, e.raio_in) if e.entalhe == "neuber" else e.q
    Kf = 1.0 if e.entalhe == "sem" else fat.fator_concentracao_fadiga(e.Kt, q)
    sigma_a = fat.tensao_com_concentracao(e.sigma_a_nominal_MPa, Kf)
    sigma_m = e.sigma_m_MPa
    Sy = e.Sy_MPa
    n_goodman = fat.fator_seguranca_goodman(sigma_a, sigma_m, Se, e.Sut_MPa)
    n_soderberg = n_escoamento = None
    if Sy is not None and Sy <= e.Sut_MPa:
        n_soderberg = fat.fator_seguranca_soderberg(sigma_a, sigma_m, Se, Sy)
        n_escoamento = fat.fator_seguranca_escoamento_flutuante(sigma_a, sigma_m, Sy)
    Sm = fat.resistencia_em_1e3_ciclos(e.Sut_MPa, e.carga, e.modelo)
    equivalente = fat.tensao_alternada_equivalente_goodman(sigma_a, sigma_m, e.Sut_MPa)
    N2 = 1e6 if patamar else 5e8
    ciclos, vida = _vida(equivalente, Sm, Se, N2, patamar)
    minimo = min((v for v in (n_goodman, n_soderberg, n_escoamento) if v is not None and isfinite(v)), default=None)
    atende_vida = e.vida_requerida <= 0 or patamar or (ciclos is not None and ciclos >= e.vida_requerida)
    status = ("Inconclusivo" if minimo is None else
              "Atende" if minimo >= e.fator_minimo and atende_vida else "Não atende")
    dados = dict(
        projeto=e.projeto, responsavel=e.responsavel, modelo=e.modelo, fonte=fat.FONTES_MARIN[e.modelo],
        material=e.nome_material or e.material, Sut=e.Sut_MPa, Sy=Sy, tipo_carga=e.carga,
        diametro_mm=d, area_95_mm2=area, fatores=fatores, Se_linha=Se_linha, Se=Se,
        modo_entalhe=e.entalhe, q=q, Kf=Kf, sigma_a_nom=e.sigma_a_nominal_MPa, sigma_a=sigma_a,
        sigma_m=sigma_m, sigma_a_eq=equivalente, Sm=Sm, N1=1e3, N2=N2,
        n_goodman=n_goodman, n_soderberg=n_soderberg, n_escoamento=n_escoamento,
        vida_infinita=patamar, ciclos_estimados=ciclos, resultado_vida=vida, fator_seguranca=minimo,
        Se_corrigido_MPa=Se, sigma_a_efetiva_MPa=sigma_a,
        temperatura_entrada=e.temperatura, unidade_temperatura=e.unidade_temperatura.upper(),
        temperatura_c=temperatura, temperatura_f=fat.celsius_para_fahrenheit(temperatura), Ctemp=fatores["Temperatura"],
    )
    alertas = []
    if n_soderberg is None:
        alertas.append("Soderberg e escoamento exigem limite de escoamento válido e menor ou igual a Sut.")
    if not patamar:
        alertas.append("A resistência de alto ciclo é referida a 5×10⁸ ciclos, sem extrapolação.")
    if e.carga == "torcao":
        alertas.append("A curva S–N em torção comparada diretamente com τ é aproximada.")
    r = s.ResultadoAnalise(
        titulo="Análise de fadiga", resumo=vida, status=status, graficos=_graficos(e, dados),
        alertas=alertas, referencias=[str(fat.FONTES_MARIN[e.modelo])],
        hipoteses=["Fatores de Marin, carregamento de amplitude constante e modelo tensão–vida."],
    )
    return r, dados
