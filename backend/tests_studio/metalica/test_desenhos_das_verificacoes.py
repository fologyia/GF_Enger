"""Toda verificação da Estrutura metálica abre, com os valores iniciais, com um desenho para a tela.

A junta mecânica do Projeto de parafusos é a única sem figura do servidor: a tela desenha a dela.
"""

import pytest

from app.calculo.ligacoes_metalicas import MODOS

SEM_FIGURA = {("projeto_parafusos", "mecanico")}


def test_a_barra_isolada_mostra_a_secao_e_a_ligacao_mostra_os_parafusos(cliente):
    for ferramenta, modo, nome in (
        ("estruturas_aco", "barra", "4"), ("projeto_parafusos", "estrutural", "")):
        catalogo = cliente.get(f"/api/v1/steel/checks/{ferramenta}/catalog").json()
        entrada = next(m["entrada"] for m in catalogo if m["modo"] == modo)
        r = cliente.post(f"/api/v1/steel/checks/{ferramenta}/preview",
                         json={"modo": modo, "entrada": entrada, "repasse": "", "fontes": {}}).json()
        assert len(r["imagens"]) == 1, ferramenta
        assert nome in r["imagens"][0][0]


def test_a_barra_esbelta_demais_diz_o_motivo(cliente):
    catalogo = cliente.get("/api/v1/steel/checks/estruturas_aco/catalog").json()
    entrada = next(m["entrada"] for m in catalogo if m["modo"] == "barra")
    r = cliente.post("/api/v1/steel/checks/estruturas_aco/preview",
                     json={"modo": "barra", "entrada": {**entrada, "N_kN": 50}, "repasse": "", "fontes": {}}).json()
    assert r["status"] == "Não atende"
    assert "Esbeltez KL/r > 200" in r["resumo"]


@pytest.mark.parametrize(("ferramenta", "modo"), [(f, m) for f, modos in MODOS.items() for m in modos])
def test_abre_com_desenho(cliente, ferramenta, modo):
    catalogo = cliente.get(f"/api/v1/steel/checks/{ferramenta}/catalog").json()
    entrada = next(m["entrada"] for m in catalogo if m["modo"] == modo)
    resposta = cliente.post(f"/api/v1/steel/checks/{ferramenta}/preview",
                            json={"modo": modo, "entrada": entrada, "repasse": "", "fontes": {}})
    assert resposta.status_code == 200, resposta.text
    r = resposta.json()
    padrao = (r.get("resultado_padrao") or {}).get("figuras")
    tem = any(r.get(c) for c in ("imagens", "vistas", "desenhos", "cena", "figuras", "graficos")) or bool(padrao)
    assert tem or (ferramenta, modo) in SEM_FIGURA, sorted(k for k, v in r.items() if v)
