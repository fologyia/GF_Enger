"""As correções autorizadas em 06/12/2026 dos defeitos 1 a 9 do original.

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


@pytest.mark.parametrize("arquivo", json.loads((RAIZ / "migration/correcoes.json").read_text(encoding="utf-8"))["correcoes"],
                         ids=lambda c: c["arquivo"])
def test_cada_correcao_tem_patch_e_defeito_registrado(arquivo: dict) -> None:
    assert (RAIZ / arquivo["patch"]).read_text(encoding="utf-8").startswith(f"--- a/{arquivo['arquivo']}")
    defeitos = (RAIZ / "documentation/defeitos_encontrados.md").read_text(encoding="utf-8")
    for numero in arquivo["defeitos"]:
        assert f"\n{numero}. " in defeitos
