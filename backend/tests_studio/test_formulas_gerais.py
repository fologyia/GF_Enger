"""A parte Geral: contas sem unidade física, com o rótulo da letra só como nome."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.formulas.artigos import geral
from tests_studio.test_formulas_de_artigos import ROTA, Folha


class Geral(Folha):
    def acao(self, espera: int = 200, **acao: Any) -> Any:
        r = self.cliente.post(ROTA, json={"parte": "geral", "estado": self.estado, "acoes": [acao]})
        assert r.status_code == espera, r.text
        if espera != 200:
            return r.json()["detail"]
        self.estado, self.resultado = r.json()["estado"], r.json()["resultado"]
        self.painel = self.resultado["folha"]
        return self


def test_juros_compostos_com_rotulo_em_reais(cliente: TestClient):
    f = Geral(cliente, "M = C*(1 + i)^n").valores(C=(1000, "R$"), i=(0.01, ""), n=(12, "meses"))
    assert f.resposta["valor"] == "1.126,83"  # centavos, e não 1127
    formula = f.painel["formulas"]["n1"]
    assert formula["fixa"]  # na Geral a unidade é sempre o rótulo da letra
    letras = {x["nome"]: x for x in formula["letras"]}
    assert "R$" in letras["C"]["unidades"] and "%" in letras["C"]["unidades"]


def test_rotulo_nao_converte_nem_confere(cliente: TestClient):
    f = Geral(cliente, "L = R - C").valores(R=(5000, "R$"), C=(3200, "US$"))
    assert f.resposta["valor"] == "1.800"
    no = "n1"
    f.faz(operacao="letra", letra="R", no=no, unidade="  Reais   brutos ")
    letra = next(x for x in f.painel["formulas"]["n1"]["letras"] if x["nome"] == "R")
    assert letra["unidade_do_artigo"] == "Reais brutos"
    assert f.resposta["valor"] == "1.800"


def test_geral_liga_fórmulas_de_custo(cliente: TestClient):
    f = Geral(cliente, "C_t = C_f + c_v*q", "L = p*q - C_t").valores(
        C_f=(10000, "R$"), c_v=(12.5, "R$"), q=(2000, "unid."), p=(20, "R$"),
    )
    assert f.resposta["valor"] == "5.000"  # 20·2000 − (10000 + 12,5·2000)


@pytest.mark.parametrize(("valor", "texto"), [
    (1126.825, "1.126,83"), (12.0, "12"), (0.0125, "0,0125"), (-3200.5, "-3.200,50"), (1e7, "10.000.000"),
])
def test_numero_da_geral(valor: float, texto: str):
    assert geral.numero(valor) == texto


def test_memorial_da_geral_mostra_centavos_e_rotulos(cliente: TestClient):
    import io

    from openpyxl import load_workbook

    from tests_studio.test_relatorio_das_formulas import texto_do_word

    f = Geral(cliente, "M = C*(1 + i)^n").valores(C=(1000, "R$"), i=(0.01, ""), n=(12, "meses"))
    f.faz(operacao="letra", letra="C", no="n1", unidade="R$")
    corpo = {"parte": "geral", "estado": f.estado}
    word = cliente.post("/api/v1/formulas/report/docx", json=corpo)
    assert word.status_code == 200, word.text
    lido = texto_do_word(word.content)
    assert "M = 1.126,83" in lido and "Rótulos das letras: C em R$." in lido
    assert "Grandeza suposta" not in lido and "Número puro" not in lido
    planilha = cliente.post("/api/v1/formulas/report/xlsx", json=corpo)
    assert planilha.status_code == 200, planilha.text
    valores = [[c.value for c in r] for r in load_workbook(io.BytesIO(planilha.content)).worksheets[0].iter_rows()]
    assert ["C", "—", 1000] in [r[:3] for r in valores]
