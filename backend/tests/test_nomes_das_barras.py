# Derivado de tests/test_nomes_das_barras.py (fologyia/engenering@7d2e5b2) por migration/copiar_testes.py:
# 23 teste(s) que dependem do que ficou fora da cópia foram removidos; a lista está em migration/manifesto_testes.json.
"""Nomes das barras: o papel pelo nome, a sugestão dos nomes, o arquivo da macro e a volta dela.

O padrão (``core/papel_pelo_nome.py``) é o contrato entre o programa, a página e a macro
``renomear_corpos.bas``: o prefixo diz o papel e o resto, onde a peça está. A leitura do modelo usa
o papel do nome quando a geometria não o contradiz; o perfil declarado (PERFIL do item) vale como o
nome e a descrição juntos; as trocas guardadas no projeto casam os estudos rodados antes da troca.
"""

from __future__ import annotations

import math
import re
from dataclasses import replace

import pytest

from core import esforcos_modelo as em
from core import leitura_do_modelo as ld
from core import lista_de_material as lm
from core import papel_pelo_nome as pn
from core import plano_de_cargas as pc
from core import section_catalog as sc
from core import vento_por_barras as vpb
from tests import dados_solidworks as sw
from tests.test_esforcos_modelo import PILAR, VIGA, importar, plano_do_portico

H = 3.0


def barra(nome, a, b, item="", descricao="", forma="BARRA", area_mm2=5970.0, **mais):
    comprimento = math.dist(a, b)
    return ld.CorpoDoModelo(
        nome,
        item,
        descricao,
        tuple(float(v) for v in a),
        tuple(float(v) for v in b),
        comprimento,
        area_mm2 * comprimento / 1e6,
        forma,
        (201.0, 165.0),
        (1.0, 0.0, 0.0),
        **mais,
    )


def chapa(nome, pontos, espessura=0.00635):
    xs = [p[0] for p in pontos]
    zs = [p[2] for p in pontos]
    y = pontos[0][1]
    largura, profundidade = max(xs) - min(xs), max(zs) - min(zs)
    return ld.CorpoDoModelo(
        nome,
        "Item48",
        "Chapa",
        (min(xs), y, min(zs)),
        (max(xs), y, min(zs)),
        max(largura, profundidade),
        largura * profundidade * espessura,
        "CHAPA",
        (min(largura, profundidade) * 1000, espessura * 1000),
        None,
        tuple(tuple(float(v) for v in p) for p in pontos),
    )


def plataforma(**trocar_nomes) -> ld.GeometriaDoModelo:
    """Plataforma de 10 × 4 m a 3 m: 6 pilares (x = 0, 5, 10; z = 0, 4), vigas no contorno e nos
    eixos, uma secundária no meio, um X de contraventamento, uma mão-francesa, piso e uma placa."""
    corpos = []
    k = 0
    for x in (0, 5, 10):
        for z in (0, 4):
            k += 1
            corpos.append(
                barra(f"Aparar/Estender12[{k}]", (x, 0, z), (x, H, z), "W8x31<1>", "W8x31")
            )
    k = 0
    for z in (0, 4):
        for x0, x1 in ((0, 5), (5, 10)):
            k += 1
            corpos.append(
                barra(
                    f"Canal c C8X13.75(1)[{k}]", (x0, H, z), (x1, H, z), "C8x13.75<2>", "C8x13.75"
                )
            )
    for x in (0, 5, 10):
        k += 1
        corpos.append(
            barra(f"Canal c C8X13.75(1)[{k}]", (x, H, 0), (x, H, 4), "C8x13.75<2>", "C8x13.75")
        )
    corpos.append(barra("Membro estrutural3[1]", (0, H, 2), (10, H, 2), "C6<3>", "C6x8.2"))
    corpos.append(barra("Diagonal sobe", (0, 0, 0), (5, H, 0), "L<4>", "L2.5X2.5X0.25"))
    corpos.append(barra("Diagonal desce", (5, 0, 0), (0, H, 0), "L<4>", "L2.5X2.5X0.25"))
    corpos.append(
        barra("Membro estrutural9[1]", (10, 2.2, 4), (9.0, H, 4), "L<4>", "L2.5X2.5X0.25")
    )
    corpos.append(
        chapa("Chapa1", [(0, H + 0.1, 0), (10, H + 0.1, 0), (10, H + 0.1, 4), (0, H + 0.1, 4)])
    )
    corpos.append(
        chapa(
            "Chapa de base1",
            [(-0.15, 0, -0.15), (0.15, 0, -0.15), (0.15, 0, 0.15), (-0.15, 0, 0.15)],
        )
    )
    corpos = [replace(c, nome=trocar_nomes.get(c.nome, c.nome)) for c in corpos]
    return ld.GeometriaDoModelo(
        corpos=tuple(corpos),
        peca="plataforma.SLDPRT",
        configuracao="Padrao",
        gerado_em="2026-11-17 10:00",
    )






# ------------------------------------------------------------------ o papel pelo nome
@pytest.mark.parametrize(
    ("nome", "prefixo", "pelo_codigo"),
    [
        ("P-A1", "P", True),
        ("p-a1", "P", True),
        ("P-A1[2]", "P", True),  # o [n] do membro
        ("PS-N1-01", "PS", True),  # piso, não pilar
        ("PC-N0-01", "PC", True),
        ("LG-N0-01", "LG", True),
        ("MF-N1-01", "MF", True),
        ("P1", "P", True),  # a forma curta de costume
        ("V101", "V", True),
        ("C-Channel", "C", True),
        ("W200x31,3 - Pilar", "P", False),  # o papel por extenso (o roteiro antigo sugeria)
        ("W200x31,3 - Pilar[2]", "P", False),
        ("Viga de borda", "V", False),
        ("Mão-francesa 2", "MF", False),
        ("guarda_corpo", "GC", False),
        ("Corrimão superior", "GC", False),
        ("Longarina 1a", "LG", False),
    ],
)
def test_papel_pelo_nome(nome, prefixo, pelo_codigo):
    lido = pn.papel_do_nome(nome)
    assert lido is not None and lido.papel.prefixo == prefixo and lido.pelo_codigo is pelo_codigo


@pytest.mark.parametrize(
    "nome",
    [
        "Aparar/Estender12[1]",  # os nomes que o SolidWorks dá sozinho
        "Membro estrutural1[1]",
        "Canal c C8X13.75(1)[2]",
        "Ângulo l L2.5X2.5X0.25(1)[1]",
        'U 8"x17,1 - Plataforma',
        "Escada",  # lugar, não papel
        "Pilarete",
        "Chapa metálica1",
        "Reforço1",
        "C",  # a letra sozinha (muita peça de teste se chama assim)
        "P[3]",
        "C12",  # pode ser um perfil C de 12"
        "PS1",
        "C-8X11.5",  # perfil, não contraventamento
        "C-Channel 8X11.5",
        "",
    ],
)
def test_nomes_que_nao_dizem_papel(nome):
    assert pn.papel_do_nome(nome) is None


def test_nome_do_corpo_no_nome_da_viga_do_simulation():
    assert pn.corpo_do_nome("Viga-3(P-A1)") == "P-A1"
    assert pn.corpo_do_nome("Beam-4(V-N1-01)") == "V-N1-01"
    assert pn.corpo_do_nome("Viga-2(Canal c C8X13.75(1)[2])") == "Canal c C8X13.75(1)[2]"
    assert pn.corpo_do_nome("Canal c C8X13.75(1)") == "Canal c C8X13.75(1)"  # corpo passa direto
    assert pn.e_nome_codificado("Viga-3(V-N1-L1-L2)")
    assert not pn.e_nome_codificado("Viga-3(Canal c C8X13.75(1)[2])")


def test_letra_da_grade_nao_vira_cantoneira_nem_perfil():
    # "L1" no nome seria lido como cantoneira de 1": o padrão não diz perfil.
    assert em.perfil_do_nome("V-N1-L1-L2") is None
    assert em.perfil_do_nome("Viga-3(V-N1-L1-L2)") is None
    assert em.perfil_do_nome("C-N0-L1-M2") is None
    # O nome por extenso continua dizendo o perfil.
    assert em.perfil_do_nome("W200x31,3 - Pilar") is not None


@pytest.mark.parametrize(
    ("papel", "angulo", "forma", "vale", "trecho"),
    [
        (pn.PILAR, 90, "BARRA", True, ""),
        (pn.PILAR, 60, "BARRA", True, "pilar inclinado"),
        (pn.PILAR, 30, "BARRA", False, "30°"),
        (pn.VIGA, 0, "BARRA", True, ""),
        (pn.VIGA, 35, "BARRA", True, "viga inclinada"),
        (pn.VIGA, 80, "BARRA", False, "80°"),
        (pn.DEGRAU, 30, "BARRA", False, "30°"),
        (pn.LONGARINA, 35, "BARRA", True, ""),
        (pn.LONGARINA, 2, "BARRA", True, "em nível"),
        (pn.CONTRAVENTAMENTO, 90, "BARRA", True, ""),
        (pn.PILAR, 90, "BLOCO", True, ""),  # toco de pilar
        (pn.PILAR, None, "CHAPA", False, "chapa"),  # papel de barra numa chapa
        (pn.PISO, 0, "BARRA", False, "barra"),  # papel de chapa numa barra
        (pn.PISO, 20, "CHAPA", True, "rampa"),
        (pn.PISO, 80, "CHAPA", False, "em pé"),
        (pn.LANCE, 3, "CHAPA", False, "em nível"),
        (pn.LANCE, 35, "CHAPA", True, ""),
        (pn.CHAPA, 90, "CHAPA", True, ""),
        (pn.PILAR, None, "", True, ""),  # sem a medida, o nome vale
    ],
)
def test_o_nome_contra_a_geometria(papel, angulo, forma, vale, trecho):
    avaliacao = pn.avaliar(papel, angulo, forma)
    assert avaliacao.vale is vale and trecho in avaliacao.nota


@pytest.mark.parametrize(
    ("nome", "problema"),
    [
        ("P-A1", ""),
        ("V-N1-A1-A2", ""),
        ("C-N0_01.b", ""),
        ("P A1", "só letras"),
        ("P-Á1", "só letras"),
        ("P-A1;", "só letras"),
        ("X-1", "prefixo"),
        ("Viga-1", "prefixo"),
        ("", "vazio"),
        ("P-" + "A" * 70, "60"),
    ],
)
def test_nome_novo_no_padrao(nome, problema):
    texto = pn.problema_do_nome(nome)
    assert (texto == "") if not problema else (problema in texto)


# ------------------------------------------------------------------ a leitura do modelo usa o nome
def test_tipo_pelo_nome_quando_a_posicao_deixa():
    longarina = barra("LG-N0-01", (0, 0, 0), (3, 2, 0))
    assert ld.tipo_pela_posicao(longarina, "Y")[0] == ld.TIPO_CONTRAVENTAMENTO
    tipo, motivo = ld.tipo_pela_geometria(longarina, "Y")
    assert tipo == ld.TIPO_VIGA and "longarina de escada pelo nome" in motivo
    montante = barra("GC-N1-01", (0, 3, 0), (0, 4.1, 0))
    assert ld.tipo_pela_geometria(montante, "Y")[0] == pn.TIPO_OUTRO  # não é pilar
    pelo_extenso = barra("W200x31,3 - Pilar[1]", (0, 0, 0), (0, 3, 0))
    assert ld.tipo_pela_geometria(pelo_extenso, "Y") == (
        ld.TIPO_PILAR,
        "pilar pelo nome no SolidWorks",
    )


def test_nome_que_contradiz_a_posicao_nao_vale():
    deitado = barra("P-A1", (0, 3, 0), (5, 3, 0))
    tipo, motivo = ld.tipo_pela_geometria(deitado, "Y")
    assert tipo == ld.TIPO_VIGA
    assert "o nome diz pilar, mas a barra está a 0° da horizontal: vale a posição" in motivo
    declarado = ld.papel_declarado(deitado, "Y")
    assert declarado is not None and not declarado.vale and declarado.tipo == ""


def _com_nomes(conteudo: bytes, trocas: dict[str, str]) -> bytes:
    for antigo, novo in trocas.items():
        conteudo = conteudo.replace(antigo.encode("cp1252"), novo.encode("cp1252"))
    return conteudo


def importar_com_nomes(trocas: dict[str, str], *casos: str) -> em.EsforcosDoModelo:
    dados = em.EsforcosDoModelo()
    for caso in casos:
        arquivo = em.ler_arquivo(_com_nomes(sw.csv_forcas_da_viga(caso), trocas), f"{caso}.csv")
        dados = em.com_caso(dados, em.caso_do_arquivo(arquivo, caso))
        reacoes = em.ler_arquivo(sw.csv_reacoes(caso), f"{caso}-reacao.csv").reacoes
        dados = em.com_reacoes(dados, caso, reacoes, f"{caso}-reacao.csv")
    return dados


def esqueleto_com_nomes(trocas: dict[str, str]) -> ld.GeometriaDoModelo:
    corpos = {trocas.get(nome, nome): dados for nome, dados in sw.CORPOS.items()}
    return ld.ler_esqueleto(sw.csv_esqueleto(corpos=corpos), "portico_esqueleto.csv")


NOMES_DO_PORTICO = {
    "Aparar/Estender12[1]": "P-A1",
    "Canal c C8X13.75(1)[2]": "V-N1-A1-A2",
    "Aparar/Estender12[2]": "P-A2",
}


def test_barras_com_o_papel_no_nome():
    dados = importar_com_nomes(NOMES_DO_PORTICO, "PP", "SC")
    g = esqueleto_com_nomes(NOMES_DO_PORTICO)
    leituras = {lb.barra: lb for lb in ld.ler_barras(dados, g)}
    pilar, viga = leituras["Viga-1(P-A1)"], leituras["Viga-2(V-N1-A1-A2)"]
    assert (pilar.tipo_sugerido, pilar.papel_pelo_nome) == (ld.TIPO_PILAR, "Pilar")
    assert (viga.tipo_sugerido, viga.papel_pelo_nome) == (ld.TIPO_VIGA, "Viga")
    assert "pelo nome no SolidWorks" in pilar.motivo_do_tipo and not pilar.nome_contradiz
    # O nome do padrão não diz perfil: o perfil sai do esqueleto, como antes.
    assert viga.perfil_sugerido == "W 310 x 32,7"
    # Sem o esqueleto, o nome entre parênteses no Simulation já diz o papel.
    sem = {lb.barra: lb for lb in ld.ler_barras(dados)}
    assert sem["Viga-1(P-A1)"].tipo_sugerido == ld.TIPO_PILAR
    assert sem["Viga-1(P-A1)"].papel_pelo_nome == "Pilar"


def test_nome_trocado_vira_atencao_no_diagnostico():
    trocas = {**NOMES_DO_PORTICO, "Aparar/Estender12[1]": "V-N0-01"}  # o pilar chamado de viga
    dados = importar_com_nomes(trocas, "PP", "SC")
    g = esqueleto_com_nomes(trocas)
    leituras = {lb.barra: lb for lb in ld.ler_barras(dados, g)}
    errado = leituras["Viga-1(V-N0-01)"]
    assert errado.tipo_sugerido == ld.TIPO_PILAR  # vale a posição
    assert errado.nome_contradiz.startswith("o nome diz viga, mas a barra está a 90°")
    achados = ld.diagnosticar(dados, plano_do_portico(), g, list(leituras.values()))
    contradiz = next(a for a in achados if a.titulo == "Nome que contradiz a posição")
    assert contradiz.nivel == pc.NIVEL_ATENCAO and contradiz.barras == ("Viga-1(V-N0-01)",)


def test_tipo_da_tabela_diferente_do_nome():
    dados = importar_com_nomes(NOMES_DO_PORTICO, "PP", "SC")
    g = esqueleto_com_nomes(NOMES_DO_PORTICO)
    dados = em.com_membros(dados, {"Viga-1(P-A1)": em.ConfiguracaoDoMembro(tipo="Viga")})
    achados = ld.diagnosticar(dados, plano_do_portico(), g)
    achado = next(a for a in achados if a.titulo == "Tipo diferente do nome no SolidWorks")
    assert "viga na tabela, pilar no nome" in achado.texto
    assert "Tipo diferente da posição no modelo" not in {a.titulo for a in achados}


# ------------------------------------------------------------------ as trocas guardadas no projeto
def _renomeacoes(g_antes: ld.GeometriaDoModelo, trocas: dict[str, str]) -> tuple:
    saida = []
    for c in g_antes.corpos:
        if c.nome in trocas:
            meio = tuple((a + b) / 2 for a, b in zip(c.inicio, c.fim, strict=True))
            saida.append(
                pn.Renomeacao(c.nome, trocas[c.nome], meio, c.comprimento_m, "2026-11-17T10:00:00")
            )
    return tuple(saida)


def test_estudo_de_antes_da_troca_acha_o_esqueleto_novo():
    dados = importar("PP", "SC")  # o Simulation ainda com os nomes antigos
    g_novo = esqueleto_com_nomes(NOMES_DO_PORTICO)
    # Sem as trocas guardadas: nenhum corpo casa, o esqueleto parece de outro modelo.
    assert ld.esqueleto_de_outro_modelo(g_novo, dados)
    g = replace(g_novo, renomeacoes=_renomeacoes(esqueleto_com_nomes({}), NOMES_DO_PORTICO))
    casamento = ld.correspondencia(g, dados.nomes_dos_membros, dados)
    assert casamento.corpos[PILAR].nome == "P-A1" and casamento.corpos[VIGA].nome == "V-N1-A1-A2"
    assert set(casamento.pelos_nomes_trocados) == set(dados.nomes_dos_membros)
    assert not ld.esqueleto_de_outro_modelo(g, dados)
    achados = ld.diagnosticar(dados, plano_do_portico(), g)
    assert (
        next(a for a in achados if a.titulo == "Nomes trocados depois do estudo").nivel
        == em.NIVEL_INFO
    )


def test_e_o_esqueleto_de_antes_acha_o_estudo_novo():
    dados = importar_com_nomes(NOMES_DO_PORTICO, "PP")
    g_velho = esqueleto_com_nomes({})
    g = replace(g_velho, renomeacoes=_renomeacoes(g_velho, NOMES_DO_PORTICO))
    casamento = ld.correspondencia(g, dados.nomes_dos_membros, dados)
    assert casamento.corpos["Viga-1(P-A1)"].nome == "Aparar/Estender12[1]"


def test_troca_de_um_corpo_que_saiu_do_lugar_nao_casa():
    dados = importar("PP")
    g_novo = esqueleto_com_nomes(NOMES_DO_PORTICO)
    trocas = _renomeacoes(esqueleto_com_nomes({}), NOMES_DO_PORTICO)
    longe = tuple(replace(r, centro=(r.centro[0] + 1.0, r.centro[1], r.centro[2])) for r in trocas)
    casamento = ld.correspondencia(
        replace(g_novo, renomeacoes=longe), dados.nomes_dos_membros, dados
    )
    assert not casamento.corpos and not casamento.pelos_nomes_trocados








# ------------------------------------------------------------------ a sugestão dos nomes
























# ------------------------------------------------------------------ o arquivo para a macro
def dividir_como_a_macro(linha: str) -> list[str]:
    """O mesmo que DividirLinha na macro: ponto e vírgula, aspas e aspas dobradas."""
    pedacos, atual, entre_aspas, j = [], "", False, 0
    while j < len(linha):
        c = linha[j]
        if entre_aspas:
            if c == '"':
                if linha[j + 1 : j + 2] == '"':
                    atual += '"'
                    j += 1
                else:
                    entre_aspas = False
            else:
                atual += c
        elif c == '"':
            entre_aspas = True
        elif c == ";":
            pedacos.append(atual)
            atual = ""
        else:
            atual += c
        j += 1
    return [*pedacos, atual]














# ------------------------------------------------------------------ o perfil declarado
def corpo_u(nome="Canal[1]", declarado="", area_do=('U 8" x 17,10')) -> ld.CorpoDoModelo:
    perfil = sc.obter_perfil(area_do)
    return ld.CorpoDoModelo(
        nome,
        "C8x13.75<1>",
        "C8x13.75",
        (0.0, 3.0, 0.0),
        (4.0, 3.0, 0.0),
        4.0,
        perfil.area_mm2 * 4.0 / 1e6,
        "BARRA",
        (perfil.altura_mm, perfil.largura_mm),
        (0.0, 1.0, 0.0),
        perfil_declarado=declarado,
    )


def test_perfil_declarado_vale_como_o_nome_e_a_descricao():
    sem = ld.perfil_do_corpo(corpo_u())
    assert sem[0] == 'U 8" x 17,10' and sem[1].startswith("lista de corte (C8x13.75)")
    com = ld.perfil_do_corpo(corpo_u(declarado='U 8" x 17,10'))
    assert com[0] == 'U 8" x 17,10'
    assert com[1].startswith('perfil declarado no SolidWorks (U 8" x 17,10)')
    # Declarado o mais leve e desenhado o mais pesado: vale o declarado (a peça da obra).
    pesado = ld.perfil_do_corpo(corpo_u(declarado='U 8" x 17,10', area_do='U 8" x 20,50'))
    assert pesado[0] == 'U 8" x 17,10' and ld.DESENHO_MAIS_PESADO in pesado[1]


def test_esqueleto_v7_traz_o_perfil_declarado_e_avisa_o_desconhecido():
    conteudo = sw.csv_esqueleto(versao="v6").decode("cp1252")
    linhas = conteudo.split("\r\n")
    linhas[0] = linhas[0].replace("v6", "v7")
    linhas[4] += ";PERFIL"
    linhas[5] += ';"W 200 x 35,9 (H)"'
    linhas[6] += ';"Perfil que nao existe"'
    g = ld.ler_esqueleto("\r\n".join(linhas).encode("cp1252"), "portico_esqueleto.csv")
    assert g.versao_da_macro == "v7"
    assert [c.perfil_declarado for c in g.corpos] == [
        "W 200 x 35,9 (H)",
        "Perfil que nao existe",
        "",
    ]
    (aviso,) = [a for a in g.avisos if a.startswith("Perfil declarado")]
    assert "Perfil que nao existe" in aviso
    # Grava e lê de volta no projeto.
    assert ld.de_dicionario(ld.para_dicionario(g)).corpos == g.corpos




def test_lista_de_corte_com_o_perfil_declarado():
    csv = (
        "ITEM;QTD.;DESCRICAO;COMPRIMENTO;NOME NA LISTA DE CORTE;VOLUME POR PECA (cm3);"
        "MASSA DO ACO POR PECA (kg);CAIXA (mm);PERFIL\r\n"
        '1;2;"C8x13.75";"1800 mm";"C8x13.75<1>";"3924,0";"30,803";"1800 x 203 x 57";"U 8"" x 17,10"\r\n'
        '2;1;"C8x13.75";"1800 mm";"C8x13.75<2>";"4650,0";"36,503";"1800 x 203 x 59";""\r\n'
    ).encode("cp1252")
    itens, _ = lm.ler_lista_de_corte(csv, "plataforma_lista_de_corte.csv")
    assert [i.descricao for i in itens] == ['U 8" x 17,10', 'U 8" x 20,50']
    assert "PERFIL" in itens[0].observacao and "C8x13.75" in itens[0].observacao


# ------------------------------------------------------------------ o roteiro e o menu
