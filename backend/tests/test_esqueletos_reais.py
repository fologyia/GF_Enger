# Derivado de tests/test_esqueletos_reais.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 5 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Os esqueletos de quatro modelos reais (macro v7): o que o programa entende de cada um.

Plataformas com piso, patamar e escada (com e sem chapa nos lances), em W, U e L. Cada caso trava
o que a leitura acertou de vez: o tipo de cada chapa, as longarinas, nenhum aviso falso e a área
que cada viga recebe repartida pelos painéis (a soma fecha com a da chapa).
"""

from __future__ import annotations

import math
from pathlib import Path

import pytest

from core import cargas_pelo_modelo as cpm
from core import leitura_do_modelo as ld
from tests import dados_solidworks as ds

PASTA = Path(__file__).parent / "fixtures" / "esqueletos"
















def _barra(nome: str, a: tuple[float, float, float], b: tuple[float, float, float]):
    return ld.CorpoDoModelo(
        nome=nome,
        item='U 6" x 12,20<1>',
        descricao='U 6" x 12,20',
        inicio=a,
        fim=b,
        comprimento_m=math.dist(a, b),
        forma=ld.FORMA_BARRA,
        secao_mm=(152.4, 48.8),
    )


def _dois_porticos(com_escada: bool) -> ld.GeometriaDoModelo:
    """Dois pórticos paralelos (z = 0 e z = 1,2 m), cada um com uma mão-francesa a 45° do meio
    do pilar até a viga: as duas paralelas, lado a lado, como as longarinas de um lance."""
    corpos = []
    for k, z in enumerate((0.0, 1.2), start=1):
        corpos += [
            _barra(f"Corpo{k}1", (0.0, 0.0, z), (0.0, 3.0, z)),
            _barra(f"Corpo{k}2", (3.0, 0.0, z), (3.0, 3.0, z)),
            _barra(f"Corpo{k}3", (0.0, 3.0, z), (3.0, 3.0, z)),
            _barra(f"Corpo{k}4", (0.0, 1.8, z), (1.2, 3.0, z)),  # mão-francesa
        ]
        if com_escada:  # do chão até o nó do pilar com a viga
            corpos.append(_barra(f"Corpo{k}5", (-3.0, 0.0, z), (0.0, 3.0, z)))
    return ld.GeometriaDoModelo(corpos=tuple(corpos))




def test_longarinas_do_chao_ao_no_viram_lance_e_maos_francesas_nao():
    lances = cpm.lances_sem_chapa(_dois_porticos(com_escada=True), "Y", [])
    assert [c.nome for c in lances] == [f"{cpm.PREFIXO_DO_LANCE}Corpo15 e Corpo25"]


def test_longarinas_em_niveis_diferentes_nao_sao_um_lance():
    g = ld.GeometriaDoModelo(
        corpos=(
            _barra("Corpo1", (-3.0, 0.0, 0.0), (0.0, 3.0, 0.0)),
            _barra("Corpo2", (-2.5, 0.5, 1.2), (0.5, 3.5, 1.2)),
        )
    )
    assert not cpm.lances_sem_chapa(g, "Y", [])


@pytest.mark.parametrize("graus", [15.0, 27.0, 63.0])
def test_fora_da_faixa_de_escada(graus):
    assert not cpm.e_escada(graus)


@pytest.mark.parametrize("graus", [30.0, 45.0, 60.0])
def test_dentro_da_faixa_de_escada(graus):
    assert cpm.e_escada(graus)


def _csv_v8(eixo: str = "Y") -> bytes:
    """O pórtico do teste (2 pilares e a viga) como a macro v8 grava: o eixo vertical no
    cabeçalho e, em cada barra, a linha do esboço (os nós), o membro e as colunas da chapa."""
    linhas = ds.csv_esqueleto(versao="v8").decode("cp1252").split("\r\n")
    cabecalho = next(i for i, linha in enumerate(linhas) if linha.startswith("CORPO;"))
    linhas[cabecalho] += (
        ";PERFIL;ESBOCO X1 (mm);ESBOCO Y1 (mm);ESBOCO Z1 (mm);ESBOCO X2 (mm);ESBOCO Y2 (mm);"
        "ESBOCO Z2 (mm);MEMBRO;NORMAL X;NORMAL Y;NORMAL Z;ESPESSURA (mm)"
    )
    for i in range(cabecalho + 1, len(linhas)):
        if not linhas[i].strip():
            continue
        nome = linhas[i].split(";")[0].strip('"')
        _, _, a, b, _ = ds.CORPOS[nome]
        no = ";".join(f"{v:.1f}".replace(".", ",") for v in (*a, *b))
        linhas[i] += f';"";{no};"Membro estrutural1";;;;'
    linhas.insert(cabecalho, f'EIXO_VERTICAL;"{eixo}"')
    return "\r\n".join(linhas).encode("cp1252")


def test_macro_v8_le_o_eixo_vertical_e_os_nos_do_esboco():
    g = ld.ler_esqueleto(_csv_v8(), "portico_esqueleto.csv")
    assert g.versao_da_macro == "v8" and g.eixo_vertical == "Y"
    assert not [a for a in g.avisos if "macro" in a.lower()]
    for corpo in g.corpos:
        assert corpo.esboco is not None and corpo.membro == "Membro estrutural1"
    # Os nós do esboço ligam os pilares à viga (1 cm de folga: os nós são comuns).
    ligacoes = ld.ligacoes(g)
    assert "Canal c C8X13.75(1)[2]" in ligacoes["Aparar/Estender12[1]"]["fim"]
    assert not ld.pontas_soltas_pela_geometria(g, "Y")
    # Gravado no projeto e lido de volta: o mesmo esqueleto.
    volta = ld.de_dicionario(ld.para_dicionario(g))
    assert volta.eixo_vertical == "Y"
    assert [v for c in volta.corpos for p in c.esboco for v in p] == pytest.approx(
        [v for c in g.corpos for p in c.esboco for v in p]
    )


def test_macro_v8_chapa_com_normal_e_espessura():
    linhas = _csv_v8().decode("cp1252").split("\r\n")
    colunas = next(linha for linha in linhas if linha.startswith("CORPO;")).split(";")
    valores = {
        "CORPO": '"Chapa1"',
        "ITEM DA LISTA": '"Chapa<1>"',
        "DESCRICAO": '"Chapa"',
        "FORMA": "CHAPA",
        "X1 (mm)": "0,0",
        "Y1 (mm)": "3000,0",
        "Z1 (mm)": "0,0",
        "X2 (mm)": "2000,0",
        "Y2 (mm)": "3000,0",
        "Z2 (mm)": "0,0",
        "COMPRIMENTO (mm)": "2000,0",
        "SECAO A (mm)": "1000,0",
        "SECAO B (mm)": "6,3",
        "VOLUME (cm3)": "12600,0",
        "CONTORNO (mm)": '"0,0 3003,2 -500,0 | 2000,0 3003,2 -500,0 | 2000,0 3003,2 500,0 | '
        '0,0 3003,2 500,0"',
        "NORMAL X": "0,0000",
        "NORMAL Y": "1,0000",
        "NORMAL Z": "0,0000",
        "ESPESSURA (mm)": "6,3",
    }
    linhas.append(";".join(valores.get(c, "") for c in colunas))
    g = ld.ler_esqueleto("\r\n".join(linhas).encode("cp1252"), "x.csv")
    chapa = g.corpo("Chapa1")
    assert chapa is not None and chapa.normal_da_chapa == pytest.approx((0.0, 1.0, 0.0))
    assert chapa.espessura_mm == pytest.approx(6.3) and chapa.esboco is None
