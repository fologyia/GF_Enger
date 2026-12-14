"""Calor no tempo (TE-004) contra a página original rodada (``fixtures/referencias/termica``)."""

from __future__ import annotations

import base64
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.calculo.fluidos.rede_de_tubos import _sem_nan
from app.calculo.termica import calor_no_tempo as motor
from app.schemas import termica as s
from core import calor_no_tempo as ct
from core import secao_desenhada as sd

REFERENCIA = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures" / "referencias" / "termica" / "calor_no_tempo.json")
    .read_text(encoding="utf-8")
)
CASOS = REFERENCIA["casos"]
FORMAS = {"Parede plana": "parede", "Cilindro ou tubo": "cilindro", "Esfera": "esfera"}
CONDICOES = {
    "Ar ou líquido em volta (convecção)": "conveccao", "Temperatura fixa na face": "temperatura",
    "Fluxo de calor que entra": "fluxo", "Isolada": "isolada",
}
MODOS = {"Até quase estabilizar": True, "Informar o tempo": False}
_N = ct._n


def _face(estado: dict[str, Any], prefixo: str, padrao: s.FaceDoCalor) -> s.FaceDoCalor | None:
    campos = {"tipo": "_tipo", "h": "_h", "t_fluido": "_tf", "t_fixa": "_tfix", "fluxo": "_q"}
    mudado = {campo: estado[prefixo + fim] for campo, fim in campos.items() if prefixo + fim in estado}
    if not mudado:
        return None
    if "tipo" in mudado:
        mudado["tipo"] = CONDICOES[mudado["tipo"]]
    return padrao.model_copy(update=mudado)


def _comum(estado: dict[str, Any], p: str) -> dict[str, Any]:
    material = {c: estado[f"{p}_{k}"] for c, k in (("nome", "material"), ("k", "k"), ("rho", "rho"), ("cp", "cp"))
                if f"{p}_{k}" in estado}
    tempo: dict[str, Any] = {"automatico": MODOS[estado.get(f"{p}_modo", "Até quase estabilizar")]}
    tempo.update({c: estado[f"{p}_{k}"] for c, k in (("duracao", "dur"), ("unidade", "dur_u"), ("alvo", "alvo"))
                  if f"{p}_{k}" in estado})
    return {"t_inicial": estado.get(f"{p}_t0", 20.0), "material": material, "tempo": tempo}


def _entrada(caso: dict[str, Any]) -> s.EntradaDoCalor:
    estado = caso["estado"]
    if caso["aba"] == "peca":
        forma = FORMAS[estado.get("cnt_forma", "Cilindro ou tubo")]
        situacao = "parede" if forma == "parede" else ("macica" if estado.get("cnt_di", 0.0) <= 0 else "oca")
        dados: dict[str, Any] = {
            "forma": forma, **_comum(estado, "cnt"),
            "face_a": _face(estado, "cnt_fa", motor.FACES_PADRAO.get(f"{situacao}_a", motor.FACES_PADRAO["oca_a"])),
            "face_b": _face(estado, "cnt_fb", motor.FACES_PADRAO[f"{situacao}_b"]),
            "ponto": estado.get("cnt_ponto"), "prazo": estado.get("cnt_prazo"),
        }
        dados.update({c: estado[k] for c, k in (("espessura_mm", "cnt_esp"), ("diametro_mm", "cnt_d"),
                                                 ("diametro_interno_mm", "cnt_di"), ("prazo_unidade", "cnt_prazo_u"))
                      if k in estado})
        return s.EntradaDoCalor(aba="peca", peca=s.EntradaDaPeca.model_validate(dados))
    origem = estado.get("cns_origem", "Tubo redondo")
    modelo = next((m for m in sd.MODELOS if m.nome == origem), None)
    secao: dict[str, Any] = {
        **_comum(estado, "cns"),
        "modelo_id": None if modelo is None else modelo.id,
        "medidas": {} if modelo is None else {
            m.chave: estado[f"cns_m_{modelo.id}_{m.chave}"] for m in modelo.medidas if f"cns_m_{modelo.id}_{m.chave}" in estado
        },
        "esboco": estado.get("esboco"),
        "fora": _face(estado, "cns_fora", motor.FACES_PADRAO["fora"]),
        "furos": _face(estado, "cns_furo", motor.FACES_PADRAO["furos"]),
    }
    return s.EntradaDoCalor(aba="secao", secao=s.EntradaDaSecaoNoTempo.model_validate(secao))


def _parecido(a: Any, b: Any, onde: str = "", *, sem_maior: bool = False) -> None:
    """Igual, a menos do ruído de arredondamento da conta da seção: a ordem das somas da grade muda
    de uma execução para outra no próprio original (~1e-13), e o argmax de uma diferença nula cai
    em qualquer instante. Números a 1e-9; canais (float32) a 1e-5; níveis de cor a 1 de 255."""
    if sem_maior and _e_o_maior(a) and _e_o_maior(b):
        return  # a diferença dentro é nula o tempo todo: o instante da "maior" é ruído
    if sem_maior and onde.endswith("quadros_b64"):
        return  # a escala de cores vai de 20 a 20 °C mais o ruído: as cores são o próprio ruído
    if isinstance(a, dict) and isinstance(b, dict):
        assert set(a) == set(b), onde
        for k in a:
            _parecido(a[k], b[k], f"{onde}.{k}", sem_maior=sem_maior)
    elif isinstance(a, list) and isinstance(b, list):
        assert len(a) == len(b), onde
        for i, (x, y) in enumerate(zip(a, b, strict=True)):
            _parecido(x, y, f"{onde}[{i}]", sem_maior=sem_maior)
    elif isinstance(a, float) or isinstance(b, float):
        assert math.isclose(float(a), float(b), rel_tol=1e-9, abs_tol=1e-9), onde
    elif isinstance(a, str) and a != b and onde.endswith(("canais_b64", "quadros_b64")):
        tipo, folga = ("<f4", 1e-5) if onde.endswith("canais_b64") else ("u1", 1)
        x = np.frombuffer(base64.b64decode(a), dtype=tipo).astype(float)
        y = np.frombuffer(base64.b64decode(b), dtype=tipo).astype(float)
        assert x.shape == y.shape and np.allclose(x, y, rtol=folga, atol=folga), onde
    else:
        assert a == b, onde


def _e_o_maior(x: Any) -> bool:
    """Um marco "maior" da cena (``{"nome": "maior", ...}``) ou do registro (``["Maior ...", t]``)."""
    if isinstance(x, dict):
        return x.get("nome") == "maior"
    return isinstance(x, list) and len(x) == 2 and isinstance(x[0], str) and x[0].lower().startswith("maior")


def _degenerado(ref: dict[str, Any]) -> bool:
    return any(rotulo == "Maior diferença dentro" and texto.startswith("0,0 °C aos ") for rotulo, texto in ref["metricas"])


def _metricas_parecidas(metricas: list[list[str]], esperadas: list[list[str]]) -> None:
    assert len(metricas) == len(esperadas)
    for (rotulo, texto), (rotulo_ref, texto_ref) in zip(metricas, esperadas, strict=True):
        assert rotulo == rotulo_ref
        if rotulo == "Maior diferença dentro" and texto_ref.startswith("0,0 °C aos "):
            assert texto.startswith("0,0 °C aos ")  # a diferença é nula: o instante é ruído
        else:
            assert texto == texto_ref, rotulo


def _avisos(r: s.ResultadoDoCalor) -> list[str]:
    avisos = list(r.avisos)
    if r.nao_chega:
        n = r.nao_chega
        texto = f"{n.nome} não chega a {_N(n.alvo, 1)} °C no tempo mostrado: termina em {_N(n.ultimo, 1)} °C."
        if n.final is not None:
            texto += f" Em regime permanente ele para em {_N(n.final, 1)} °C."
        avisos.append(texto)
    return avisos


@pytest.mark.parametrize("nome", CASOS)
def test_tela_igual_a_da_pagina(nome: str) -> None:
    caso, ref = CASOS[nome], CASOS[nome]["tela"]
    r = motor.calcular(_entrada(caso))
    assert r.erros == ref["erros"]
    _metricas_parecidas([[m.rotulo, m.texto] for m in r.metricas], ref["metricas"])
    assert _avisos(r) == ref["avisos"]
    infos = []
    if r.biot is not None and r.uniforme:
        infos.append(f"Bi = {_N(r.biot, 3)}, abaixo de 0,1: a peça esquenta praticamente por igual "
                     "(as cores quase não mudam de dentro para fora).")
    assert infos == ref["infos"]
    if r.biot is not None and not r.uniforme:
        assert f"Número de Biot: Bi = {_N(r.biot, 3)}." in ref["legendas"]
    if r.grade is not None and r.calculado:
        g = r.grade
        texto = (f"Grade de {g.celulas} células; área {_N(g.area_mm2, 1)} mm², contorno de fora {_N(g.contorno_fora_mm, 1)} mm"
                 + (f", contorno dos furos {_N(g.contorno_furos_mm, 1)} mm." if g.tem_furo else "."))
        assert texto in ref["legendas"]
        assert ("A seção não tem furo: só o contorno de fora troca calor." in ref["legendas"]) == (not g.tem_furo)
    if "cnt_ponto" in ref["selects"]:
        assert r.nomes_dos_pontos == ref["selects"]["cnt_ponto"]["opcoes"]


@pytest.mark.parametrize("nome", CASOS)
def test_tabelas_cena_hipoteses_e_registro_iguais(nome: str) -> None:
    caso, ref = CASOS[nome], CASOS[nome]["tela"]
    e = _entrada(caso)
    r = motor.calcular(e)
    tabelas = {t["colunas"][0]: t["linhas"] for t in ref["tabelas"]}
    assert [(v.nome, v.status, v.formula) for v in r.verificacoes] == [
        (v["Verificação"], v["Status"], v["Fórmula"]) for v in tabelas.get("Verificação", [])
    ]
    conferencias = None if r.conferencias is None else [
        dict(zip(r.conferencias.colunas, linha, strict=True)) for linha in r.conferencias.linhas
    ]
    assert conferencias == tabelas.get("Instante")
    if not r.calculado:
        assert ref["cena"] is None and ref["registro"] is None
        return
    assert r.hipoteses == ref["hipoteses"]
    cena, esperada = r.cena, _sem_nan(ref["cena"])
    assert cena is not None and esperada is not None
    # O id da cena da seção sai do hash() do Python, que muda a cada processo (no original também).
    sem_maior = _degenerado(ref)
    _parecido({k: v for k, v in cena.items() if k != "id"}, {k: v for k, v in esperada.items() if k != "id"}, "cena",
              sem_maior=sem_maior)
    registro = motor.registrar(e.model_dump())
    assert registro["capacidade_id"] == (motor.CAPACIDADE_PECA if caso["aba"] == "peca" else motor.CAPACIDADE_SECAO)
    # O hash do cálculo cobre os números com o ruído da seção: só a peça o reproduz igual.
    fora = {"id", "criado_em", "atualizado_em", "capacidade_id", *(() if caso["aba"] == "peca" else ("hash_calculo",))}
    _parecido({k: v for k, v in json.loads(json.dumps(registro, default=str)).items() if k not in fora},
              {k: v for k, v in ref["registro"].items() if k not in fora}, "registro", sem_maior=sem_maior)


def test_catalogo_igual_a_pagina() -> None:
    c = motor.catalogo()
    assert [m.nome for m in c.materiais] == REFERENCIA["pagina"]["materiais"]
    legendas = CASOS["padrao"]["tela"]["legendas"]
    m = c.materiais[0]
    assert f"k = {_N(m.k, 2)} W/(m·K)\n\nρ = {_N(m.rho, 0)} kg/m³\n\nc_p = {_N(m.cp, 0)} J/(kg·K)" in legendas
    assert f"α = {_N(m.alfa_mm2_s, 3)} mm²/s\n\nFonte: {c.fonte_materiais}" in legendas
    assert {x.id for x in c.modelos} == {x.id for x in sd.MODELOS}


def test_calor_no_projeto_gravado_registrado_e_no_memorial(cliente: TestClient) -> None:
    projeto = cliente.post("/api/v1/projects", json={"nome": "Tratamento térmico"}).json()["id"]
    base = "/api/v1/thermal/transient-heat"
    entrada = motor.catalogo().padrao.model_dump(mode="json")
    criado = cliente.post(f"{base}/projects/{projeto}", json={"nome": "Eixo no forno", "entrada": entrada})
    assert criado.status_code == 201, criado.text
    doc = criado.json()["documento"]
    assert criado.json()["resumo"]["calculado"] is True
    registros = cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 1})
    assert registros.status_code == 200, registros.text
    assert [r["componente"] for r in registros.json()] == ["calor_no_tempo"]
    word = cliente.get(f"/api/v1/projects/{projeto}/records/{registros.json()[0]['id']}/report/docx")
    assert word.status_code == 200, word.text
    entrada["aba"] = "secao"
    gravado = cliente.put(f"{base}/projects/{projeto}/{doc['id']}", json={"nome": "Eixo no forno", "entrada": entrada, "versao": 1})
    assert gravado.status_code == 200, gravado.text
    assert gravado.json()["resumo"] == {"aba": "secao", "descricao": "Tubo redondo 168,3 × 6,0 mm", "calculado": True}
    lista = cliente.get(f"{base}/projects/{projeto}").json()["calores"]
    assert len(lista) == 1 and lista[0]["documento"]["versao"] == 2
    apagado = cliente.delete(f"{base}/projects/{projeto}/{doc['id']}", params={"versao": 2})
    assert apagado.json() == {"calores": []}
