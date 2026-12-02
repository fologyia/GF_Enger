# Derivado de tests/test_piso_do_modelo.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 18 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""O piso lido do esqueleto do modelo: tipo de cada chapa, carga por chapa, apoio em um sentido,
carga só no trecho, envio ao plano e a cena 3D de conferência."""

from __future__ import annotations

import math
from dataclasses import replace

import pytest

from core import cargas_pelo_modelo as cpm
from core import cena_3d as c3
from core import leitura_do_modelo as ld
from core import lista_de_material as lm
from core import paineis_do_piso as pp
from core import plano_de_cargas as pc
from core import section_catalog as sc
from tests.test_cargas_pelo_modelo import ALTURA, barra, chapa, piso_6x3

Y = -ALTURA / 2


def painel_4_lados() -> ld.GeometriaDoModelo:
    """Chapa de 4 × 2 m com viga nos quatro lados (as longas em X, as curtas em Z)."""
    return ld.GeometriaDoModelo(
        corpos=(
            barra("Longa z0", (0, Y, 0), (4, Y, 0)),
            barra("Longa z2", (0, Y, 2), (4, Y, 2)),
            barra("Curta x0", (0, Y, 0), (0, Y, 2)),
            barra("Curta x4", (4, Y, 0), (4, Y, 2)),
            chapa("Piso", [(0, 0, 0), (4, 0, 0), (4, 0, 2), (0, 0, 2)]),
        )
    )


def com_escada() -> ld.GeometriaDoModelo:
    """Piso de 6 × 3 m a 3 m do chão, um lance inclinado, um patamar pequeno e outro lance."""
    piso = piso_6x3().corpos
    subir = [replace(c, inicio=_sobe(c.inicio), fim=_sobe(c.fim)) for c in piso[:3]]
    chapa_do_piso = chapa("Piso", [(0, 3, 0), (6, 3, 0), (6, 3, 3), (0, 3, 3)])
    lance_1 = chapa("Lance 1", [(6, 3, 0), (8, 1.5, 0), (8, 1.5, 1), (6, 3, 1)])
    patamar = chapa("Patamar", [(8, 1.5, 0), (9, 1.5, 0), (9, 1.5, 1), (8, 1.5, 1)])
    lance_2 = chapa("Lance 2", [(9, 1.5, 0), (11, 0, 0), (11, 0, 1), (9, 1.5, 1)])
    longarinas = [
        barra("Longarina 1a", (6, 3 + Y, 0), (8, 1.5 + Y, 0)),
        barra("Longarina 1b", (6, 3 + Y, 1), (8, 1.5 + Y, 1)),
        barra("Longarina 2a", (9, 1.5 + Y, 0), (11, Y, 0)),
        barra("Longarina 2b", (9, 1.5 + Y, 1), (11, Y, 1)),
        barra("Patamar a", (8, 1.5 + Y, 0), (9, 1.5 + Y, 0)),
        barra("Patamar b", (8, 1.5 + Y, 1), (9, 1.5 + Y, 1)),
    ]
    pilar = barra("Pilar", (0, 0, 0), (0, 3 + Y, 0))
    return ld.GeometriaDoModelo(
        corpos=(*subir, chapa_do_piso, lance_1, patamar, lance_2, *longarinas, pilar)
    )


def _sobe(p):
    return (p[0], p[1] + 3, p[2])




def kn(d: cpm.DistribuicaoDoPiso, caso: str) -> dict[str, float]:
    return {c.viga: c.total_kN for c in d.do_caso(caso)}


# ------------------------------------------------------------------ o que o programa entendeu










# ------------------------------------------------------------------ carga por chapa






# ------------------------------------------------------------------ apoio em um sentido




def test_direcoes_das_vigas_agrupa_e_ordena_pelo_comprimento():
    g = painel_4_lados()
    chapa_do_piso = cpm.chapas_do_piso(g, "Y")[0][0]
    grupos = cpm.direcoes_das_vigas(cpm.vigas_que_apoiam(g, chapa_do_piso))
    assert [round(soma, 6) for _, soma, _ in grupos] == [8.0, 4.0]
    assert [len(vigas) for _, _, vigas in grupos] == [2, 2]


# ------------------------------------------------------------------ carga só no trecho
def viga_coberta_em_parte() -> ld.GeometriaDoModelo:
    """Vigas de 6 m; a chapa cobre só de x = 0 a 2 m."""
    vigas = piso_6x3().corpos[:3]
    return ld.GeometriaDoModelo(
        corpos=(*vigas, chapa("Piso", [(0, 0, 0), (2, 0, 0), (2, 0, 3), (0, 0, 3)]))
    )






# ------------------------------------------------------------------ plano de cargas








# ------------------------------------------------------------------ PP do estudo


# ------------------------------------------------------------------ cena 3D


def test_mapa_de_influencia_cobre_a_chapa_e_segue_o_sentido():
    g = painel_4_lados()
    chapa_do_piso = cpm.chapas_do_piso(g, "Y")[0][0]

    def area(faixas):
        soma: dict[str, float] = {}
        for f in faixas:
            plano = [chapa_do_piso.no_plano(p) for p in f.pontos]
            soma[f.viga] = soma.get(f.viga, 0.0) + pp.area(plano)
        return soma

    dois = area(cpm.mapa_de_influencia(g, chapa_do_piso))
    assert sum(dois.values()) == pytest.approx(8.0, rel=0.02) and len(dois) == 4
    um = area(cpm.mapa_de_influencia(g, chapa_do_piso, cpm.SENTIDO_UM))
    assert set(um) == {"Longa z0", "Longa z2"}
    assert um["Longa z0"] == pytest.approx(4.0, rel=0.03)


# ------------------------------------------------------------------ catálogo estável
def test_catalogo_estavel_e_uma_foto_e_gravar_volta_ao_disco(tmp_path, monkeypatch):
    monkeypatch.setattr(sc, "ARQUIVO_USUARIO", tmp_path / "perfis_usuario.json")
    antes = sc.listar_perfis()
    chamadas = []
    original = sc._carregar_com_versao
    monkeypatch.setattr(
        sc, "_carregar_com_versao", lambda *a, **k: chamadas.append(1) or original(*a, **k)
    )
    with sc.catalogo_estavel():
        for _ in range(50):
            assert sc.listar_perfis() == antes
        dentro = len(chamadas)
        with sc.catalogo_estavel():  # aninhado: a mesma foto
            sc.listar_cadastrados()
        assert len(chamadas) == dentro
    assert dentro == len(sc.catalogos_de_referencia()) + 1  # uma leitura por arquivo
    sc.listar_perfis()
    assert len(chamadas) > dentro  # fora do bloco, volta a conferir o disco
