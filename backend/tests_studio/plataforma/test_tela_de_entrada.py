"""O que a tela de entrada pede ao servidor: as áreas de cada módulo e os últimos documentos."""

import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.calculo.registros import veredito
from app.config import settings
from app.modules.liberacao import liberacoes_da_conta
from tests_studio.plataforma.test_fea_aceite import _estudo
from tests_studio.plataforma.test_resultados_fea_api import RAIZ as PECAS

RECENTES = "/api/v1/platform/recent"


def _proxima_hora() -> None:
    """O relógio do Windows anda aos saltos: sem esperar, dois documentos seguidos podem ficar com a mesma hora."""
    antes = datetime.now(UTC)
    while datetime.now(UTC) <= antes:
        time.sleep(0.001)


def _projeto(cliente: TestClient, nome: str = "Galpão") -> str:
    return cliente.post("/api/v1/projects", json={"nome": nome}).json()["id"]


def _montagem(cliente: TestClient, projeto: str, nome: str, **conteudo: str) -> str:
    resposta = cliente.post(
        f"/api/v1/projects/{projeto}/documents", json={"tipo": "formula", "nome": nome, "conteudo": conteudo})
    assert resposta.status_code == 201, resposta.text
    _proxima_hora()
    return resposta.json()["id"]


def _peca(cliente: TestClient, projeto: str, nome: str, **entrada: float) -> dict:
    resposta = cliente.post(
        f"/api/v1/machines/assistente_cargas/projects/{projeto}",
        json={"modo": "parafuso_axial", "entrada": entrada, "nome": nome, "versao": 0})
    assert resposta.status_code == 201, resposta.text
    _proxima_hora()
    return resposta.json()


def _nomes(cliente: TestClient, **filtro: str | int) -> list[str]:
    resposta = cliente.get(RECENTES, params=filtro)
    assert resposta.status_code == 200, resposta.text
    return [d["nome"] for d in resposta.json()]


def test_todo_modulo_de_engenharia_esta_num_retangulo(cliente: TestClient) -> None:
    modulos = {m["id"]: m["areas"] for m in cliente.get("/api/v1/platform/modules").json()}
    assert modulos.pop("plataforma") == []
    assert all(modulos.values()), modulos
    # O Montador serve às peças e às fórmulas; as análises, à estrutura e às peças.
    assert modulos["calculo"] == ["maquinas", "formulas"]
    assert modulos["analises"] == ["estruturas_metalicas", "maquinas"]
    # A análise de peças e o GB CAD têm cada um o retângulo só dele.
    assert modulos["pecas"] == ["pecas"]
    assert modulos["gbcad"] == ["gbcad"]
    assert {a for areas in modulos.values() for a in areas} == {
        "estruturas_metalicas", "maquinas", "pecas", "gbcad", "fluidos_termica", "formulas", "calculos"}


def test_recentes_saem_do_ultimo_para_o_primeiro_e_por_area(cliente: TestClient) -> None:
    galpao, ponte = _projeto(cliente), _projeto(cliente, "Ponte rolante")
    _montagem(cliente, galpao, "Eixo da polia")
    _montagem(cliente, galpao, "Linha de ar", parte="fluidos")
    _montagem(cliente, ponte, "Aquecimento", parte="termico")
    _montagem(cliente, ponte, "Juros", parte="geral", modo="artigos")
    _peca(cliente, ponte, "Parafuso da tampa")

    assert _nomes(cliente) == ["Parafuso da tampa", "Juros", "Aquecimento", "Linha de ar"]
    assert _nomes(cliente, limit=1) == ["Parafuso da tampa"]
    assert _nomes(cliente, area="fluidos_termica") == ["Aquecimento", "Linha de ar"]
    assert _nomes(cliente, area="maquinas") == ["Parafuso da tampa", "Eixo da polia"]
    assert _nomes(cliente, area="formulas") == ["Juros", "Eixo da polia"]
    assert _nomes(cliente, area="estruturas_metalicas") == []
    assert _nomes(cliente, project=galpao) == ["Linha de ar", "Eixo da polia"]

    ultimo = cliente.get(RECENTES).json()[0]
    assert (ultimo["projeto"], ultimo["modulo"], ultimo["ferramenta"]) == ("Ponte rolante", "maquinas", "assistente_cargas")
    juros = cliente.get(RECENTES).json()[1]
    assert (juros["modulo"], juros["ferramenta"]) == ("formulas", "formulas_de_artigos")

    # Mexer num documento traz ele para a frente.
    doc = cliente.get(RECENTES, params={"project": galpao}).json()[1]
    renomeado = cliente.patch(f"/api/v1/documents/{doc['id']}", json={"versao": doc["versao"], "nome": "Eixo da polia 2"})
    assert renomeado.status_code == 200, renomeado.text
    assert _nomes(cliente, limit=1) == ["Eixo da polia 2"]


def test_recente_diz_se_o_calculo_atende(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    folgado = _peca(cliente, projeto, "Folgado")
    fraco = _peca(cliente, projeto, "Fraco", forca_kN=5000)
    _montagem(cliente, projeto, "Sem cálculo")
    situacoes = {d["nome"]: (d["atende"], d["uso"]) for d in cliente.get(RECENTES).json()}
    assert folgado and fraco
    assert situacoes["Sem cálculo"] == (None, None)
    assert situacoes["Folgado"][0] is True
    assert situacoes["Fraco"][0] is False


def test_estudo_de_peca_nos_recentes_da_area_dele(cliente: TestClient) -> None:
    projeto = _projeto(cliente)
    _peca(cliente, projeto, "Parafuso da tampa")
    for nome, fechado in (("Garra", True), ("Gancho", False)):
        r = cliente.post(f"{PECAS}/projects/{projeto}", json={"estudo": _estudo(cliente, fechado), "nome": nome, "versao": 0})
        assert r.status_code == 201, r.text
    assert _nomes(cliente, area="pecas") == ["Gancho", "Garra"] and _nomes(cliente, area="maquinas") == ["Parafuso da tampa"]
    recentes = {d["nome"]: d for d in cliente.get(RECENTES, params={"area": "pecas"}).json()}
    assert (recentes["Garra"]["modulo"], recentes["Garra"]["ferramenta"]) == ("pecas", "resultados_solidworks")
    # O reprovado aparece como não atende, com o uso; o que ainda não fechou não julga nada.
    assert recentes["Garra"]["atende"] is False and recentes["Garra"]["uso"] > 1
    assert (recentes["Gancho"]["atende"], recentes["Gancho"]["uso"]) == (None, None)


@pytest.mark.parametrize(("status", "resultados", "esperado"), [
    ("Atende", {"utilizacao_maxima": 0.96}, (True, 0.96)),
    ("Não atende", {"utilizacao": 1.08}, (False, 1.08)),
    ("Atenção", {"utilizacao": 0.99}, (None, None)),
    ("Calculado", {"utilizacao": 0.5}, (None, None)),
    ("Atende", {"utilizacao_maxima": None}, (True, None)),
    ("Atende", None, (True, None)),
    (None, None, (None, None)),
    ("REPROVADO", {"utilizacao": 1.2}, (False, 1.2)),
    ("INCOMPLETO", {"utilizacao": 0.4}, (None, None)),
])
def test_veredito(status: object, resultados: object, esperado: tuple[bool | None, float | None]) -> None:
    assert veredito(status, resultados) == esperado


def test_recentes_nao_mostram_modulo_bloqueado(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    projeto = _projeto(cliente)
    _montagem(cliente, projeto, "Eixo")
    _montagem(cliente, projeto, "Linha de ar", parte="fluidos")
    monkeypatch.setenv("GBENGER_POLITICA_DE_MODULOS", "por_conta")
    settings.obter.cache_clear()
    cliente.app.dependency_overrides[liberacoes_da_conta] = lambda: frozenset({"fluidos"})  # type: ignore[attr-defined]
    try:
        assert _nomes(cliente) == ["Linha de ar"]
    finally:
        cliente.app.dependency_overrides.clear()  # type: ignore[attr-defined]


def test_hora_dos_documentos_vai_com_o_fuso(cliente: TestClient) -> None:
    """Sem o fuso, a tela lia a hora de Greenwich como se fosse a daqui: três horas adiantada."""
    projeto = _projeto(cliente)
    _montagem(cliente, projeto, "Eixo")
    lido = cliente.get(f"/api/v1/projects/{projeto}").json()
    for texto in (lido["criado_em"], lido["atualizado_em"], lido["documentos"][0]["atualizado_em"],
                  cliente.get(RECENTES).json()[0]["atualizado_em"]):
        hora = datetime.fromisoformat(texto)
        assert hora.utcoffset() == timedelta(0), texto
        assert abs(datetime.now(UTC) - hora) < timedelta(minutes=5), texto
