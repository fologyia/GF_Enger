"""As correções autorizadas dos defeitos do original (1 a 9 em 06/12/2026, 11 e 12 em 15/12/2026, 13 a 21 até 26/12/2026).

Cada teste mostra o defeito corrigido (``documentation/defeitos_encontrados.md``). Os arquivos
corrigidos de ``backend/core`` estão em ``migration/correcoes.json``, com o patch contra o original.
"""

from __future__ import annotations

import json
from io import StringIO
from pathlib import Path

import ezdxf
import pytest
from fastapi.testclient import TestClient

from app.calculo import nucleo
from core import material_catalog
from core import montador as mt
from core import montador_blocos as mb
from core import montador_casos as mcs
from core import montador_grandezas as g
from core import montador_registro as rg

RAIZ = Path(__file__).resolve().parents[2]
SOLVE = "/api/v1/formulas/solve"


def _modelo(cliente: TestClient, nome: str) -> dict:
    resposta = cliente.post(SOLVE, json={"acoes": [{"acao": "modelo", "nome": nome}]})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def test_defeito_1_o_que_mais_pesa_acompanha_os_casos_de_carga(cliente: TestClient) -> None:
    """O original guardava os pesos pelo grafo e pelos números do inspetor, sem os casos."""
    atual = _modelo(cliente, "Base conhecida: achar a altura")
    sem = cliente.post("/api/v1/formulas/explore", json={"estado": atual["estado"]}).json()
    casos = {"ligado": True, "letras": ["M_x"], "lista": [{"nome": "Pico", "valores": {"M_x": 20000.0}}]}
    com = cliente.post(SOLVE, json={"estado": atual["estado"], "acoes": [{"acao": "casos", "casos": casos}]})
    assert com.status_code == 200, com.text
    explorado = cliente.post("/api/v1/formulas/explore", json={"estado": com.json()["estado"]}).json()
    valor = {p["letra"]: p["valor"] for p in explorado["pesos"]}
    assert explorado["pesos"] != sem["pesos"]
    assert "Pico" in com.json()["resultado"]["resposta"]["texto"] or valor


def test_defeito_2_material_regravado_refaz_a_conta() -> None:
    """O carimbo do catálogo de materiais entra na chave do cache de ``montar``."""
    grafo = mt.grafo_de_dados({"nos": [{"id": "n1", "tipo": "retangular", "opcoes": {}, "x": 0, "y": 0}], "fios": []})
    with nucleo.TRAVA:
        nucleo.preparar()
        mt.montar.cache_clear()
        mt.montar(grafo)
        mt.montar(grafo)
        assert mt.montar.cache_info().hits == 1
        material_catalog.salvar_material({"nome": "Aço do teste", "categoria": "aco", "Sy_MPa": 300, "Sut_MPa": 450})
        mt.montar(grafo)
        assert mt.montar.cache_info().misses == 2


def test_defeito_3_os_blocos_vem_com_o_montador() -> None:
    import subprocess
    import sys

    codigo = "import core.montador\nfrom core import montador_blocos as mb\nprint('medida_do_desenho' in mb.POR_CHAVE)"
    saida = subprocess.run([sys.executable, "-c", codigo], capture_output=True, text=True, check=True,
                           cwd=RAIZ / "backend")
    assert saida.stdout.strip() == "True"


def test_defeito_4_condicoes_com_o_mesmo_nome_nao_se_fundem(cliente: TestClient) -> None:
    """Dois blocos von Mises dão "von Mises na fibra externa"; a tabela tem que manter as duas."""
    from dataclasses import replace

    from app.calculo.formulas import sessao

    atual = _modelo(cliente, "Base conhecida: achar a altura")
    dados = atual["estado"]["grafo"]
    dados["nos"].append({"id": "n6", "tipo": "von_mises", "opcoes": {}, "x": 400, "y": 300})
    dados["fios"] += [
        {"de": "n2", "saida": "saida", "para": "n6", "entrada": "entrada"},
        {"de": "n6", "saida": "condicao", "para": "n5", "entrada": "condicoes"},
    ]
    with nucleo.TRAVA:
        nucleo.preparar()
        montagem = mt.montar(mt.grafo_de_dados(dados))
        resposta = mt.isolar(montagem, "h", atual["estado"]["valores"])
        # Um uso diferente para a condição de n6, para ver se cada linha fica com o seu.
        conferencia = tuple(replace(l, uso=0.5) if l.no == "n6" else l for l in resposta.conferencia)
        linhas = sessao.quadro(replace(resposta, conferencia=conferencia), g.unidades_padrao(g.SISTEMA_SOLIDOS))["linhas"]
    fibra = {l["_no"]: l["Uso (%)"] for l in linhas if l["Condição"] == "von Mises na fibra externa"}
    assert fibra == {"n4": 100.0, "n6": 50.0}  # antes: as duas com o uso da última


def _documento(cliente: TestClient) -> dict:
    atual = _modelo(cliente, "Base conhecida: achar a altura")
    arquivo = cliente.post("/api/v1/formulas/export", json={"estado": atual["estado"]})
    assert arquivo.status_code == 200, arquivo.text
    return json.loads(arquivo.content)


def test_defeito_5_casos_alem_do_limite_avisam(cliente: TestClient) -> None:
    doc = _documento(cliente)
    doc["casos"] = {"ligado": True, "letras": ["M_x"],
                    "lista": [{"nome": f"C{i}", "valores": {"M_x": 1e6 + i}} for i in range(mcs.MAXIMO_DE_CASOS + 3)]}
    lido = rg.ler_documento(json.dumps(doc), mb.SOLIDOS, g.SISTEMA_SOLIDOS)
    assert len(lido["casos"]["lista"]) == mcs.MAXIMO_DE_CASOS
    assert lido["avisos"] and "3 caso(s)" in lido["avisos"][0] and "13 ao todo" in lido["avisos"][0]
    aberto = cliente.post("/api/v1/formulas/import", files={"arquivo": ("m.json", json.dumps(doc).encode(), "application/json")})
    assert aberto.status_code == 200, aberto.text
    assert any("além do limite" in a["texto"] for a in aberto.json()["resultado"]["avisos"])


def test_defeito_6_adotado_negativo_abre_do_arquivo(cliente: TestClient) -> None:
    doc = _documento(cliente)
    doc["adotado"] = -40.0
    assert rg.ler_documento(json.dumps(doc), mb.SOLIDOS, g.SISTEMA_SOLIDOS)["adotado"] == -40.0
    doc["adotado"] = 0.0
    assert rg.ler_documento(json.dumps(doc), mb.SOLIDOS, g.SISTEMA_SOLIDOS)["adotado"] is None


def test_defeito_7_dxf_com_curvas_demais_abre_pelas_camadas(cliente: TestClient) -> None:
    dxf = ezdxf.new()
    espaco = dxf.modelspace()
    espaco.add_circle((0, 0), radius=10, dxfattribs={"layer": "PECA"})
    for i in range(700):
        espaco.add_line((i, 50), (i, 60), dxfattribs={"layer": "HACHURA"})
    texto = StringIO()
    dxf.write(texto)
    arquivo = {"arquivo": ("grande.dxf", texto.getvalue().encode(), "application/dxf")}
    base = "/api/v1/drawing-analysis/background"
    assert cliente.post(f"{base}/import", files=arquivo).status_code == 422
    camadas = cliente.post(f"{base}/layers", files=arquivo)
    assert camadas.status_code == 200, camadas.text
    assert camadas.json() == {"camadas": ["PECA", "HACHURA"], "maximo_de_curvas": 600}
    so_a_peca = cliente.post(f"{base}/import?camadas=PECA", files=arquivo)
    assert so_a_peca.status_code == 200, so_a_peca.text
    assert len(so_a_peca.json()["fundo"]["curvas"]) == 1
    assert so_a_peca.json()["camadas"] == ["PECA", "HACHURA"]
    assert so_a_peca.json()["usadas"] == ["PECA"]


def test_defeito_8_documentacao_diz_qual_motor_da_cada_numero() -> None:
    texto = (RAIZ / "documentation/desenhar_secao.md").read_text(encoding="utf-8")
    assert "malha" in texto and "exato" in texto and "Pelo contorno" in texto


def test_defeito_9_medida_do_desenho_sozinha_nao_quebra() -> None:
    grafo = mt.grafo_de_dados({"nos": [
        {"id": "n1", "tipo": "medida_do_desenho", "opcoes": {}, "x": 0, "y": 0},
    ], "fios": []})
    with nucleo.TRAVA:
        nucleo.preparar()
        montagem = mt.montar(grafo)  # antes: KeyError 'saida'
    assert "n1" in montagem.saidas or "n1" in dict(montagem.erros)


def _estrutura(*barras: tuple[str, str, str]):
    from core import figuras_do_modelo as fm

    return fm._estrutura(
        [fm.Barra(n, (0.0, 0.0, 0.0), (0.0, 0.0, 3.0), secao, perfil, "ASTM A36", "Pilar")
         for n, secao, perfil in barras], [], "Pórtico")


def test_defeito_11_cada_secao_do_modelo_numa_familia_so() -> None:
    """O IPE 200 do Robot ia para "W" (a barra verificada como W 150) e para "I" (as outras)."""
    from core import memorial_estrutura as me

    def linhas(est) -> list[list[str]]:
        return me.materiais(est)[0]["blocos"][1]["linhas"]

    ipe = _estrutura(("1", "IPE 200", "W 150 x 13,0"), ("2", "IPE 200", ""), ("3", "IPE 200", ""))
    assert [(l[0], l[1]) for l in linhas(ipe)] == [('Perfis "I" laminados', "IPE 200")]
    # A seção com nome do usuário, sem família pelo nome, fica com a do perfil verificado.
    usuario = _estrutura(("1", "PILAR", "W 200 x 22,5"), ("2", "W 200x22.5", "W 200 x 22,5"))
    assert [(l[0], l[1]) for l in linhas(usuario)] == [('Perfis "W" laminados', "PILAR, W 200x22.5")]


def test_defeito_12_propriedades_do_perfil_que_e_a_secao_e_nota_do_verificado() -> None:
    """A linha do IPE 200 trazia A = 16,6 cm² e 13 kg/m, que são do W 150 x 13,0."""
    from core import memorial_estrutura as me

    tabela, nota = me._propriedades(_estrutura(("1", "IPE 200", "W 150 x 13,0"), ("2", "IPE 200", "")))
    assert tabela["cabecalhos"][:3] == ["Seção", "Perfil", "Material"]
    assert len(tabela["larguras"]) == len(tabela["cabecalhos"])
    assert tabela["linhas"][0] == ["IPE 200", "—", "ASTM A36", *["—"] * 8]
    assert tabela["linhas"][1][:4] == ["IPE 200", "W 150 x 13,0", "ASTM A36", "16,60"]
    assert nota["tipo"] == "nota" and "1 (IPE 200 no modelo, W 150 x 13,0 na verificação)" in nota["texto"]
    # A seção do Robot reconhecida no catálogo mostra as dela, mesmo com a barra verificada noutro.
    tabela, _ = me._propriedades(_estrutura(("1", "W 150x13", "W 250 x 32,7")))
    assert tabela["linhas"][0][:4] == ["W 150x13", "W 150 x 13,0", "ASTM A36", "16,60"]
    assert tabela["linhas"][1][:4] == ["W 150x13", "W 250 x 32,7", "ASTM A36", "42,10"]
    # Sem diferença, o quadro é o do original.
    (igual,) = me._propriedades(_estrutura(("1", "W 150x13", "W 150 x 13,0"), ("2", "W 150x13", "")))
    assert igual["cabecalhos"][:2] == ["Seção", "Material"]
    assert igual["linhas"] == [["W 150x13", "ASTM A36", "16,60", "148,0", "100,0", "635,0", "82,0",
                                "1,72", "96,4", "13,0"]]


@pytest.mark.parametrize(("nome", "perfil"), [
    ("U 6 x 12,2", 'U 6" x 12,20'), ("U 8 x 17,1", 'U 8" x 17,10'), ("U 4 x 8,04", 'U 4" x 8,04'),
    ("Viga-2(U 10 x 22,7(1)[2])", 'U 10" x 22,77'),
    ("U 6 x 8.2", 'U 6" x 12,20'), ("U 12 x 25", 'U 12" x 37,00'),  # sem bitola em kg/m perto: lb/ft americano
    ("U 152 x 12,2", 'U 6" x 12,20'), ('U 6" x 15,6', 'U 6" x 15,62'),
    ("U 6 x 99", None), ('U 6" x 99', None), ("U 150 x 50 x 3", None),  # nenhuma bitola perto: não chuta
])
def test_defeito_13_perfil_u_sem_as_aspas(nome: str, perfil: str | None) -> None:
    """`U 6 x 12,2` saía como `U 6" x 15,62`: 10 peças de 6 m davam 937,2 kg em vez de 732,0 kg."""
    from core import esforcos_modelo as em
    from core import lista_de_material as lm

    assert em.perfil_do_nome(nome) == perfil
    conhecido = lm.perfil_conhecido(nome) if "(" not in nome else None
    assert conhecido is None or conhecido.nome == perfil


def test_defeito_16_perfis_i_e_w_sem_as_aspas() -> None:
    """`W 8 x 22,5` saía como `W 200 x 31,3`: um perfil mais resistente que o da peça."""
    from core import esforcos_modelo as em
    from core import section_catalog as sc

    polegadas = {"150": 6, "200": 8, "250": 10, "310": 12, "360": 14, "410": 16, "460": 18, "530": 21, "610": 24}
    vistas = 0
    for nome, perfil in sc.listar_perfis().items():
        familia = nome.split()[0]
        if familia not in ("W", "HP", "I"):
            continue
        vistas += 1
        altura = nome.split()[1].rstrip('"')
        massa = f"{perfil.massa_kg_m:g}".replace(".", ",")
        pol = altura if familia == "I" else polegadas[altura]
        escritas = [f"{familia} {pol} x {massa}", f"{familia}{pol}x{massa}", f"Viga-3({familia} {pol} x {massa}[2])"]
        if familia != "I":
            escritas += [f"{familia} {altura} x {massa}", f"{familia}{altura}X{massa}"]
        assert {q: em.perfil_do_nome(q) for q in escritas} == dict.fromkeys(escritas, nome)
    assert vistas == 114


@pytest.mark.parametrize(("nome", "perfil"), [
    # O número americano (lb/ft) continua valendo quando é de uma bitola do catálogo.
    ("W8X31", "W 200 x 46,1 (H)"), ("W 8 x 31", "W 200 x 46,1 (H)"), ("W14X38", "W 360 x 58"), ("W6X8.5", "W 150 x 13,0"),
    ("HP12X53", "HP 310 x 79,0 (H)"), ("S6X12.5", 'I 6" x 18,60'), ("I 5 x 10", 'I 5" x 14,88'),
    # Os números que as duas tabelas têm: o jeito de escrever diz qual é.
    ("W8X15", "W 200 x 22,5"), ("W 8 x 15", "W 200 x 15,0"), ("W18X60", "W 460 x 89,0"), ("W 18 x 60", "W 460 x 60,0"),
    ("W18X97", None),
    # O kg/m arredondado, e o que não é de nenhuma bitola: não chuta.
    ("W 8 x 36", "W 200 x 35,9 (H)"), ("W 16 x 46", "W 410 x 46,1"), ("W14X39", "W 360 x 39,0"),
    ("W 10 x 33", None), ("W14X90", None), ("W 200 x 500", None), ("W 250 x 60", None), ("I 100 x 50 x 5", None),
    ("S6X17.25", None),
])
def test_defeito_16_a_unidade_que_nao_esta_escrita(nome: str, perfil: str | None) -> None:
    from core import esforcos_modelo as em

    assert em.perfil_do_nome(nome) == perfil


@pytest.mark.parametrize(("nome", "perfil"), [
    ("C8X13.75", 'U 8" x 20,50'), ("C8X11.5", 'U 8" x 17,10'), ("C6x8.2", 'U 6" x 12,20'), ("C10X15.3", 'U 10" x 22,77'),
    ("C12X25", 'U 12" x 37,00'), ("C4X5.4", 'U 4" x 8,04'), ("C3X4.1", 'U 3" x 6,10'),
    ("C4X4.5", None), ("C3X3.5", None), ("C10X30", None), ("C10X20", 'U 10" x 29,76'), ("C12X20.7", 'U 12" x 30,80'), ("C6X13", None),
])
def test_defeito_18_canal_americano_fora_do_catalogo(nome: str, perfil: str | None) -> None:
    from core import esforcos_modelo as em

    assert em.perfil_do_nome(nome) == perfil


def test_defeito_19_os_u_do_catalogo_batem_com_a_propria_geometria() -> None:
    """O U de 10" tinha a inércia do de 12", e o de 12" a do de 10"."""
    from core import section_catalog as sc

    vistos = 0
    for nome, p in sc.listar_perfis().items():
        if not nome.startswith("U "):
            continue
        vistos += 1
        d, b, tw, tf = p.altura_mm, p.largura_mm, p.espessura_alma_mm, p.espessura_mesa_mm
        assert d == pytest.approx(int(nome.split()[1].rstrip('"')) * 25.4, abs=0.5), nome
        assert p.ix_mm4 == pytest.approx((b * d**3 - (b - tw) * (d - 2 * tf) ** 3) / 12, rel=0.09), nome
        assert p.area_mm2 == pytest.approx(2 * b * tf + (d - 2 * tf) * tw, rel=0.07), nome
    assert vistos == 12


def test_defeito_15_nenhum_relatorio_com_o_nome_antigo() -> None:
    """Sem acento o nome fica: é a marca dos arquivos trocados com o programa antigo e com as macros."""
    antigos = [f"{arquivo.name}:{i}" for arquivo in sorted((RAIZ / "backend/core").glob("*.py"))
               for i, linha in enumerate(arquivo.read_text(encoding="utf-8").splitlines(), 1)
               if "mecânica toolkit" in linha.lower()]
    assert antigos == []


def test_defeito_17_a_tela_baixa_as_macros_novas(cliente: TestClient) -> None:
    """O texto sai como a bancada o conferiu: ASCII e com o fim de linha do Windows, para colar no VBA."""
    for tipo, nome, versao in (("casos", "exportar_casos_de_carga.bas", "v20"), ("lista", "exportar_lista_de_corte.bas", "v10")):
        resposta = cliente.get(f"/api/v1/modelo/macros/{tipo}")
        assert resposta.status_code == 200 and nome in resposta.headers["content-disposition"]
        texto = resposta.content.decode("ascii")
        assert f'VERSAO_DA_MACRO As String = "{versao}"' in texto
        assert texto.count("\n") == texto.count("\r\n") > 1000


@pytest.mark.parametrize("arquivo", json.loads((RAIZ / "migration/correcoes.json").read_text(encoding="utf-8"))["correcoes"],
                         ids=lambda c: c["arquivo"])
def test_cada_correcao_tem_patch_e_defeito_registrado(arquivo: dict) -> None:
    assert (RAIZ / arquivo["patch"]).read_text(encoding="utf-8").startswith(f"--- a/{arquivo['arquivo']}")
    defeitos = (RAIZ / "documentation/defeitos_encontrados.md").read_text(encoding="utf-8")
    for numero in arquivo["defeitos"]:
        assert f"\n{numero}. " in defeitos


def test_defeito_20_o_w_com_aspas_e_achado_pela_altura_nominal() -> None:
    """`W 12" x 143` virava o W 310 x 129 e `W 12" x 158` ficava sem perfil: a altura real passa da nominal."""
    from core import esforcos_modelo as em
    from core import section_catalog as sc

    escritas = {}
    for nome, perfil in sc.listar_perfis().items():
        if nome.startswith("W "):
            altura = round(int(nome.split()[1]) / 25.4)
            escritas[f'W {altura}" x {perfil.massa_kg_m:g}'.replace(".", ",")] = nome
    assert len(escritas) > 80
    assert {q: em.perfil_do_nome(q) for q in escritas} == escritas
    # O W 310 x 202 tem 341 mm de altura e era confundido com um W de 14".
    assert em.perfil_do_nome('W 14" x 202') is None


def test_defeito_21_o_memorial_diz_que_a_torcao_e_verificada() -> None:
    """A tabela da barra verificava a torção e as premissas do memorial diziam "torção não verificada"."""
    from core import load_combinations as comb
    from core import verificacao_barras as vb
    from tests.test_verificacao_barras import plano_do_portico, portico_configurado

    dados = portico_configurado()
    resultados, _ = vb.verificar_barras(dados, plano_do_portico())
    assert all(any(v.nome.startswith("Torção") for v in r.linhas) for r in resultados)
    registro = vb.registro_das_barras(resultados, dados, [comb.ELU_NORMAL])
    texto = json.dumps(registro, ensure_ascii=False)
    assert "torção não verificada" not in texto
    assert "Torção pela NBR 8800:2008, 5.5.2" in texto
