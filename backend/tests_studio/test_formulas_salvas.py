"""A fórmula de artigo salva: identificação, versões e o bloco fechado dentro do Montador."""

from typing import Any

from fastapi.testclient import TestClient

from tests_studio.test_formulas_de_artigos import ROTA, VALORES, VIGA, Folha

SALVAS = "/api/v1/formulas/articles"
IDENTIDADE = {"assunto": "Pino", "subtitulo": "Flexão do pino", "fonte": "Autor 2019", "limites": "d até 50 mm"}


def salvar(cliente: TestClient, folha: Folha, espera: int = 201, **campos: str) -> Any:
    r = cliente.post(SALVAS, json={**IDENTIDADE, **campos, "estado": folha.estado})
    assert r.status_code == espera, r.text
    return r.json()


def do_catalogo(cliente: TestClient, id_: str) -> dict[str, Any]:
    blocos = cliente.get("/api/v1/components").json()["blocos"]
    return next(b for b in blocos if b["chave"].startswith(f"artigo:{id_}"))


class Montagem:
    """Uma montagem comum com blocos da biblioteca de fórmulas, ligados no Em função de."""

    def __init__(self, cliente: TestClient, *blocos: dict[str, Any]) -> None:
        self.cliente = cliente
        nos: list[dict[str, Any]] = [{"id": "n1", "tipo": "resultado", "opcoes": {}}]
        fios = []
        for i, b in enumerate(blocos, 1):
            nos.append({"id": f"c{i}", "tipo": "conjunto", **b["conjunto"]})
            condicao = next(p["chave"] for p in b["saidas"] if p["tipo"] == "condicao")
            fios.append({"de": f"c{i}", "saida": condicao, "para": "n1", "entrada": "condicoes"})
        self.estado: dict[str, Any] = {"grafo": {"nos": nos, "fios": fios}}
        self.faz()

    def faz(self, *acoes: dict[str, Any]) -> "Montagem":
        r = self.cliente.post(ROTA, json={"estado": self.estado, "acoes": list(acoes)})
        assert r.status_code == 200, r.text
        self.estado, self.resultado = r.json()["estado"], r.json()["resultado"]
        return self

    @property
    def letras(self) -> set[str]:
        return {c["t"] for c in self.resultado["marcas"]["campos"].values()}

    def por(self, valores: dict[str, float], alvo: str) -> "Montagem":
        campos = {c["t"]: (k, c["u"]) for k, c in self.resultado["marcas"]["campos"].items()}
        self.faz({"acao": "alvo", "chave": campos[alvo][0]})
        return self.faz(*(
            {"acao": "valor", "chave": campos[n][0], "valor": v, "unidade": campos[n][1]}
            for n, v in valores.items()
        ))


def test_sem_assunto_ou_subtitulo_nao_salva(cliente: TestClient):
    f = Folha(cliente, *VIGA)
    assert "verifica" in salvar(cliente, f, 422, assunto="  ")["detail"]
    assert "atende" in salvar(cliente, f, 422, subtitulo="")["detail"]
    assert "ainda não tem fórmula" in salvar(cliente, Folha(cliente), 422)["detail"]
    assert cliente.post(SALVAS, json={**IDENTIDADE, "estado": {"grafo": {"nos": [], "fios": []}}}).status_code == 422


def test_a_formula_salva_da_a_mesma_conta_no_montador(cliente: TestClient):
    f = Folha(cliente, *VIGA).valores(**VALORES)
    bloco = do_catalogo(cliente, salvar(cliente, f)["id"])
    assert (bloco["grupo"], bloco["categoria"], bloco["nome"]) == ("Fórmulas de artigos", "Pino", "Flexão do pino")
    assert [p["rotulo"] for p in bloco["entradas"]] == ["q", "L", "c", "I"]
    m = Montagem(cliente, bloco)
    assert m.letras == {"q", "L", "c", "I", "σ"}  # M fica por dentro
    chaves = {v["nome"]: v["chave"] for v in f.painel["variaveis"]}
    valores = f.estado["valores"]
    m.estado["valores"] = {chaves[n]: valores[chaves[n]] for n in VALORES}
    m.faz()
    campos = {c["t"]: k for k, c in m.resultado["marcas"]["campos"].items()}
    m.faz({"acao": "alvo", "chave": campos["σ"]})
    assert abs(m.resultado["resposta"]["valor"] - 84.375) < 1e-9
    no = next(n for n in m.estado["grafo"]["nos"] if n["id"] == "c1")
    assert no["opcoes"]["fonte"] == "Autor 2019"


def test_versao_nova_e_assunto_parecido(cliente: TestClient):
    f = Folha(cliente, "τ = F/A")
    a = salvar(cliente, f, subtitulo="Corte simples")
    b = salvar(cliente, f, assunto="Verifica pinos", subtitulo="corte simples")
    assert (b["id"], b["versao"], b["assunto"]) == (a["id"], 2, "Pino")
    assert salvar(cliente, f, assunto="Solda", subtitulo="Corte simples")["id"] != a["id"]
    lista = cliente.get(SALVAS).json()
    assert len([x for x in lista if x["subtitulo"].casefold() == "corte simples"]) == 2


def test_letra_de_duas_formulas_tem_uma_porta_so(cliente: TestClient):
    f = Folha(cliente, "A = π*d^2/4", "W = π*d^3/32", "σ = F/A + M/W")
    bloco = do_catalogo(cliente, salvar(cliente, f, subtitulo="Tração e flexão")["id"])
    assert sorted(p["rotulo"] for p in bloco["entradas"]) == ["F", "M", "d"]
    m = Montagem(cliente, bloco)
    assert m.letras == {"F", "M", "d", "σ"}


def test_separar_a_letra_que_ja_existe(cliente: TestClient):
    a = do_catalogo(cliente, salvar(cliente, Folha(cliente, "A = π*d^2/4", "W = π*d^3/32", "σ = F/A + M/W"), subtitulo="S1")["id"])
    b = do_catalogo(cliente, salvar(cliente, Folha(cliente, "τ = F/(d*t)"), subtitulo="S2")["id"])
    m = Montagem(cliente, b, a)
    assert {"d", "F"} <= m.letras and "d_1" not in m.letras
    antes = [p["chave"] for p in m.estado["grafo"]["nos"][2]["portas"]["entradas"]]
    m.faz({"acao": "artigo", "no": "c2", "letras": ["d"]})
    novas = m.letras - {"d", "F", "M", "t", "σ", "τ"}
    assert len(novas) == 1 and novas.pop().startswith("d_")
    assert "d" in m.letras and not m.resultado["marcas"]["erros"]
    assert [p["chave"] for p in m.estado["grafo"]["nos"][2]["portas"]["entradas"]] == antes


def test_juntar_formula_salva_na_folha(cliente: TestClient):
    salva = salvar(cliente, Folha(cliente, *VIGA), subtitulo="Para juntar")
    completa = cliente.get(f"{SALVAS}/{salva['id']}").json()
    f = Folha(cliente, "η = σ/f_y").faz(operacao="juntar", grafo=completa["grafo"])
    assert {(x[0], x[1]) for x in f.ligacoes} == {("n3", "n1"), ("n2", "n3")}
    # Duas vezes: a segunda calcula outra coisa, com nomes próprios.
    f.faz(operacao="juntar", grafo=completa["grafo"])
    assert len(f.painel["formulas"]) == 5 and not any(x["erro"] for x in f.painel["formulas"].values())


def test_juntar_letra_que_mede_outra_coisa(cliente: TestClient):
    salva = salvar(cliente, Folha(cliente, "τ = F/(d*t)"), subtitulo="Cisalhamento")
    completa = cliente.get(f"{SALVAS}/{salva['id']}").json()
    f = Folha(cliente, "x = t*2").faz(operacao="letra", letra="t", dimensao="forca")
    f.faz(operacao="juntar", grafo=completa["grafo"])
    assert f.letra("t")["dimensao"] == "forca"
    assert any("já mede outra coisa" in r for r in f.painel["recados"])


def test_empirica_salva_mantem_as_unidades(cliente: TestClient):
    f = Folha(cliente, {"texto": "S_n = 45*d^(-0,1)", "fixa": True})
    f.faz(operacao="letra", letra="d", dimensao="comprimento")
    f.faz(operacao="letra", no="n1", letra="d", unidade="cm").valores(d=(50, "mm"))
    esperado = f.resposta["valor"]
    completa = cliente.get(f"{SALVAS}/{salvar(cliente, f, subtitulo='Empírica')['id']}").json()
    g = Folha(cliente).faz(operacao="juntar", grafo=completa["grafo"]).valores(d=(50, "mm"))
    assert esperado and g.resposta["valor"] == esperado


def test_apagar_e_ler(cliente: TestClient):
    salva = salvar(cliente, Folha(cliente, "τ = F/A"), subtitulo="Para apagar")
    assert salva["pode_alterar"]
    assert cliente.delete(f"{SALVAS}/{salva['id']}").status_code == 204
    assert cliente.get(f"{SALVAS}/{salva['id']}").status_code == 404
    assert cliente.get(f"{SALVAS}/..%2Fx").status_code == 404
    r = cliente.post(f"{SALVAS}/read", json={"colado": "$$M = \\frac{qL^2}{8}$$ $$x = \\foo{y}$$"}).json()
    assert r["formato"] == "latex" and r["formulas"][0]["letras"] == ["q", "L"]
    assert "foo" in r["formulas"][1]["erro"]


def casos(cliente: TestClient, f: Folha, *pedidos: dict[str, tuple[float, str]], espera: int = 200) -> Any:
    r = cliente.post(f"{SALVAS}/cases", json={"estado": f.estado, "casos": [
        {k: {"valor": v, "unidade": u} for k, (v, u) in p.items()} for p in pedidos
    ]})
    assert r.status_code == espera, r.text
    return r.json()


def test_casos_do_resultado_da_entrada_e_do_comparar(cliente: TestClient):
    f = Folha(cliente, *VIGA).valores(**VALORES)
    r = casos(cliente, f, {}, {"L": (12, "m")}, {"L": (600, "cm"), "q": (20, "kN/m")})
    assert [round(x[0], 3) for x in r["linhas"]] == [84.375, 337.5, 168.75]
    assert r["colunas"][0] == {"nome": "σ", "latex": r"\sigma", "unidade": "MPa"}
    assert "não é uma entrada" in casos(cliente, f, {"σ": (1, "MPa")}, espera=422)["detail"]
    f.procurar("L").valores(σ=(84.375, "MPa"))
    r = casos(cliente, f, {}, {"σ": (337.5, "MPa")})
    assert [round(x[0] / r["linhas"][0][0], 6) for x in r["linhas"]] == [1, 2]
    g = Folha(cliente, "τ_1 = F/A", "τ_2 = 4*F/(3*A)").valores(F=(9, "kN"), A=(300, "mm²"))
    g.faz(operacao="comparar", ids=["n1", "n2"], criterio="Menor valor")
    r = casos(cliente, g, {}, {"F": (18, "kN")})
    assert [c["nome"] for c in r["colunas"]][1:] == ["τ_1", "τ_2"]
    assert [round(x, 3) for x in r["linhas"][1]] == [60, 60, 80]


def test_letras_que_a_montagem_ja_tinha(cliente: TestClient):
    a = do_catalogo(cliente, salvar(cliente, Folha(cliente, "τ = F/(d*t)"), subtitulo="R1")["id"])
    b = do_catalogo(cliente, salvar(cliente, Folha(cliente, "σ = F/(a*d)"), subtitulo="R2")["id"])

    def repetidas(m: Montagem, no: str) -> list[str]:
        r = cliente.post(f"{SALVAS}/repeated-letters", json={"estado": m.estado, "no": no})
        assert r.status_code == 200, r.text
        return sorted(r.json())

    assert repetidas(Montagem(cliente, a), "c1") == []
    m = Montagem(cliente, a, b)
    assert repetidas(m, "c2") == ["F", "d"]
    m.faz({"acao": "artigo", "no": "c2", "letras": ["d"]})
    assert repetidas(m, "c2") == ["F"]
