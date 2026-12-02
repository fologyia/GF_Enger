# Derivado de tests/test_conferencia_das_cargas.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 10 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Onde e como as cargas entraram no estudo (pedido de 24/11/2026, modelo es_v2 do usuário):

1. ventos todos ao contrário do plano, ditos numa frase (o "Inverter direção" no gerenciador);
3. o CSV do gerenciador de casos de carga explica a diferença de cada caso (valor, "Por item");
5. as setas de cada vento, plano × estudo, sobre a planta;
6. onde a resultante atua (altura do vento, centro dos pesos), pelo equilíbrio nos pés.
"""

from __future__ import annotations

import pytest

from core import apoios_do_modelo as am
from core import diagnostico_do_modelo as dm
from core import esforcos_modelo as em
from core import gerenciador_solidworks as gs
from core import plano_de_cargas as pc
from core import tratamento_do_modelo as tm
from tests import portico_3d_teste01 as t
from tests.test_nucleo_esforcos_ponta_a_ponta import _achado, _titulos, diagnostico, montar

VENTOS = ("W0", "W90", "W180", "W270")


def invertidos(fator: float = -1.0) -> dict[str, str]:
    return {c: f"{fator}*{c}" for c in VENTOS}


# ------------------------------------------------------------------ 1. ventos ao contrário
def test_todos_os_ventos_ao_contrario_viram_uma_frase():
    trocar = invertidos(-0.7)  # sentido trocado e menos carga: não é só troca de nomes
    dados, apoios, geometria = montar(forcas=trocar, reacoes=trocar, apoios_de=trocar)
    assert len(em.ventos_ao_contrario(dados, t.plano())) == 4
    d = diagnostico(dados, apoios, geometria)
    achado = _achado(d, "Ventos no sentido contrário ao do plano")
    assert "Os 4 ventos do seu estudo empurram no sentido contrário" in achado.problema
    assert "o valor também difere" in achado.problema
    assert any("Inverter direção" in p for p in achado.passos)
    assert any("W0 → +X" in p for p in achado.passos)
    assert "Ventos em direção diferente da do plano" not in _titulos(d)
    assert not achado.acao  # sem troca de nomes possível
    resumo = em.resumo_dos_ventos(dados, t.plano())
    assert resumo is not None and "Todos os ventos empurram no sentido contrário" in resumo.texto
    assert "direção de um vento e o valor de outro" not in resumo.texto


def test_ao_contrario_com_os_mesmos_valores_oferece_trocar_os_nomes():
    trocar = invertidos()
    dados, apoios, geometria = montar(forcas=trocar, reacoes=trocar, apoios_de=trocar)
    achado = _achado(
        diagnostico(dados, apoios, geometria), "Ventos no sentido contrário ao do plano"
    )
    assert "só o sentido está trocado" in achado.problema
    assert achado.acao == dm.ACAO_TROCAR_NOMES
    # O tratamento automático troca os nomes e diz por quê.
    tratado = tm.tratar(dados, apoios, t.plano(), geometria)
    texto = next(x.texto for x in tratado.tratamentos if x.codigo == tm.T_VENTOS)
    assert "Inverter direção" in texto


def test_um_vento_so_ao_contrario_nao_e_o_engano_de_todos():
    trocar = {"W0": "-1*W0"}
    dados, _, _ = montar(forcas=trocar, reacoes=trocar, apoios_de=trocar)
    assert em.ventos_ao_contrario(dados, t.plano()) == []


# ------------------------------------------------------------------ 3. o gerenciador
GERENCIADOR = "\r\n".join(
    [
        "Tipo de carga,3,3,3,4,1",
        "Nome da carga:,PE,PE-2,W0,Gravidade-1,SC",
        "Valor de:,Normal ao plano,Normal ao plano,Normal ao plano,Normal ao plano,"
        "Valor da pressão",
        "Valores originais/iniciais:,1700 N,360 N,2550 N,-10.5 m/s^2,5000 N/m^2",
        "PP,Suprimir,Suprimir,Suprimir,-10.5,Suprimir",
        "PE,1700,360,Suprimir,Suprimir,Suprimir",
        "W0,Suprimir,Suprimir,2550,Suprimir,Suprimir",
        "SC,Suprimir,Suprimir,Suprimir,Suprimir,5000",
    ]
).encode("cp1252")


def _caso(codigo: str, reacao_kN: tuple[float, float, float]) -> em.CasoImportado:
    return em.CasoImportado(codigo, "e", "a", "t", codigo, {}, em.Reacoes(reacao_kN))


def _plano_do_usuario() -> pc.PlanoDeCargas:
    p = pc.PlanoDeCargas()
    p = pc.com_acao(p, pc.nova_acao("PP"))
    p = pc.com_acao(p, pc.nova_acao("PE", cargas=[pc.CargaDoModelo("Viga", 2.29, "kN", "Z")]))
    p = pc.com_acao(p, pc.nova_acao("W0", cargas=[pc.CargaDoModelo("Topo", 3.52, "kN", "+X")]))
    return pc.com_acao(
        p, pc.nova_acao("SC", cargas=[pc.CargaDoModelo("Piso", 5.0, "kN/m²", "Z (vertical)")])
    )










# ------------------------------------------------------------------ 5. as setas


# ------------------------------------------------------------------ 6. onde a carga atua
def _plano_localizado(*, vento_nos_pilares: bool) -> pc.PlanoDeCargas:
    """O vento do teste01 (1,82 kN em X) nas barras do esqueleto: no contorno do topo (onde o
    estudo aplica) ou ao longo dos pilares (a meia altura)."""
    p = t.plano()
    if vento_nos_pilares:
        cargas = [
            pc.CargaDoModelo(f"Pilar[{k}]", 1.82 / 4 / 2.0, "kN/m", "+X") for k in range(1, 5)
        ]
    else:
        cargas = [pc.CargaDoModelo(f"Contorno[{k}]", 1.82 / 2 / 1.0, "kN/m", "+X") for k in (2, 4)]
    acoes = tuple(pc.nova_acao("W0", cargas=cargas) if a.codigo == "W0" else a for a in p.acoes)
    return pc.PlanoDeCargas(acoes=acoes, fator_peso_proprio=p.fator_peso_proprio)










# ------------------------------------------------------------------ a página
