"""Tensões na seção contra a tela original (``_tensoes``, ``_juncoes``, ``_nos_pontos_de_analise``).

Referências: ``migration/gerar_referencias.py --secoes-tensoes`` (5 cenários de esforços em I, U e
tubo, com cortante pelo centro de cisalhamento e pelo de gravidade, e um ponto de análise K1).
"""

from __future__ import annotations

import base64
import hashlib
import json
import math
from io import BytesIO
from pathlib import Path

import pytest
from paridade import fonte_das_referencias, parecido
from PIL import Image

from app.calculo import secoes

REF = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures/referencias/secoes_tensoes.json").read_text(
        encoding="utf-8"
    )
)["casos"]


def _parecido(a: object, b: object) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_parecido(a[k], b[k]) for k in a)
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(_parecido(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, float) and isinstance(b, float):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)
    return a == b


def _miniatura(png: bytes) -> list[list[int]]:
    """A mesma redução de ``migration/gerar_referencias.py::_miniatura``."""
    imagem = Image.open(BytesIO(png)).convert("L").resize((32, 32), Image.Resampling.BOX)
    pixels = list(imagem.getdata())
    return [pixels[i : i + 32] for i in range(0, 32 * 32, 32)]


def _mesma_figura(a: list[list[int]], b: list[list[int]]) -> bool:
    diferencas = [abs(x - y) for la, lb in zip(a, b, strict=True) for x, y in zip(la, lb, strict=True)]
    # Até 16 de 1024 células podem mudar (um rótulo da escala que mudou de casa); a média fica baixa.
    return sum(d > 6 for d in diferencas) <= 16 and sum(diferencas) / len(diferencas) <= 0.5


#: Defeito 10: nas formas redondas o original listava como "junção" a ponta da corda (largura 0,1 e
#: a primeira faixa depois dela). O Studio não lista nenhuma; o resto da tabela segue igual.
FORMAS_REDONDAS = {"tubo_circ", "barra_circ"}


def _sem_juncoes_falsas(ref: dict) -> list:
    tabelas = ref["tabelas"]
    if ref["modelo"] in FORMAS_REDONDAS:
        return [t for t in tabelas if not (t and "Junção" in t[0])]
    return tabelas


@pytest.mark.parametrize("ref", REF, ids=[f"{c['modelo']}-{i}" for i, c in enumerate(REF)])
def test_tensoes_iguais_as_da_tela(ref: dict) -> None:
    r = secoes.tensoes(ref["esboco"], ref["esforcos"])
    assert parecido([{k: c[k] for k in ("rotulo", "valor", "unidade", "ajuda")} for c in r["cartoes"]], ref["cartoes"])
    assert r["avisos"] + r["avisos_da_norma"] == ref["avisos"]
    assert _parecido(json.loads(json.dumps(r["verificacoes"])), ref["verificacoes"])
    tabelas = [t for t in (r["juncoes"], r["pontos"]) if t]
    assert _parecido(tabelas, _sem_juncoes_falsas(ref))
    for rotulo, figura in ref["figuras"].items():
        png = base64.b64decode(r["figuras"][rotulo]["png"].split(",", 1)[1])
        if not fonte_das_referencias():  # outra fonte nos rótulos: pixels não comparáveis
            assert Image.open(BytesIO(png)).size[0] > 0
        elif hashlib.sha256(png).hexdigest() != figura["sha256"]:
            # As últimas casas da malha mudam conforme o processador e mexem em alguns pixels.
            assert _mesma_figura(_miniatura(png), figura["miniatura"]), rotulo
        assert r["figuras"][rotulo]["legenda"] == figura["legenda"]


def test_defeito_10_o_que_saiu_era_so_a_ponta_da_corda() -> None:
    """O que o original listava a mais no tubo eram as duas pontas (b = 0,1 mm) e a faixa ao lado."""
    ref = next(c for c in REF if c["modelo"] == "tubo_circ")
    falsas = ref["tabelas"][0]
    assert {j["Largura (mm)"] for j in falsas} == {"0,1", "11,9"}
    assert secoes.tensoes(ref["esboco"], ref["esforcos"])["juncoes"] == []


@pytest.mark.parametrize("modelo", ["barra_circ", "tubo_circ"])
def test_forma_redonda_nao_tem_juncao(modelo: str) -> None:
    esboco = secoes.esboco_do_modelo(modelo)
    for esforcos in ({"vx": 35.0}, {"vy": 35.0}, {"vx": 10.0, "vy": 20.0}):
        assert secoes.tensoes(esboco, esforcos)["juncoes"] == []


def test_juncoes_de_verdade_continuam() -> None:
    """Alma e mesa do I, e o fundo do rasgo da chaveta, que é salto de largura de verdade."""
    i = secoes.tensoes(secoes.esboco_do_modelo("i"), {"vy": 80.0})["juncoes"]
    assert [j["Junção"] for j in i] == ["y = 138,0 mm", "y = -138,0 mm"]
    chaveta = secoes.tensoes(secoes.esboco_do_modelo("eixo_chaveta"), {"vy": 30.0})["juncoes"]
    assert [j["Junção"] for j in chaveta] == ["y = 23,0 mm"]


def _arranjo(texto: str) -> list[float]:
    import numpy as np

    return np.frombuffer(base64.b64decode(texto), dtype="<f4").tolist()


@pytest.mark.parametrize("modelo", ["i", "tubo_circ", "eixo_chaveta"])
def test_campo_do_mapa_leva_os_mesmos_numeros_da_malha(modelo: str) -> None:
    """O mapa em alta resolução usa os nós da malha do núcleo, sem mudar nenhum valor."""
    import numpy as np

    from core import secao_desenhada as sd

    esboco = secoes.esboco_do_modelo(modelo)
    esforcos = {"n": 20.0, "mx": 8.0, "my": 1.0, "t": 0.4, "vx": 5.0, "vy": 30.0}
    r = secoes.tensoes(esboco, esforcos)
    campo = r["campo"]
    analise = secoes.analisar(secoes.impressao(secoes.derivar_partes(esboco)[0]))
    mapa = sd.tensoes(analise, 20.0, 8.0, 1.0, 0.4, 5.0, 30.0, campos=secoes.campos_de_cortante(secoes.impressao(secoes.derivar_partes(esboco)[0])))
    nx, ny = len(campo["xs"]), len(campo["ys"])
    tau_x, mises = np.array(_arranjo(campo["tau_x"])), np.array(_arranjo(campo["mises"]))
    assert tau_x.size == mises.size == nx * ny
    assert int(np.isfinite(mises).sum()) == len(mapa.no_x)
    i = np.searchsorted(campo["xs"], mapa.no_x)
    j = np.searchsorted(campo["ys"], mapa.no_y)
    np.testing.assert_allclose(mises[i * ny + j], mapa.no_mises, rtol=1e-6, atol=1e-6)
    np.testing.assert_allclose(tau_x[i * ny + j], mapa.no_tau_x, rtol=1e-6, atol=1e-6)
    s = campo["sigma"]
    assert s["a"] == pytest.approx(mapa.a) and s["b"] == pytest.approx(mapa.b) and s["c"] == pytest.approx(mapa.c)
    assert campo["mises_max"] == pytest.approx(mapa.mises) and campo["tau_max"] == pytest.approx(mapa.tau_max)
    assert campo["partes"] and all(p["tipo"] in ("circulo", "poligono") for p in campo["partes"])


def test_tensoes_sem_contorno_dizem_o_motivo() -> None:
    from core import secao_desenhada as sd

    with pytest.raises(sd.ErroDeSecao, match="Feche um contorno"):
        secoes.tensoes(secoes.esboco_vazio(), {})
