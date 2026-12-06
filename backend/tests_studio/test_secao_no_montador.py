"""Seção desenhada regravada no catálogo chega ao Montador (IN-002, defeito 2).

O ``lru_cache`` de ``core.montador.montar`` guardava a montagem pelo grafo, que só tem o nome da
seção: no original, regravar a seção com o mesmo nome não mudava a conta até reiniciar. Corrigido
no núcleo em 06/12/2026 (o carimbo do catálogo entra na chave do cache; ``migration/correcoes.json``).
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


def test_cota_com_nome_da_secao_salva_pelo_studio_vira_o_braco_da_forca(cliente) -> None:
    """Cotas → variáveis: a cota de referência com nome entra no bloco Medida do desenho.

    Mesmo cenário e mesmo valor do teste do original (``test_medida_do_desenho_vira_o_braco_da_forca``),
    com a seção gravada pela API do Studio.
    """
    import math

    from core import montador_desenho as md
    from tests.test_pontos_de_analise import SY, _chapa_com_medidas, _montar

    salvo = cliente.post("/api/v1/sections/catalog", json={"nome": "Chapa do braço", "esboco": _chapa_com_medidas()})
    assert salvo.status_code == 200, salvo.text
    rotulo = md.rotulo_da_medida("e", "Chapa do braço")
    blocos = cliente.get("/api/v1/components").json()["blocos"]
    medida = next(b for b in blocos if b["chave"] == "medida_do_desenho")
    assert rotulo in medida["opcoes"][0]["escolhas"]
    with nucleo.TRAVA:
        m = _montar(
            ("desenhada", {"desenho": "Chapa do braço"}),
            ("flexao", {}),
            ("von_mises", {}),
            ("resultado", {}),
            ("medida_do_desenho", {"medida": rotulo}),
            fios=[(0, "saida", 1, "entrada"), (1, "saida", 2, "entrada"), (2, "condicao", 3, "condicoes"),
                  (4, "medida", 1, "distancia")],
        )
        assert not m.erros, m.erros
        r = mt.isolar(m, "F_xx", {"d": 10.0, **SY})
    ix = 100 * 20**3 / 12 - 2 * math.pi * 10**4 / 64
    assert math.isclose(r.valor, 250.0 * ix / (10.0 * 25.0), rel_tol=1e-6)
