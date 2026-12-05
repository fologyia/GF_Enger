# Derivado de tests/test_esboco_edicao.py (fologyia/engenering@7d2e5b2) por migration/derivar_testes_js.py:
# os testes do editor em Node, com o mesmo texto, lendo o editor gerado para o Studio.
# ruff: noqa
from __future__ import annotations

import json
import subprocess

import numpy as np
import pytest

import tests.test_esboco_edicao as _base

globals().update({k: v for k, v in vars(_base).items() if not k.startswith(("__", "test"))})

import shutil
from pathlib import Path

NODE = shutil.which("node")
_EDITOR = Path(__file__).resolve().parents[2] / "frontend/src/modules/secao/prancheta/esboco.js"


def _programa() -> str:
    """O editor gerado, como script: o mesmo texto, sem as palavras de módulo."""
    texto = _EDITOR.read_text(encoding="utf-8")
    texto = texto.split("// ---- Studio: fechar a aba e o teste de paridade")[0]
    return texto.replace("export default function (component)", "function esAtualizar(component)")


def _node(esboco: dict, passos: str) -> dict:
    """Roda ``passos`` (JS que muda ``e``) e devolve o esboço, os contornos e se o solver fecha."""
    programa = _programa()
    programa += f"""
let e = {json.dumps(esboco)}
let r = null
const passo = (res) => {{ if (res.erro) throw new Error(res.erro); e = res.esboco; r = res }}
{passos}
const s = esSistema(JSON.parse(JSON.stringify(e)))
const sol = esResolver(s, {{}}, {{ alvosIniciais: esAlvosAtuais(s, s.q0) }})
const c = esContornos(e)
console.log(JSON.stringify({{ esboco: e, convergiu: sol.convergiu, lacos: c.lacos.length + c.circulos.length,
  soltas: c.soltas.length, bifurcacoes: c.bifurcacoes.length, novas: r && r.novas }}))
"""
    saida = subprocess.run(
        [NODE, "-"], input=programa, capture_output=True, text=True, encoding="utf-8", timeout=60
    )
    if saida.returncode:
        raise AssertionError(saida.stderr[-2000:])
    return json.loads(saida.stdout)


precisa_do_node = pytest.mark.skipif(NODE is None, reason="Node não instalado")


@precisa_do_node
def test_aparar_os_dois_lados_junta_contornos_que_se_cruzam():
    """Mesa e alma desenhadas como dois retângulos: aparando, viram um T de contorno só."""
    esboco = _esboco(_ret("a", -50, -10, 50, 10), _ret("b", -10, -60, 10, 0))
    assert any(p.tipo == "cruzam" for p in _regioes(esboco).problemas)
    r = _node(
        esboco,
        """passo(edAparar(e, "al0", 0, -10))
passo(edAparar(e, "bl1", 10, -5))
passo(edAparar(e, "bl3", -10, -5))
passo(edAparar(e, "bl2", 0, 0))""",
    )
    assert r["convergiu"] and r["lacos"] == 1 and r["soltas"] == 0 and r["bifurcacoes"] == 0
    regioes = _regioes(r["esboco"])
    assert regioes.ok
    area = float(regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas.area[0])
    assert area == pytest.approx(100 * 20 + 20 * 50)


@precisa_do_node
def test_aparar_o_circulo_vira_arco():
    esboco = _esboco(_ret("a", -50, -10, 50, 10))
    esboco["pontos"]["k"] = [50, 0]
    esboco["curvas"].append({"id": "furo", "tipo": "circulo", "pontos": ["k"], "raio": 6})
    r = _node(esboco, 'passo(edAparar(e, "furo", 56, 0))\npasso(edAparar(e, "al1", 50, 0))')
    furo = next(c for c in r["esboco"]["curvas"] if c["id"] == "furo")
    assert furo["tipo"] == "arco"
    assert r["convergiu"] and r["lacos"] == 1  # a chapa com o rebaixo de meio círculo
    regioes = _regioes(r["esboco"])
    area = float(regioes.avaliar(regioes.q_base[None, :], np.ones(1, bool)).exatas.area[0])
    assert area == pytest.approx(100 * 20 - math.pi * 36 / 2, rel=1e-6)


@precisa_do_node
def test_filete_com_letra_segue_o_raio():
    esboco = _esboco(_ret("a", 0, 0, 100, 40), variaveis=[{"nome": "r", "valor": 5}])
    r = _node(esboco, 'passo(edFilete(e, "a3", "r", { r: 5 }))')
    assert r["convergiu"] and r["lacos"] == 1
    dados = r["esboco"]
    arco = next(c for c in dados["curvas"] if c["tipo"] == "arco")
    assert any(c["tipo"] == "raio" and c["expressao"] == "r" for c in dados["cotas"])
    assert (
        sum(1 for x in dados["restricoes"] if x["tipo"] == "tangente" and arco["id"] in x["curvas"])
        == 2
    )
    sistema = eb.Sistema(eb.esboco_de_dicionario(dados))
    solucao = eb.resolver(sistema, {"r": 15.0})
    q = solucao.q[0]
    c, a = (sistema.colunas[p] for p in arco["pontos"][:2])
    assert bool(solucao.convergiu[0])
    assert math.hypot(q[a] - q[c], q[a + 1] - q[c + 1]) == pytest.approx(15.0, rel=1e-6)


@precisa_do_node
def test_filete_que_nao_cabe_diz_o_motivo():
    esboco = _esboco(_ret("a", 0, 0, 10, 8))
    with pytest.raises(AssertionError, match="não cabe"):
        _node(esboco, 'passo(edFilete(e, "a3", "30", {}))')


@precisa_do_node
def test_chanfro_guarda_o_canto_para_as_cotas():
    r = _node(_esboco(_ret("a", 0, 0, 100, 40)), 'passo(edChanfro(e, "a1", "8", {}))')
    assert r["convergiu"] and r["lacos"] == 1
    assert "a1" in r["esboco"]["pontos"]  # o canto virtual continua
    assert sum(1 for c in r["esboco"]["cotas"] if c["expressao"] == "8") == 2


@precisa_do_node
def test_deslocar_uma_fila_de_linhas_com_a_espessura_em_letra():
    esboco = {
        "pontos": {"O": [0, 0], "p1": [0, 50], "p2": [0, 0], "p3": [80, 0], "p4": [80, 50]},
        "curvas": [
            {"id": "c1", "tipo": "linha", "pontos": ["p1", "p2"]},
            {"id": "c2", "tipo": "linha", "pontos": ["p2", "p3"]},
            {"id": "c3", "tipo": "linha", "pontos": ["p3", "p4"]},
        ],
        "restricoes": [],
        "cotas": [],
        "variaveis": [{"nome": "t", "valor": 3}],
    }
    r = _node(esboco, 'passo(edDeslocar(e, ["c1", "c2", "c3"], [40, 10], "t", { t: 3 }))')
    assert r["convergiu"] and len(r["novas"]) == 3
    dados = r["esboco"]
    baixo = next(c for c in dados["curvas"] if c["id"] == r["novas"][1])
    ys = {round(dados["pontos"][p][1], 9) for p in baixo["pontos"]}
    assert ys == {3.0}  # a base copiada 3 mm para dentro da U
    assert sum(1 for c in dados["cotas"] if c["expressao"] == "t") == 3


@precisa_do_node
def test_espelho_vivo_e_padroes():
    base = {
        "pontos": {"O": [0, 0], "a": [0, -50], "b": [0, 50], "f": [20, 5]},
        "curvas": [
            {"id": "m", "tipo": "linha", "pontos": ["a", "b"], "construcao": True},
            {"id": "k", "tipo": "circulo", "pontos": ["f"], "raio": 4},
        ],
        "restricoes": [],
        "cotas": [],
        "variaveis": [{"nome": "p", "valor": 20}],
    }
    r = _node(base, 'passo(edEspelhar(e, ["k"], "m"))')
    copia = r["esboco"]["curvas"][-1]
    assert r["esboco"]["pontos"][copia["pontos"][0]] == pytest.approx([-20, 5])
    assert any(x["tipo"] == "simetrico" for x in r["esboco"]["restricoes"])
    r = _node(base, 'passo(edPadraoLinear(e, ["k"], 4, "p", "h", { p: 20 }))')
    assert r["convergiu"] and len(r["novas"]) == 3
    visiveis = [c for c in r["esboco"]["cotas"] if not c.get("oculta")]
    assert len(visiveis) == 1 and visiveis[0]["expressao"] == "p"
    r = _node(base, 'passo(edPadraoCircular(e, ["k"], "O", 6, 360))')
    assert r["convergiu"]
    assert sum(1 for c in r["esboco"]["curvas"] if c["tipo"] == "circulo") == 6


@precisa_do_node
def test_rasgo_sai_com_tangentes_raios_iguais_e_area_certa():
    r = _node(_esboco(), "passo(edRasgo(e, [10, 0], [50, 0], 5))")
    assert r["convergiu"] and r["lacos"] == 1 and r["soltas"] == 0
    assert _area(r["esboco"]) == pytest.approx(40 * 10 + math.pi * 25, rel=1e-9)
    # os dois centros (4) e o raio (1): a tangente com ponta comum não deixa a ponta solta
    assert _livres(r["esboco"]) == 5


@precisa_do_node
def test_filete_tambem_prende_a_ponta_da_tangente():
    """A tangente de reta e arco com ponta comum é "raio em pé na reta": o filete não sobra solto."""
    esboco = _esboco(_ret("a", 0, 0, 100, 40))
    antes = _livres(esboco)
    r = _node(esboco, 'passo(edFilete(e, "a3", "5", {}))')
    # o filete troca um canto por um arco de raio cotado: some o grau do canto e nada sobra
    assert _livres(r["esboco"]) == antes


@precisa_do_node
def test_poligono_regular_de_seis_lados():
    r = _node(_esboco(), "passo(edPoligono(e, [20, 10], [30, 10], 6))")
    assert r["convergiu"] and r["lacos"] == 1 and len(r["novas"]) == 6
    assert _area(r["esboco"]) == pytest.approx(3 * math.sqrt(3) / 2 * 100, rel=1e-9)
    assert _livres(r["esboco"]) == 4  # centro, raio e giro
    r = _node(
        _esboco(), "r = edPoligono(e, [0, 0], [10, 0], 2)\nif (!r.erro) throw new Error('aceitou')"
    )


@precisa_do_node
def test_unir_dois_retangulos_que_se_cruzam_vira_um_t():
    esboco = _esboco(_ret("a", -50, -10, 50, 10), _ret("b", -10, -60, 10, 0))
    r = _node(esboco, "passo(edUnir(e))")
    assert r["convergiu"] and r["lacos"] == 1 and r["soltas"] == 0 and r["bifurcacoes"] == 0
    assert _area(r["esboco"]) == pytest.approx(100 * 20 + 20 * 50)
    assert not any(p.tipo == "cruzam" for p in _regioes(r["esboco"]).problemas)


@precisa_do_node
def test_unir_com_os_nomes_da_prancheta_nao_troca_as_restricoes():
    """Na prancheta as curvas se chamam c1, c2...: as novas não herdam as restrições das velhas."""
    esboco = _esboco(
        _ret("a", -50, -10, 50, 10), _ret("b", -10, -60, 10, 0), _ret("s", 80, 0, 90, 30)
    )
    nomes = {c["id"]: f"c{i}" for i, c in enumerate(esboco["curvas"], start=1)}
    for c in esboco["curvas"]:
        c["id"] = nomes[c["id"]]
    for r in esboco["restricoes"]:
        r["curvas"] = [nomes[c] for c in r["curvas"]]
    r = _node(esboco, "passo(edUnir(e))")
    assert r["convergiu"] and r["lacos"] == 2
    # a chapa solta, que não encosta em nada, fica com as curvas dela
    assert {"c9", "c10", "c11", "c12"} <= {c["id"] for c in r["esboco"]["curvas"]}
    assert _area(r["esboco"]) == pytest.approx(100 * 20 + 20 * 50 + 10 * 30)


@precisa_do_node
def test_unir_encostados_tira_a_borda_comum_e_guarda_o_furo():
    esboco = _esboco(_ret("a", 0, 0, 50, 20), _ret("b", 50, 5, 80, 15))
    esboco["pontos"]["k"] = [20, 10]
    esboco["curvas"].append({"id": "furo", "tipo": "circulo", "pontos": ["k"], "raio": 4})
    r = _node(esboco, "passo(edUnir(e))")
    assert r["convergiu"] and r["lacos"] == 2 and r["soltas"] == 0
    assert _area(r["esboco"]) == pytest.approx(50 * 20 + 30 * 10 - math.pi * 16)
    # o canto que estava na origem não fica preso nela
    assert "O" not in {p for c in r["esboco"]["curvas"] for p in c["pontos"]}


@precisa_do_node
def test_unir_com_circulo_e_recusar_o_que_nao_encosta():
    esboco = _esboco(_ret("a", 0, 0, 50, 20))
    esboco["pontos"]["k"] = [50, 10]
    esboco["curvas"].append({"id": "bola", "tipo": "circulo", "pontos": ["k"], "raio": 15})
    r = _node(esboco, "passo(edUnir(e))")
    sobra = 10 * math.sqrt(125) + 225 * math.asin(2 / 3)  # o pedaço do círculo dentro da chapa
    assert _area(r["esboco"]) == pytest.approx(1000 + math.pi * 225 - sobra, rel=1e-9)
    separados = _esboco(_ret("a", 0, 0, 10, 10), _ret("b", 20, 0, 30, 10))
    r = _node(separados, "r = edUnir(e)\nif (!r.erro) throw new Error('uniu')")


@precisa_do_node
def test_colar_e_girar_a_copia_guardam_a_forma():
    esboco = _esboco(_ret("a", 0, 0, 50, 20))
    esboco["cotas"].append(
        {
            "id": "d1",
            "tipo": "distancia",
            "pontos": ["a1", "a2"],
            "modo": "h",
            "sinal": 1,
            "expressao": "50",
            "lugar": [25, -5],
        }
    )
    todas = '["al0", "al1", "al2", "al3"]'
    r = _node(esboco, f"passo(edColar(e, edRecorte(e, {todas}), ([x, y]) => [x + 100, y]))")
    assert r["convergiu"] and r["lacos"] == 2 and len(r["esboco"]["cotas"]) == 2
    # girar 90° troca deitada e em pé (e a cota horizontal vira vertical); 30° vira paralelas,
    # perpendiculares e cota alinhada; 180° vira o sinal da cota: a peça copiada não deforma
    for graus in (90, 30, 180):
        r = _node(
            esboco,
            f"passo(edTransformar(e, {todas}, 100, 0, {graus}, edCentroDe(e, {todas}), true))",
        )
        assert r["convergiu"] and r["lacos"] == 2
        assert _area(r["esboco"]) == pytest.approx(2 * 50 * 20, rel=1e-9)
    # mover sem cópia leva a cota junto
    r = _node(esboco, f"passo(edTransformar(e, {todas}, 10, 5, 0, [0, 0], false))")
    assert r["esboco"]["pontos"]["a1"] == pytest.approx([10, 5])
    assert r["esboco"]["cotas"][0]["lugar"] == pytest.approx([35, 0])
