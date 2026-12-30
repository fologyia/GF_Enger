"""GB CAD, simulação: a malha e as cargas, a resposta refeita, o limite de memória, a fila e as rotas.

O que não precisa do Netgen nem do CalculiX roda sempre, numa caixa de tetraedros feita aqui. As peças com conta fechada precisam dos
dois (``scripts/instalar_simulador.py``) e são puladas sem eles.
"""

from __future__ import annotations

import io
import json
import os
import sys
import time
from itertools import permutations, product
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.calculo.fea import leitura
from app.calculo.gbcad import calculix, conferencia, malha, programas, resultado, simulacao
from app.calculo.gbcad import fila as filas
from app.calculo.gbcad.cercado import Cercado
from app.calculo.gbcad.malha import MEIOS, Malha, Parou
from app.schemas import gbcad as g
from tests_studio import casos_gbcad as casos

COM_PROGRAMAS = pytest.mark.skipif(programas.achar() is None, reason="sem programas/: rode scripts/instalar_simulador.py")
LADOS = np.array([30.0, 20.0, 10.0])
X0, X1, Y0, _Y1, Z0, _Z1 = range(6)


def _caixa(n: tuple[int, int, int] = (3, 2, 1)) -> Malha:
    """Uma caixa de 30 × 20 × 10 mm em tetraedros de 10 nós: seis por cubo, um para cada ordem dos eixos."""
    def no(p: Any) -> int:
        return int((p[0] * (n[1] + 1) + p[1]) * (n[2] + 1) + p[2])

    nos = [np.array(p) / n * LADOS for p in product(*(range(k + 1) for k in n))]
    tets, meios = [], {}

    def meio(a: int, b: int) -> int:
        par = (min(a, b), max(a, b))
        if par not in meios:
            meios[par] = len(nos)
            nos.append((nos[a] + nos[b]) / 2)
        return meios[par]

    for cubo in product(*(range(k) for k in n)):
        for ordem in permutations(range(3)):
            p = np.array(cubo)
            cantos = [no(p)]
            for eixo in ordem:
                p[eixo] += 1
                cantos.append(no(p))
            tets.append([*cantos, *(meio(cantos[i], cantos[j]) for i, j in MEIOS)])
    faces: dict[tuple[int, ...], tuple[tuple[int, int, int], int]] = {}
    for t in tets:
        for i in range(4):
            tri = tuple(t[k] for k in range(4) if k != i)
            chave = tuple(sorted(tri))
            if faces.pop(chave, None) is None:
                faces[chave] = (tri, t[i])  # type: ignore[assignment]
    triangulos, donos = [], []
    for (a, b, c), dentro in faces.values():
        if np.dot(np.cross(nos[b] - nos[a], nos[c] - nos[a]), nos[dentro] - nos[a]) > 0:
            b, c = c, b
        triangulos.append([a, b, c, meio(a, b), meio(b, c), meio(a, c)])
        eixo = next(k for k in range(3) if np.ptp([nos[x][k] for x in (a, b, c)]) == 0)
        donos.append(2 * eixo + int(nos[a][eixo] > 0))
    return malha.montar(np.array(nos), np.array(tets), np.array(triangulos), np.array(donos))


def _estudo(**mais: Any) -> g.EstudoGbCad:
    ref = casos._REF
    return g.EstudoGbCad.model_validate({
        "material": {"fy_MPa": 350}, "apoios": [{"id": f"A{i}", "tipo": "deslizante", "faces": [ref]} for i in (1, 2, 3)],
        "cargas": [{"id": "C1", "tipo": "pressao", "pressao_MPa": -100, "faces": [ref]}], **mais})


ESCOLHIDAS = {"A1": [X0], "A2": [Y0], "A3": [Z0], "C1": [X1]}


@pytest.fixture
def tracao() -> tuple[Malha, calculix.Resposta, malha.Travas, malha.Vetor, g.EstudoGbCad]:
    """A caixa puxada com 100 MPa: a resposta exata é linear, e o elemento de 10 nós a representa sem erro."""
    m, e = _caixa(), _estudo()
    travas = malha.travas(malha.dos_apoios(m, e.apoios, ESCOLHIDAS))
    forcas = malha.forcas(m, e, ESCOLHIDAS)
    u = 100 / e.material.E_MPa * m.nos * [1, -e.material.nu, -e.material.nu]
    internas, _ = conferencia.refazer(m, u, e.material)
    presos = np.array(sorted(travas))
    s = np.zeros((len(m.nos), 6))
    s[:, 0] = 100
    return m, calculix.Resposta(u, s, presos, (internas - forcas)[presos], 0.0), travas, forcas, e


# --------------------------------------------------------------------------- malha e cargas


def test_a_caixa_tem_o_volume_e_as_areas_certas() -> None:
    m = _caixa()
    assert malha.volume(m) == pytest.approx(6000) == malha.volume_da_casca(m)
    assert [malha.area(m, i) for i in (X0, X1, Y0, Z0)] == pytest.approx([200, 200, 300, 600])
    assert malha.pior_jacobiano(m) == pytest.approx(1)


def test_cargas_somam_o_que_foi_pedido() -> None:
    m = _caixa()
    puxa = malha.forcas(m, _estudo(), ESCOLHIDAS)
    assert puxa.sum(axis=0) == pytest.approx([20_000, 0, 0], abs=1e-8)  # pressão negativa puxa a face para fora
    forca = _estudo(cargas=[{"id": "C1", "forca_N": [10, -20, 30], "faces": [casos._REF]}])
    assert malha.forcas(m, forca, {**ESCOLHIDAS, "C1": [X1, Z0]}).sum(axis=0) == pytest.approx([10, -20, 30], abs=1e-8)
    so_peso = _estudo(cargas=[], peso_proprio="-z")
    assert malha.forcas(m, so_peso, ESCOLHIDAS).sum(axis=0) == pytest.approx([0, 0, -6000 * 7.85e-6 * 9.80665], abs=1e-8)


@pytest.mark.parametrize(("apoios", "soltos"), [([X0], "ty,tz,rx"), ([X0, Y0], "tz"), ([X0, Y0, Z0], None)])
def test_peca_solta_e_recusada_com_os_movimentos_livres(apoios: list[int], soltos: str | None) -> None:
    m, e = _caixa(), _estudo()
    travas = malha.travas(malha.dos_apoios(m, e.apoios[:len(apoios)], ESCOLHIDAS))
    if soltos is None:
        malha.conferir_apoios(m, travas)
        return
    with pytest.raises(Parou) as erro:
        malha.conferir_apoios(m, travas)
    assert erro.value.motivo.codigo == "pecaSolta"
    assert erro.value.motivo.dados["movimentos"] == soltos


def test_a_malha_que_nao_bate_com_o_desenho_e_recusada() -> None:
    m = _caixa()

    def pedido(volume: float, area: float) -> g.PedidoDeSimulacao:
        faces = [g.FaceDoDesenho(nome=str(i), area_mm2=area if i == X1 else malha.area(m, i), centro=(0, 0, 0)) for i in range(6)]
        return g.PedidoDeSimulacao(versao=1, volume_mm3=volume, faces=faces, tamanho_mm=10, escolhidas=ESCOLHIDAS)

    assert malha.conferir(m, pedido(6000, 200), []) == pytest.approx(0, abs=1e-9)
    for errado, finas, codigo in ((pedido(6500, 200), [], "volumeDaMalha"), (pedido(6000, 210), [], "areaDaMalha"),
                                  (pedido(6000, 200), [(X1, 1.0)], "refinoIgnorado")):
        with pytest.raises(Parou) as erro:
            malha.conferir(m, errado, finas)
        assert erro.value.motivo.codigo == codigo


# --------------------------------------------------------------------------- a resposta refeita


def test_a_resposta_exata_passa(tracao: Any) -> None:
    m, r, travas, forcas, e = tracao
    internas, tensoes = conferencia.refazer(m, r.u, e.material)
    assert tensoes == pytest.approx(r.s, abs=1e-8)
    livres = np.setdiff1d(np.arange(len(m.nos)), r.presos)
    assert internas[livres] == pytest.approx(forcas[livres], abs=1e-8)
    assert r.reacao.sum(axis=0) == pytest.approx([-20_000, 0, 0], abs=1e-6)
    c = conferencia.conferir(m, r, e.material, travas, forcas)
    assert max(c.energia_pct, c.forcas_pct, c.tensoes_pct) < 1e-3


@pytest.mark.parametrize("defeito", ["escala", "no", "tensao", "reacao", "apoio", "zero"])
def test_a_resposta_adulterada_e_recusada(tracao: Any, defeito: str) -> None:
    m, r, travas, forcas, e = tracao
    u, s, reacao = r.u.copy(), r.s.copy(), r.reacao.copy()
    livre = int(np.setdiff1d(np.arange(len(m.nos)), r.presos)[0])
    if defeito == "escala":
        u *= 1.01
    elif defeito == "no":
        u[livre] *= 1.5
    elif defeito == "tensao":
        s[livre, 0] = 103
    elif defeito == "reacao":
        reacao[0] += 200
    elif defeito == "apoio":
        u[:, 0] += 0.001
    else:
        u[:] = 0
    with pytest.raises(Parou) as erro:
        conferencia.conferir(m, calculix.Resposta(u, s, r.presos, reacao, 0.0), e.material, travas, forcas)
    assert erro.value.motivo.codigo == "respostaErrada"
    esperada = {"escala": "energia", "tensao": "tensoes", "reacao": "forcas", "apoio": "apoios", "zero": "apoios"}.get(defeito)
    assert esperada is None or erro.value.motivo.dados["conta"] == esperada


def test_o_campo_gravado_e_lido_pela_analise_de_pecas(tracao: Any) -> None:
    m, r, _, _, e = tracao
    dados = resultado.gravar(m, r, {"peca": "Caixa", "material": resultado.material(e.material).model_dump(mode="json"), "nos": len(m.nos),
                                    "elementos": len(m.tets), "tamanho_mm": 10, "vinculos": [], "cargas": [],
                                    "qualidade": {"ate_3_pct": 100, "acima_de_10_pct": 0, "pior_razao": 2, "pior_ponto": [0, 0, 0], "pior_jacobiano": 1}})
    assert resultado.e_do_gbcad(dados)
    lido = leitura.ler("campo.npz", dados)
    assert lido.meta.tipo == "campo"
    assert not resultado.e_do_gbcad(b"PK\x03\x04quebrado")
    with np.load(io.BytesIO(dados), allow_pickle=False) as z:
        assert z["s"][:, 0] == pytest.approx(100)


# --------------------------------------------------------------------------- o que falta no estudo


@pytest.mark.parametrize(("mudanca", "escolhidas", "codigo"), [
    ({"apoios": []}, ESCOLHIDAS, "semApoio"), ({"cargas": []}, ESCOLHIDAS, "semCarga"),
    ({}, {**ESCOLHIDAS, "C1": []}, "itemSemFace"), ({}, {**ESCOLHIDAS, "C1": [9]}, "faceForaDaMalha"),
    ({"apoios": [{"id": "A1", "tipo": "direcoes", "direcoes": [False, False, False], "faces": [casos._REF]}]}, ESCOLHIDAS, "apoioSemDirecao"),
])
def test_estudo_incompleto_para_antes_da_malha(mudanca: dict[str, Any], escolhidas: dict[str, list[int]], codigo: str) -> None:
    faces = [g.FaceDoDesenho(nome=str(i), area_mm2=1, centro=(0, 0, 0)) for i in range(6)]
    pedido = g.PedidoDeSimulacao(versao=1, volume_mm3=1, faces=faces, tamanho_mm=1, escolhidas=escolhidas)
    with pytest.raises(Parou) as erro:
        simulacao.conferir_pedido(_estudo(**mudanca), pedido)
    assert erro.value.motivo.codigo == codigo


# --------------------------------------------------------------------------- limite de memória e fila


def _python(codigo: str, limite_mb: float) -> Cercado:
    return Cercado([sys.executable, "-I", "-c", "import sys; sys.stdin.read()\n" + codigo], limite_mb, stdin=-1, stdout=-1, stderr=-3, encoding="utf-8")


def test_o_cercado_limita_a_memoria_do_processo_e_dos_filhos() -> None:
    filho = "import subprocess; sys.exit(subprocess.run([sys.executable, '-I', '-c', 'b = bytearray(400 * 2**20)'], stderr=-3).returncode)"
    for limite, cabe in ((200, False), (900, True)):
        c = _python(filho, limite)
        c.processo.communicate("")
        assert (c.processo.returncode == 0) is cabe
        if cabe:
            assert c.pico_mb() > 390
        c.fechar()


@pytest.fixture
def fila(monkeypatch: pytest.MonkeyPatch, dados_do_studio: Path) -> Any:
    """A fila de verdade, com um programa curto no lugar do trabalhador."""
    roteiro = {"codigo": ""}

    def cercado(_comando: list[str], limite: float, **opcoes: Any) -> Cercado:
        opcoes.pop("env")
        inicio = "import json, sys, time; d = json.loads(sys.stdin.read())\ndef diz(**e): print(json.dumps(e), flush=True)\n"
        return Cercado([sys.executable, "-I", "-c", inicio + roteiro["codigo"]], limite, **opcoes)

    monkeypatch.setattr(filas, "Cercado", cercado)
    monkeypatch.setattr(programas, "limite_de_memoria_mb", lambda: 1000.0)
    f = filas.FilaDeSimulacoes()
    f.roteiro = roteiro  # type: ignore[attr-defined]
    yield f
    f.fechar()


def _pedir(fila: Any, codigo: str, guardar: Any = lambda *_: None, dono: str = "eu") -> g.SimulacaoEmAndamento:
    fila.roteiro["codigo"] = codigo
    e, p = casos.pedir("viga", 7, [("E1/lado(d)", "fixo")], [("E1/lado(b)", (0, 0, -1000))])
    dados: g.SimulacaoEmAndamento = fila.iniciar(dono_id=dono, peca_id="p1", nome="viga", step=b"", estudo=e, pedido=p, guardar=guardar)
    return dados


def _esperar(consultar: Any, segundos: float = 60) -> Any:
    fim = time.monotonic() + segundos
    while (s := consultar()).situacao in ("executando", "cancelando"):
        assert time.monotonic() < fim, "a simulação não terminou"
        time.sleep(0.05)
    return s


def test_a_fila_guarda_o_resultado_e_recusa_a_segunda(fila: Any) -> None:
    guardados: list[tuple[str, float]] = []
    s = _pedir(fila, "diz(fase='calculo'); time.sleep(0.8); open(d['pasta'] + '/x.txt', 'w').write('oi'); diz(pronta=True)",
               lambda pasta, pico: guardados.append(((pasta / "x.txt").read_text(), pico)))
    with pytest.raises(filas.FilaOcupada):
        _pedir(fila, "")
    assert fila.em_andamento("p1", dono_id="eu").id == s.id
    assert fila.em_andamento("p1", dono_id="outra") is None and fila.consultar(s.id, dono_id="outra") is None
    fim = _esperar(lambda: fila.consultar(s.id, dono_id="eu"))
    assert (fim.situacao, fim.fase) == ("concluida", "pronta")
    assert guardados[0][0] == "oi" and guardados[0][1] > 1
    assert fila.em_andamento("p1", dono_id="eu") is None


def test_a_fila_diz_por_que_parou(fila: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    def quebra(*_: Any) -> None:
        raise OSError("disco cheio")

    for codigo, guardar, motivo in (
        ("diz(falha={'codigo': 'semCarga', 'dados': {}})", None, "semCarga"), ("sys.exit(3)", None, "semMemoria"),
        ("print('isto não é um evento', flush=True); time.sleep(30)", None, "semMemoria"), ("diz(pronta=True)", quebra, "naoGuardou")):
        s = _pedir(fila, codigo, guardar or (lambda *_: pytest.fail("não era para guardar")))
        fim = _esperar(lambda s=s: fila.consultar(s.id, dono_id="eu"))
        assert (fim.situacao, fim.falha.codigo) == ("falhou", motivo)
    monkeypatch.setattr(filas, "LIMITE_S", 0.5)
    s = _pedir(fila, "time.sleep(30)")
    assert _esperar(lambda: fila.consultar(s.id, dono_id="eu")).falha.codigo == "passouDoTempo"
    monkeypatch.setattr(programas, "limite_de_memoria_mb", lambda: 100.0)
    with pytest.raises(filas.SemMemoria):
        _pedir(fila, "")


def test_cancelar_encerra_na_hora(fila: Any) -> None:
    s = _pedir(fila, "diz(fase='calculo'); time.sleep(60)", lambda *_: pytest.fail("não era para guardar"))
    assert fila.cancelar(s.id, dono_id="outra") is None
    comeco = time.monotonic()
    fila.cancelar(s.id, dono_id="eu")
    assert _esperar(lambda: fila.consultar(s.id, dono_id="eu")).situacao == "cancelada"
    assert time.monotonic() - comeco < 5


# --------------------------------------------------------------------------- com o Netgen e o CalculiX


@COM_PROGRAMAS
@pytest.mark.parametrize("chave", casos.CASOS)
def test_peca_com_conta_fechada(chave: str, tmp_path: Path) -> None:
    caso = casos.CASOS[chave]
    campos, resumo = casos.rodar(tmp_path, caso.peca, *caso.pedido())
    registro = next(c for c in json.loads(casos.REGISTRO.read_text(encoding="utf-8"))["casos"] if c["caso"] == caso.nome)
    for (nome, _, valor, conta, tolerancia), gravado in zip(caso.medir(campos), registro["itens"], strict=True):
        assert valor == pytest.approx(conta, rel=tolerancia / 100), nome
        # O memorial cita o registro: ele precisa ser o que este programa calcula.
        assert (gravado["o_que"], gravado["programa"]) == (nome, pytest.approx(valor, rel=2e-3))
    assert resumo.desequilibrio_pct < 0.01 and resumo.energia_pct < 0.01


@COM_PROGRAMAS
def test_peca_solta_para_antes_do_calculix(tmp_path: Path) -> None:
    with pytest.raises(Parou) as erro:
        casos.rodar(tmp_path, "viga", *casos.pedir("viga", 10, [("E1/lado(d)", "deslizante")], [("E1/lado(b)", (0, 0, -1000))]))
    assert erro.value.motivo.codigo == "pecaSolta" and not (tmp_path / "campo.npz").exists()


def _peca_com_viga(cliente: TestClient, estudo: g.EstudoGbCad) -> tuple[str, str]:
    projeto = str(cliente.post("/api/v1/projects", json={"nome": "Vigas"}).json()["id"])
    nova = cliente.post(f"/api/v1/gbcad/projects/{projeto}/parts", json={"nome": "Viga", "peca": {"estudo": estudo.model_dump(mode="json")}})
    assert nova.status_code == 201, nova.text
    return projeto, str(nova.json()["documento"]["id"])


def _simular(cliente: TestClient, id_: str, pedido: g.PedidoDeSimulacao) -> Any:
    return cliente.post(f"/api/v1/gbcad/parts/{id_}/simulations", data={"pedido": pedido.model_dump_json()},
                        files={"forma": ("peca.step", (casos.PECAS / "viga.step").read_bytes())})


@COM_PROGRAMAS
def test_da_peca_gravada_ao_memorial(cliente: TestClient) -> None:
    estudo, pedido = casos.pedir("viga", 10, [("E1/lado(d)", "fixo")], [("E1/lado(b)", (0, 0, -1000))],
                                 verificacao={"uso": "Teste", "combinacoes": "Única", "fs_requerido": 1.5})
    _, id_ = _peca_com_viga(cliente, estudo)
    raiz = f"/api/v1/gbcad/parts/{id_}"
    assert cliente.get("/api/v1/gbcad/simulator").json()["disponivel"]
    assert cliente.get(f"{raiz}/result").json() is None
    assert cliente.post(f"{raiz}/result/field", json={}).status_code == 404
    assert _simular(cliente, id_, pedido.model_copy(update={"versao": 7})).status_code == 409

    def rodar(p: g.PedidoDeSimulacao) -> dict[str, Any]:
        aberta = _simular(cliente, id_, p)
        assert aberta.status_code == 202, aberta.text
        rota = f"/api/v1/gbcad/simulations/{aberta.json()['id']}"
        return _esperar(lambda: g.SimulacaoEmAndamento.model_validate(cliente.get(rota).json())).model_dump()

    so_malha = rodar(pedido.model_copy(update={"so_malha": True}))
    assert so_malha["situacao"] == "concluida", so_malha
    desenho = cliente.get(f"/api/v1/gbcad/simulations/{so_malha['id']}/mesh").json()
    assert all(desenho[k] for k in ("vertices", "triangulos", "razao"))
    assert cliente.get(f"{raiz}/result").json() is None

    fim = rodar(pedido)
    assert fim["situacao"] == "concluida", fim
    r = cliente.get(f"{raiz}/result").json()
    # A tensão passa, mas uma malha só não confere o pico: o estudo não sai aprovado.
    assert (r["atual"], r["conclusao"]) == (True, "INCOMPLETO")
    itens = {i["titulo"]: i for i in r["itens"]}
    assert itens["Escoamento pela tensão de von Mises"]["status"] == "PASS" == itens["Resposta refeita pelo programa"]["status"]
    assert itens["Convergência de malha"]["status"] == "NOT_EVALUATED" and itens["Convergência de malha"]["obrigatoria"]
    assert r["resumo"]["deslocamento_maximo_mm"] == pytest.approx(1.01, rel=0.03) and r["resumo"]["memoria_MB"] > 50
    assert "SolidWorks" not in json.dumps(r, ensure_ascii=False)
    campo = cliente.post(f"{raiz}/result/field", json={"grandeza": "tensao_vm"}).json()
    assert campo["maximo"] == pytest.approx(r["resumo"]["tensao_maxima_MPa"], rel=1e-3) and campo["superficie"] != "pontos"
    word = cliente.get(f"{raiz}/report")
    assert word.status_code == 200
    if destino := os.environ.get("GBCAD_MEMORIAL"):
        Path(destino).write_bytes(word.content)
    texto = _texto_do_word(word.content)
    assert "GB CAD" in texto and "CalculiX" in texto and "SolidWorks" not in texto

    # O fy novo vale no parecer sem refazer a conta; a carga nova deixa o resultado para trás.
    versao = 1
    for mudanca, atual, conclusao in (({"material": {**estudo.material.model_dump(), "fy_MPa": 150}}, True, "REPROVADO"),
                                      ({"cargas": [{**estudo.cargas[0].model_dump(mode="json"), "forca_N": [0, 0, -500]}]}, False, "INCOMPLETO")):
        novo = {**estudo.model_dump(mode="json"), **mudanca}
        gravada = cliente.put(raiz, json={"versao": versao, "nome": "Viga", "peca": {"estudo": novo}})
        assert gravada.status_code == 200, gravada.text
        versao += 1
        r = cliente.get(f"{raiz}/result").json()
        assert (r["atual"], r["conclusao"]) == (atual, conclusao)

    assert cliente.delete(raiz, params={"versao": versao}).status_code == 204
    from app.models import tabelas as t
    from app.repositories import banco
    with banco.Session(banco.motor()) as sessao:
        assert sessao.query(t.Documento).filter(t.Documento.tipo.like("gbcad%")).count() == 0


def _texto_do_word(dados: bytes) -> str:
    import docx

    d = docx.Document(io.BytesIO(dados))
    return "\n".join([p.text for p in d.paragraphs] + [c.text for tb in d.tables for linha in tb.rows for c in linha.cells])


def test_sem_os_programas_a_rota_recusa(cliente: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("GBENGER_PROGRAMAS_DIR", str(tmp_path))
    monkeypatch.delenv("GBENGER_CALCULIX", raising=False)
    estudo, pedido = casos.pedir("viga", 10, [("E1/lado(d)", "fixo")], [("E1/lado(b)", (0, 0, -1000))])
    _, id_ = _peca_com_viga(cliente, estudo)
    assert not cliente.get("/api/v1/gbcad/simulator").json()["disponivel"]
    resposta = _simular(cliente, id_, pedido)
    assert (resposta.status_code, resposta.json()["codigo"]) == (409, "sem_simulador")
