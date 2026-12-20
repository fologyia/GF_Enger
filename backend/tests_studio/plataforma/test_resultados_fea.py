"""Resultados do SolidWorks: leitura dos CSVs, medidas e verificações contra soluções conhecidas."""

from __future__ import annotations

import json
from base64 import b64decode
from pathlib import Path

import numpy as np
import pytest

from app.calculo.fea import (
    analise,
    campos,
    cena,
    entrada,
    leitura,
    malha,
    memorial,
    verificacoes,
)
from app.schemas import resultados_fea as s
from tests_studio import dados_fea as d


class _Guardados(dict[str, tuple[str, bytes]]):
    def por(self, nome: str, dados: bytes, **extra: object) -> s.ArquivoDoEstudo:
        sha = leitura.ler(nome, dados).meta.sha256
        self[sha] = (nome, dados)
        return s.ArquivoDoEstudo(sha256=sha, nome=nome, **extra)  # type: ignore[arg-type]


def _analisar(arquivos: _Guardados, *rodadas: s.Rodada, **estudo: object) -> s.ResultadoFea:
    return analise.analisar(s.EstudoFea(rodadas=list(rodadas), **estudo), arquivos.__getitem__)  # type: ignore[arg-type]


def _verificacao(r: s.ResultadoDaRodada, codigo: str) -> s.VerificacaoFea:
    return next(v for v in r.verificacoes if v.codigo == codigo)


MATERIAL = s.Material(fy_MPa=d.FY, fu_MPa=420, Et_MPa=d.ET, E_MPa=d.E_MPA, nu=d.NU)


# --------------------------------------------------------------------------- leitura


@pytest.mark.parametrize(("virgula", "unidade", "fator"), [(False, "N/mm^2 (MPa)", 1.0), (True, "N/m^2", 1e6), (False, "psi", 145.0377377)])
def test_le_os_dois_formatos_e_converte_a_unidade(virgula: bool, unidade: str, fator: float) -> None:
    xyz, vm = d.placa_com_furo()
    lido = leitura.ler("a.csv", d.csv(np.arange(len(vm)) + 1, xyz, vm * fator, virgula=virgula, unidade=unidade))
    assert lido.tabela is not None
    assert lido.tabela.colunas["tensao_vm"] == pytest.approx(vm, rel=1e-5)
    assert lido.tabela.xyz == pytest.approx(xyz, abs=1e-6)
    m = lido.meta
    assert (m.modelo, m.estudo, m.configuracao, m.etapa, m.tempo_s, m.analise, m.local) == (
        "peca", "Não linear 1", "Valor predeterminado", 13, 1, "nao_linear", "no")


def test_le_o_cabecalho_em_ingles_e_a_analise_linear() -> None:
    texto = ("Date: 10:00\nModel name: bracket\nStudy name: Static 1(-Default-)\nPlot type: Static nodal stress Stress1\n"
             "Result Type: von Mises\n\n\nNode ,Value (N/m^2) ,X (mm) ,Y (mm) ,Z (mm) ,Components\n"
             "1 ,1.5e+08 ,0 ,0 ,0 ,Body, left\n2 ,2.5e+08 ,1 ,0 ,0 ,Body, left\n")
    lido = leitura.ler("a.csv", texto.encode())
    assert lido.meta.analise == "linear" and lido.meta.etapa is None
    assert lido.meta.componentes == ["Body, left"]  # o nome do componente pode trazer vírgula
    assert lido.tabela is not None and list(lido.tabela.colunas["tensao_vm"]) == pytest.approx([150, 250])


@pytest.mark.parametrize(("resultado", "plotagem", "esperada"), [
    ("ESTRN", "Total Deformação Deformação1", "deformacao_total"), ("ESTRN", "Plástica Deformação Deformação2", "deformacao_plastica"),
    ("ESTRN", "Plastic Strain1", "deformacao_plastica"), ("FOS", "", "fos"), ("von Mises ", "", "tensao_vm"),
    ("P1 : 1° principal", "", "tensao_p1"), ("UX", "", "ux"), ("URES", "", "ures"), ("CP", "", "pressao_contato"), ("XYZ", "", "outra"),
])
def test_reconhece_a_grandeza(resultado: str, plotagem: str, esperada: str) -> None:
    assert leitura.grandeza(resultado, plotagem) == esperada


def test_recusa_com_o_motivo() -> None:
    xyz = d.grade(3, 3)
    with pytest.raises(leitura.ArquivoIlegivel, match="unidade de tensão"):
        leitura.ler("a.csv", d.csv(np.arange(9), xyz, np.ones(9), unidade=""))
    with pytest.raises(leitura.ArquivoIlegivel, match="linha de colunas"):
        leitura.ler("a.csv", b"a;b;c\n1;2;3\n")
    with pytest.raises(leitura.ArquivoIlegivel, match="vazio"):
        leitura.ler("a.csv", b"")


def test_no_de_duas_faces_conta_uma_vez() -> None:
    xyz = d.grade(3, 3)
    ids = np.arange(9) + 1
    dobro = d.csv(np.r_[ids, ids[:2]], np.r_[xyz, xyz[:2]], np.r_[np.ones(9), np.ones(2)])
    lido = leitura.ler("a.csv", dobro)
    assert lido.meta.n == 9 and "repetidas" in lido.meta.avisos[0]


# --------------------------------------------------------------------------- medidas


def test_faces_medidas_e_simetria_de_um_bloco() -> None:
    lateral = d.grade(12, 12)[:, [2, 0, 1]]
    xyz = np.r_[lateral, lateral + [137.0, 0, 0]]
    t = leitura.Tabela(ids=np.arange(len(xyz)), xyz=xyz, colunas={}, componentes=["c"], componente=np.zeros(len(xyz), dtype=int), local="no")
    v = np.r_[np.full(144, 100.0), np.full(144, 80.0)]
    faces = campos.descrever_faces(t, v, campos.faces_dos_pontos(xyz), {}, 90)
    assert [f.nome for f in faces] == ["Plano X = 0,00 mm", "Plano X = 137,00 mm"]
    assert [f.acima_fy_pct for f in faces] == [100, 0]
    boca = next(m for m in campos.medidas(xyz, faces, "Pontos") if m.tipo == "planos")
    assert boca.valor_mm == pytest.approx(137.0)
    x = next(x for x in campos.simetrias(t, v, piso=10) if x.eixo == "X")
    assert (x.plano_mm, x.diferenca_mediana_pct) == pytest.approx((68.5, 20.0))
    assert next(x for x in campos.simetrias(t, v, piso=10) if x.eixo == "Y").diferenca_mediana_pct == pytest.approx(0)


def test_zonas_separadas() -> None:
    xyz = d.grade(40, 4)
    v = np.where((xyz[:, 0] < 10) | (xyz[:, 0] > 70), 400.0, 100.0)
    t = leitura.Tabela(ids=np.arange(len(v)), xyz=xyz, colunas={}, componentes=[], componente=np.zeros(len(v), dtype=int), local="no")
    achadas, total = campos.zonas(t, v, 350, 3)
    assert len(achadas) == 2 and total == int((v > 350).sum()) == sum(z.n for z in achadas)


def test_stl_faces_e_nos() -> None:
    bloco = malha.ler_stl(d.stl(d.caixa((0, 0, 0), (40, 20, 10))))
    _, faces = malha.faces_da_superficie(bloco)
    assert len(bloco.vertices) == 8 and sorted(round(f.area or 0) for f in faces) == [200, 200, 400, 400, 800, 800]
    topo = d.grade(20, 10)
    topo[:, 2] = 10
    assert malha.encaixa(bloco, topo) == 1 and malha.encaixa(bloco, topo + [0, 0, 5]) == 0
    assert [f.id for f in malha.faces_dos_nos(bloco, topo)][0] == "0.00|0.00|1.00|10.0"
    # A mesma face tem o mesmo id com e sem o STL: o nome que o usuário deu não se perde.
    assert campos.faces_dos_pontos(topo)[0].id == "0.00|0.00|1.00|10.0"
    _, faces = malha.faces_da_superficie(malha.ler_stl(d.stl(d.cilindro(20, 50))))
    assert sorted(f.tipo for f in faces) == ["curva", "plana", "plana"]


def test_cor_da_superficie_nao_passa_dos_nos() -> None:
    bloco = malha.ler_stl(d.stl(d.caixa((0, 0, 0), (40, 20, 10))))
    nos = d.grade(21, 11)
    nos[:, 2] = 10
    sup, cor, _ = malha.superficie_colorida(bloco, nos, nos[:, 0] * 5)
    tem = np.isfinite(cor)
    assert cor[tem].max() <= 200 and np.abs(cor[tem] - 5 * sup.vertices[tem, 0]).max() < 12
    assert np.isnan(cor[sup.vertices[:, 2] < 1]).all()  # a face de baixo não tem nó: fica cinza


# --------------------------------------------------------------------------- verificações


def test_linear_com_furo_verifica_o_pico_e_o_fos() -> None:
    xyz, vm = d.placa_com_furo(sigma=60)
    ids = np.arange(len(vm)) + 1
    g = _Guardados()
    comum = {"etapa": None, "estudo": "Estático 1"}
    tensao = g.por("t.csv", d.csv(ids, xyz, vm, plotagem="Estático tensão nodal Tensão1", **comum))  # type: ignore[arg-type]
    fos = g.por("f.csv", d.csv(ids, xyz, np.minimum(d.FY / vm, 3), resultado="FOS", unidade="", plotagem="Fator de segurança1", **comum))  # type: ignore[arg-type]
    r = _analisar(g, s.Rodada(chave="a", analise="linear", arquivos=[tensao, fos]), material=MATERIAL).rodadas[0]
    assert r.tensao_maxima_MPa == pytest.approx(180, rel=1e-4)  # 3σ no bordo do furo
    assert r.fy_deduzido_MPa == pytest.approx(d.FY, rel=1e-4) and r.nos_saturados > 0
    e = _verificacao(r, "escoamento")
    assert e.status == "PASS" and e.utilizacao == pytest.approx(180 / (350 / 1.5), rel=1e-4)
    assert r.conclusao == "APROVADO"
    reprovado = _analisar(g, s.Rodada(chave="a", analise="linear", arquivos=[tensao, fos]), material=MATERIAL,
                          criterios=s.Criterios(fs_requerido=2)).rodadas[0]
    assert reprovado.conclusao == "REPROVADO"


def test_linear_leva_a_tensao_para_a_carga_nominal() -> None:
    xyz, vm = d.placa_com_furo(sigma=60)
    g = _Guardados()
    t = g.por("t.csv", d.csv(np.arange(len(vm)), xyz, vm, plotagem="Estático tensão nodal", etapa=None, estudo="Estático 1"))
    rodada = s.Rodada(chave="a", analise="linear", arquivos=[t], carga_nominal=20, etapas=[s.Etapa(carga=10, reacao=9.8)])
    r = _analisar(g, rodada, material=MATERIAL).rodadas[0]
    assert _verificacao(r, "escoamento").demanda == pytest.approx(360, rel=1e-4)
    assert _verificacao(r, "equilibrio").demanda == pytest.approx(2) and _verificacao(r, "equilibrio").status == "PASS"


def test_pico_so_no_fos_vale_na_verificacao() -> None:
    xyz, vm = d.placa_com_furo(sigma=60)
    ids = np.arange(len(vm)) + 1
    longe = np.hypot(xyz[:, 0], xyz[:, 1]) > 14
    g = _Guardados()
    t = g.por("t.csv", d.csv(ids[longe], xyz[longe], vm[longe], plotagem="Estático tensão nodal", etapa=None, estudo="Estático 1"))
    f = g.por("f.csv", d.csv(ids, xyz, np.minimum(d.FY / vm, 3), resultado="FOS", unidade="", plotagem="Fator de segurança1",
                             etapa=None, estudo="Estático 1", cabecalhos=("Distribuição do fator de segurança: Mín. FOS = 1.9",)))
    r = _analisar(g, s.Rodada(chave="a", analise="linear", arquivos=[t, f]), material=MATERIAL).rodadas[0]
    assert r.tensao_maxima_origem == "fos" and r.tensao_maxima_MPa == pytest.approx(180, rel=1e-3)
    assert _verificacao(r, "cobertura").status == "FAIL" and not _verificacao(r, "cobertura").obrigatoria
    assert "cobertura" in {p.codigo for p in r.pendencias}


def _barra(elastica: bool, maximo: float = 1200) -> tuple[_Guardados, list[s.ArquivoDoEstudo]]:
    xyz = d.grade(60, 10)
    imposta = np.interp(xyz[:, 0], [0, 118], [20, maximo])
    tensao, e = (imposta, imposta / d.RAZAO) if elastica else d.bilinear(imposta)
    g = _Guardados()
    ids = np.arange(len(xyz)) + 1
    return g, [g.por("t.csv", d.csv(ids, xyz, tensao)),
               g.por("e.csv", d.csv(ids, xyz + [0.1, 0.1, 0], e, resultado="ESTRN", unidade="", elemento=True, plotagem="Total Deformação Deformação1"))]


def test_nao_linear_que_escoa_e_aprovada() -> None:
    g, arquivos = _barra(elastica=False)
    rodada = s.Rodada(chave="a", arquivos=arquivos, carga_de_verificacao=30, etapas=[s.Etapa(etapa=13, carga=30)])
    r = _analisar(g, rodada, material=MATERIAL).rodadas[0]
    assert r.lei is not None and r.lei.comportamento == "elastoplastico"
    assert r.lei.razao_teorica_MPa == pytest.approx(d.RAZAO) and r.lei.E_aparente_MPa == pytest.approx(d.E_MPA, rel=0.02)
    assert _verificacao(r, "plastica").demanda == pytest.approx(100 * 1200 / d.RAZAO, rel=1e-4)
    assert r.conclusao == "APROVADO"
    menor = _analisar(g, rodada.model_copy(update={"carga_de_verificacao": 35}), material=MATERIAL).rodadas[0]
    assert menor.conclusao == "REPROVADO" and _verificacao(menor, "carga").status == "FAIL"


def test_nao_linear_com_resposta_elastica_acima_do_fy_fica_bloqueada() -> None:
    g, arquivos = _barra(elastica=True)
    r = _analisar(g, s.Rodada(chave="a", arquivos=arquivos, carga_de_verificacao=30, etapas=[s.Etapa(etapa=13, carga=30)]), material=MATERIAL)
    assert r.rodadas[0].lei is not None and r.rodadas[0].lei.comportamento == "elastico"
    assert r.conclusao == "BLOQUEADO" and "elástica" in r.resumo
    # Sem a deformação, a própria lei bilinear denuncia a tensão impossível.
    so_tensao = _analisar(g, s.Rodada(chave="a", arquivos=arquivos[:1]), material=MATERIAL)
    assert so_tensao.conclusao == "BLOQUEADO"


def test_material_diferente_do_estudo_bloqueia_a_nao_linear() -> None:
    xyz = d.grade(20, 10)
    tensao = np.linspace(50, 340, 200)
    g = _Guardados()
    ids = np.arange(200)
    arquivos = [g.por("t.csv", d.csv(ids, xyz, tensao)),
                g.por("f.csv", d.csv(ids, xyz, np.minimum(250 / tensao, 3), resultado="FOS", unidade="", plotagem="Fator de segurança1"))]
    r = _analisar(g, s.Rodada(chave="a", arquivos=arquivos), material=MATERIAL).rodadas[0]
    assert r.fy_deduzido_MPa == pytest.approx(250, rel=1e-3) and r.conclusao == "BLOQUEADO"


def test_alivio_exige_a_deformacao_plastica() -> None:
    g, arquivos = _barra(elastica=False)
    r = _analisar(g, s.Rodada(chave="a", arquivos=arquivos, etapas=[s.Etapa(etapa=13, fase="alivio")]), material=MATERIAL).rodadas[0]
    assert _verificacao(r, "plastica").status == "NOT_EVALUATED" and "Plástica" in _verificacao(r, "plastica").texto


def test_compara_malhas_so_com_modelo_e_carga_iguais() -> None:
    xyz, vm = d.placa_com_furo(sigma=60)
    g = _Guardados()
    comum = {"plotagem": "Estático tensão nodal", "etapa": None, "estudo": "Estático 1"}
    ids = np.arange(len(vm))
    a, b = (g.por(n, d.csv(ids, xyz, vm * k, **comum)) for n, k in (("a.csv", 1), ("b.csv", 1.03)))  # type: ignore[arg-type]
    r1 = s.Rodada(chave="a", modelo="peca", analise="linear", arquivos=[a], etapas=[s.Etapa(carga=10)])
    r2 = r1.model_copy(update={"chave": "b", "arquivos": [b]})
    r = _analisar(g, r1, r2, material=MATERIAL)
    assert r.comparacao[1].diferenca_pct == pytest.approx(3, rel=1e-3) and _verificacao(r.rodadas[0], "malha").status == "PASS"
    outra = _analisar(g, r1, r2.model_copy(update={"etapas": [s.Etapa(carga=12)]}), material=MATERIAL)
    assert outra.comparacao[1].motivo == "outra carga" and _verificacao(outra.rodadas[0], "malha").status == "NOT_EVALUATED"


def test_neuber_e_bilinear() -> None:
    sigma, plastica = verificacoes.neuber(MATERIAL, d.FY, 700)
    assert sigma * (sigma / d.E_MPA + plastica) == pytest.approx(700**2 / d.E_MPA, rel=1e-6)
    assert verificacoes.plastica_na_bilinear(MATERIAL, d.FY, 340) is None


# --------------------------------------------------------------------------- pacote da macro


def _pacote(g: _Guardados, estudo: s.EstudoFea | None = None, **opcoes: object) -> s.EstudoFea:
    metas = []
    for nome, dados in d.pacote_da_macro(**opcoes).items():  # type: ignore[arg-type]
        meta = leitura.ler(nome, dados).meta
        g[meta.sha256] = (nome, dados)
        metas.append(meta)
    novo, avisos = entrada.juntar(estudo or s.EstudoFea(), metas, g.__getitem__)
    assert not avisos
    return novo


def _com_cargas(estudo: s.EstudoFea) -> s.EstudoFea:
    rodada = estudo.rodadas[0].model_copy(deep=True)
    rodada.unidade_da_carga = "kN"
    for e, carga in zip(rodada.etapas, (20, 40, 0), strict=True):
        e.carga, e.fase = carga, "carga" if carga else "alivio"
    return estudo.model_copy(update={"rodadas": [rodada, *estudo.rodadas[1:]]})


def test_pacote_da_macro_preenche_material_malha_e_forcas() -> None:
    g = _Guardados()
    estudo = _com_cargas(_pacote(g))
    rodada = estudo.rodadas[0]
    assert (estudo.material.nome, estudo.material.fy_MPa, estudo.material.fu_MPa) == ("Aço de teste", pytest.approx(d.FY), pytest.approx(450))
    assert rodada.stl and rodada.malha == "315 nós e 160 elementos" and rodada.tamanho_do_elemento_mm == 5
    assert [e.etapa for e in rodada.etapas] == [1, 2, 3]

    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert r.etapa_avaliada == 2 and r.tensao_maxima_MPa == pytest.approx(200, rel=1e-5)
    # A reação do arquivo entra no equilíbrio sem ninguém digitar.
    assert _verificacao(r, "equilibrio").status == "PASS" and r.evolucao[1].reacao == pytest.approx(40, rel=1e-5)
    baixo, cima = (a for a in r.solver.apoios if a.etapa == 2)
    assert (baixo.parte_pct, cima.parte_pct) == (pytest.approx(75, rel=1e-4), pytest.approx(25, rel=1e-4))
    assert baixo.centro == pytest.approx((0, 0, 5), abs=1e-4) and baixo.forca_N[0] == pytest.approx(-30000, rel=1e-4)
    assert [c.parte_pct for c in r.solver.contatos if c.etapa == 2] == pytest.approx([60, 40], rel=1e-4)
    assert next(c for c in r.solver.conectores if c.etapa == 2).cortante_N == pytest.approx(20000, rel=1e-4)

    x = next(a for a in r.aberturas if a.distancia_mm == pytest.approx(100, abs=1e-3))
    assert x.variacao_mm == pytest.approx([100 * 100 / d.E_MPA, 200 * 100 / d.E_MPA, d.RESIDUAL_MM], rel=1e-4)
    assert r.mohr is not None and r.mohr.estado == "tracao" and r.mohr.p1 == pytest.approx(200, rel=1e-5)
    assert r.mohr.triaxialidade == pytest.approx(1 / 3, rel=1e-4) and r.mohr.cisalhamento_maximo == pytest.approx(100, rel=1e-5)


def test_dados_do_estudo_nao_apagam_o_que_o_usuario_escreveu() -> None:
    g = _Guardados()
    estudo = _pacote(g, s.EstudoFea(material=s.Material(nome="Meu aço", fy_MPa=300)))
    assert estudo.material.nome == "Meu aço" and estudo.material.fy_MPa == 300


def test_reacao_em_momento_fica_para_o_usuario() -> None:
    g = _Guardados()
    estudo = _com_cargas(_pacote(g))
    estudo.rodadas[0].unidade_da_carga = "kN·m"
    assert _verificacao(analise.analisar(estudo, g.__getitem__).rodadas[0], "equilibrio").status == "NOT_EVALUATED"


def test_estudo_sem_etapas_casa_com_a_etapa_um_dos_dados() -> None:
    ids = np.arange(40)
    g = _Guardados()
    a = g.por("a.csv", d.csv(ids, d.grade(8, 5), np.full(40, 50.0), etapa=None))
    b = g.por("f.csv", b"Dados do estudo do SolidWorks Simulation\nNome do modelo: peca\nreacao;1;;0;0;1.000,5;;;;;;;;\nconector;1;Pino;x;1;1;1\n")
    r = _analisar(g, s.Rodada(chave="a", arquivos=[a, b], unidade_da_carga="N", etapas=[s.Etapa(carga=1000)])).rodadas[0]
    assert r.etapa_avaliada is None and r.evolucao[0].reacao == pytest.approx(1000.5) and "Linha 4 (conector)" in r.avisos[0]


def test_planilha_de_forcas_vazia_e_recusada_com_o_motivo() -> None:
    with pytest.raises(leitura.ArquivoIlegivel, match="nenhuma linha"):
        leitura.ler("f.csv", b"Dados do estudo do SolidWorks Simulation\n# reacao;1;1;0;0;1\n")


def _reais(base64: str) -> np.ndarray:
    return np.frombuffer(b64decode(base64), dtype="<f4")


def test_cena_traz_a_deformada_e_a_diferenca_entre_rodadas() -> None:
    g = _Guardados()
    estudo = _pacote(g, _pacote(g), modelo="barra2", fator=1.1)
    a, b = (r.chave for r in estudo.rodadas)
    c = cena.montar(s.PedidoDeCampo(estudo=estudo, rodada=a, grandeza="tensao_vm", etapa=2), g.__getitem__)
    pontos, u = _reais(c.pontos).reshape(-1, 3), _reais(c.pontos_deslocamento).reshape(-1, 3)
    assert u[:, 0] == pytest.approx(200 / d.E_MPA * pontos[:, 0], abs=2e-4)
    assert len(_reais(c.deslocamento)) == len(_reais(c.vertices)) and len(_reais(c.contorno_deslocamento)) == len(_reais(c.contorno))
    assert len(c.apoios) == 2 and c.deslocamento_maximo_mm == pytest.approx(200 * 100 / d.E_MPA, rel=1e-2)

    pedido = s.PedidoDeCampo(estudo=estudo, rodada=b, grandeza="tensao_vm", etapa=2, comparar=s.ReferenciaDeCampo(rodada=a, etapa=2))
    c = cena.montar(pedido, g.__getitem__)
    assert (c.minimo, c.maximo) == (pytest.approx(20, rel=1e-4), pytest.approx(20, rel=1e-4))
    assert c.limite is None and c.diferenca_de.endswith("etapa 2") and c.sem_par == 0
    with pytest.raises(ValueError, match="não tem este campo"):
        cena.montar(pedido.model_copy(update={"comparar": s.ReferenciaDeCampo(rodada=a, etapa=9)}), g.__getitem__)


# --------------------------------------------------------------------------- arquivos reais (só neste computador)

_REAIS = Path(__file__).resolve().parents[2] / "tmp" / "fea_reais" / "esperado.json"


@pytest.mark.skipif(not _REAIS.is_file(), reason="os arquivos reais ficam só no computador do usuário")
def test_numeros_dos_arquivos_reais() -> None:
    esperado = json.loads(_REAIS.read_text(encoding="utf-8"))
    g = _Guardados()
    por_modelo: dict[str, list[s.ArquivoDoEstudo]] = {}
    for nome in esperado["arquivos"]:
        dados = (Path(esperado["pasta"]) / nome).read_bytes()
        por_modelo.setdefault(leitura.ler(nome, dados).meta.modelo, []).append(g.por(nome, dados))
    rodadas = [s.Rodada(chave=m, modelo=m, arquivos=a) for m, a in por_modelo.items()]
    resultado = _analisar(g, *rodadas, material=MATERIAL)
    for r in resultado.rodadas:
        alvo = esperado["rodadas"][r.chave]
        assert r.conclusao == alvo["conclusao"]
        for c in r.campos:
            for chave, valor in alvo["campos"][c.grandeza].items():
                assert getattr(c.estatistica, chave) == pytest.approx(valor, rel=1e-3), (r.chave, c.grandeza, chave)
        for chave, valor in alvo["medidas"].items():
            assert getattr(r, chave) == pytest.approx(valor, rel=2e-3), (r.chave, chave)
        assert len(r.zonas) == alvo["zonas"] and r.pico is not None and r.pico.id == alvo["no_do_pico"]
        for eixo, valor in alvo["simetria"].items():
            assert next(x for x in r.simetria if x.eixo == eixo).diferenca_mediana_pct == pytest.approx(valor, abs=1)
        for valor in alvo["planos_mm"]:
            assert any(abs(m.valor_mm - valor) < 0.01 for m in r.medidas)


def test_fator_de_seguranca_mostra_o_valor_medido_contra_o_requerido() -> None:
    v = verificacoes.fator_de_seguranca(1.11, 1.5, 0, 10, None, obrigatoria=True)
    assert (v.status, v.demanda, v.capacidade) == ("FAIL", 1.11, 1.5)
    assert v.utilizacao == pytest.approx(1.5 / 1.11)


def test_figura_do_word_fica_na_pagina_da_legenda() -> None:
    from io import BytesIO

    from docx import Document

    g = _Guardados()
    estudo = _com_cargas(_pacote(g))
    doc = Document(BytesIO(memorial.word(estudo, analise.analisar(estudo, g.__getitem__), g.__getitem__)))
    figuras = [p for p in doc.paragraphs if p._p.xpath(".//w:drawing")]
    assert figuras and all(p.paragraph_format.keep_with_next for p in figuras)
