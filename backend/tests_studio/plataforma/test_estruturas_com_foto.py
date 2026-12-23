"""Os projetos de estrutura metálica na tela da área: a lista, a foto tirada do 3D e o parecer das barras."""

from dataclasses import asdict
from io import BytesIO
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.calculo import foto_da_estrutura as f
from app.calculo import nucleo
from app.schemas import portico as pt
from core import cena_3d as c3
from core import section_catalog
from tests_studio.plataforma import test_sequencia_da_estrutura as x

ROTA = "/api/v1/modelo/structures"
RESULTADOS = {nome: texto for nome, texto in x.SOLIDWORKS["arquivos"].items() if nome != x.ESQUELETO}


def _comecar(cliente: TestClient, nome: str, arquivos: dict[str, str]) -> Any:
    return cliente.post(ROTA, data={"nome": nome}, files=[
        ("arquivos", (arquivo, texto.encode("cp1252"), "text/csv")) for arquivo, texto in arquivos.items()])


def _lista(cliente: TestClient) -> dict[str, dict[str, Any]]:
    return {e["nome"]: e for e in x._ok(cliente.get(ROTA))}


def _foto(cliente: TestClient, projeto: str) -> np.ndarray:
    resposta = cliente.get(f"{ROTA}/{projeto}/picture")
    assert resposta.is_success, resposta.text
    assert resposta.headers["content-type"] == "image/jpeg" and "no-store" in resposta.headers["cache-control"]
    return _pontos(resposta.content)


def _pontos(jpeg: bytes) -> np.ndarray:
    imagem = Image.open(BytesIO(jpeg))
    assert imagem.size == (720, 540)
    return np.asarray(imagem.convert("RGB")).astype(int)


def _desenhado(pontos: np.ndarray) -> np.ndarray:
    return np.abs(pontos - f._FUNDO).max(axis=2) > 40


def test_o_projeto_nasce_com_a_peca_e_ja_tem_foto(cliente: TestClient) -> None:
    vista = x._ok(_comecar(cliente, "Pórtico do almoxarifado", x._peca()))
    assert vista["geometria"] == x.ESQUELETO and vista["materiais"]
    projeto = _lista(cliente)["Pórtico do almoxarifado"]
    assert projeto["projeto_id"] == vista["documento"]["projeto_id"]
    assert projeto["na_sequencia"] and projeto["foto"] and projeto["documentos"] == 1
    assert projeto["ultimo"]["tipo"] == "structural_model" and projeto["ultimo"]["atende"] is None
    assert _desenhado(_foto(cliente, projeto["projeto_id"])).mean() > 0.02
    assert x._ok(cliente.get(f"/api/v1/modelo/projects/{projeto['projeto_id']}/sequence"))["proxima"] == "piso"


def test_o_modelo_que_veio_do_robot_tambem_tem_foto(cliente: TestClient) -> None:
    _, rota, _ = x._projeto(cliente)
    x._enviar(cliente, rota, x.ORACULO["robot"]["arquivos"], "robot")
    projeto, = _lista(cliente).values()
    assert projeto["foto"] and projeto["na_sequencia"]
    assert _desenhado(_foto(cliente, projeto["projeto_id"])).mean() > 0.02


@pytest.mark.parametrize(("arquivos", "codigo"), [
    (RESULTADOS, "sem_estrutura"), ({"notas.csv": "a;b\n1;2\n"}, None)])
def test_arquivos_sem_a_peca_nao_deixam_projeto_vazio_para_tras(
    cliente: TestClient, arquivos: dict[str, str], codigo: str | None,
) -> None:
    recusa = _comecar(cliente, "Não nasce", arquivos)
    assert recusa.status_code == 422 and codigo in (None, recusa.json()["codigo"])
    assert x._ok(cliente.get("/api/v1/projects")) == [] == x._ok(cliente.get(ROTA))


def test_a_lista_traz_os_de_estrutura_e_os_que_ainda_estao_em_branco(cliente: TestClient) -> None:
    ids = {nome: x._ok(cliente.post("/api/v1/projects", json={"nome": nome}))["id"] for nome in ("Em branco", "Tubulação", "Bases")}
    x._ok(cliente.post(f"/api/v1/projects/{ids['Tubulação']}/documents", json={"tipo": "formula", "nome": "Perda", "conteudo": {}}))
    x._ok(cliente.post(f"/api/v1/steel/checks/placa_de_base/projects/{ids['Bases']}",
                       json={"modo": "verificar", "entrada": {}, "nome": "Base do pilar P1"}))
    lista = _lista(cliente)
    assert set(lista) == {"Em branco", "Bases"}
    assert lista["Em branco"]["na_sequencia"] and lista["Em branco"]["ultimo"] is None
    # Quem só tem um cálculo avulso não segue a sequência: o cartão volta para o cálculo.
    assert not lista["Bases"]["na_sequencia"] and lista["Bases"]["ultimo"]["ferramenta"] == "placa_de_base"
    assert lista["Bases"]["foto"] == lista["Em branco"]["foto"] == ""
    assert cliente.get(f"{ROTA}/{ids['Bases']}/picture").status_code == 404


@pytest.mark.parametrize("modo", ["trelica", "portico"])
def test_a_trelica_e_o_portico_da_ferramenta_metalica_tambem_tem_foto(cliente: TestClient, modo: str) -> None:
    id_ = x._ok(cliente.post("/api/v1/projects", json={"nome": "Cobertura"}))["id"]
    rota = f"/api/v1/steel/checks/estruturas_aco/projects/{id_}"
    # A barra isolada é um cálculo sem estrutura; com a treliça ou o pórtico, o projeto ganha a foto.
    x._ok(cliente.post(rota, json={"modo": "barra", "entrada": {}, "nome": "Montante"}))
    assert _lista(cliente)["Cobertura"]["foto"] == ""
    x._ok(cliente.post(rota, json={"modo": modo, "entrada": {}, "nome": "Tesoura"}))
    projeto = _lista(cliente)["Cobertura"]
    assert projeto["foto"] and projeto["ultimo"]["nome"] == "Tesoura" and not projeto["na_sequencia"]
    assert _desenhado(_foto(cliente, id_)).mean() > 0.02


def test_a_foto_so_e_desenhada_de_novo_quando_a_estrutura_muda(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    feitas, revelar = [], f.revelar
    monkeypatch.setattr(f, "revelar", lambda foto: feitas.append(foto) or revelar(foto))
    id_ = x._ok(_comecar(cliente, "Pórtico", x._peca()))["documento"]["projeto_id"]
    antes = _lista(cliente)["Pórtico"]["foto"]
    _foto(cliente, id_)
    x._ok(cliente.post(f"/api/v1/projects/{id_}/documents", json={"tipo": "formula", "nome": "Conta", "conteudo": {}}))
    assert _lista(cliente)["Pórtico"]["foto"] == antes
    _foto(cliente, id_)
    assert len(feitas) == 1
    x._enviar(cliente, f"/api/v1/modelo/projects/{id_}", RESULTADOS)
    assert _lista(cliente)["Pórtico"]["foto"] != antes
    _foto(cliente, id_)
    assert len(feitas) == 2


def test_o_parecer_das_barras_vai_ao_cartao_e_pinta_a_foto(cliente: TestClient) -> None:
    id_ = x._ok(_comecar(cliente, "Pórtico", x._peca()))["documento"]["projeto_id"]
    rota, cargas = f"/api/v1/modelo/projects/{id_}", f"/api/v1/loads/projects/{id_}"
    x._ok(cliente.put(f"{cargas}/plano_cargas", json={"versao": 0, "dados": {"plano": x.SOLIDWORKS["plano"]}}))
    x._enviar(cliente, rota, RESULTADOS)

    def verificar(aco: str, comprimento: float) -> dict[str, Any]:
        vista = x._ok(cliente.get(rota))
        x._ok(cliente.put(rota, json={"versao": vista["documento"]["versao"], "parametros": [
            {"tipo": tipo, "aco": aco, "lx_m": comprimento, "ly_m": comprimento, "lb_m": comprimento} for tipo in ("Pilar", "Viga")]}))
        vista = x._ok(cliente.get(rota))
        velho = (vista["resultados"].get("model_forces") or {"versao": 0})["versao"]
        salvo = x._ok(cliente.put(f"{rota}/consult/esforcos_modelo", json={"versao": velho, "fontes": vista["fontes"], "opcoes": {}}))
        sequencia = x._ok(cliente.get(f"{rota}/sequence"))
        assert sequencia["atende"] is None and sequencia["uso"] is None  # calculado, mas sem registro
        x._registrar(cliente, salvo["resultados"]["model_forces"])
        return x._ok(cliente.get(f"{rota}/sequence"))

    # Falta o resultado de um caso do plano: as barras passam no que veio, e isso não é "atende".
    assert verificar("ASTM A572 Gr 50", 3.0)["atende"] is None
    plano = x._ok(cliente.get(f"{cargas}/plano_cargas"))
    vieram = {e["codigo"] for e in x._ok(cliente.get(rota))["ensaios"] if e["forcas"]}
    acoes = plano["dados"]["plano"]["acoes"]
    plano["dados"]["plano"]["acoes"] = [a for a in acoes if a.get("codigo") in vieram]
    assert 0 < len(plano["dados"]["plano"]["acoes"]) < len(acoes)
    x._ok(cliente.put(f"{cargas}/plano_cargas", json={"versao": plano["documento"]["versao"], "dados": plano["dados"]}))

    passa = verificar("ASTM A572 Gr 50", 3.0)
    assert passa["atende"] is True and 0 < passa["uso"] < 1
    verde = _foto(cliente, id_)
    reprova = verificar("ASTM A36", 60.0)
    assert reprova["atende"] is False and reprova["uso"] > 1
    assert next(e for e in reprova["etapas"] if e["id"] == "barras")["estado"] == "erro"
    vermelha = _foto(cliente, id_)
    for foto, mais, menos in ((verde, 1, 0), (vermelha, 0, 1)):
        assert (foto[..., mais] - foto[..., menos] > 40).sum() > 20 * (foto[..., menos] - foto[..., mais] > 40).sum() / 10


# --- O desenho ---------------------------------------------------------------------------------------


def _portico(**dados: Any) -> pt.Portico:
    return pt.Portico.model_validate({"formato": pt.FORMATO_V2, **dados})


def _viga(**dados: Any) -> pt.Portico:
    return _portico(
        nos=[{"id": "A", "x": 0, "y": 0}, {"id": "B", "x": 4000, "y": 0}],
        pecas=[{"id": "P1", "no_i": "A", "no_j": "B", **dados.pop("peca", {})}], **dados)


def test_o_portico_desenhado_sai_com_as_secoes_e_os_apoios() -> None:
    tubo = {"tipo": "tubo", "medidas": [114, 100]}
    foto = nucleo.executar(f.do_portico, _viga(
        peca={"forma": tubo}, apoios=[{"id": "1", "no": "A", "tipo": "engaste"}, {"id": "2", "no": "B", "tipo": "rolete"}]), {})
    assert foto is not None
    por_id: dict[str, list[c3.BarraCena]] = {}
    for barra in foto.cena.barras:
        por_id.setdefault(barra.nome, []).append(barra)
    # O tubo é o cheio e o vazio dele; o engaste fica para fora da ponta, e o rolete, debaixo da viga.
    cheio, vazio = por_id["P1"]
    assert max(abs(s) for _, s in cheio.secao.contorno()) == pytest.approx(57, rel=1e-2)
    assert max(abs(s) for _, s in vazio.secao.contorno()) == pytest.approx(50, rel=1e-2)
    assert por_id["1"][0].fim[0] < 0 and por_id["2"][0].inicio[2] == pytest.approx(-57, rel=1e-2)
    assert _desenhado(_pontos(f.revelar(foto))).any()


def test_portico_sem_peca_nao_tem_foto_e_peca_sem_secao_tem() -> None:
    assert nucleo.executar(f.do_portico, _portico(nos=[{"id": "A", "x": 0, "y": 0}], pecas=[]), {}) is None
    foto = nucleo.executar(f.do_portico, _viga(), {})
    assert foto is not None and _desenhado(_pontos(f.revelar(foto))).any()


def test_o_que_esta_na_frente_esconde_o_de_tras_e_o_alto_fica_livre_para_os_selos() -> None:
    def parede(y: float, lado: float, cor: str) -> c3.BarraCena:
        return c3.BarraCena(cor, (-lado, y, 0.0), (lado, y, 0.0), c3.Secao(d=2 * lado, b=0.1), cor=cor)

    # Quem olha está do lado do y negativo: a parede vermelha, menor, tapa o meio da azul, seja qual for a ordem.
    azul, vermelha = parede(3.0, 2.0, "#2040d0"), parede(-3.0, 0.8, "#d02020")
    for barras in ((azul, vermelha), (vermelha, azul)):
        pontos = _pontos(f.revelar(f.Foto(c3.Cena(barras=barras), (-90.0, 0.0))))
        desenho = _desenhado(pontos)
        linhas, colunas = np.nonzero(desenho)
        assert linhas.min() >= f._TOPO - 1 and linhas.max() <= 540 - f._FOLGA + 1
        meio, canto = (pontos[(linhas.min() + linhas.max()) // 2, (colunas.min() + colunas.max()) // 2],
                       pontos[linhas.min() + 12, colunas.min() + 12])
        assert meio[0] > meio[2] + 60 and canto[2] > canto[0] + 60


def test_cada_conta_le_o_catalogo_uma_vez_e_a_seguinte_ve_o_que_foi_gravado(monkeypatch: pytest.MonkeyPatch) -> None:
    nucleo.executar(section_catalog.listar_perfis)
    leituras, ler = [], section_catalog._carregar_com_versao
    monkeypatch.setattr(section_catalog, "_carregar_com_versao", lambda *a, **k: leituras.append(a) or ler(*a, **k))

    def dos_corpos(vezes: int) -> dict[str, Any]:
        return [section_catalog.listar_perfis() for _ in range(vezes)][-1]

    antes = nucleo.executar(dos_corpos, 1)
    uma = len(leituras)
    nucleo.executar(dos_corpos, 500)
    assert len(leituras) == 2 * uma
    nucleo.executar(section_catalog.salvar_perfil, {**asdict(antes["W 250 x 32,7"]), "nome": "Perfil da oficina"})
    assert "Perfil da oficina" in nucleo.executar(dos_corpos, 2)
