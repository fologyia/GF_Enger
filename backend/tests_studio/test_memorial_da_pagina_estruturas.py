"""O memorial da estrutura desenhada: a seção que a pessoa desenhou entra com o desenho e as propriedades, a conta
de cada verificação sai escrita, e o registro separado traz o mesmo conteúdo por peça."""

from __future__ import annotations

import json
import re
from base64 import b64decode
from io import BytesIO
from typing import Any

import pytest
from docx import Document
from fastapi.testclient import TestClient
from PIL import Image

from app.calculo import registros_estruturais, secoes
from app.calculo.conjuntos import desenho, memorial, memorial_word
from app.calculo.conjuntos.secoes_usadas import FonteDeSecao
from app.schemas import portico as p

DENSIDADE = 7850.0


def _esboco(cliente: TestClient, d: float = 60, bf: float = 60, tw: float = 12, tf: float = 9) -> dict[str, Any]:
    r = cliente.post("/api/v1/sections/model", json={"id": "i", "medidas": {"d": d, "bf": bf, "tw": tw, "tf": tf}})
    assert r.status_code == 200, r.text
    return r.json()["esboco"]


def _da_peca(esboco: dict[str, Any], nome: str = "Apoio soldado", **mais: Any) -> dict[str, Any]:
    prop = secoes.analisar(secoes.impressao(secoes.derivar_partes(esboco)[0])).prop
    return {"nome": nome, "origem": "secao", "area_mm2": prop.area, "inercia_mm4": prop.ix,
            "modulo_resistente_mm3": min(prop.wx_topo, prop.wx_base), **mais}


def _estrutura(secao: dict[str, Any] | None, forca: float = 76_000, **mais: Any) -> dict[str, Any]:
    """350 mm, pinos em 0 e em 268 e a força na ponta: M = F·82."""
    return {
        "formato": "gbenger-studio/conjunto/v2",
        "nos": [{"id": "N1", "x": 0, "y": 0}, {"id": "N2", "x": 350, "y": 0}, {"id": "N3", "x": 268, "y": 0}],
        "pecas": [{"id": "P1", "nome": "Peça 1", "no_i": "N1", "no_j": "N2", "secao": secao, "material": {"tipo": "pronto", "nome": "aco"}}],
        "apoios": [{"id": "A1", "no": "N3", "tipo": "pino"}, {"id": "A2", "no": "N1", "tipo": "pino"}],
        "cargas": [{"id": "F1", "tipo": "forca", "no": "N2", "fy": forca}], **mais,
    }


def _tabelas(doc: Any) -> list[list[list[str]]]:
    return [[[c.text for c in linha.cells] for linha in tabela.rows] for tabela in doc.tables]


def _texto(doc: Any) -> str:
    return "\n".join([*(x.text for x in doc.paragraphs), *(c for tb in _tabelas(doc) for linha in tb for c in linha)])


def _numero(texto: str) -> float:
    return float(re.sub(r"[^\d,\-]", "", texto).replace(",", "."))


def _grandezas(doc: Any) -> dict[str, str]:
    """O quadro de propriedades: a grandeza e o valor, em duas colunas por linha."""
    tb = next(tb for tb in _tabelas(doc) if tb[0][:2] == ["Grandeza", "Valor"])
    return {linha[k]: linha[k + 1] for linha in tb[1:] for k in (0, 2) if linha[k]}


@pytest.fixture
def esboco(cliente: TestClient) -> dict[str, Any]:
    return _esboco(cliente)


def _gerar(portico: dict[str, Any], fontes: dict[str, FonteDeSecao] | None = None) -> Any:
    return Document(BytesIO(memorial_word.gerar("Estrutura", 1, p.Portico.model_validate(portico), None, fontes)))


def test_a_secao_desenhada_entra_com_o_desenho_e_as_propriedades(esboco: dict[str, Any]) -> None:
    fontes = {"d1": FonteDeSecao("d1", "Apoio soldado", 1, esboco)}
    doc = _gerar(_estrutura(_da_peca(esboco, documento="d1", versao=1)), fontes)
    texto = _texto(doc)
    assert "Seção Apoio soldado" in texto and "seção desenhada no projeto: documento Apoio soldado, versão 1" in texto
    # I 60 × 60 × 12 × 9: A = 2·60·9 + 42·12; I = (60·60³ − 48·42³)/12.
    grandezas = _grandezas(doc)
    assert _numero(grandezas["Área A"]) == pytest.approx(1584)
    assert _numero(grandezas["Inércia Ix (da flexão)"]) == pytest.approx(783_648)
    assert _numero(grandezas["Módulo resistente Wx"]) == pytest.approx(783_648 / 30, rel=1e-3)
    assert _numero(grandezas["Massa por metro"]) == pytest.approx(1584e-6 * DENSIDADE, rel=1e-3)
    # O esquema, a seção cotada, os diagramas e o mapa de tensões.
    assert len(doc.inline_shapes) == 4
    legendas = [x.text for x in doc.paragraphs]
    assert any(x.startswith("Seção em escala, medidas em mm") for x in legendas)
    assert any(x.startswith("Tensões na seção crítica") for x in legendas)


def test_cada_verificacao_sai_com_a_conta(esboco: dict[str, Any]) -> None:
    fontes = {"d1": FonteDeSecao("d1", "Apoio soldado", 1, esboco)}
    calculo = memorial.calcular(p.Portico.model_validate(_estrutura(_da_peca(esboco, documento="d1", versao=1))), fontes)
    contas = {c.nome: c for c in calculo.contas}
    momento = 76_000 * 82
    sigma = contas[memorial.TENSAO]
    assert sigma.solicitante == pytest.approx(momento / 26_121.6) and sigma.resistente == 250
    # No apoio há dois cortantes no mesmo ponto: vale o maior, o do balanço.
    assert abs(sigma.esforcos[1]) == pytest.approx(76_000) and abs(sigma.esforcos[2]) == pytest.approx(momento)
    tau = contas["Cisalhamento"]
    q = 60 * 9 * 25.5 + 12 * 21 * 10.5
    assert tau.solicitante == pytest.approx(76_000 * q / (783_648 * 12), rel=1e-3)
    assert all(c.equacoes for c in contas.values())
    texto = _texto(_gerar(_estrutura(_da_peca(esboco, documento="d1", versao=1)), fontes))
    assert "U = 0,95: 238,6 MPa para 250 MPa" in texto


def test_desenho_diferente_da_peca_nao_entra_e_o_memorial_avisa(cliente: TestClient, esboco: dict[str, Any]) -> None:
    outro = _esboco(cliente, d=80)
    doc = _gerar(_estrutura(_da_peca(esboco, documento="d1", versao=1)), {"d1": FonteDeSecao("d1", "Apoio soldado", 2, outro)})
    texto = _texto(doc)
    assert "não é o que a peça usa" in texto and "Escolha a seção de novo na peça" in texto
    assert not any(x.text.startswith("Seção em escala") for x in doc.paragraphs)
    assert _numero(_grandezas(doc)["Área A"]) == pytest.approx(1584)  # as contas são com os valores da peça


def test_a_mesma_geometria_noutra_versao_e_so_uma_nota(esboco: dict[str, Any]) -> None:
    portico = p.Portico.model_validate(_estrutura(_da_peca(esboco, documento="d1", versao=1)))
    calculo = memorial.calcular(portico, {"d1": FonteDeSecao("d1", "Apoio soldado", 3, esboco)})
    assert calculo.secoes[0].desenhada and "versão 3" in calculo.secoes[0].notas[0]
    assert not any("versão" in x for x in memorial.hipoteses(calculo)[1])  # não é limitação


def test_o_que_passa_pouco_do_limite_nao_aparece_como_um_vezes_zero_zero() -> None:
    assert [memorial.uso(u) for u in (0.947, 1.0, 1.004, 1.0004, 1.07)] == ["0,95", "1,00", "1,004", "1,0004", "1,07"]
    assert memorial.uso(float("inf")) == "∞"


def test_resto_numerico_nao_vira_numero(esboco: dict[str, Any]) -> None:
    texto = _texto(_gerar(_estrutura(_da_peca(esboco))))
    assert not re.search(r"\de[-+]\d\d", texto), "há número em notação científica (resto da conta)"
    assert "comando `" not in texto


def test_rota_do_memorial_traz_a_secao_do_projeto(cliente: TestClient, esboco: dict[str, Any]) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Memorial da seção"}).json()
    docs = f"/api/v1/projects/{projeto['id']}/documents"
    secao = cliente.post(docs, json={"tipo": "section", "nome": "Apoio soldado", "conteudo": {
        "formato": "gbenger-studio/secao/v1", "esboco": esboco}}).json()
    portico = _estrutura(_da_peca(esboco, documento=secao["id"], versao=secao["versao"]))
    doc = cliente.post(docs, json={"tipo": "assembly", "nome": "Estrutura", "conteudo": {
        "formato": "gbenger-studio/conjunto/v1", "conjunto": {"id": "c", "nome": "c"}, "portico": portico}}).json()
    r = cliente.post("/api/v1/assemblies/report/docx", json={
        "nome": "Estrutura", "versao": 1, "portico": portico, "documento": doc["id"]})
    assert r.status_code == 200, r.text
    word = Document(BytesIO(r.content))
    assert "seção desenhada no projeto" in _texto(word) and len(word.inline_shapes) == 4
    assert "Memorial da seção" in _texto(word)  # o projeto na capa
    assert cliente.post("/api/v1/assemblies/report/docx", json={"nome": "x", "portico": portico, "documento": "nao-existe"}).status_code == 404

    # O memorial separado (o registro) traz as mesmas figuras e a mesma seção.
    registros = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": doc["versao"]})
    assert registros.status_code in (200, 201), registros.text
    registro = registros.json()[0]
    separado = cliente.get(f"/api/v1/projects/{projeto['id']}/records/{registro['id']}/report/docx")
    assert separado.status_code == 200, separado.text
    word = Document(BytesIO(separado.content))
    assert len(word.inline_shapes) == 5  # as quatro da estrutura e o gráfico de aproveitamento do registro
    assert "783648" in _texto(word).replace(".", "")
    geral = cliente.get(f"/api/v1/projects/{projeto['id']}/report/docx")
    assert geral.status_code == 200 and len(Document(BytesIO(geral.content)).inline_shapes) >= 4


def test_registro_guarda_cada_figura_uma_vez(esboco: dict[str, Any]) -> None:
    dados = _estrutura(_da_peca(esboco, documento="d1", versao=1))
    dados["nos"].append({"id": "N4", "x": 350, "y": 300})
    dados["pecas"].append({"id": "P2", "nome": "Coluna", "no_i": "N2", "no_j": "N4", "secao": dados["pecas"][0]["secao"]})
    registros = registros_estruturais.registrar_portico(
        p.Portico.model_validate(dados), "Estrutura", {"d1": FonteDeSecao("d1", "Apoio soldado", 1, esboco)})
    assert [chave for chave, _ in registros] == ["peca:P1", "peca:P2"]
    gravadas = [f["chave"] for _, r in registros for f in r["figuras_studio"]]
    assert len(gravadas) == len(set(gravadas))
    for _, r in registros:
        assert {"estrutura", "diagramas", "secao:1"} <= set(r["figuras_usadas"]) <= set(gravadas)
    for f in registros[0][1]["figuras_studio"]:
        assert Image.open(BytesIO(b64decode(f["png"]))).size[0] > 400
    json.dumps([r for _, r in registros])  # vai para o banco como JSON


def test_as_forcas_das_ligacoes_entram_no_memorial_e_no_registro(esboco: dict[str, Any]) -> None:
    """Balanço A–B engastado e barra B–C presa nele por pino, com rolete em C e 10 kN no meio: passam 5 kN pelo pino."""
    secao = _da_peca(esboco)
    dados = _estrutura(secao, nos=[{"id": "A", "x": 0, "y": 0}, {"id": "B", "x": 1000, "y": 0, "ligacao": "pino"}, {"id": "C", "x": 3000, "y": 0}],
                       pecas=[{"id": "P1", "nome": "Balanço", "no_i": "A", "no_j": "B", "secao": secao},
                              {"id": "P2", "nome": "Barra", "no_i": "B", "no_j": "C", "secao": secao}],
                       apoios=[{"id": "X", "no": "A", "tipo": "engaste"}, {"id": "Y", "no": "C", "tipo": "rolete"}],
                       cargas=[{"id": "F", "tipo": "forca", "peca": "P2", "s": 1000, "fy": -10_000}])
    legenda = ["Peça", "Nó", "s (mm)", "Fx (kN)", "Fy (kN)", "F (kN)", "M (kN·m)"]
    linhas = next(tb for tb in _tabelas(_gerar(dados)) if tb[0] == legenda)
    assert linhas[1:] == [["Balanço", "B", "1.000", "0", "-5", "5", "0"], ["Barra", "B", "0", "0", "5", "5", "0"]]  # só o nó que liga
    registros = dict(registros_estruturais.registrar_portico(p.Portico.model_validate(dados), "Estrutura"))
    tabelas = registros["peca:P1"]["resultados"]["tabelas_memorial"]
    da_peca = next(tb for tb in tabelas if tb["legenda"].startswith("Forças das ligações sobre a peça"))
    assert [linha[0] for linha in da_peca["linhas"]] == ["A", "B"]  # na peça, o apoio dela também


# ------------------------------------------------------------------ com apoio distribuído


def _na_base(secao: dict[str, Any], **mais: Any) -> dict[str, Any]:
    base = {"id": "D1", "peca": "P1", "a": 0, "b": 268, "k_N_mm2": 20_000, "kt_N_mm2": 20_000, "largura_mm": 60, **mais}
    return _estrutura(secao, apoios=[], apoios_distribuidos=[base])


def test_memorial_com_apoio_distribuido(esboco: dict[str, Any]) -> None:
    dados = _na_base(_da_peca(esboco))
    doc = _gerar(dados)
    texto = _texto(doc)
    assert "1 apoio distribuído" in texto and "Apoios distribuídos (rigidez por milímetro de peça)" in texto
    assert "base elástica linear (Winkler)" in texto
    assert "muda de sentido ao longo do trecho" in texto
    tabelas = _tabelas(doc)
    equilibrio = next(tb for tb in tabelas if tb[0][-1] == "Soma")
    assert equilibrio[1][-1] == "fecha"  # a reação da base entra na soma
    reacao = next(tb for tb in tabelas if tb[0][-1] == "Pressão máx. (MPa)")
    d = p.Portico.model_validate(dados)
    lida = memorial.calcular(d).resultado.casos[0].distribuidas[0]
    pico = max(abs(lida.q_max), abs(lida.q_min))
    assert _numero(reacao[1][2]) == pytest.approx(-76) and _numero(reacao[1][-1]) == pytest.approx(pico / 60, rel=1e-3)
    assert not any(tb[0] == ["Apoio", "Nó", "Rx (kN)", "Ry (kN)", "M (kN·m)"] for tb in tabelas)  # não há apoio em nó
    assert any(x.text.startswith("Reação do apoio distribuído D1 sobre a peça Peça 1") for x in doc.paragraphs)


def test_sem_largura_nao_ha_pressao_e_o_registro_leva_a_reacao(esboco: dict[str, Any]) -> None:
    dados = _na_base(_da_peca(esboco), largura_mm=None, kt_N_mm2=0, b=None)
    dados["apoios"] = [{"id": "A1", "no": "N1", "tipo": "rolete", "angulo_graus": 90}]  # a base desliza: algo segura em x
    doc = _gerar(dados)
    texto = _texto(doc)
    assert "Sem a largura de contato, a pressão não é calculada" in texto and "desliza livre" in texto
    assert "Pressão máx." not in texto
    [(_, registro)] = registros_estruturais.registrar_portico(p.Portico.model_validate(dados), "Estrutura")
    assert "reacao:D1" in registro["figuras_usadas"]
    assert any(tb["legenda"].startswith("Reações dos apoios distribuídos") for tb in registro["resultados"]["tabelas_memorial"])


@pytest.mark.parametrize("fim", [(1000, 0), (0, 1000), (-800, 600), (600, -800)])
def test_a_figura_desenha_a_base_em_qualquer_direcao(fim: tuple[int, int], esboco: dict[str, Any]) -> None:
    dados = _na_base(_da_peca(esboco))
    dados["nos"] = [{"id": "N1", "x": 0, "y": 0}, {"id": "N2", "x": fim[0], "y": fim[1]}]
    portico = p.Portico.model_validate(dados)
    calculo = memorial.calcular(portico)
    com = desenho.figura_da_estrutura(portico, calculo.resultado.casos[0])
    sem = desenho.figura_da_estrutura(portico.model_copy(update={"apoios_distribuidos": []}))
    assert com.png != sem.png and Image.open(BytesIO(com.png)).size[0] > 300


def test_memorial_com_apoio_distribuido_rigido(esboco: dict[str, Any]) -> None:
    dados = _na_base(_da_peca(esboco), rigido=True, b=100)
    doc = _gerar(dados)
    texto = _texto(doc)
    assert "a peça não se desloca nem gira no trecho" in texto and "Winkler" not in texto and "muda de sentido" not in texto
    tabelas = _tabelas(doc)
    onde = next(tb for tb in tabelas if "Perpendicular à peça" in tb[0])
    assert onde[1][2:] == ["rígido", "rígido"]  # a largura não entra: não há pressão
    assert next(tb for tb in tabelas if tb[0][-1] == "Soma")[1][-1] == "fecha"
    pontos = next(tb for tb in tabelas if "Perpendicular (kN)" in tb[0])
    [d] = memorial.calcular(p.Portico.model_validate(dados)).resultado.casos[0].distribuidas
    assert _numero(pontos[-1][1]) == pytest.approx(100)
    assert _numero(pontos[-1][-1]) == pytest.approx(d.concentradas[-1].mz / 1e6, rel=1e-3)
    assert not any("Pressão máx. (MPa)" in tb[0] for tb in tabelas)
    assert not any(x.text.startswith("Reação do apoio distribuído") for x in doc.paragraphs)
    assert "desliza livre" in _texto(_gerar({**dados, "apoios": [{"id": "A1", "no": "N2", "tipo": "rolete", "angulo_graus": 90}],
                                              "apoios_distribuidos": [{**dados["apoios_distribuidos"][0], "desliza": True}]}))
    [(_, registro)] = registros_estruturais.registrar_portico(p.Portico.model_validate(dados), "Estrutura")
    assert any(tb["legenda"].startswith("Apoios distribuídos rígidos") for tb in registro["resultados"]["tabelas_memorial"])
