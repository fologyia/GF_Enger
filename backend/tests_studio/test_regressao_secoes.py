"""Desenhar seção: a parte de conta da tela, contra o original e contra soluções analíticas.

``fixtures/referencias/secoes_tela.json`` vem de ``migration/gerar_referencias.py --secoes-tela``:
as funções de ``components/desenhar_secao_ui.py`` rodando no programa original, nos 17 modelos com
as medidas padrão e com elas 10 % maiores.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from paridade import parecido

from app.modules import secoes
from core import esboco as eb
from core import secao_desenhada as sd

REFERENCIA = Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_tela.json"
CASOS = json.loads(REFERENCIA.read_text(encoding="utf-8"))["casos"]
IDS = [f"{c['id']}-{c['fator']}" for c in CASOS]


def _sem_motor(linhas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: v for k, v in linha.items() if k != "motor"} for linha in linhas]


def _parecido(a: Any, b: Any) -> bool:
    """Igual, com números comparados em 1e-9 (relativo) ou 1e-7 (absoluto)."""
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_parecido(a[k], b[k]) for k in a)
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(_parecido(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, int | float) and isinstance(b, int | float) and not isinstance(a, bool):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-7)
    return a == b


@pytest.mark.parametrize("ref", CASOS, ids=IDS)
def test_esboco_do_modelo_igual_ao_da_tela(ref: dict) -> None:
    esboco = secoes.esboco_do_modelo(ref["id"], ref["medidas"])
    assert _parecido(json.loads(json.dumps(esboco)), ref["esboco"])


@pytest.mark.parametrize("ref", CASOS, ids=IDS)
def test_partes_tabela_cartoes_e_propriedades_iguais_aos_da_tela(ref: dict) -> None:
    resultado = secoes.avaliar(ref["esboco"])
    assert _parecido(json.loads(json.dumps(resultado["partes"])), ref["partes"])
    assert resultado["problemas"] == ref["problemas"]
    assert parecido(resultado["tabela"], ref["tabela"])
    quadro = resultado["quadro"]
    assert quadro["forma"]["nome"] == ref["selo"]
    assert parecido(_sem_motor(quadro["cartoes"]), ref["cartoes"])
    assert quadro["alertas"] == ref["alertas"]
    assert parecido(_sem_motor(resultado["propriedades"]), ref["propriedades"])
    assert resultado["legenda"] == ref["legenda"]
    marcas, esperado = resultado["marcas"], ref["marcas"]
    angulo = (marcas.pop("angulo") - esperado.pop("angulo") + 90) % 180 - 90
    assert angulo == pytest.approx(0, abs=1e-7)  # o mesmo eixo pode apontar em sentidos opostos
    assert _parecido(marcas, esperado)
    assert all(c["motor"] == secoes.MOTOR_MALHA for c in quadro["cartoes"])


def test_esboco_vazio_nao_tem_problema_nem_partes() -> None:
    resultado = secoes.avaliar(secoes.esboco_vazio())
    assert resultado["partes"] == [] and resultado["problemas"] == []
    assert resultado["quadro"] is None and resultado["exatas"] is None


def test_modelo_desconhecido_e_medida_invalida_dizem_o_motivo() -> None:
    with pytest.raises(sd.ErroDeSecao, match="desconhecido"):
        secoes.esboco_do_modelo("nao_existe")
    modelo = sd.MODELOS[0]
    with pytest.raises(sd.ErroDeSecao):
        secoes.esboco_do_modelo(modelo.id, {m.chave: -1.0 for m in modelo.medidas})


# ---------------------------------------------------------------------------
# Verificação independente: soluções analíticas (os dois motores)
# ---------------------------------------------------------------------------


def _avaliar_partes(*partes: sd.Parte) -> dict[str, Any]:
    return secoes.avaliar(eb.esboco_das_partes(list(partes)).como_dicionario())


def _malha(resultado: dict[str, Any]) -> sd.Propriedades:
    return secoes.analisar(secoes.impressao(resultado["partes"])).prop


def test_retangulo() -> None:
    b, h = 80.0, 200.0
    r = _avaliar_partes(sd.Parte(sd.RET, b=b, h=h))
    exatas, malha = r["exatas"], _malha(r)
    assert exatas["area"] == pytest.approx(b * h, rel=1e-12)
    assert exatas["ix"] == pytest.approx(b * h**3 / 12, rel=1e-10)
    assert exatas["iy"] == pytest.approx(h * b**3 / 12, rel=1e-10)
    assert malha.wx == pytest.approx(b * h**2 / 6, rel=1e-6)
    assert malha.zx == pytest.approx(b * h**2 / 4, rel=1e-6)
    # J de Saint-Venant do retângulo (série de Timoshenko), h/b = 2,5: β ≈ 0,249
    beta = 1 / 3 - 0.21 * (b / h) * (1 - (b / h) ** 4 / 12)
    assert malha.j == pytest.approx(beta * h * b**3, rel=5e-3)


def test_circulo_e_anel() -> None:
    d = 60.0
    r = _avaliar_partes(sd.Parte(sd.CIRC, b=d))
    assert r["exatas"]["area"] == pytest.approx(math.pi * d**2 / 4, rel=1e-10)
    assert r["exatas"]["ix"] == pytest.approx(math.pi * d**4 / 64, rel=1e-10)
    assert _malha(r).j == pytest.approx(math.pi * d**4 / 32, rel=5e-3)
    de, di = 100.0, 80.0
    anel = _avaliar_partes(sd.Parte(sd.CIRC, b=de), sd.Parte(sd.CIRC, b=di, furo=True))
    assert anel["exatas"]["area"] == pytest.approx(math.pi * (de**2 - di**2) / 4, rel=1e-10)
    assert anel["exatas"]["ix"] == pytest.approx(math.pi * (de**4 - di**4) / 64, rel=1e-10)


def test_perfil_i_idealizado() -> None:
    bf, tf, h, tw = 150.0, 12.0, 300.0, 8.0
    alma = h - 2 * tf
    r = _avaliar_partes(
        sd.Parte(sd.RET, y=(h - tf) / 2, b=bf, h=tf),
        sd.Parte(sd.RET, y=0.0, b=tw, h=alma),
        sd.Parte(sd.RET, y=-(h - tf) / 2, b=bf, h=tf),
    )
    area = 2 * bf * tf + tw * alma
    ix = bf * h**3 / 12 - (bf - tw) * alma**3 / 12
    assert r["exatas"]["area"] == pytest.approx(area, rel=1e-10)
    assert r["exatas"]["ix"] == pytest.approx(ix, rel=1e-10)
    assert _malha(r).ix == pytest.approx(ix, rel=1e-6)


def test_chapa_com_furo_fora_do_centro() -> None:
    """Seção assimétrica: o centroide anda para longe do furo (Steiner)."""
    b, h, d, xf = 200.0, 100.0, 40.0, 50.0
    r = _avaliar_partes(sd.Parte(sd.RET, b=b, h=h), sd.Parte(sd.CIRC, x=xf, b=d, furo=True))
    a_furo = math.pi * d**2 / 4
    area = b * h - a_furo
    xc = -a_furo * xf / area
    iy = h * b**3 / 12 + b * h * xc**2 - (math.pi * d**4 / 64 + a_furo * (xf - xc) ** 2)
    assert r["exatas"]["area"] == pytest.approx(area, rel=1e-10)
    assert r["exatas"]["xc"] == pytest.approx(xc, rel=1e-9)
    assert r["exatas"]["iy"] == pytest.approx(iy, rel=1e-9)
