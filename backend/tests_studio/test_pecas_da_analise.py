""""O que é isto?": as peças da Análise sobre desenho, os modelos novos e os esforços de Estruturas."""

import pytest
from fastapi.testclient import TestClient

from app.calculo import nucleo
from app.calculo import pecas_da_analise as pa
from app.schemas import portico as p

BASE = "/api/v1/drawing-analysis"


def _avaliar(cliente: TestClient, *marcas: dict) -> list[dict]:
    resposta = cliente.post(f"{BASE}/evaluate", json={"marcas": list(marcas)})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def test_fontes_trazem_as_familias_e_todo_modelo_existe(cliente: TestClient) -> None:
    fontes = cliente.get(f"{BASE}/sources").json()
    familias = {f["id"]: f for f in fontes["familias"]}
    assert {"pino", "parafuso", "chapa", "barra", "coluna", "eixo", "solda"} <= set(familias)
    pino = {v["id"]: v for v in familias["pino"]["variantes"]}
    assert pino["pino-simples"]["modelo"] == "Pino em corte simples"
    assert pino["pino-duplo"]["modelo"] == "Pino: força máxima"
    for familia in fontes["familias"]:
        for variante in familia["variantes"]:
            assert variante["modelo"] in fontes["analises"], variante["id"]
            assert variante["alvos"], variante["id"]
    assert fontes["analises"][-1] == fontes["nota"]


@pytest.mark.parametrize("variante", list(pa.POR_ID))
def test_cada_variante_acha_cada_letra(cliente: TestClient, variante: str) -> None:
    nova = _avaliar(cliente, {"id": "m1", "x": 0, "y": 0, "variante": variante})[0]
    marca = nova["marca"]
    assert marca["variante"] == variante
    assert marca["analise"] == pa.POR_ID[variante].modelo
    assert nova["resultado"]["situacao"] == "limite", nova["resultado"]
    for alvo in pa.POR_ID[variante].alvos:
        outra = _avaliar(cliente, {**marca, "alvo": alvo.chave, "conferir": False})[0]
        assert outra["resultado"]["situacao"] == "limite", (alvo.chave, outra["resultado"])
        assert outra["marca"]["variante"] == variante


def test_a_coluna_em_balanco_usa_k_2_e_pede_mais_diametro(cliente: TestClient) -> None:
    articulada, balanco = _avaliar(
        cliente,
        {"id": "a", "x": 0, "y": 0, "variante": "coluna-articulada"},
        {"id": "b", "x": 0, "y": 0, "variante": "coluna-balanco"},
    )
    assert articulada["marca"]["valores"]["K"] == 1.0
    assert balanco["marca"]["valores"]["K"] == 2.0
    # Euler: d⁴ cresce com K², então d cresce com √K.
    razao = balanco["marca"]["valores"]["d"] / articulada["marca"]["valores"]["d"]
    assert razao == pytest.approx(2**0.5, rel=0.02)
    assert balanco["rotulo"].startswith("2 · Coluna · engastada e livre")


def test_contas_dos_modelos_novos_conferem_a_mao(cliente: TestClient) -> None:
    parafuso, solda, barra = _avaliar(
        cliente,
        {"id": "p", "x": 0, "y": 0, "variante": "parafuso-simples"},
        {"id": "s", "x": 0, "y": 0, "variante": "solda-direta"},
        {"id": "b", "x": 0, "y": 0, "variante": "barra-tracao"},
    )
    # Dois M12 8.8, rosca no corte: τ manda 28,2 kN; a chapa de 8 mm (250 MPa, n = 2) esmaga em
    # 2·(125·12·8) = 24 kN.
    assert parafuso["marca"]["valores"]["F_lig"] == pytest.approx(24e3, rel=1e-3)
    assert "esmagamento" in parafuso["resultado"]["texto"].lower()
    # 50 kN em dois cordões de 100 mm, τ ≤ 0,577·393/2: h ≥ 50e3/(113,4·0,707·200) = 3,12 mm.
    assert solda["marca"]["valores"]["h_s"] == pytest.approx(3.12, abs=0.01)
    # 50 kN em barra de 20 mm, σ ≤ 250/1,5: h ≥ 15 mm.
    assert barra["marca"]["valores"]["h"] == pytest.approx(15.0, abs=0.01)


def _passo_acima(conta: float) -> float:
    """A marca guarda três algarismos para o lado seguro: o mínimo sobe até um passo."""
    return conta + 10 ** (int(f"{conta:e}".split("e")[1]) - 2)


@pytest.mark.parametrize(
    ("variante", "letra", "conta", "manda"),
    [
        # Três M12 a 60 mm, força a 150 mm: F/3 e 6·F·150/(60·3·4) = 1,25·F de través, então
        # R = 1,2937·F. A chapa de 8 mm a 125 MPa esmaga com R = 12·8·125 = 12 kN: F ≤ 9,276 kN.
        ("parafuso-excentrico", "F_lig", 12e3 / (1 / 9 + 1.25**2) ** 0.5, "esmagamento"),
        # Ø60 com T = 0,5, M = 1 kN·m e V = 5 kN, r = 30: √(88,4² + 353,7² + 26,5²)/a = 365,5/a
        # ≤ 0,577·393/2 = 113,4, então a ≥ 3,224 e h ≥ 3,224/0,707 = 4,560 mm.
        ("solda-circular", "h_s", 4.5600, "garganta"),
        # Topo de 10 × 100 mm, σ ≤ 250/2: F ≤ 125 kN, sem arredondar.
        ("solda-topo", "F_lig", 125e3, "normal"),
        # 500 N, D = 30, 8 espiras, curso 20 mm: d⁴ ≥ 8·500·30³·8/(79300·20) = 544,8, d ≥ 4,831 mm.
        # A torção fica em 366 MPa, longe de 0,45·1700/1,2 = 637,5: manda a flecha.
        ("mola-compressao", "d_w", 544.77**0.25, "flecha"),
        # q = 5 N/mm em 3 m, L/300: I ≥ 5·5·3000⁴·300/(384·200000·3000) = 2,637e6 mm⁴, e com
        # b = 50, h³ ≥ 632.812 → h ≥ 85,85. A tensão pede só 63,6 mm.
        ("barra-distribuida", "h", 632812.5 ** (1 / 3), "flecha"),
        # Balanço de 1,5 m com 2 N/mm, L/250 = 6 mm: I ≥ 2·1500⁴/(8·200000·6) = 1,0547e6 mm⁴,
        # h³ ≥ 253.125 → h ≥ 63,25.
        ("barra-balanco-distribuida", "h", 253125 ** (1 / 3), "flecha"),
        # 600000/h² + 2400/h ≤ 166,67 (b = 50, M_x = 5, M_y = 1 kN·m): h ≥ 67,63 mm.
        ("barra-dois-planos", "h", (2400 + (2400**2 + 4 * (250 / 1.5) * 6e5) ** 0.5) / (2 * 250 / 1.5), "canto"),
    ],
)
def test_contas_das_pecas_novas_conferem_a_mao(
    cliente: TestClient, variante: str, letra: str, conta: float, manda: str
) -> None:
    nova = _avaliar(cliente, {"id": "m", "x": 0, "y": 0, "variante": variante})[0]
    valor = nova["marca"]["valores"][letra]
    if pa.POR_ID[variante].alvos[0].chave.startswith("F"):
        assert conta * 0.99 <= valor <= conta  # o máximo arredonda para baixo
    else:
        assert conta <= valor <= _passo_acima(conta)
    assert manda in nova["resultado"]["texto"].lower(), nova["resultado"]["texto"]


def test_coluna_de_tubo_flamba_por_euler(cliente: TestClient) -> None:
    nova = _avaliar(cliente, {"id": "m", "x": 0, "y": 0, "variante": "coluna-tubo"})[0]
    d = nova["marca"]["valores"]["d"]
    # n·N = 40 kN ≤ π²·E·I/L² com L = 2 m: I ≥ 81.057 mm⁴. O tubo de parede 3 mm com esse d chega
    # lá, e um passo abaixo, não.
    def inercia(externo: float) -> float:
        return 3.141592653589793 * (externo**4 - (externo - 6) ** 4) / 64

    exigida = 4e4 * 2000**2 / (3.141592653589793**2 * 200000)
    assert inercia(d) >= exigida > inercia(d - 0.1)
    assert "euler" in nova["resultado"]["texto"].lower()


def test_marca_guarda_variaveis_e_origens_e_solta_a_variante_trocada(cliente: TestClient) -> None:
    nova = _avaliar(cliente, {"id": "m1", "x": 0, "y": 0, "variante": "pino-duplo"})[0]["marca"]
    vinculo = {"expressao": "F_pino", "valor_base": 30000.0, "usa": ["F_pino"], "unidade": "kN", "rotulo": "F"}
    origem = {"documento": "d1", "caso": "C1", "item": "no:N2:forca", "rotulo": "Força no nó N2"}
    guardada = _avaliar(cliente, {**nova, "vinculos": {"F_lig": vinculo}, "origens": {"t_a": origem}})[0]
    assert guardada["marca"]["vinculos"] == {"F_lig": vinculo}
    assert guardada["marca"]["origens"] == {"t_a": origem}
    trocada = _avaliar(cliente, {**nova, "analise": "Coluna em compressão", "alvo": ""})[0]
    assert trocada["marca"]["variante"] == ""
    resposta = cliente.post(f"{BASE}/evaluate", json={"marcas": [{"id": "x", "x": 0, "y": 0, "variante": "nada"}]})
    assert resposta.status_code == 422


def test_campos_dizem_o_tipo_para_puxar_de_estruturas(cliente: TestClient) -> None:
    campos = {c["chave"]: c for c in _avaliar(cliente, {"id": "m", "x": 0, "y": 0, "variante": "eixo-flexao-torcao"})[0]["campos"]}
    assert campos["M_x"]["tipo"] == "momento"
    assert campos["S_y"]["tipo"] == "outro"
    pino = {c["chave"]: c for c in _avaliar(cliente, {"id": "m", "x": 0, "y": 0, "variante": "pino-simples"})[0]["campos"]}
    assert pino["t_a"]["tipo"] == "comprimento"
    assert "t_b" not in pino  # corte simples não tem chapa de dentro


def test_esforcos_de_uma_estrutura_para_a_marca(cliente: TestClient) -> None:
    po = p.Portico(
        nos=[p.No(id="N0", x=0, y=0), p.No(id="N1", x=4000, y=0)],
        pecas=[p.Peca(id="P1", nome="Viga", no_i="N0", no_j="N1")],
        apoios=[p.Apoio(id="A", no="N0", tipo="pino"), p.Apoio(id="B", no="N1", tipo="rolete")],
        cargas=[p.Forca(id="F", peca="P1", s=2000, fy=-10000)],
    )
    resposta = cliente.post(f"{BASE}/frame-forces", json={"portico": po.model_dump(mode="json"), "caso": "C1"})
    assert resposta.status_code == 200, resposta.text
    dados = resposta.json()
    assert dados["caso"] == "C1"
    por_item = {e["item"]: e for e in dados["esforcos"]}
    assert por_item["no:N0:forca"]["valor"] == pytest.approx(5000, rel=1e-6)
    assert por_item["no:N0:forca"]["tipo"] == "forca"
    assert por_item["peca:P1:M"]["valor"] == pytest.approx(10000 * 4000 / 4, rel=1e-6)
    assert por_item["peca:P1:M"]["grupo"] == "Peça Viga"
    assert por_item["peca:P1:L"]["valor"] == pytest.approx(4000)
    vazio = cliente.post(f"{BASE}/frame-forces", json={"portico": {"formato": "x", "nos": "nada"}})
    assert vazio.status_code == 422


def test_modelos_do_studio_entram_no_montador(cliente: TestClient) -> None:
    from app.calculo.formulas import montador
    from app.calculo.formulas import pecas_do_studio as ps

    nucleo.preparar()
    nomes = [m.nome for m in montador.parte("solidos").modelos]
    assert nomes[-1] == "Fórmula própria"
    for modelo in ps.MODELOS_DO_STUDIO:
        assert modelo.nome in nomes
    resposta = cliente.post(f"{BASE}/to-assembly", json={
        "marcas": [{"id": "m1", "x": 0, "y": 0, "variante": "solda-braco"}], "marca": "m1",
    })
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["modelo"] == "Solda de filete: força com braço"


def test_blocos_do_studio_seguem_a_tabela_de_usos_do_nucleo() -> None:
    """Peça do eixo e seção precisam de linha na tabela de usos do núcleo (é ela que esconde o que não
    cabe na montagem): sem isso, os testes do núcleo falham quando rodam depois do registro."""
    from app.calculo.formulas import pecas_do_studio as ps
    from core import montador_blocos as mb
    from core import montador_uso as mu

    ps.registrar()
    pecas = {b.chave for b in mb.POR_CHAVE.values() if b.grupo == mb.GRUPO_PECAS}
    secoes = {b.chave for b in mb.POR_CHAVE.values() if b.grupo == mb.GRUPO_SECAO}
    assert pecas <= {c for c, u in mu.USOS.items() if u.familia == mu.EIXO}
    assert secoes <= {c for c, u in mu.USOS.items() if u.forma}
    assert mb.POR_CHAVE["mola_helicoidal"].grupo == mb.GRUPO_OUTROS
    # e o catálogo da tela continua em ordem (todo grupo do Studio é um dos do núcleo)
    assert any(b["chave"] == "mola_helicoidal" for b in mb.catalogo_para_tela())


def _png_de_teste(largura: int = 1320, altura: int = 780) -> str:
    import base64
    import io

    from PIL import Image

    saida = io.BytesIO()
    Image.new("RGB", (largura, altura), "white").save(saida, format="PNG")
    return base64.b64encode(saida.getvalue()).decode()


def test_word_traz_a_figura_de_cada_peca_depois_do_texto_dela(cliente: TestClient) -> None:
    import io

    from docx import Document

    pino = {"id": "m1", "x": 10, "y": 10, "variante": "pino-simples"}
    nome_da_nota = cliente.get(f"{BASE}/sources").json()["nota"]
    nota = {"id": "m2", "x": 20, "y": 20, "analise": nome_da_nota, "nota": "Conferir o furo.", "alvo": ""}
    coluna = {"id": "m3", "x": 30, "y": 30, "variante": "coluna-balanco", "nome": "Pilar P1"}
    figura = _png_de_teste()
    resposta = cliente.post(f"{BASE}/report", json={
        "marcas": [pino, nota, coluna], "figuras": {"m1": figura, "m2": figura, "m3": figura},
    })
    assert resposta.status_code == 200, resposta.text
    documento = Document(io.BytesIO(resposta.content))
    # O desenho com as marcas e as duas figuras de peça; a nota não ganha figura.
    assert len(documento.inline_shapes) == 3
    titulos = [p.text for p in documento.paragraphs if p.style.name == "Heading 2"]
    # A marca sem nome leva o nome da peça no título; a com nome fica com o dela.
    assert titulos[0] == "1 · Pino · corte simples"
    assert titulos[2] == "3 · Pilar P1"
    legendas = [p.text for p in documento.paragraphs if p.style.name == "Caption"]
    assert legendas[0].startswith("Figura 1 — Pino · corte simples: as cotas usadas na conta. Resultado: F_lig ≤")
    assert legendas[1].startswith("Figura 2 — Pilar P1:")
    # A ordem no corpo: título, texto da análise, figura, legenda e só então a tabela de valores.
    corpo = list(documento.element.body.iterchildren())
    inicio = next(i for i, e in enumerate(corpo) if "1 · Pino · corte simples" in "".join(e.itertext()))
    tags = [e.tag.rsplit("}", 1)[-1] for e in corpo[inicio:inicio + 5]]
    assert tags == ["p", "p", "p", "p", "tbl"]
    assert "".join(corpo[inicio + 1].itertext()).startswith("Análise: Pino em corte simples")
    assert corpo[inicio + 2].xpath(".//pic:pic")
    assert "".join(corpo[inicio + 3].itertext()).startswith("Figura 1")


def test_word_sem_figuras_continua_igual_e_figura_invalida_e_recusada(cliente: TestClient) -> None:
    import base64
    import io

    from docx import Document

    pino = {"id": "m1", "x": 10, "y": 10, "variante": "pino-simples"}
    sem = cliente.post(f"{BASE}/report", json={"marcas": [pino]})
    assert sem.status_code == 200, sem.text
    assert len(Document(io.BytesIO(sem.content)).inline_shapes) == 1
    for ruim in ("isto não é base64!", base64.b64encode(b"GIF89a e mais nada").decode(), _png_de_teste(5000, 10)):
        resposta = cliente.post(f"{BASE}/report", json={"marcas": [pino], "figuras": {"m1": ruim}})
        assert resposta.status_code == 422, ruim[:20]
        assert "não é uma imagem PNG válida" in resposta.json()["detail"]
