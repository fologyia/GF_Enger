"""Paridade da F2 com o original e só uma fonte de revisões por verificação gravada."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

PASTA = Path(__file__).resolve().parents[3] / "fixtures/referencias"
ORACULO = json.loads((PASTA / "ligacoes_metalicas.json").read_text(encoding="utf-8"))["verificacoes"]
PREFIXO = "/api/v1/steel/checks"


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


@pytest.mark.parametrize(("ferramenta", "modo"), [(f, m) for f, modos in ORACULO.items() for m in modos])
def test_verificacoes_paridade(cliente: TestClient, ferramenta: str, modo: str) -> None:
    rota = f"{PREFIXO}/{ferramenta}"
    catalogo = _ok(cliente.get(rota + "/catalog"))
    assert any(m["modo"] == modo and m["esquema"]["properties"] for m in catalogo)
    r = _ok(cliente.post(rota + "/preview", json={"modo": modo, "entrada": {}}))
    assert r["status"]
    tabela = next(t for t in r["tabelas"] if t["titulo"] == "steel.verificacoes")
    assert [{k: v for k, v in zip(tabela["colunas"], l, strict=True) if v is not None}
            for l in tabela["linhas"]] == ORACULO[ferramenta][modo]
    if ferramenta in {"nos_tubulares", "ligacao_rigida", "emenda_pilar"}:
        assert r["cena"]["cena"]["barras"]
        assert r["vistas"]  # os desenhos vêm editáveis


def test_modos_4es_e_fadiga_axial(cliente: TestClient) -> None:
    r = _ok(cliente.post(f"{PREFIXO}/ligacao_rigida/preview", json={"modo": "enrijecida", "entrada": {}}))
    assert any(v["titulo"] == "steel.enrijecedor" for v in r["vistas"])
    junta = _ok(cliente.post(f"{PREFIXO}/projeto_parafusos/preview", json={
        "modo": "mecanico", "entrada": {"fadiga_axial": True},
    }))
    tabela = next(t for t in junta["tabelas"] if t["titulo"] == "steel.verificacoes")
    assert any("Goodman" in str(linha) for linha in tabela["linhas"])
    assert len(next(t for t in junta["tabelas"] if t["titulo"] == "steel.distribuicao")["linhas"]) == 4


def test_documento_registro_e_word(cliente: TestClient) -> None:
    p = _ok(cliente.post("/api/v1/projects", json={"nome": "Ligações da plataforma"}))["id"]
    rota = f"{PREFIXO}/ligacao_rigida"
    pedido = {"modo": "verificar", "entrada": {"M": 100}, "nome": "Nó A1", "versao": 0}
    salvo = _ok(cliente.post(f"{rota}/projects/{p}", json=pedido))
    doc = salvo["documento"]
    assert doc["tipo"] == "steel_moment_joint"
    assert doc["nome"] == "Nó A1"
    assert _ok(cliente.get(f"{rota}/projects/{p}"))[0]["pedido"]["entrada"]["M"] == 100
    registros = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    assert registros[0]["modulo"] == "metalica"
    assert registros[0]["capacidade"] == "metalica.ligacao_rigida"
    url = f"/api/v1/projects/{p}/records/{registros[0]['id']}/report/docx"
    assert cliente.get(url).content.startswith(b"PK")
    assert cliente.post(rota + "/word", json=pedido).content.startswith(b"PK")
    assert cliente.post(rota + "/csv", json=pedido).headers["content-type"].startswith("text/csv")
    rota_doc = f"{rota}/projects/{p}/{doc['id']}"
    assert cliente.put(rota_doc, json=pedido).status_code == 409
    _ok(cliente.put(rota_doc, json={**pedido, "versao": 1, "entrada": {"M": 110}}))
    assert _ok(cliente.get(f"/api/v1/projects/{p}/records"))[0]["situacao"] == "superado"


def test_base_consulta_modelo_robot_e_grava_revisao_da_fonte(cliente: TestClient) -> None:
    p = _ok(cliente.post("/api/v1/projects", json={"nome": "Bases do pórtico"}))["id"]
    arquivo = json.loads((PASTA / "modelo_estrutural.json").read_text(encoding="utf-8"))
    tabelas = [("arquivos", (nome, conteudo.encode("utf-8"), "text/plain"))
               for nome, conteudo in arquivo["robot"]["arquivos"].items()]
    _ok(cliente.post(f"/api/v1/modelo/projects/{p}/import/robot", files=tabelas, data={"versao": 0}))
    rota = f"{PREFIXO}/placa_de_base/projects/{p}"
    dados = _ok(cliente.get(rota + "/sources"))
    assert dados["fontes"] == {"structural_model": 1}
    assert all(r["motivo"] and not r["campos"]["casos"] for r in dados["repasses"])
    _ok(cliente.put(f"/api/v1/modelo/projects/{p}", json={
        "versao": 1, "membros": [{"barra": b, "eixo_forte": "Momento 2", "perfil": "W 250 x 32,7"}
                                  for b in ("1", "3")],
    }))
    dados = _ok(cliente.get(rota + "/sources"))
    repasse = next(r for r in dados["repasses"] if not r["motivo"])
    assert repasse["campos"]["casos"]
    pedido = {"modo": "verificar", "entrada": {}, "nome": repasse["titulo"], "repasse": repasse["chave"]}
    doc = _ok(cliente.post(rota, json={**pedido, "fontes": dados["fontes"]}))["documento"]
    _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    _ok(cliente.put(f"/api/v1/modelo/projects/{p}", json={"versao": 2, "eixo": "Z"}))
    assert not _ok(cliente.get(rota))[0]["atual"]
    assert _ok(cliente.get(f"/api/v1/projects/{p}/records"))[0]["situacao"] == "superado"


def _bases_do_portico(cliente: TestClient) -> tuple[str, str, dict[str, Any]]:
    p = _ok(cliente.post("/api/v1/projects", json={"nome": "Bases padronizadas"}))["id"]
    arquivo = json.loads((PASTA / "modelo_estrutural.json").read_text(encoding="utf-8"))
    tabelas = [("arquivos", (nome, conteudo.encode("utf-8"), "text/plain"))
               for nome, conteudo in arquivo["robot"]["arquivos"].items()]
    _ok(cliente.post(f"/api/v1/modelo/projects/{p}/import/robot", files=tabelas, data={"versao": 0}))
    _ok(cliente.put(f"/api/v1/modelo/projects/{p}", json={
        "versao": 1, "membros": [{"barra": b, "eixo_forte": "Momento 2", "perfil": "W 250 x 32,7"}
                                  for b in ("1", "3")],
    }))
    rota = f"{PREFIXO}/placa_de_base/projects/{p}"
    return p, rota, _ok(cliente.get(rota + "/sources"))


def test_placa_padronizada_com_os_pes_do_modelo_pe_a_pe_e_memorial(cliente: TestClient) -> None:
    p, rota, dados = _bases_do_portico(cliente)
    pes = [r for r in dados["repasses"] if r["detalhes"]["tipo"] == "pe" and not r["motivo"]]
    assert len(pes) == 2 and all(r["detalhes"]["estado"] == "ELU normal" for r in pes)
    assert pes[0]["campos"]["pes"] == [pes[0]["titulo"]]
    padronizada = next(r for r in dados["repasses"] if r["detalhes"]["tipo"] == "padronizada")
    assert padronizada["chave"] == "padronizada:W 250 x 32,7"
    assert [p["pe"] for p in padronizada["detalhes"]["pes"]] == [r["chave"] for r in pes]
    assert len(padronizada["campos"]["casos"]) == sum(len(r["campos"]["casos"]) for r in pes)
    assert all(" · " in c["nome"] for c in padronizada["campos"]["casos"])
    pedido = {"modo": "verificar", "entrada": {}, "repasse": padronizada["chave"], "fontes": dados["fontes"]}
    r = _ok(cliente.post(rota + "/source-preview", json=pedido))
    quadro = next(t for t in r["tabelas"] if t["titulo"].startswith("Pé a pé"))
    assert [linha[0] for linha in quadro["linhas"]] == [x["chave"] for x in pes]
    assert dict(r["indicadores"])["steel.baseStatus"] and "memorial_placa_de_base.pdf" in r["arquivos"]
    pdf = cliente.post(rota + "/source-files/memorial_placa_de_base.pdf", json=pedido)
    assert pdf.content.startswith(b"%PDF")
    doc = _ok(cliente.post(rota, json={**pedido, "nome": "PB-1", "versao": 0}))["documento"]
    registro = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))[0]
    assert "2 pés" in registro["titulo"]
    from io import BytesIO

    from docx import Document
    word = Document(BytesIO(cliente.get(f"/api/v1/projects/{p}/records/{registro['id']}/report/docx").content))
    texto = "\n".join([x.text for x in word.paragraphs] + [c.text for t in word.tables for l in t.rows for c in l.cells])
    assert "Pé a pé: a mesma placa em cada pé da estrutura" in texto and pes[1]["chave"] in texto


def test_base_mais_leve_e_dispensas_do_responsavel(cliente: TestClient) -> None:
    _, rota, dados = _bases_do_portico(cliente)
    padronizada = next(r for r in dados["repasses"] if r["detalhes"]["tipo"] == "padronizada")
    pedido = {"modo": "verificar", "entrada": {"t_placa_mm": 50.0}, "repasse": padronizada["chave"],
              "fontes": dados["fontes"]}
    leve = _ok(cliente.post(rota + "/source-lightest", json=pedido))
    assert leve["encontrada"] and leve["tentativas"] and leve["massa_kg"] < leve["massa_atual_kg"]
    assert leve["adotar"]["t_placa_mm"] < 50
    sem_modelo = _ok(cliente.post(f"{PREFIXO}/placa_de_base/lightest", json={"modo": "verificar", "entrada": {}}))
    assert sem_modelo["tentativas"]
    # Uma regra de detalhamento que reprova pode ser dispensada, com justificativa, como no original.
    curta = {"modo": "verificar", "entrada": {"a1_mm": 20.0}}
    r = _ok(cliente.post(f"{PREFIXO}/placa_de_base/preview", json=curta))
    assert r["dispensaveis"]
    nome = r["dispensaveis"][0]
    dispensada = _ok(cliente.post(f"{PREFIXO}/placa_de_base/preview", json={
        "modo": "verificar", "entrada": {"a1_mm": 20.0, "dispensas": [[nome, "Chumbador com chapa de reforço."]]}}))
    linhas = next(t for t in dispensada["tabelas"] if t["titulo"] == "steel.verificacoes")
    i = linhas["colunas"].index("nome") if "nome" in linhas["colunas"] else 0
    linha = next(l for l in linhas["linhas"] if l[i] == nome)
    assert "ALERTA" in linha and nome in dispensada["dispensaveis"]


def _quadros_do_word(conteudo: bytes) -> tuple[str, list[list[str]]]:
    from io import BytesIO

    from docx import Document

    word = Document(BytesIO(conteudo))
    linhas = [[c.text for c in linha.cells] for t in word.tables for linha in t.rows]
    # As linhas do quadro "Placa de base de cada pé" (pé, pilar, placa, situação, aproveitamento, combinação).
    por_pe = [linha for linha in linhas if len(linha) == 6 and linha[1].startswith("barra ")]
    return "\n".join(x.text for x in word.paragraphs), por_pe + [linha for linha in linhas if len(linha) == 7]


def test_memorial_geral_diz_qual_placa_atende_cada_pe(cliente: TestClient) -> None:
    p, rota, dados = _bases_do_portico(cliente)
    um_pe = next(r for r in dados["repasses"] if r["chave"] == "Nó 1")
    pedido = {"modo": "verificar", "entrada": {}, "repasse": um_pe["chave"], "fontes": dados["fontes"]}
    doc = _ok(cliente.post(rota, json={**pedido, "nome": "PB-N1", "versao": 0}))["documento"]
    _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    texto, linhas = _quadros_do_word(cliente.get(f"/api/v1/projects/{p}/report/docx").content)
    assert "Placas de base por pé" in texto
    assert "2 pés no modelo, 1 com placa de base registrada, em 1 tipo de placa" in texto
    assert ["Nó 4", "barra 3", "-", "sem placa registrada", "-", "-"] in linhas  # o Word troca o travessão
    no_1 = next(linha for linha in linhas if linha[:3] == ["Nó 1", "barra 1", "Placa 1"])
    assert no_1[4].endswith("%") and "ELU normal" in no_1[5]
    assert "Nó 4" in texto.split("Pés do modelo sem placa de base registrada:")[1].splitlines()[0]
    # A placa padronizada cobre os dois pés; o Nó 1 fica com duas placas, e o memorial avisa.
    padronizada = {**pedido, "repasse": "padronizada:W 250 x 32,7"}
    doc = _ok(cliente.post(rota, json={**padronizada, "nome": "PB-tipo", "versao": 0}))["documento"]
    _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1}))
    texto, linhas = _quadros_do_word(cliente.get(f"/api/v1/projects/{p}/report/docx").content)
    assert "2 pés no modelo, 2 com placa de base registrada, em 2 tipos de placa" in texto
    tipos = [linha for linha in linhas if linha[0] in ("Placa 1", "Placa 2") and len(linha) == 7]
    assert [linha[5] for linha in tipos] == ["Nó 1", "Nó 1, Nó 4"]
    assert ["Nó 4", "barra 3", "Placa 2"] == next(linha[:3] for linha in linhas if linha[0] == "Nó 4")
    assert "Com mais de uma placa registrada (o quadro mostra cada uma): Nó 1." in texto
    assert "sem placa registrada" not in "\n".join(" ".join(linha) for linha in linhas)


def test_listas_fechadas_das_ligacoes_contem_o_valor_padrao() -> None:
    """Cada lista vinda do núcleo precisa aceitar o valor de partida do próprio modo."""
    from app.calculo import ligacoes_metalicas
    from app.calculo.metalica.opcoes_das_ligacoes import opcoes_das_ligacoes

    for ferramenta, modos in opcoes_das_ligacoes().items():
        catalogo = {m.modo: m for m in ligacoes_metalicas.catalogo(ferramenta)}
        for modo, listas in modos.items():
            entrada = catalogo[modo].entrada
            for campo, valores in listas.items():
                if campo in entrada and isinstance(entrada[campo], str) and entrada[campo]:
                    assert entrada[campo] in valores, (ferramenta, modo, campo)
                    assert catalogo[modo].opcoes[campo] == valores
