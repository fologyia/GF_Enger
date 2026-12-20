"""A folha de fórmulas de artigos: leitura, regras das letras e a conta no motor do Montador."""

import math
from copy import deepcopy
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.calculo.formulas.artigos.arvore import ErroDeLeitura
from app.calculo.formulas.artigos.entrada import ler_colagem
from app.calculo.formulas.artigos.escrita import texto_da_formula
from app.calculo.formulas.artigos.leitor import ler_com_duvidas

ROTA = "/api/v1/formulas/solve"


class Folha:
    """Conversa com o servidor como a tela: manda o estado de volta a cada ação."""

    def __init__(self, cliente: TestClient, *formulas: str | dict[str, Any]) -> None:
        self.cliente = cliente
        self.estado: dict[str, Any] = {}
        self.faz(operacao="nova")
        if formulas:
            self.incluir(*formulas)

    def acao(self, espera: int = 200, **acao: Any) -> Any:
        r = self.cliente.post(ROTA, json={"estado": self.estado, "acoes": [acao]})
        assert r.status_code == espera, r.text
        if espera != 200:
            return r.json()["detail"]
        self.estado, self.resultado = r.json()["estado"], r.json()["resultado"]
        self.painel = self.resultado["folha"]
        return self

    def faz(self, espera: int = 200, **campos: Any) -> Any:
        return self.acao(espera, acao="folha", **campos)

    def incluir(self, *formulas: str | dict[str, Any]) -> Any:
        return self.faz(
            operacao="incluir",
            formulas=[{"texto": f} if isinstance(f, str) else f for f in formulas],
        )

    def valores(self, **valores: tuple[float, str]) -> "Folha":
        for letra, (valor, unidade) in valores.items():
            self.faz(operacao="preencher", letra=letra, valor=valor, unidade=unidade)
        return self

    def letra(self, nome: str) -> dict[str, Any]:
        return next(v for v in self.painel["variaveis"] if v["nome"] == nome)

    def procurar(self, nome: str) -> "Folha":
        return self.acao(acao="alvo", chave=self.letra(nome)["chave"])

    @property
    def resposta(self) -> dict[str, Any]:
        return self.painel["resposta"]

    @property
    def ligacoes(self) -> list[tuple[str, str, list[str]]]:
        return [
            (x["de"], x["para"], [y["entrada"] for y in x["letras"]])
            for x in self.painel["ligacoes"]
        ]


VIGA = ("M = q*L^2/8", "σ = M*c/I")
VALORES = {"q": (10, "kN/m"), "L": (6, "m"), "c": (15, "cm"), "I": (8e7, "mm^4")}


@pytest.mark.parametrize(
    "texto",
    [
        "M = q*L^2/8", "σ_max = M*c/I + N/A", "N_S <= N_R/1,1", "y = raiz(a^2 + b^2)",
        "χ = se(λ <= 1,5; 0,658^(λ^2); 0,877/λ^2)", "k = min(a; b; 2)", "δ = -a/(b*c)",
    ],
)
def test_escrever_e_ler_de_novo_da_a_mesma_formula(texto: str):
    formula, _ = ler_com_duvidas(texto)
    assert texto_da_formula(formula) == texto
    assert ler_com_duvidas(texto_da_formula(formula))[0] == formula


@pytest.mark.parametrize(
    "texto",
    ["", "a +", "__import__('os').system('x')", "a = b = ", "∑ x_i", "(" * 60 + "a", "a;b", "x" * 2001],
)
def test_texto_que_nao_e_formula_e_recusado(texto: str):
    with pytest.raises(ErroDeLeitura):
        ler_com_duvidas(texto)


def test_letra_igual_nasce_ligada_e_a_conta_bate(cliente: TestClient):
    f = Folha(cliente, *VIGA).valores(**VALORES)
    assert f.ligacoes == [("n1", "n2", ["M"])]
    assert f.resposta["nome"] == "σ"
    assert f.resposta["valor"] == "84,38 MPa"  # 10·6²/8 = 45 kN·m; ·150/8e7 = 84,375
    assert f.painel["geral"]["latex"] == r"\sigma = \frac{L^{2} c q}{8 I}"


def test_procura_uma_entrada_a_partir_do_resultado(cliente: TestClient):
    f = Folha(cliente, *VIGA).valores(**VALORES).procurar("L")
    assert f.resposta["valor"] == "" and f.resposta["faltam"] == ["σ"]
    f.valores(σ=(84.375, "MPa"))
    assert f.resposta["valor"] == "6 m"
    # Voltando ao resultado, o número digitado nele não briga com a conta.
    assert f.procurar("σ").resposta["valor"] == "84,38 MPa"


def test_verificacao_da_o_limite_e_o_uso(cliente: TestClient):
    f = Folha(cliente, *VIGA, "σ <= σ_adm").valores(**VALORES, σ_adm=(150, "MPa"))
    assert f.painel["formulas"]["n3"]["uso"] == pytest.approx(0.5625)
    f.procurar("L")
    assert (f.resposta["sentido"], f.resposta["valor"]) == ("≤", "8 m")


def test_letra_vazia_de_outra_formula_nao_segura_a_resposta(cliente: TestClient):
    f = Folha(cliente, "τ = V/A", "F_v = F*k_v").valores(V=(30, "kN"), A=(5000, "mm2"))
    f.procurar("τ")
    assert f.resposta["valor"] == "6 MPa" and f.resposta["faltam"] == []


@pytest.mark.parametrize(
    ("esbeltez", "esperado"), [(1.0, 0.658), (1.5, 0.658**2.25), (2.0, 0.877 / 4)]
)
def test_faixa_dos_dois_lados_e_no_limite(cliente: TestClient, esbeltez: float, esperado: float):
    f = Folha(cliente, "χ = se(λ <= 1,5; 0,658^(λ^2); 0,877/λ^2)").valores(λ=(esbeltez, ""))
    assert f.resultado["resposta"]["valor"] == pytest.approx(esperado, rel=1e-9)


def test_faixa_sem_condicao_que_valha_diz_o_motivo(cliente: TestClient):
    f = Folha(cliente, "k = se(λ < 1; 2; λ < 3; 5)").valores(λ=(4, ""))
    assert f.resposta["alertas"] == ["Nenhuma condição da faixa vale com estes valores."]


def test_divisao_por_zero_tem_mensagem(cliente: TestClient):
    f = Folha(cliente, "σ = F/A").valores(F=(10, "kN"), A=(0, "mm2"))
    assert "divisão por zero" in f.resposta["alertas"][0]


def test_empirica_usa_as_unidades_do_artigo(cliente: TestClient):
    f = Folha(cliente, {"texto": "S = 45*d^(-0,1)", "fixa": True})
    f.faz(operacao="letra", no="n1", letra="d", unidade="cm")
    f.faz(operacao="letra", no="n1", letra="S", unidade="ksi")
    f.valores(d=(300, "mm"))
    assert f.resultado["resposta"]["valor"] == pytest.approx(45 * 30**-0.1 * 6.894757293168)


def test_unidade_que_o_montador_nao_tem(cliente: TestClient):
    f = Folha(cliente, "K_I = S*√(π*a)", "n = K_IC/K_I")
    f.valores(S=(100, "MPa"), a=(10, "mm"), K_IC=(50, "MPa·√m"))
    assert f.resultado["resposta"]["valor"] == pytest.approx(50 / (100 * math.sqrt(math.pi * 0.01)))


def test_resultado_repetido_ganha_nome_e_o_comparar_escolhe(cliente: TestClient):
    f = Folha(cliente, "σ = M/W", "σ = 1,1*M/W", "n = S_y/σ")
    assert "Comparar" in f.painel["recados"][0]
    f.faz(operacao="comparar", ids=["n1", "n2"])
    f.valores(M=(10, "kN·m"), W=(1e5, "mm3"), S_y=(250, "MPa"))
    assert f.painel["comparacoes"]["n4"]["nome"] == "σ_ad"
    assert [x["diferenca"] for x in f.painel["comparacoes"]["n4"]["linhas"]] == [0, 10]
    assert f.resposta["valor"] == "2,5"  # o menor
    for criterio, valor in (("Maior valor", "2,273"), ("Média", "2,381")):
        assert f.faz(operacao="comparar", no="n4", criterio=criterio).resposta["valor"] == valor
    assert f.faz(operacao="comparar", no="n4", de="n2").resposta["valor"] == "2,273"
    # O escolhido é a fórmula: tirar a outra não troca a escolha.
    f.incluir("σ_3 = 2*M/W").faz(operacao="ligar", de="n5", para="n4")
    grafo = deepcopy(f.estado["grafo"])
    grafo["fios"] = [x for x in grafo["fios"] if (x["de"], x["para"]) != ("n1", "n4")]
    f.acao(acao="grafo", grafo=grafo)
    assert f.painel["comparacoes"]["n4"]["valor"] == "110 MPa"


def test_tirar_o_fio_separa_e_ligar_junta(cliente: TestClient):
    f = Folha(cliente, *VIGA)
    grafo = deepcopy(f.estado["grafo"])
    grafo["fios"] = [x for x in grafo["fios"] if x["para"] != "n2"]
    f.acao(acao="grafo", grafo=grafo)
    assert f.ligacoes == [] and f.painel["formulas"]["n2"]["texto"] == "σ = M_2*c/I"
    f.faz(operacao="ligar", de="n1", para="n2", letra="M_2")
    assert f.ligacoes == [("n1", "n2", ["M_2"])]


def test_ligar_recusa_o_que_nao_faz_sentido(cliente: TestClient):
    f = Folha(cliente, *VIGA, "σ <= σ_adm")
    f.faz(operacao="letra", letra="c", dimensao="medida")
    assert "laço" in f.faz(422, operacao="ligar", de="n2", para="n1", letra="q")
    assert "não medem a mesma coisa" in f.faz(422, operacao="ligar", de="n1", para="n2", letra="c")
    assert "verificação" in f.faz(422, operacao="ligar", de="n3", para="n1", letra="q")


def test_renomear_nao_muda_o_que_a_letra_mede(cliente: TestClient):
    f = Folha(cliente, "M = F*L").valores(F=(5, "kN"), L=(2, "m"))
    f.faz(operacao="renomear", letra="F", para="P")
    assert f.letra("P")["valor"] == "5 kN" and f.resposta["valor"] == "10 kN·m"
    assert "já existe" in f.faz(422, operacao="renomear", letra="P", para="L")


def test_formulas_que_dependem_uma_da_outra_nao_fecham_laco(cliente: TestClient):
    f = Folha(cliente, "a = b/3", "b = a/2")
    assert f.ligacoes == [("n2", "n1", ["b"])] and "dependem uma da outra" in f.painel["recados"][0]


def test_numero_negativo_e_aceito(cliente: TestClient):
    f = Folha(cliente, "σ = F/A").valores(F=(-10, "kN"), A=(500, "mm2"))
    assert f.resposta["valor"] == "-20 MPa"


def test_valor_na_unidade_errada_e_recusado(cliente: TestClient):
    f = Folha(cliente, *VIGA)
    assert f.faz(422, operacao="preencher", letra="L", valor=3, unidade="kN")


def test_conta_sem_nome_ganha_um(cliente: TestClient):
    assert Folha(cliente, "q*L^2/8").painel["formulas"]["n1"]["texto"] == "Y = q*L^2/8"


def test_folha_reaberta_da_o_mesmo_resultado(cliente: TestClient):
    f = Folha(cliente, *VIGA).valores(**VALORES)
    de_novo = cliente.post(ROTA, json={"estado": f.estado}).json()
    assert de_novo["estado"] == f.estado
    assert de_novo["resultado"]["folha"] == {**f.painel, "recados": []}


def test_folha_e_montador_nao_se_misturam(cliente: TestClient):
    f = Folha(cliente, *VIGA)
    assert "só entram fórmulas" in f.acao(422, acao="opcao", no="n1", chave="x", texto="y")
    r = cliente.post(ROTA, json={"acoes": [{"acao": "folha", "operacao": "incluir", "formulas": []}]})
    assert r.status_code == 422
    catalogo = cliente.get("/api/v1/formulas/components").text
    assert "formula_artigo" not in catalogo and "comparar_artigo" not in catalogo


@pytest.mark.parametrize(
    ("colado", "formato", "esperado"),
    [
        ("M = q*L^2/8\nσ = M/W", "texto", ["M = q*L^2/8", "σ = M/W"]),
        (r"$$M = \frac{qL^2}{8}$$", "latex", ["M = q*L^2/8"]),
        (r"\begin{align} M &= q L^2/8 \\ \sigma &= M/W \end{align}", "latex",
         ["M = q*L^2/8", "σ = M/W"]),
        (r"k = \begin{cases} 2 & \text{se } x \le 1 \\ x & \text{caso contrário} \end{cases}",
         "latex", ["k = se(x <= 1; 2; x)"]),
        ("<math><mi>M</mi><mo>=</mo><mfrac><mrow><mi>q</mi><msup><mi>L</mi><mn>2</mn></msup></mrow>"
         "<mn>8</mn></mfrac></math>", "mathml", ["M = q*L^2/8"]),
        ("<!--[if gte mso 9]><xml/><![endif]--><p><!--[if gte msEquation 12]><m:oMath><i><span>"
         "<m:r>M=</m:r></span></i><m:f><m:fPr></m:fPr><m:num><i><m:r>q</m:r></i><m:sSup><m:e><m:r>L"
         "</m:r></m:e><m:sup><m:r>2</m:r></m:sup></m:sSup></m:num><m:den><m:r>8</m:r></m:den></m:f>"
         "</m:oMath><![endif]--></p>", "word", ["M = q*L^2/8"]),
    ],
)
def test_colar_nos_quatro_formatos(colado: str, formato: str, esperado: list[str]):
    lida = ler_colagem(colado)
    assert lida.formato == formato and all(not erro for _, erro in lida.formulas)
    assert [texto_da_formula(ler_com_duvidas(x)[0]) for x, _ in lida.formulas] == esperado


def test_colagem_recusa_o_que_nao_conhece():
    assert "\\foo" in ler_colagem(r"x = \foo{y}").formulas[0][1]
    assert "somatório" in ler_colagem(r"x = \sum_i y").formulas[0][1]
    with pytest.raises(ErroDeLeitura):
        ler_colagem('<!DOCTYPE x [<!ENTITY a "b">]><math><mi>a</mi></math>')


def test_empirica_nao_inventa_unidade_para_a_letra_desconhecida(cliente: TestClient):
    empirica = {"texto": "F_a = 0,6*d^1,5*f^0,5", "fixa": True}
    assert Folha(cliente, empirica).letra("f")["dimensao"] == "puro"
    # Outra fórmula que fecha as unidades diz o que é a letra, também para a empírica.
    f = Folha(cliente, empirica, "F_b = π*d^2/4*f/3")
    assert f.letra("f")["dimensao"] == "tensao"
    assert f.letra("F_b")["dimensao"] == "forca"
