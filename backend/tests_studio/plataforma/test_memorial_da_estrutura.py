"""O memorial da estrutura: legível, na ordem do trabalho, com as ressalvas e só com o que se escolheu."""

import re
from io import BytesIO
from typing import Any

from docx import Document
from fastapi.testclient import TestClient

from app.calculo.quadros import LARGURA_UTIL, numero, quadro
from tests_studio.plataforma.test_sequencia_da_estrutura import (
    ESQUELETO,
    SOLIDWORKS,
    _enviar,
    _mandar_ao_plano,
    _ok,
    _peca,
    _projeto,
    _registrar,
)


def _word(cliente: TestClient, projeto: str, **pedido: Any) -> str:
    resposta = cliente.post(f"{projeto}/report/docx", json={"perfil": "completo", **pedido})
    assert resposta.is_success, resposta.text
    corpo = Document(BytesIO(resposta.content)).element.body
    return "\n".join("".join(p.itertext()) for p in corpo.iter() if p.tag.endswith("}p"))


def _consultar(cliente: TestClient, rota: str, ferramenta: str, tipo: str, versao: int = 0) -> dict[str, Any]:
    vista = _ok(cliente.get(rota))
    salvo = _ok(cliente.put(f"{rota}/consult/{ferramenta}", json={
        "versao": versao, "fontes": vista["fontes"], "opcoes": {}}))["resultados"][tipo]
    _registrar(cliente, salvo)
    return salvo


def test_numeros_e_quadros_para_quem_le() -> None:
    assert [numero(v) for v in (1234.5, -0.0001, 0.6000000000000001, None, float("nan"), "x")] == [
        "1.234,50", "0,00", "0,60", "—", "—", "—"]
    assert numero(-0.0004, 3) == "0,000" and numero(-1234567.891, 1) == "-1.234.567,9"
    tabela, = quadro("Título.", [("A", 1), ("Vazia", 5), ("B", 3)], [["x", None, 2], ["y", "", 0]])
    assert tabela["cabecalhos"] == ["A", "B"] and tabela["linhas"] == [["x", "2"], ["y", "0"]]
    assert tabela["larguras"] == [LARGURA_UTIL // 4, LARGURA_UTIL * 3 // 4]
    assert quadro("Sem linhas.", [("A", 1)], []) == []


def test_as_acoes_abrem_a_memoria_e_o_que_falta_fica_escrito(cliente: TestClient) -> None:
    projeto, rota, cargas = _projeto(cliente)
    _enviar(cliente, rota, _peca())
    _enviar(cliente, rota, {n: a for n, a in SOLIDWORKS["arquivos"].items() if n != ESQUELETO})
    vista = _ok(cliente.get(rota))
    _ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "aplicar_sugestoes": True}))
    # Registrados de trás para a frente: a ordem do memorial é a do trabalho, não a do registro.
    _consultar(cliente, rota, "lista_de_material", "model_bom")
    for ferramenta in ("vento_estrutura_aberta", "cargas_esqueleto"):
        _mandar_ao_plano(cliente, cargas, ferramenta)
    _registrar(cliente, _ok(cliente.get(f"{cargas}/plano_cargas"))["documento"])
    _consultar(cliente, rota, "esforcos_modelo", "model_forces")
    texto = _word(cliente, projeto)

    # O resumo repete os títulos antes da memória de cálculo: vale a última vez que cada um aparece como capítulo.
    memoria = texto[texto.index("Memória de cálculo", texto.index("Quadro-resumo")):]
    ordem = [memoria.index(titulo) for titulo in (
        "Cargas do piso e do guarda-corpo", "Vento barra a barra", "Plano de cargas",
        "Verificação das barras do modelo")]
    assert ordem == sorted(ordem)
    # Nada do formato interno: nem nomes de campo, nem o número cru do computador.
    for interno in ("codigo:", "inicio_m", "comprimento_m", "[resumido", "('", "acoes:"):
        assert interno not in memoria, interno
    assert not re.search(r"\d+\.\d{6,}", memoria)
    assert "Cargas lançadas no modelo (kN/m, características)" in memoria and "W90 (+Y)" in memoria
    # "Atende" com parte dos casos não pode parecer que vale para o plano inteiro.
    assert "ainda sem resultado do SolidWorks: PE, W0, W90, W180, W270" in memoria
    assert "fora do plano de cargas: SC" in memoria
    assert _ok(cliente.get(f"{projeto}/report-options"))["sugestoes"]["conclusao_geral"].startswith(
        "A verificação da estrutura não está concluída")
    # Com todos os casos do plano de volta, a sugestão passa a ser a do resultado.
    plano = _ok(cliente.get(f"{cargas}/plano_cargas"))
    acoes = [a for a in SOLIDWORKS["plano"]["acoes"] if a["codigo"] in ("PP", "SC")]
    _ok(cliente.put(f"{cargas}/plano_cargas", json={
        "versao": plano["documento"]["versao"], "dados": {**plano["dados"], "plano": {**SOLIDWORKS["plano"], "acoes": acoes}}}))
    _consultar(cliente, rota, "esforcos_modelo", "model_forces", 1)
    assert "atendem às normas" in _ok(cliente.get(f"{projeto}/report-options"))["sugestoes"]["conclusao_geral"]


def test_a_escolha_dos_calculos_acompanha_os_novos_registros(cliente: TestClient) -> None:
    projeto, rota, _ = _projeto(cliente)
    _enviar(cliente, rota, _peca())
    lista = _consultar(cliente, rota, "lista_de_material", "model_bom")
    _consultar(cliente, rota, "modelo_3d", "model_view")

    def atuais() -> dict[str, str]:
        return {r["capacidade"]: r["id"] for r in _ok(cliente.get(f"{projeto}/records")) if r["situacao"] == "atual"}

    antes = atuais()
    _word(cliente, projeto, registros=[antes["modelo.materiais"]], gravar=True)
    assert _ok(cliente.get(f"{projeto}/report-options"))["registros"] == [antes["modelo.materiais"]]
    # A lista refeita ganha outro registro e continua no memorial; a vista continua fora.
    _consultar(cliente, rota, "lista_de_material", "model_bom", lista["versao"])
    depois = atuais()
    assert depois["modelo.materiais"] != antes["modelo.materiais"]
    assert _ok(cliente.get(f"{projeto}/report-options"))["registros"] == [depois["modelo.materiais"]]
    # O cálculo que ainda não existia quando a escolha foi gravada entra.
    formula = _ok(cliente.post("/api/v1/formulas/solve", json={"acoes": [{"acao": "modelo", "nome": "Fórmula própria"}]}))
    _registrar(cliente, _ok(cliente.post(f"{projeto}/documents", json={
        "tipo": "formula", "nome": "Conta nova", "conteudo": {"estado": formula["estado"]}})))
    escolhidos = _ok(cliente.get(f"{projeto}/report-options"))["registros"]
    assert len(escolhidos) == 2 and depois["modelo.materiais"] in escolhidos and depois["modelo.vista"] not in escolhidos


def test_diz_o_que_falta_no_cadastro_e_escreve_a_conclusao(cliente: TestClient) -> None:
    projeto, rota, _ = _projeto(cliente)
    _enviar(cliente, rota, _peca())
    _consultar(cliente, rota, "lista_de_material", "model_bom")
    opcoes = _ok(cliente.get(f"{projeto}/report-options"))
    assert {"codigo", "cliente", "objetivo", "vida_requerida"} <= set(opcoes["a_preencher"])
    # A lista de material não verifica nada: não há conclusão a sugerir.
    assert opcoes["sugestoes"]["conclusao_geral"] == ""

    def cadastrar(**campos: Any) -> None:
        painel = _ok(cliente.get(f"{projeto}/dashboard"))
        _ok(cliente.put(f"{projeto}/project-data", json={
            "versao": (painel["documento"] or {"versao": 0})["versao"], "cadastro": {**painel["cadastro"], **campos}}))

    cadastrar(codigo="MC-01", base_projeto={"vida_requerida": "20 anos"})
    faltam = _ok(cliente.get(f"{projeto}/report-options"))["a_preencher"]
    assert not {"codigo", "vida_requerida"} & set(faltam) and "cliente" in faltam

    contexto = {"conclusao_geral": "A mesa atende às cargas deste memorial.", "recomendacoes": "Conferir o aperto."}
    texto = _word(cliente, projeto, contexto=contexto, gravar=True)
    assert "Conclusão geral: A mesa atende às cargas deste memorial." in texto
    assert "Recomendações: Conferir o aperto." in texto and "20 anos" in texto
    # Completar o cadastro depois não apaga o que se escreveu no memorial.
    cadastrar(cliente="Cliente de teste")
    opcoes = _ok(cliente.get(f"{projeto}/report-options"))
    assert opcoes["contexto"]["conclusao_geral"].startswith("A mesa") and "cliente" not in opcoes["a_preencher"]
    assert opcoes["contexto"]["recomendacoes"] == "Conferir o aperto."
