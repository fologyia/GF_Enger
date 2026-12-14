"""Flambagem de colunas (EM-002): paridade com a página original rodada e o ciclo da coluna no projeto.

A referência (``migration/gerar_referencias.py --flambagem-colunas``) roda a página original pelo
AppTest com o estado da sessão de cada caso e guarda o que cada formulário devolveu, a entrada do
motor, o resultado, o registro, o CSV, o Word, as figuras e o que a tela mostrou.
"""

import hashlib
import json
import math
import re
from dataclasses import asdict
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from app.calculo.metalica import flambagem_colunas as motor
from app.schemas.metalica import EntradaDaColuna
from core.desenho_da_coluna import coluna_para_o_registro
from core.technical_records import avaliar_contrato_registro
from core.verificacao import formatar_percentual

PREFIXO = "/api/v1/steel/column-buckling"
RAIZ = Path(__file__).resolve().parents[3]
ORACULO = json.loads((RAIZ / "fixtures/referencias/metalica/flambagem_colunas.json").read_text(encoding="utf-8"))
BIBLIOTECAS = json.loads((RAIZ / "fixtures/referencias/bibliotecas.json").read_text(encoding="utf-8"))
CASOS = sorted(ORACULO["casos"])
AVISO_IDEALIZADO_LAMINADO = (
    "**Geometria idealizada:** mesas de espessura constante e sem raios de concordância. Num perfil "
    "laminado isso erra I_y, J e C_w (num U C6×8,2, o I_y idealizado chega a +23% do real): para "
    "laminado, prefira o perfil de catálogo. Marque “Perfil soldado” se for o caso."
)


def _ok(resposta: Any) -> Any:
    assert resposta.is_success, resposta.text
    return resposta.json()


def _da_pagina(estado: dict[str, Any]) -> dict[str, Any]:
    """O estado da sessão da página (as chaves ``col_*``) nos campos do Studio."""
    entrada: dict[str, Any] = {}
    paredes: dict[int, dict[str, Any]] = {}
    escolha = estado.get("col_material_escolha", "manual")
    for chave, valor in estado.items():
        campo = chave.removeprefix("col_")
        if campo.startswith("fy_"):
            if campo == f"fy_{escolha}":
                entrada["fy"] = valor
        elif achado := re.fullmatch(r"par_(tipo|b|t|n|kc)_(\d)", campo):
            paredes.setdefault(int(achado[2]), {})[achado[1]] = valor
        elif campo == "trav_linhas":
            entrada["travamentos"] = [
                {"altura_mm": linha["Altura da base (mm)"], "trava_x": linha["Trava L_x"],
                 "trava_y": linha["Trava L_y"], "descricao": linha["O que trava"]}
                for linha in valor
            ]  # fmt: skip
        elif campo not in ("ver_desenhos", "gen_npar"):
            entrada[campo] = valor
    entrada["paredes"] = [paredes.get(i, {}) for i in range(1, int(estado.get("col_gen_npar", 0)) + 1)]
    return entrada


def _infinito(valor: Any) -> Any:
    if isinstance(valor, float) and math.isinf(valor):
        return "∞" if valor > 0 else "−∞"
    return valor


def _igual(obtido: Any, esperado: Any, onde: str = "") -> None:
    """Igualdade recursiva; os números com tolerância de ponto flutuante."""
    if isinstance(esperado, dict):
        assert isinstance(obtido, dict) and set(obtido) == set(esperado), (onde, set(obtido) ^ set(esperado))
        for chave, valor in esperado.items():
            _igual(obtido[chave], valor, f"{onde}.{chave}")
    elif isinstance(esperado, list | tuple):
        assert isinstance(obtido, list | tuple) and len(obtido) == len(esperado), (onde, obtido, esperado)
        for indice, (a, b) in enumerate(zip(obtido, esperado, strict=True)):
            _igual(a, b, f"{onde}[{indice}]")
    elif isinstance(esperado, float) and not isinstance(esperado, bool) and not math.isinf(esperado):
        assert isinstance(obtido, int | float) and obtido == pytest.approx(esperado, rel=1e-9, abs=1e-12), (onde, obtido, esperado)
    else:
        assert _infinito(obtido) == _infinito(esperado), (onde, obtido, esperado)


def _eixo_travado(eixo: Any) -> Any:
    if eixo is None:
        return None
    return {
        "eixo": eixo.eixo, "alturas_mm": list(eixo.alturas_mm), "indice_que_governa": eixo.indice_que_governa,
        "maior_trecho_mm": eixo.maior_trecho_mm,
        "trechos": [{**asdict(t), "comprimento_mm": t.comprimento_mm, "kl_mm": t.kl_mm} for t in eixo.trechos],
    }


def _texto_do_word(conteudo: bytes) -> str:
    with ZipFile(BytesIO(conteudo)) as zip_:
        return re.sub(r"<[^>]+>", "", zip_.read("word/document.xml").decode("utf-8"))


def _inteiro_ou_hash(texto: str, esperado: str) -> str:
    return texto if len(esperado) != 64 or " " in esperado else hashlib.sha256(texto.encode("utf-8")).hexdigest()


def _sha_do_png(dados: str) -> str:
    import base64

    return hashlib.sha256(base64.b64decode(dados.split(",", 1)[1])).hexdigest()


@pytest.mark.parametrize("caso", CASOS)
def test_os_formularios_e_a_entrada_do_motor_iguais_aos_da_pagina(caso: str) -> None:
    original = ORACULO["casos"][caso]
    m = motor.montar(EntradaDaColuna.model_validate(_da_pagina(original["estado"])))
    _igual(motor.em_dicionario(m.material), original["material"], "material")
    _igual({**motor.em_dicionario(m.secao), "secao": motor.em_dicionario(m.secao.secao)}, original["secao"], "secao")
    comprimentos = {k: v for k, v in motor.em_dicionario(m.comprimentos).items() if k not in ("trechos_x", "trechos_y")}
    comprimentos |= {
        "trechos_x": _eixo_travado(m.comprimentos.trechos_x), "trechos_y": _eixo_travado(m.comprimentos.trechos_y),
        "k_pela_coluna_continua": list(m.comprimentos.k_pela_coluna_continua),
    }
    _igual(motor.em_dicionario(comprimentos), original["comprimentos"], "comprimentos")
    if original["ligacoes"] is None:
        assert m.ligacoes is None
    else:
        assert m.ligacoes is not None
        avaliacao = m.ligacoes.avaliacao
        _igual({
            "ligacoes": motor.em_dicionario(m.ligacoes.ligacoes),
            "avaliacao": {**motor.em_dicionario(avaliacao), **{p: motor.em_dicionario({p: getattr(avaliacao, p)})[p] for p in (
                "atende_o_limite", "tem_quantidade_minima", "pede_pontas_rigidas", "posicoes_mm", "formula_da_reducao",
            )}},
        }, original["ligacoes"], "ligacoes")
    _igual(motor.em_dicionario(m.cargas), original["cargas"], "cargas")
    _igual(motor.em_dicionario(m.flexao), original["flexao"], "flexao")
    _igual(motor.em_dicionario(m.mao_francesa), original["mao_francesa"], "mao_francesa")
    _igual(m.espessuras, original["espessuras"], "espessuras")
    assert m.giro == original["giro"]
    _igual(motor.em_dicionario(coluna_para_o_registro(m.coluna_em_pe, giro_da_secao=m.giro)), original["coluna_em_pe"], "coluna")
    _igual(motor.em_dicionario(m.entrada), original["entrada"], "entrada")
    _igual(motor.contexto_do_registro(m), original["contexto"], "contexto")
    assert motor.equacoes_de_carga(m) == original["equacoes"]


def _fmt(valor: Any, casas: int = 3, unidade: str = "") -> str:
    """``_fmt`` da página, sobre o número que a API devolve ("∞" já vem como texto)."""
    if valor is None:
        return "—"
    if valor == "∞":
        return "∞"
    return f"{valor:.{casas}f}{unidade}"


def _metricas(r: dict[str, Any], entrada: dict[str, Any], gamma_a1: float) -> list[list[str]]:
    """As métricas da página, na ordem dela, montadas com o que a API devolve."""
    metricas = [["Fator φ", "0.90"] if entrada.get("norma") == "AISC360_16_LRFD" else ["Fator 1/γ_a1", f"{1.0 / gamma_a1:.3f}"]]
    sec = r["secao"]
    metricas += [["Área A", f"{sec['A']:.0f} mm²"], ["rx", f"{sec['rx']:.1f} mm"], ["ry", f"{sec['ry']:.1f} mm"],
                 ["J", f"{sec['J'] / 1e3:.1f} ×10³ mm⁴"]]  # fmt: skip
    if sec["composta"]:
        metricas += [["r_mín de um perfil", f"{sec['r_min']:.1f} mm"], ["K_i", f"{sec['k_i']:.2f}"]]
        if sec["y0"]:
            metricas.append(["y₀ (seção monossimétrica)", f"{sec['y0']:.1f} mm"])
    if esp := r["espacadores"]:
        metricas += [
            ["Distância máxima ℓ_máx", f"{esp['espacamento_maximo_mm']:.0f} mm"],
            ["Mínimo de espaçadores", str(esp["quantidade_minima"])],
            ["Distância adotada ℓ", f"{esp['espacamento_mm']:.0f} mm"],
            ["ℓ/r_mín", f"{esp['esbeltez_da_peca']:.1f} ≤ {esp['limite_da_peca']:.1f}"],
            ["N_e,m/N_e,o", f"{esp['fator_de_reducao']:.3f}"],
        ]
    if mf := r["mao_francesa"]:
        metricas += [
            ["F_Sd", f"{mf['forca_calculo_kN']:.2f} kN"], ["H = F·sen θ", f"{mf['H_kN']:.2f} kN"],
            ["V = F·cos θ", f"{mf['V_kN']:.2f} kN"], [f"M_{mf['eixo']},Sd da mão-francesa", f"{mf['momento_kNm']:.3f} kN·m"],
        ]
    if anglo := r["anglo"]:
        metricas.append(["Menor espessura de parede do perfil", f"{anglo['espessura_mm']:g} mm"])
    comp = r["compressao"]
    metricas.append(["Aproveitamento máximo", formatar_percentual(r["aproveitamento_maximo"])])
    if comp:
        metricas.append(["N_c,Rd", f"{comp['Nc_Rd']:.2f} kN"])
    metricas += [["N_Sd", f"{r['N_Sd_kN']:.2f} kN"], ["λx = Kx·Lx/rx", f"{r['lambda_x']:.1f}"],
                 ["λy = Ky·Ly/ry", f"{r['lambda_y']:.1f}"]]  # fmt: skip
    if comp:
        q = "Q = Q_s·Q_a" if entrada.get("norma", "NBR8800_2008") == "NBR8800_2008" else "A_ef/A_g"
        metricas += [["N_e adotado", f"{comp['Ne']:.1f} kN"], ["χ", f"{comp['chi']:.3f}"], [q, f"{comp['Q']:.3f}"]]
    if r["espacadores_adotados"]:
        metricas.append(["Espaçadores", r["espacadores_adotados"]])
    for eixo in r["flexao"]:
        e = eixo["eixo"]
        metricas.append([f"B₁ em {e}", _fmt(eixo["b1"])])
        if eixo["b2"] != 1.0:
            metricas.append([f"B₂ em {e}", _fmt(eixo["b2"])])
        metricas.append([f"M_{e},Sd amplificado", _fmt(eixo["amplificado_kNm"], 3, " kN·m")])
        unidade = " kN·m" if eixo["da_norma"] else " kN·m (informado)"
        metricas.append([f"M_{e},Rd", "—" if eixo["mrd_kNm"] is None else _fmt(eixo["mrd_kNm"], 3, unidade)])
    if r["flexao"] and r["indice_interacao"] is not None:
        metricas.append(["Índice de interação", _fmt(r["indice_interacao"])])
    return metricas


def _tabelas(r: dict[str, Any]) -> list[dict[str, Any]]:
    """As tabelas de resultado da página (sem o editor de travamentos), montadas com a API."""
    tabelas = []
    if r["comprimentos"]["trechos"] is not None:
        tabelas.append({"colunas": ["Eixo", "Trecho (mm)", "L (mm)", "K", "K·L (mm)", "De onde vem o K", "Governa"], "linhas": [
            {"Eixo": f"L_{t['eixo']} (em torno de {t['eixo']})", "Trecho (mm)": f"{t['de_mm']:.0f} a {t['ate_mm']:.0f}",
             "L (mm)": t["comprimento_mm"], "K": t["k"], "K·L (mm)": t["kl_mm"], "De onde vem o K": t["como"],
             "Governa": "sim" if t["governa"] else ""}
            for t in r["comprimentos"]["trechos"]
        ]})  # fmt: skip
    for chave in ("paredes", "opcoes_de_espacadores"):
        if tabela := r[chave]:
            tabelas.append({"colunas": tabela["colunas"], "linhas": [dict(zip(tabela["colunas"], linha, strict=True)) for linha in tabela["linhas"]]})
    if r["travamentos_exigidos"]:
        tabelas.append({"colunas": ["Eixo", "Travamentos", "Maior trecho (mm)", "Força F_br (kN)", "Rigidez S_br (kN/mm)"], "linhas": [
            {"Eixo": f"flexão em torno de {t['eixo']}", "Travamentos": t["travamentos"], "Maior trecho (mm)": t["maior_trecho_mm"],
             "Força F_br (kN)": t["forca_kN"], "Rigidez S_br (kN/mm)": t["rigidez_kN_mm"]}
            for t in r["travamentos_exigidos"]
        ]})  # fmt: skip
    return tabelas


def _erros(r: dict[str, Any]) -> list[str]:
    erros = []
    if esp := r["espacadores"]:
        if not esp["atende_o_limite"]:
            erros.append(
                f"Faltam espaçadores: com {esp['quantidade']}, cada perfil fica solto em {esp['espacamento_mm']:.0f} mm, "
                f"e a norma aceita até {esp['espacamento_maximo_mm']:.0f} mm. Use pelo menos {esp['quantidade_minima']}."
            )
        if esp["pede_pontas_rigidas"] and not esp["pontas_rigidas"]:
            erros.append(
                "Esta norma exige as pontas da barra soldadas ou com parafusos protendidos (Classe A ou B). Com aperto "
                "normal, os perfis escorregam na ponta e a resistência calculada não vale."
            )
    if r["bloqueios"]:
        corpo = "\n".join(f"- {motivo}" for motivo in r["bloqueios"])
        erros.append(f"**O cálculo foi bloqueado em parte** — a norma não cobre este caso e o programa não estima:\n\n{corpo}")
    return erros


@pytest.mark.parametrize("caso", CASOS)
def test_resultado_e_o_que_a_tela_mostra_iguais_ao_original(cliente: TestClient, caso: str) -> None:
    original = ORACULO["casos"][caso]
    entrada = _da_pagina(original["estado"])
    r = _ok(cliente.post(f"{PREFIXO}/calculate", json=entrada))
    resultado = original["resultado"]
    assert r["status"] == resultado["status_geral"] and r["governante"] == resultado["governante"]
    _igual(r["aproveitamento_maximo"], resultado["aproveitamento_max"], "aproveitamento")
    assert r["bloqueios"] == resultado["bloqueios"] and r["avisos"] == resultado["avisos"]
    _igual(r["verificacoes"], [{k: v for k, v in linha.items() if k != "equacoes"} for linha in original["verificacoes"]], "verificacoes")
    tela = original["tela"]
    gamma = _ok(cliente.get(f"{PREFIXO}/catalog"))["gamma_a1"]
    assert _metricas(r, entrada, gamma) == tela["metricas"]
    _igual(_tabelas(r), [t for t in tela["tabelas"] if t["colunas"][0] != "Altura da base (mm)"], "tabelas")
    assert _erros(r) == tela["erros"]
    tipo = entrada.get("tipo_secao", motor.SEC_CIRC)
    laminado = tipo in (motor.SEC_I, motor.SEC_U) and not entrada.get(f"soldado_{'I' if tipo == motor.SEC_I else 'U'}")
    avisos = ([AVISO_IDEALIZADO_LAMINADO] if laminado else []) + ([r["secao"]["aviso"]] if r["secao"]["aviso"] else [])
    assert avisos + r["comprimentos"]["fora"] + r["avisos"] == tela["avisos"]
    assert bool(tela["infos"]) == (r["secao"]["generica"] and not entrada.get("confirma", False))


@pytest.mark.parametrize("caso", CASOS)
def test_curva_e_desenhos_com_os_mesmos_pngs(cliente: TestClient, caso: str) -> None:
    original = ORACULO["casos"][caso]
    entrada = _da_pagina(original["estado"])
    r = _ok(cliente.post(f"{PREFIXO}/calculate", json=entrada))
    assert [[f["titulo"], f["legenda"], _sha_do_png(f["png"])] for f in r["curvas"]] == original["figuras"]["curvas"]
    desenhos = _ok(cliente.post(f"{PREFIXO}/drawings", json=entrada))
    assert _sha_do_png(desenhos["secao"]["png"]) == original["figuras"]["secao"]
    assert _sha_do_png(desenhos["coluna"]["png"]) == original["figuras"]["coluna"]


@pytest.mark.parametrize("caso", CASOS)
def test_csv_word_e_comparacao_iguais_ao_original(cliente: TestClient, caso: str) -> None:
    original = ORACULO["casos"][caso]
    entrada = _da_pagina(original["estado"])
    csv = cliente.post(f"{PREFIXO}/csv", json=entrada)
    assert csv.is_success, csv.text
    assert csv.headers["content-disposition"] == 'attachment; filename="flambagem_colunas.csv"'
    assert csv.content.startswith(b"\xef\xbb\xbf")
    assert _inteiro_ou_hash(csv.content.decode("utf-8-sig"), original["csv"]) == original["csv"]
    word = cliente.post(f"{PREFIXO}/report/docx", json=entrada)
    assert word.is_success, word.text
    assert word.headers["content-disposition"] == 'attachment; filename="flambagem_coluna_dados.docx"'
    assert _inteiro_ou_hash(_texto_do_word(word.content), original["word"]) == original["word"]
    _igual(_ok(cliente.post(f"{PREFIXO}/compare", json=entrada)), original["comparacao"], "comparacao")


@pytest.mark.parametrize("caso", CASOS)
def test_registro_tecnico_igual_ao_do_original(caso: str) -> None:
    original = ORACULO["casos"][caso]
    registro = motor.registrar(_da_pagina(original["estado"]))
    assert registro["capacidade_id"] == "metalica.flambagem_colunas"
    assert avaliar_contrato_registro(registro)["valido"]
    # O hash muda só porque o registro do Studio diz qual capacidade (e versão) fez a conta.
    diferentes = {"hash_calculo", "metodo_versao"}
    _igual({k: v for k, v in registro.items() if k in original["registro"] and k not in diferentes},
           {k: v for k, v in original["registro"].items() if k not in diferentes}, "registro")


@pytest.mark.parametrize("caso", sorted(ORACULO["erros"]))
def test_erros_que_param_a_pagina(cliente: TestClient, caso: str) -> None:
    original = ORACULO["erros"][caso]
    resposta = cliente.post(f"{PREFIXO}/calculate", json=_da_pagina(original["estado"]))
    assert resposta.status_code == 422, resposta.text
    corpo = resposta.json()
    assert corpo["codigo"] == "mensagem_da_operacao"
    assert corpo["mensagem"].split("\n") == original["erros"]


def test_listas_e_valores_iniciais_da_pagina(cliente: TestClient) -> None:
    pagina = ORACULO["pagina"]
    catalogo = _ok(cliente.get(f"{PREFIXO}/catalog"))
    assert catalogo["tipos_de_secao"] == pagina["tipos_de_secao"]
    assert catalogo["perfis"] == pagina["perfis"] and catalogo["perfis_u"] == pagina["perfis_u"]
    assert catalogo["cantoneiras"] == pagina["cantoneiras"]
    assert catalogo["arranjos"] == pagina["arranjos"] and catalogo["arranjos_de_cantoneira"] == pagina["arranjos_de_cantoneira"]
    assert catalogo["ligacoes"] == pagina["ligacoes"] and catalogo["pontas"] == pagina["pontas"]
    assert catalogo["espacadores_minimos"] == pagina["espacadores_minimos"]
    assert {p["rotulo"]: [p["tipo"], p["grupo"]] for p in catalogo["paredes"]} == pagina["paredes"]
    assert [a["rotulo"] for a in catalogo["apoios"]] + [catalogo["apoio_manual"]] == pagina["apoios"]
    assert {a["rotulo"]: a["k_teorico"] for a in catalogo["apoios"]} == pagina["k_teorico"]
    assert {a["rotulo"]: a["k_recomendado"] for a in catalogo["apoios"]} == pagina["k_recomendado"]
    assert [a["rotulo"] for a in catalogo["apoios"] if a["deslocavel"]] == pagina["apoios_deslocaveis"]
    assert {a["rotulo"]: a["vinculo_da_mao_francesa"] for a in catalogo["apoios"]} == pagina["vinculo_do_apoio"]
    assert catalogo["vinculos_da_mao_francesa"] == pagina["vinculos_mao_francesa"]
    for chave, lista in (("majoracoes_da_mao_francesa", "majoracao_mao_francesa"),
                         ("categorias_permanente", "coeficientes_permanente"),
                         ("categorias_variavel", "coeficientes_variavel")):  # fmt: skip
        assert {o["rotulo"]: o["valor"] for o in catalogo[chave]} == pagina[lista]
        assert [o["rotulo"] for o in catalogo[chave]] == list(pagina[lista])
    assert catalogo["modos_de_carga"] == pagina["modos_de_carga"] and catalogo["diagramas"] == pagina["diagramas"]
    assert catalogo["modos_de_cb"] == pagina["modos_de_cb"]
    assert [n["valor"] for n in catalogo["normas"]] == pagina["normas"]
    assert {n["valor"]: n["rotulo"] for n in catalogo["normas"]} == pagina["rotulos_das_normas"]
    assert catalogo["gamma_a1"] == pagina["gamma_a1"]
    assert {m["valor"].removeprefix("catalogo::"): {"Sy_MPa": m["fy_MPa"], "observacao": m["observacao"]}
            for m in catalogo["materiais"]} == pagina["materiais"]  # fmt: skip
    textos = catalogo["textos"]
    assert textos["fora_do_escopo"] == pagina["fora_do_escopo"] and textos["regras_b1"] == pagina["regras_b1"]
    assert textos["explicacao_flt"] == pagina["explicacao_flt"] and textos["regras_composta"] == pagina["regras_composta"]
    assert {e["categoria"]: [e["rotulo"], e["minimo_mm"]] for e in textos["espessuras_anglo"]} == pagina["espessuras_anglo"]
    assert textos["conferidos_nbr8800_2008"] == pagina["conferidos_nbr8800_2008"]
    # Os valores iniciais dos campos são os da página: a página aberta sem mexer é o caso "padrao".
    padrao = EntradaDaColuna.model_validate(catalogo["padrao"])
    assert padrao.perfil == pagina["perfis"][0] and padrao.cmp_u == pagina["perfis_u"][0]
    assert padrao.tipo_secao == pagina["tipo_padrao"] and padrao.cmp_cantoneira == pagina["cantoneira_padrao"]
    assert padrao.cat_g == list(pagina["coeficientes_permanente"])[2] and padrao.cat_q == list(pagina["coeficientes_variavel"])[1]
    assert padrao.mf_gamma == list(pagina["majoracao_mao_francesa"])[2]
    assert padrao.cmp_arranjo == pagina["arranjos"][0] and padrao.cmp_ligacao == pagina["ligacoes"][0]
    assert padrao.cmp_pontas == pagina["pontas"][0] and padrao.mf_vinculo == pagina["vinculos_mao_francesa"][0]
    assert padrao.modo_carga == pagina["modos_de_carga"][0] and padrao.diag_x == padrao.diag_y == pagina["diagramas"][0]
    assert padrao.cb_modo == pagina["modos_de_cb"][0] and padrao.apoio_x == padrao.apoio_y == pagina["apoios"][0]
    _igual(motor.em_dicionario(motor.montar(padrao).entrada), ORACULO["casos"]["padrao"]["entrada"], "padrao")


@pytest.mark.parametrize(("mudancas", "erro"), [
    ({"circ_d": 0.0}, "Diâmetro d (mm): o valor precisa ser maior que zero."),
    ({"L": -5.0}, "Comprimento total da coluna L (mm): o valor precisa ser maior que zero."),
    ({"norma": "EC3"}, "Norma: opção desconhecida ('EC3')."),
    ({"modo_carga": "N_Sd já de cálculo (vindo das combinações)", "nsd": -1.0},
     "Força de compressão de cálculo N_Sd (kN): o valor não pode ser negativo."),
    ({"mf_incluir": True, "mf_angulo": 90.0}, "Ângulo θ com a coluna (°): o valor precisa estar entre 1 e 89."),
    ({"cb": 3.5}, "C_b: o valor precisa estar entre 1 e 3."),
    ({"tipo_secao": "Perfil de aço (catálogo)", "perfil": "W 999 x 1,0"}, "Perfil: opção desconhecida ('W 999 x 1,0')."),
    ({"tipo_secao": "Seção genérica (propriedades)", "paredes": [{"tipo": "AL · grupo 5 — mesa de perfil soldado", "kc": 0.9}]},
     "k_c da parede 1: o valor precisa estar entre 0,35 e 0,76."),
    ({"giro": 200.0}, "Girar o desenho da seção: o valor precisa estar entre -180 e 180."),
])
def test_limites_dos_campos_da_pagina(cliente: TestClient, mudancas: dict[str, Any], erro: str) -> None:
    resposta = cliente.post(f"{PREFIXO}/calculate", json=mudancas)
    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["mensagem"] == erro


def test_campos_escondidos_pela_pagina_nao_entram_na_conta(cliente: TestClient) -> None:
    padrao = _ok(cliente.post(f"{PREFIXO}/calculate", json={}))
    escondidos = {
        "Lx": 900.0, "Ly": 800.0, "Lz": 50.0, "Kz": 3.0, "kx_manual": 4.0, "mrd_x": 1.0, "razao_x": 0.7,
        "cb_Mmax": 99.0, "mf_forca": 99.0, "nsd": 999.0, "cmp_n": 50, "perfil": "W 310 x 44,5", "confirma": True,
        "travamentos": [{"altura_mm": 1000.0}], "segunda_ordem": True, "direta_ry": 3.0, "cmp_s": 30.0,
    }
    # Os padrões dizem o que a tela mostra nos campos escondidos; a conta é a mesma.
    obtido = _ok(cliente.post(f"{PREFIXO}/calculate", json=escondidos))
    assert {k: v for k, v in obtido.items() if k != "padroes"} == {k: v for k, v in padrao.items() if k != "padroes"}


def _projeto(cliente: TestClient) -> tuple[str, str]:
    id_ = _ok(cliente.post("/api/v1/projects", json={"nome": "Mezanino da britagem"}))["id"]
    return f"/api/v1/projects/{id_}", f"{PREFIXO}/projects/{id_}"


def test_material_do_projeto_da_o_fy_e_entra_no_registro(cliente: TestClient) -> None:
    projeto, colunas = _projeto(cliente)
    dados = {**BIBLIOTECAS["material_de_projeto"], "vinculacoes": []}
    material = _ok(cliente.post(f"{projeto}/project-materials", json={"versao": 0, "material": dados}))["materiais"][0]
    opcoes = _ok(cliente.get(colunas))["materiais"]
    escolha = f"projeto::{material['id']}"
    assert [o["valor"] for o in opcoes] == [escolha] and opcoes[0]["rotulo"].startswith(f"Projeto · {material['nome']} · ")
    entrada = {"material_escolha": escolha, "tipo_secao": "Perfil I (por dimensões)"}
    sy = material["propriedades"].get("Sy_MPa") or 250.0
    com_projeto = _ok(cliente.post(f"{PREFIXO}/calculate?projeto={projeto.rsplit('/', 1)[1]}", json=entrada))
    assert com_projeto["padroes"]["fy"] == pytest.approx(sy)
    assert com_projeto["referencia_do_material"]["fy_MPa"] == pytest.approx(sy)
    # Sem o projeto, a escolha some da lista e a página volta à entrada manual (250 MPa).
    sem_projeto = _ok(cliente.post(f"{PREFIXO}/calculate", json=entrada))
    assert sem_projeto["padroes"]["fy"] == 250.0 and sem_projeto["referencia_do_material"] is None
    criada = _ok(cliente.post(colunas, json={"nome": "P-12", "entrada": entrada}))
    registros = _ok(cliente.post(f"/api/v1/documents/{criada['documento']['id']}/records", json={"versao_documento": 1}))
    pacote = _ok(cliente.get(f"{projeto}/export"))
    assert [r["conteudo"]["materiais_ids"] for r in pacote["registros"] if r["id"] == registros[0]["id"]] == [[material["id"]]]


def test_coluna_gravada_registrada_no_memorial_e_no_pacote(cliente: TestClient) -> None:
    projeto, colunas = _projeto(cliente)
    original = ORACULO["casos"]["mao_francesa_em_balanco"]
    entrada = _da_pagina(original["estado"])
    criada = cliente.post(colunas, json={"nome": "P-07", "entrada": entrada})
    assert criada.status_code == 201, criada.text
    coluna = criada.json()
    doc = coluna["documento"]
    assert doc["tipo"] == "column_check" and doc["nome"] == "P-07" and doc["versao"] == 1
    assert coluna["resumo"]["status"] == original["resultado"]["status_geral"]

    # Gravar de novo sobe a versão; a versão antiga é recusada; o editor genérico não mexe.
    gravada = _ok(cliente.put(f"{colunas}/{doc['id']}", json={"nome": "P-07", "entrada": entrada, "versao": 1}))
    assert gravada["documento"]["versao"] == 2
    assert cliente.put(f"{colunas}/{doc['id']}", json={"nome": "P-07", "entrada": entrada, "versao": 1}).status_code == 409
    generico = cliente.put(f"/api/v1/documents/{doc['id']}", json={"versao": 2, "conteudo": {}})
    assert generico.status_code == 422 and generico.json()["codigo"] == "editor_projeto"
    invalida = {**entrada, "L": 0.0}
    assert cliente.put(f"{colunas}/{doc['id']}", json={"nome": "P-07", "entrada": invalida, "versao": 2}).status_code == 422

    registros = _ok(cliente.post(f"/api/v1/documents/{doc['id']}/records", json={"versao_documento": 2}))
    assert [(r["capacidade"], r["componente"], r["status"]) for r in registros] == [
        ("metalica.flambagem_colunas", "flambagem_colunas", original["registro"]["status"]),
    ]
    assert registros[0]["titulo"] == original["registro"]["titulo"]
    assert [c["registro_id"] for c in _ok(cliente.get(colunas))["colunas"]] == [registros[0]["id"]]

    trecho = cliente.get(f"{projeto}/records/{registros[0]['id']}/report/docx")
    assert trecho.is_success, trecho.text
    assert original["registro"]["titulo"] in _texto_do_word(trecho.content)
    geral = cliente.get(f"{projeto}/report/docx?somente_capitulos=false")
    assert geral.is_success, geral.text
    texto = _texto_do_word(geral.content)
    assert original["registro"]["titulo"].replace("—", "-") in texto and "Flambagem de colunas" in texto

    importado = _ok(cliente.post("/api/v1/projects/import", json=_ok(cliente.get(f"{projeto}/export"))))
    restaurado = _ok(cliente.get(f"{PREFIXO}/projects/{importado['projeto']['id']}"))
    assert [(c["documento"]["nome"], c["entrada"]) for c in restaurado["colunas"]] == [("P-07", gravada["entrada"])]

    assert cliente.delete(f"{colunas}/{doc['id']}?versao=1").status_code == 409
    assert _ok(cliente.delete(f"{colunas}/{doc['id']}?versao=2"))["colunas"] == []
    removido = _ok(cliente.get(f"{projeto}/records"))
    assert [r["motivo_codigo"] for r in removido if r["id"] == registros[0]["id"]] == ["documento_removido"]


BOTAO = json.loads((RAIZ / "fixtures/referencias/metalica/botao_da_contencao.json").read_text(encoding="utf-8"))["casos"]


@pytest.mark.parametrize("caso", CASOS)
def test_botao_da_barra_de_travamento_leva_o_que_o_original_leva(cliente: TestClient, caso: str) -> None:
    """"Verificar a barra de travamento": as chaves ``cl_*`` que o original deixa para a Contenção lateral
    (o botão só aparece quando a coluna exige travamentos)."""
    r = _ok(cliente.post(f"{PREFIXO}/calculate", json=_da_pagina(ORACULO["casos"][caso]["estado"])))
    esperado = BOTAO.get(caso)
    assert (r["contencao"] is not None) == (esperado is not None)
    if esperado is not None:
        assert r["contencao"] == {k.removeprefix("cl_"): v for k, v in esperado.items()}
