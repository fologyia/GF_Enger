"""Seção desenhada regravada no catálogo chega ao Montador (IN-002, contorno do defeito 2).

O ``lru_cache`` de ``core.montador.montar`` guarda a montagem pelo grafo, e o grafo só tem o
nome da seção. No original, regravar a seção com o mesmo nome não muda a conta até reiniciar
(defeito 2). O Studio esquece as contas do Montador ao gravar no catálogo, sem tocar no núcleo.
"""

from app.engines import nucleo
from app.modules import secoes
from core import montador as mt

GRAFO = {"nos": [{"id": "n1", "tipo": "desenhada", "opcoes": {"desenho": "Seção do vínculo"}, "x": 0, "y": 0}],
         "fios": []}


def _area() -> float:
    with nucleo.TRAVA:
        nucleo.preparar()
        secao = mt.montar(mt.grafo_de_dados(GRAFO)).saidas["n1"]["saida"].secao
    return float(secao.area.subs({s: 1 for s in secao.area.free_symbols}))


def test_regravar_a_secao_muda_a_conta_do_montador() -> None:
    assert secoes.salvar_no_catalogo("Seção do vínculo", secoes.esboco_do_modelo("i")) == ""
    antes = _area()
    assert antes == 5808.0
    maior = secoes.esboco_do_modelo("i", {k: 2 * v for k, v in secoes.medidas(secoes.sd.MODELOS_POR_ID["i"]).items()})
    assert secoes.salvar_no_catalogo("Seção do vínculo", maior) == ""
    assert _area() == 4 * antes
