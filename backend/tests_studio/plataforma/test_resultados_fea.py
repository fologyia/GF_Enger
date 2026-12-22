"""Resultados do SolidWorks: leitura dos CSVs, medidas e verificações contra soluções conhecidas."""

from __future__ import annotations

import json
from base64 import b64decode
from collections.abc import Callable
from io import BytesIO
from pathlib import Path

import numpy as np
import pytest
from docx import Document

from app.calculo.fea import (
    analise,
    campos,
    cena,
    convergencia,
    criterios,
    entrada,
    historico,
    leitura,
    linearizacao,
    malha,
    memorial,
    parecer,
    verificacoes,
)
from app.schemas import resultados_fea as s
from tests_studio import dados_fea as d


class _Guardados(dict[str, tuple[str, bytes]]):
    def por(self, nome: str, dados: bytes, **extra: object) -> s.ArquivoDoEstudo:
        sha = leitura.ler(nome, dados).meta.sha256
        self[sha] = (nome, dados)
        return s.ArquivoDoEstudo(sha256=sha, nome=nome, **extra)  # type: ignore[arg-type]


def _escopo(*modos: s.ModoDeFalha, peca: str = "Chave de contra-aperto") -> s.EscopoDoEstudo:
    """Escopo de teste: o limite plástico adotado com justificativa, para a não linear poder decidir."""
    return s.EscopoDoEstudo(peca=peca, uso="Teste do programa", modos=list(modos), justificativa_plastica="Limite de 5 % adotado no teste")


def _analisar(arquivos: _Guardados, *rodadas: s.Rodada, **estudo: object) -> s.ResultadoFea:
    if "escopo" not in estudo:
        estudo["escopo"] = _escopo("elastico" if all(r.analise == "linear" for r in rodadas) else "plastico")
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


def _barra(elastica: bool, maximo: float = 1200, deformacao: tuple[str, float] = ("", 1.0)) -> tuple[_Guardados, list[s.ArquivoDoEstudo]]:
    xyz = d.grade(60, 10)
    imposta = np.interp(xyz[:, 0], [0, 118], [20, maximo])
    tensao, e = (imposta, imposta / d.RAZAO) if elastica else d.bilinear(imposta)
    g = _Guardados()
    ids = np.arange(len(xyz)) + 1
    unidade, fator = deformacao
    return g, [g.por("t.csv", d.csv(ids, xyz, tensao)),
               g.por("e.csv", d.csv(ids, xyz + [0.1, 0.1, 0], e * fator, resultado="ESTRN", unidade=unidade, elemento=True,
                                    plotagem="Total Deformação Deformação1"))]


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


def test_alivio_limita_a_plastica_pela_total_e_pela_tensao() -> None:
    g, arquivos = _barra(elastica=False)
    r = _analisar(g, s.Rodada(chave="a", arquivos=arquivos, etapas=[s.Etapa(etapa=13, fase="alivio")]), material=MATERIAL).rodadas[0]
    maxima = 100 * (1200 / d.RAZAO + r.tensao_maxima_MPa / d.RAZAO)  # type: ignore[operator]
    assert _verificacao(r, "plastica").status == "PASS" and _verificacao(r, "plastica").demanda == pytest.approx(maxima, rel=1e-3)
    sem_tensao = _analisar(g, s.Rodada(chave="a", arquivos=arquivos[1:], etapas=[s.Etapa(etapa=13, fase="alivio")]), material=MATERIAL).rodadas[0]
    assert _verificacao(sem_tensao, "plastica").status == "NOT_EVALUATED" and "Plástica" in _verificacao(sem_tensao, "plastica").texto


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
    assert rodada.stl and rodada.malha == "315 nós e 160 elementos." and rodada.tamanho_do_elemento_mm == 5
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


# --------------------------------------------------------------------------- pacote com peças e ciclos


def _ciclos(**opcoes: float) -> tuple[_Guardados, s.EstudoFea, s.ResultadoDaRodada]:
    g, metas = _Guardados(), []
    for nome, dados in d.pacote_de_ciclos(**opcoes).items():
        meta = leitura.ler(nome, dados).meta
        g[meta.sha256] = (nome, dados)
        metas.append(meta)
    estudo, avisos = entrada.juntar(s.EstudoFea(), metas, g.__getitem__)
    assert not avisos
    estudo.escopo = _escopo("plastico")
    for r in estudo.rodadas:
        for p in r.pecas:
            p.justificativa = "" if p.verificar else "Modelada como elástica; transmite o torque à chave."
    return g, estudo, analise.analisar(estudo, g.__getitem__).rodadas[0]


def test_estudo_se_preenche_com_o_que_a_macro_le() -> None:
    _, estudo, _ = _ciclos()
    r = estudo.rodadas[0]
    assert (r.unidade_da_carga, r.carga_nominal, r.carga_de_verificacao) == ("kN·m", 1, 1)
    assert [(e.carga, e.fase) for e in r.etapas] == [(0.5, "carga"), (1, "carga"), (0, "alivio"), (1, "carga"), (0, "alivio")]
    assert [(p.nome, p.elastica, p.verificar, p.material.fy_MPa) for p in r.pecas] == [
        ("Chave-1", False, True, pytest.approx(350)), ("Porca-1", True, False, pytest.approx(710))]
    assert estudo.material.nome == "Aço A" and r.tamanho_do_elemento_mm == 5
    assert "torque de 1 kN·m em Porca-1" in r.descricao_da_carga and "0 → 100 → 0 → 100 → 0 %" in r.descricao_da_carga
    assert "Fixo-1: geometria fixa" in r.vinculos and "atrito 0,2" in r.contato and "grandes deslocamentos ligados" in r.malha


def test_o_que_o_usuario_digitou_fica() -> None:
    g, estudo, _ = _ciclos()
    r = estudo.rodadas[0]
    r.etapas[0].carga, r.carga_nominal, r.vinculos = 0.4, 0.9, "meus vínculos"
    metas = [leitura.ler(*g[a.sha256]).meta for a in r.arquivos]
    de_novo, _ = entrada.juntar(estudo, metas, g.__getitem__)
    x = de_novo.rodadas[0]
    assert (x.etapas[0].carga, x.carga_nominal, x.vinculos) == (0.4, 0.9, "meus vínculos")


def test_rampa_e_ciclos_com_resposta_conhecida() -> None:
    _, _, r = _ciclos()
    assert r.etapa_avaliada in (2, 4) and r.pico is not None and r.pico.componente == "Chave-1"
    assert _verificacao(r, "plastica").status == "PASS" and _verificacao(r, "plastica").demanda == pytest.approx(100 * (0.0102 + r.pico.valor / d.RAZAO), rel=1e-3)
    # A reação radial da porca não entra no torque: o momento em torno do eixo bate com a carga.
    assert _verificacao(r, "equilibrio").demanda == pytest.approx(0, abs=1e-6)
    assert _verificacao(r, "inicio").capacidade == pytest.approx(0.5 * 350 / r.pecas[0].tensao_MPa[0], rel=1e-4)  # type: ignore[operator]
    assert [(c.pico, c.alivio) for c in r.ciclos] == [(2, 3), (4, 5)]
    assert [c.faixa_de_deformacao_pct for c in r.ciclos] == pytest.approx([0.15, 0.16], rel=1e-4)
    assert _verificacao(r, "acomodacao").status == "PASS" and _verificacao(r, "sem_carga").status == "PASS"
    assert _verificacao(r, "vinculo").status == "PASS" and _verificacao(r, "qualidade").status == "PASS"
    assert r.conclusao == "APROVADO" and "deformacao_ex" not in {c.grandeza for c in r.campos}


def test_deformacao_que_cresce_a_cada_ciclo_vira_alerta() -> None:
    _, _, r = _ciclos(residual=0.02)
    v = _verificacao(r, "acomodacao")
    assert v.status == "FAIL" and not v.obrigatoria and v.demanda == pytest.approx(100 * (0.02 / 0.0085 - 1), rel=1e-3)
    assert _verificacao(r, "faixa").status == "FAIL"  # Δε de 0,98 % passa de 2·fy/(3G)


def test_regime_separa_quem_acomodou_de_quem_soma_deformacao(monkeypatch: pytest.MonkeyPatch) -> None:
    g, estudo, r = _ciclos()
    assert r.regime is not None and (r.regime.picos, r.regime.alivios) == ((2, 4), (3, 5))
    assert [(p.nome, p.acomodou_pct, p.acumula_pct) for p in r.regime.pecas] == [("Chave-1", 100, 0)]  # a porca elástica não entra
    assert _verificacao(r, "segunda_subida").status == "PASS"
    c = r.ciclos[0]
    assert (c.ponto_no_pico_pct, c.ponto_voltou_pct, c.ponto_ficou_pct) == pytest.approx((1.0, 0.15, 0.85), rel=1e-4)
    cena_ = cena.montar(s.PedidoDeCampo(estudo=estudo, rodada=estudo.rodadas[0].chave, grandeza="regime", etapa=5), g.__getitem__)
    cores = np.frombuffer(b64decode(cena_.valores), "<f4")
    assert cena_.superficie == "stl" and set(cores.tolist()) == {0.0, 1.0}  # sem meio-termo na divisa das peças
    tri = np.frombuffer(b64decode(cena_.triangulos), "<u4").reshape(-1, 3)
    assert (cores[tri] == cores[tri][:, :1]).all()  # cada triângulo tem uma classe só
    assert len(cores) < 1.2 * (tri.max() + 1) and len(cores) < 3 * len(tri) / 2  # dentro da mancha, vértices partilhados

    soma = _ciclos(residual=0.02)[2]
    assert soma.regime is not None and soma.regime.pecas[0].acumula_pct == 100
    v = _verificacao(soma, "segunda_subida")
    assert v.status == "FAIL" and not v.obrigatoria

    monkeypatch.setattr(d, "CICLOS", (*d.CICLOS[:2], (2.0, 0.0, 120.0, 0.005), *d.CICLOS[3:]))
    alterna = _ciclos(residual=0.005)[2]
    assert alterna.regime is not None and alterna.regime.pecas[0].alterna_pct == 100


def test_vinculo_que_empurra_bloqueia_a_conclusao() -> None:
    _, _, r = _ciclos(imposto_mm=1.0, porca_sem_carga=2000.0)
    assert "1,000 mm na direção radial" in _verificacao(r, "vinculo").substituicao
    assert "Porca-1: 2.000 MPa" in _verificacao(r, "sem_carga").substituicao
    assert r.conclusao == "BLOQUEADO" and "ponha zero no vínculo" in r.bloqueios[0] and "declare e justifique" in r.bloqueios[0]


def test_sem_o_pico_da_carga_nada_se_conclui_da_subida_nem_do_alivio() -> None:
    """Só o começo da subida e a última etapa: a última não é o alívio da primeira, e "não escoa" não se sustenta."""
    g, metas = _Guardados(), []
    for nome, dados in d.pacote_de_ciclos(imposto_mm=1.0).items():
        if any(f"etapa-{k}" in nome for k in (2, 3, 4)):
            continue
        g[(meta := leitura.ler(nome, dados).meta).sha256] = (nome, dados)
        metas.append(meta)
    estudo, _ = entrada.juntar(s.EstudoFea(), metas, g.__getitem__)
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert r.ciclos == []
    assert [_verificacao(r, c).status for c in ("carga", "inicio", "sem_carga")] == ["NOT_EVALUATED"] * 3
    assert r.conclusao == "BLOQUEADO" and "da nominal) não está nos arquivos" in r.bloqueios[0] and "só as etapas 1 e 5" in r.bloqueios[0]
    assert "ponha zero" in r.bloqueios[1]


def test_ciclos_exigidos_decidem_a_conclusao() -> None:
    g, estudo, _ = _ciclos(residual=0.02)
    estudo.criterios.ciclos_exigidos = 100_000
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    # A vida estimada é indicador: falha, mas não reprova nem encerra a fadiga.
    assert _verificacao(r, "baixo_ciclo").status == "FAIL" and not _verificacao(r, "baixo_ciclo").obrigatoria and r.conclusao == "APROVADO"
    estudo.escopo.modos.append("fadiga")
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert _verificacao(r, "fadiga").status == "NOT_EVALUATED" and r.conclusao == "INCOMPLETO"
    estudo.escopo.fadiga = "nao_atende"
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert r.conclusao == "REPROVADO" and r.governa == "fadiga"


def test_vida_da_lei_uniforme_fecha_na_propria_equacao() -> None:
    n = historico.vida(MATERIAL, 0.01)
    assert n is not None and n == pytest.approx(n)
    amplitude = 1.5 * 420 / d.E_MPA * (2 * n) ** -0.087 + 0.59 * (2 * n) ** -0.58
    assert amplitude == pytest.approx(0.005, rel=1e-6)
    assert historico.vida(MATERIAL, 1e-5) == historico.VIDA_MAXIMA


def test_tyz_repetido_volta_pelas_principais() -> None:
    g, estudo, _ = _ciclos()
    c = analise.abrir(estudo.rodadas[0], g.__getitem__)
    assert c.campo("tensao_tyz", 2).valores == pytest.approx(10, rel=1e-3)  # type: ignore[union-attr]


def test_deformacao_toda_zerada_e_falta_de_dado() -> None:
    texto = "Nome do modelo: a\nNome do estudo: NL(-D-)\nEtapa da plotagem: 1   tempo : 1\nTipo de resultado: varios\n\nNo;VON (N/m^2);ESTRN;X (mm);Y (mm);Z (mm)\n"
    texto += "".join(f"{i};{i}E+06;0;{i};0;0\n" for i in range(1, 6))
    lido = leitura.ler("a.csv", texto.encode())
    assert [c.grandeza for c in lido.meta.colunas] == ["tensao_vm"] and "zerada" in lido.meta.avisos[0]


def test_superficie_com_rasgos_avisa_e_a_inteira_nao() -> None:
    g, estudo, r = _ciclos()
    inteira = malha.ler_stl(g[estudo.rodadas[0].stl or ""][1])
    assert malha.arestas_soltas_pct(inteira) == 0 and analise.SUPERFICIE_COM_RASGOS not in r.avisos
    furada = malha.Superficie(inteira.vertices, inteira.triangulos[::2])
    assert malha.arestas_soltas_pct(furada) > analise.ARESTAS_SOLTAS_PCT


def test_cena_mostra_so_a_peca_pedida_e_a_escala_ignora_a_auxiliar() -> None:
    g, estudo, _ = _ciclos()
    pedido = s.PedidoDeCampo(estudo=estudo, rodada=estudo.rodadas[0].chave, grandeza="tensao_vm", etapa=2)
    tudo = cena.montar(pedido, g.__getitem__)
    assert tudo.pecas == ["Chave-1", "Porca-1"] and tudo.maximo < 400 and tudo.pico.componente == "Chave-1"
    assert _reais(tudo.vertices).reshape(-1, 3)[:, 0].max() == 120 and np.isfinite(_reais(tudo.valores)).all()
    chave = cena.montar(pedido.model_copy(update={"pecas": ["Chave-1"]}), g.__getitem__)
    assert _reais(chave.vertices).reshape(-1, 3)[:, 0].max() == 100
    porca = cena.montar(pedido.model_copy(update={"pecas": ["Porca-1"]}), g.__getitem__)
    assert porca.maximo > 900


def test_memorial_de_ciclos_fica_curto() -> None:
    from io import BytesIO

    from docx import Document

    g, estudo, _ = _ciclos()
    doc = Document(BytesIO(memorial.word(estudo, analise.analisar(estudo, g.__getitem__), g.__getitem__)))
    textos = [p.text for p in doc.paragraphs]
    assert any("Subida da carga e ciclos" in x for x in textos) and any("Resultado por peça" in x for x in textos)
    assert sum(len(t.rows) for t in doc.tables) < 300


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


def test_cena_nao_repete_a_forma_que_a_tela_ja_tem_e_so_manda_deslocamento_se_pedido() -> None:
    g = _Guardados()
    estudo = _pacote(g)
    chave = estudo.rodadas[0].chave
    primeira = cena.montar(s.PedidoDeCampo(estudo=estudo, rodada=chave, grandeza="tensao_vm", etapa=2), g.__getitem__)
    assert primeira.geometria and not primeira.geometria_repetida and primeira.vertices and primeira.deslocamento

    pedido = s.PedidoDeCampo(estudo=estudo, rodada=chave, grandeza="ures", etapa=2, geometrias=[primeira.geometria], com_deslocamento=False)
    outra = cena.montar(pedido, g.__getitem__)
    assert outra.geometria == primeira.geometria and outra.geometria_repetida
    assert outra.vertices == outra.triangulos == outra.faces == outra.contorno == "" and not outra.nomes_das_faces
    assert outra.valores and len(_reais(outra.valores)) == len(_reais(primeira.vertices)) // 3
    assert outra.deslocamento == outra.pontos_deslocamento == "" and outra.deslocamento_maximo_mm == primeira.deslocamento_maximo_mm

    # Outro nome de face muda a forma: ela vai de novo, com o nome novo.
    face = primeira.faces_dos_pontos[0].id
    renomeado = estudo.model_copy(update={"nomes_das_faces": {f"{chave}:{face}": "Raiz R20"}})
    nova = cena.montar(pedido.model_copy(update={"estudo": renomeado}), g.__getitem__)
    assert not nova.geometria_repetida and nova.geometria != primeira.geometria and "Raiz R20" in nova.nomes_das_faces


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


@pytest.mark.parametrize(("textos", "esperado"), [
    (["1,5", " 2,25E+03", "-3,1E-05"], [1.5, 2250.0, -3.1e-05]),
    (["1.234,5", "2,0"], [1234.5, 2.0]),
    (["1.5", "2e3", " 7 "], [1.5, 2000.0, 7.0]),
    (["4,0", "", None, "abc"], [4.0, np.nan, np.nan, np.nan]),
])
def test_numeros_com_virgula_ponto_e_vazios(textos: list[str | None], esperado: list[float]) -> None:
    import pandas as pd

    from app.calculo.fea.leitura import _numerica

    assert _numerica(pd.Series(textos)) == pytest.approx(esperado, nan_ok=True)


def test_uso_acima_de_999_pct_nao_mostra_o_numero() -> None:
    assert verificacoes.uso(None) == "—"
    assert verificacoes.uso(1.26) == "126\u00a0%"
    assert verificacoes.uso(19.54) == "> 999\u00a0%"


# --------------------------------------------------------------------------- critérios do projeto (C1 a C7)

#: Nós 1 (x = 0) e 151 (x = 100) da Chave: a deformação uniforme em X abre o par em 100·εx.
_BOCA = s.ParDeNos(nome="Boca", e=1, d=151)


def _com_criterios(**projeto: object) -> tuple[_Guardados, s.EstudoFea, s.ResultadoDaRodada]:
    g, estudo, _ = _ciclos(**{k: projeto.pop(k) for k in ("residual",) if k in projeto})  # type: ignore[arg-type]
    estudo = estudo.model_copy(update={"projeto": s.CriteriosDoProjeto(usar=True, pares=[_BOCA], **projeto)})  # type: ignore[arg-type]
    return g, estudo, analise.analisar(estudo, g.__getitem__).rodadas[0]


def test_criterios_do_projeto_medem_a_boca_pelo_par_de_nos() -> None:
    _, _, r = _com_criterios(entre_cantos_mm=157.6, boca_inicial_mm=137, prototipo="atende")
    (a,) = r.aberturas_da_boca
    deformacao = [x[3] for x in d.CICLOS]
    assert a.distancia_mm == pytest.approx(100) and a.abertura_mm == pytest.approx([100 * e for e in deformacao], rel=1e-6)
    c1, c2, c5 = (_verificacao(r, x) for x in ("c1", "c2", "c5"))
    assert c1.status == "PASS" and c1.demanda == pytest.approx(100 * (0.0086 - 0.0085), rel=1e-6)
    assert c2.status == "PASS" and c2.demanda == pytest.approx(0.86, rel=1e-6)
    # O pior pico da nominal decide: 1,02 mm na segunda subida.
    assert c5.status == "PASS" and c5.capacidade == pytest.approx(20.6 / 1.02, rel=1e-6)
    assert _verificacao(r, "c4").status == "NOT_APPLICABLE" and _verificacao(r, "c7").demanda == pytest.approx(0, abs=1e-6)
    c6 = _verificacao(r, "c6")
    assert c6.status == "PASS" and not c6.obrigatoria


def test_c1_e_c2_reprovam_a_boca_que_nao_volta() -> None:
    _, _, r = _com_criterios(residual=0.04)
    assert _verificacao(r, "c1").status == "FAIL" and _verificacao(r, "c1").demanda == pytest.approx(100 * (0.04 - 0.0085), rel=1e-6)
    assert _verificacao(r, "c2").status == "FAIL" and _verificacao(r, "c2").demanda == pytest.approx(4.0, rel=1e-6)
    assert r.conclusao == "REPROVADO"


def test_c3_cruza_a_reta_de_metade_da_rigidez_inicial() -> None:
    _, _, r = _com_criterios()
    a1, a2 = 100 * d.CICLOS[0][3], 100 * d.CICLOS[1][3]
    k0 = 0.5 / a1
    folga1, folga2 = 0.5 - 0.5 * k0 * a1, 1.0 - 0.5 * k0 * a2
    esperado = 0.5 + 0.5 * folga1 / (folga1 - folga2)
    assert r.tes is not None and r.tes.rigidez == pytest.approx(k0, rel=1e-6) and r.tes.carga_tes == pytest.approx(esperado, rel=1e-6)
    c3 = _verificacao(r, "c3")
    assert c3.status == "FAIL" and c3.capacidade == pytest.approx(esperado, rel=1e-6) and r.conclusao == "REPROVADO"
    # Sem cruzar até a sobrecarga pedida, atende; a sobrecarga acima da subida fica sem avaliar.
    _, _, baixo = _com_criterios(sobrecarga=0.55)
    assert _verificacao(baixo, "c3").status == "PASS"
    _, _, alto = _com_criterios(sobrecarga=2)
    assert _verificacao(alto, "c3").status == "FAIL"


def test_c3_sem_cruzar_pede_a_rampa_ate_a_sobrecarga() -> None:
    r = s.ResultadoDaRodada(chave="a", nome="a", analise="nao_linear", evolucao=[
        s.PontoDaEvolucao(etapa=e, tempo_s=e, carga=c, fase="carga", valores={}) for e, c in ((1, 10.0), (2, 20.0))])
    r.aberturas_da_boca = [s.AberturaDoPar(nome="P", e=1, d=2, distancia_mm=137, etapas=[1, 2], abertura_mm=[0.1, 0.2])]
    r.tes = criterios.curva_tes(r, None)
    assert r.tes is not None and r.tes.carga_tes is None and r.tes.rigidez == pytest.approx(100)
    v = criterios.sobrecarga(r, 34.5, "kN·m")
    assert v.status == "NOT_EVALUATED" and "até 34,50 kN·m" in v.texto
    assert criterios.sobrecarga(r, 20, "kN·m").status == "PASS"


def test_c4_refaz_as_taxas_do_pino_do_memorial_rev_c() -> None:
    """P1/J2 do memorial: V = 31,78 kN, N = −11,58 kN e M = 1,042 kN·m na nominal; γq = 1,5 dá 0,65, 0,26 e 0,87."""
    r = s.ResultadoDaRodada(chave="a", nome="a", analise="nao_linear", evolucao=[
        s.PontoDaEvolucao(etapa=e, tempo_s=e, carga=c, fase="carga", valores={}) for e, c in ((1, 23.0), (2, 34.5))])
    r.solver.conectores = [s.ConectorDoEstudo(etapa=1, nome="Conector de pino-1", cortante_N=31780, axial_N=-11580, fletor_Nm=1042, torque_Nm=0),
                           s.ConectorDoEstudo(etapa=1, nome="Mola-1", cortante_N=9e9, axial_N=0, fletor_Nm=0, torque_Nm=0)]
    projeto = s.CriteriosDoProjeto(usar=True, pino_diametro_mm=40, pino_fy_MPa=350)
    (p,) = r.pinos = criterios.pinos(r, projeto, None, 23.0)
    assert p.fator == pytest.approx(1.5) and (p.flexao, p.cisalhamento, p.combinada) == (
        pytest.approx(1.563 / 2.399, abs=1e-3), pytest.approx(47.67 / 179.9, abs=1e-3), pytest.approx(276.8 / 318.2, abs=2e-3))
    v = criterios.verificar_pinos(r, projeto, None)
    assert v.status == "PASS" and v.demanda == pytest.approx(p.combinada)


@pytest.mark.parametrize(("boca", "giro"), [(137.0, 0.38), (139.8, 2.51), (140.0, 2.66), (141.12, 3.56)])
def test_giro_livre_da_porca_como_no_memorial(boca: float, giro: float) -> None:
    assert criterios.giro_livre(boca, 157.6) == pytest.approx(giro, abs=0.01)


def test_criterios_sem_par_de_nos_ficam_sem_avaliar_e_desligados_nao_aparecem() -> None:
    g, estudo, r = _com_criterios()
    sem = estudo.model_copy(update={"projeto": s.CriteriosDoProjeto(usar=True)})
    x = analise.analisar(sem, g.__getitem__).rodadas[0]
    assert all(_verificacao(x, c).status == "NOT_EVALUATED" for c in ("c1", "c2", "c3", "c5")) and x.conclusao == "INCOMPLETO"
    desligado = estudo.model_copy(update={"projeto": s.CriteriosDoProjeto(pares=[_BOCA])})
    y = analise.analisar(desligado, g.__getitem__).rodadas[0]
    assert not any(v.codigo in criterios.TITULOS for v in y.verificacoes) and not y.aberturas_da_boca and y.conclusao == "APROVADO"


def test_memorial_traz_o_capitulo_dos_criterios() -> None:
    from io import BytesIO

    from docx import Document

    g, estudo, _ = _com_criterios(entre_cantos_mm=157.6, boca_inicial_mm=137)
    doc = Document(BytesIO(memorial.word(estudo, analise.analisar(estudo, g.__getitem__), g.__getitem__)))
    assert any("Critérios do projeto" in p.text for p in doc.paragraphs)
    celulas = {c.text for t in doc.tables for linha in t.rows for c in linha.cells}
    assert {"C1 · Acomodação", "C3 · Sobrecarga (TES)", "Limite do C5", "0,38°"} <= celulas


# --------------------------------------------------------------------------- linearização na espessura


def _placa(tensor: object, nos_no_meio: bool = True) -> tuple[leitura.Tabela, np.ndarray]:
    """Placa de 20 mm em Z com nós a cada 1 mm; ``tensor(u)`` dá [xx, yy, zz, xy, yz, xz] com u = 2z/t − 1."""
    x, y, z = np.meshgrid(np.arange(-4.0, 5), np.arange(-4.0, 5), np.arange(0.0, 21), indexing="ij")
    xyz = np.c_[x.ravel(), y.ravel(), z.ravel()]
    if not nos_no_meio:
        xyz = xyz[(xyz[:, 2] <= 1) | (xyz[:, 2] >= 19)]
    valores = np.array([tensor(2 * p[2] / 20 - 1) for p in xyz])  # type: ignore[operator]
    ids = np.arange(1, len(xyz) + 1)
    return leitura.Tabela(ids=ids, xyz=xyz, colunas={}, componentes=[], componente=np.zeros(len(ids), dtype=np.int64), local="no"), valores


def _linha(t: leitura.Tabela) -> s.LinhaNaEspessura:
    def no(p: tuple[float, float, float]) -> int:
        return int(t.ids[int(np.argmin(np.linalg.norm(t.xyz - np.array(p), axis=1)))])

    return s.LinhaNaEspessura(inicio=no((0, 0, 0)), fim=no((0, 0, 20)))


def test_linearizacao_separa_membrana_flexao_e_pico() -> None:
    """σxx = 100 − 50·u + 40·P2(u): membrana 100, flexão 50 e pico 40 nas faces (P2 não tem média nem momento)."""
    t, v = _placa(lambda u: [100 - 50 * u + 40 * (3 * u * u - 1) / 2, 0, 30 * u, 0, 0, 0])
    x = linearizacao.linearizar(_linha(t), "L", 1, t, v)
    assert x.avaliada and x.espessura_mm == pytest.approx(20) and x.cobertura_pct == 100
    # σzz, na direção da linha, entra na membrana (média zero) mas não flete.
    assert x.membrana_MPa == pytest.approx(100, rel=2e-3) and x.flexao_MPa == pytest.approx(50, rel=2e-3)
    assert x.membrana_flexao_MPa == pytest.approx(150, rel=2e-3)
    assert x.pico_MPa == pytest.approx(float(np.sqrt(40**2 + 30**2 - 40 * -30)), rel=5e-3)
    assert x.total_max_MPa == pytest.approx(float(np.sqrt(190**2 + 30**2 + 190 * 30)), rel=5e-3)


def test_linearizacao_sem_nos_no_interior_nao_conclui() -> None:
    t, v = _placa(lambda u: [100, 0, 0, 0, 0, 0], nos_no_meio=False)
    x = linearizacao.linearizar(_linha(t), "L", 34, t, v)
    assert not x.avaliada and x.cobertura_pct < 90 and "P;I34" in x.motivo


def test_linearizacao_entra_como_alerta_e_no_memorial() -> None:
    from io import BytesIO

    from docx import Document

    g, estudo, _ = _ciclos()
    # Chave-1: 11 × 5 × 3 nós (x de 0 a 100, y de 0 a 20, z de 0 a 10); a linha atravessa Y no meio.
    estudo = estudo.model_copy(update={"linhas": [s.LinhaNaEspessura(nome="Meio", inicio=1 + 5 * 15 + 1, fim=1 + 5 * 15 + 4 * 3 + 1, etapa=2)]})
    resultado = analise.analisar(estudo, g.__getitem__)
    (x,) = resultado.rodadas[0].linearizacoes
    assert x.avaliada and x.espessura_mm == pytest.approx(20) and x.etapa == 2
    # Tensão uniforme: tudo é membrana.
    assert x.flexao_MPa == pytest.approx(0, abs=1e-6) and x.membrana_MPa == pytest.approx(x.total_max_MPa, rel=1e-6)
    v = _verificacao(resultado.rodadas[0], "linearizacao")
    assert not v.obrigatoria and v.status == "FAIL"  # 352 MPa de membrana passa de fy/FS = 233 MPa
    doc = Document(BytesIO(memorial.word(estudo, resultado, g.__getitem__)))
    assert any("Linearização na espessura" in p.text for p in doc.paragraphs)
    assert any(t.rows[0].cells[0].text == "Linha" and t.rows[1].cells[0].text == "Meio" for t in doc.tables)


# --------------------------------------------------------------------------- parecer (plano FEA Rev. A, testes T01 a T08)


def test_t01_sem_escopo_nada_aprova() -> None:
    g, estudo, r = _ciclos()
    assert r.conclusao == "APROVADO"
    sem = analise.analisar(estudo.model_copy(update={"escopo": s.EscopoDoEstudo()}), g.__getitem__).rodadas[0]
    v = _verificacao(sem, "escopo")
    assert v.status == "NOT_EVALUATED" and v.obrigatoria and v.regra == "FEA-00" and "Preencha o escopo" in v.proxima_acao
    assert sem.conclusao == "INCOMPLETO" and not any(x.obrigatoria for x in sem.verificacoes if x.codigo not in ("escopo", "pecas_fora", "pecas_sem_dado"))
    assert v.texto.endswith("Falta a peça, o uso previsto e os modos de falha.")


def test_t02_limite_plastico_por_analogia_so_informa() -> None:
    g, estudo, _ = _ciclos()
    estudo.escopo = _escopo("local")
    estudo.escopo.justificativa_plastica = ""
    estudo.criterios.limite_plastico_pct = 0.01
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    p = _verificacao(r, "plastica")
    assert p.status == "FAIL" and not p.obrigatoria and p.natureza == "analogia"
    local = _verificacao(r, "falha_local")
    assert local.status == "NOT_EVALUATED" and local.obrigatoria and r.conclusao == "INCOMPLETO"
    # Com a justificativa, o limite passa a decidir: a mesma falha reprova e governa.
    estudo.escopo.justificativa_plastica = "Limite aceito pelo cliente para esta peça"
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert _verificacao(r, "plastica").obrigatoria and _verificacao(r, "plastica").natureza == "projeto"
    assert not any(v.codigo == "falha_local" for v in r.verificacoes) and r.conclusao == "REPROVADO" and r.governa == "plastica"


def test_inicio_do_escoamento_so_reprova_com_resposta_elastica_exigida() -> None:
    g, estudo, _ = _ciclos()
    estudo.criterios.limite_plastico_pct = 50
    estudo.rodadas[0].carga_nominal = 10  # acima do primeiro escoamento
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert _verificacao(r, "inicio").status == "FAIL" and not _verificacao(r, "inicio").obrigatoria and r.conclusao != "REPROVADO"
    estudo.escopo.modos.append("elastico")
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    assert _verificacao(r, "inicio").obrigatoria and r.conclusao == "REPROVADO"


def test_t05_vinculo_declarado_tira_o_bloqueio_so_da_copia() -> None:
    g, estudo, original = _ciclos(imposto_mm=1.0, porca_sem_carga=2000.0)
    assert original.conclusao == "BLOQUEADO"
    nome = next(v.nome for v in original.solver.vinculos if any(x for x in v.imposto_mm))
    copia = estudo.model_copy(deep=True)
    copia.rodadas[0].vinculos_declarados = [s.VinculoDeclarado(nome=nome, intencao="montagem", justificativa="Interferência da porca na montagem")]
    r = analise.analisar(copia, g.__getitem__).rodadas[0]
    assert r.conclusao != "BLOQUEADO" and _verificacao(r, "vinculo").status == "PASS" and "montagem" in _verificacao(r, "vinculo").texto
    assert _verificacao(r, "sem_carga").status == "FAIL"  # a coerência física continua avaliada
    # O original não muda, e "erro" ou montagem sem justificativa continuam bloqueando.
    assert analise.analisar(estudo, g.__getitem__).rodadas[0].conclusao == "BLOQUEADO"
    for declarado in (s.VinculoDeclarado(nome=nome, intencao="erro"), s.VinculoDeclarado(nome=nome, intencao="montagem")):
        copia.rodadas[0].vinculos_declarados = [declarado]
        assert analise.analisar(copia, g.__getitem__).rodadas[0].conclusao == "BLOQUEADO"


def test_t06_faixa_sai_da_diferenca_dos_tensores_e_so_entre_ciclos_iguais() -> None:
    mais, menos = np.array([[300.0, 0, 0, 0, 0, 0]]), np.array([[-300.0, 0, 0, 0, 0, 0]])
    assert historico.von_mises(mais)[0] == pytest.approx(300) == historico.von_mises(menos)[0]
    assert historico.von_mises(mais - menos)[0] == pytest.approx(600)
    ciclos = [s.CicloDoEstudo(pico=p, alivio=a, carga_do_pico=c, carga_do_alivio=0, deformacao_residual_pct=x)
              for p, a, c, x in ((2, 3, 23, 1.0), (4, 5, 23, 1.05), (6, 7, 34.5, 9.0))]
    peca = s.PecaLida(nome="Chave-1", material="aço", fy_MPa=350, elastica=False, verificada=True, n=1, etapas=[], tensao_MPa=[], deformacao_pct=[],
                     deslocamento_mm=[], plastica_min_pct=[], plastica_max_pct=[])
    v = verificacoes.deformacao_progressiva(ciclos, peca)
    assert "etapa 3" in v.substituicao and "etapa 5" in v.substituicao and "etapa 7" not in v.substituicao and v.status == "PASS"


def test_t08_limite_novo_vale_na_tela_e_no_word_e_o_parecer_antigo_guarda_o_seu() -> None:
    g, estudo, _ = _ciclos()
    antes = analise.analisar(estudo, g.__getitem__)
    estudo_novo = estudo.model_copy(deep=True)
    estudo_novo.criterios.limite_plastico_pct = 3
    depois = analise.analisar(estudo_novo, g.__getitem__)
    assert _verificacao(antes.rodadas[0], "plastica").capacidade == 5 and _verificacao(depois.rodadas[0], "plastica").capacidade == 3
    assert antes.revisao_das_regras == depois.revisao_das_regras == parecer.REVISAO_DAS_REGRAS and antes.hash_entrada != depois.hash_entrada
    doc = Document(BytesIO(memorial.word(estudo_novo, depois, g.__getitem__)))
    quadro = next(t for t in doc.tables if t.rows[0].cells[0].text == "Regra")
    linha = next(r for r in quadro.rows if r.cells[1].text == "Deformação plástica máxima")
    assert linha.cells[0].text == "FEA-20" and linha.cells[4].text == "3,000 %" and linha.cells[2].text.startswith("obrigatória")
    texto = "\n".join(p.text for p in doc.paragraphs) + "\n".join(c.text for t in doc.tables for row in t.rows for c in row.cells)
    assert parecer.REVISAO_DAS_REGRAS in texto and "Escopo do estudo" in texto


def test_criterios_da_chave_so_informam_em_outra_peca() -> None:
    g, estudo, r = _com_criterios()
    assert _verificacao(r, "c2").obrigatoria
    outra = estudo.model_copy(update={"escopo": _escopo("plastico", peca="Suporte de mancal")})
    x = analise.analisar(outra, g.__getitem__).rodadas[0]
    c2 = _verificacao(x, "c2")
    assert not c2.obrigatoria and "Rev. C" in c2.texto


def test_peca_fora_da_verificacao_pede_justificativa() -> None:
    g, estudo, _ = _ciclos()
    for p in estudo.rodadas[0].pecas:
        p.justificativa = ""
    r = analise.analisar(estudo, g.__getitem__).rodadas[0]
    v = _verificacao(r, "pecas_fora")
    assert v.status == "NOT_EVALUATED" and "Porca-1" in v.substituicao and r.conclusao == "INCOMPLETO"


# --------------------------------------------------------------------------- inventário e unidades (plano FEA Rev. A, item 02 e T03)


def _placa_com_furo(unidade: str, fator: float) -> tuple[_Guardados, s.Rodada]:
    xyz, vm = d.placa_com_furo()
    g = _Guardados()
    a = g.por("vm.csv", d.csv(np.arange(len(xyz)) + 1, xyz, vm * fator, unidade=unidade, plotagem="Estático tensão nodal Tensão1",
                              etapa=None, estudo="Estático 1"))
    return g, s.Rodada(chave="a", analise="linear", arquivos=[a])


def test_t03_tensao_em_pa_e_em_mpa_da_o_mesmo_parecer() -> None:
    a = _analisar(*_placa_com_furo("N/mm^2 (MPa)", 1.0), material=MATERIAL).rodadas[0]
    b = _analisar(*_placa_com_furo("N/m^2", 1e6), material=MATERIAL).rodadas[0]
    assert a.tensao_maxima_MPa == pytest.approx(b.tensao_maxima_MPa) and a.conclusao == b.conclusao
    assert [(v.codigo, v.status) for v in a.verificacoes] == [(v.codigo, v.status) for v in b.verificacoes]
    assert b.inventario[0].unidades == ["N/m^2 → MPa (× 1e-06)"] and a.inventario[0].unidades == ["N/mm^2 (MPa) → MPa"]
    assert b.inventario[0].coordenadas == "mm" and _verificacao(b, "unidades").status == "PASS"


def _rodada_da_barra(arquivos: list[s.ArquivoDoEstudo]) -> s.Rodada:
    return s.Rodada(chave="a", arquivos=arquivos, carga_de_verificacao=30, etapas=[s.Etapa(etapa=13, carga=30)])


def test_t03_deformacao_em_porcento_e_em_fracao_dao_o_mesmo_parecer() -> None:
    g1, a1 = _barra(False)
    g2, a2 = _barra(False, deformacao=("%", 100))
    r1 = _analisar(g1, _rodada_da_barra(a1), material=MATERIAL).rodadas[0]
    r2 = _analisar(g2, _rodada_da_barra(a2), material=MATERIAL).rodadas[0]
    assert _verificacao(r1, "plastica").demanda == pytest.approx(_verificacao(r2, "plastica").demanda) and r1.conclusao == r2.conclusao == "APROVADO"
    assert next(x for x in r2.inventario if x.arquivo == "e.csv").unidades == ["% → fração (× 0.01)"]
    assert next(x for x in r1.inventario if x.arquivo == "e.csv").unidades == ["fração (assumida)"]
    assert "e.csv" in _verificacao(r1, "unidades").texto and _verificacao(r1, "unidades").status == "PASS"


def test_deformacao_em_porcento_lida_como_fracao_bloqueia() -> None:
    g, a = _barra(False, deformacao=("", 100))
    r = _analisar(g, _rodada_da_barra(a), material=MATERIAL).rodadas[0]
    v = _verificacao(r, "unidades")
    assert v.status == "FAIL" and "parece estar em %" in v.texto and v.regra == "FEA-89" and "Opções do sistema" in v.proxima_acao
    assert r.conclusao == "BLOQUEADO" and "unidade da exportação" in r.bloqueios[0]


def test_peca_verificada_sem_resultado_impede_aprovar() -> None:
    g, estudo, r = _ciclos()
    assert _verificacao(r, "pecas_sem_dado").status == "PASS" and r.conclusao == "APROVADO"
    estudo.rodadas[0].pecas.append(s.PecaDaRodada(nome="Pino-1", material=MATERIAL))
    x = analise.analisar(estudo, g.__getitem__).rodadas[0]
    v = _verificacao(x, "pecas_sem_dado")
    assert v.status == "NOT_EVALUATED" and v.obrigatoria and "Pino-1" in v.substituicao and x.conclusao == "INCOMPLETO"
    assert x.cobertura is not None and x.cobertura.pecas_sem_tensao == ["Pino-1"]


def test_csv_de_uma_face_so_e_cobertura_parcial() -> None:
    g = _Guardados()
    stl = g.por("caixa.stl", d.stl(d.caixa((0, 0, 0), (40, 20, 10))))
    topo = d.grade(21, 11, z=10.0)
    vm = g.por("vm.csv", d.csv(np.arange(len(topo)) + 1, topo, 50 + topo[:, 0], plotagem="Estático tensão nodal Tensão1",
                               etapa=None, estudo="Estático 1"))
    r = _analisar(g, s.Rodada(chave="a", analise="linear", arquivos=[vm], stl=stl.sha256, stl_nome="caixa.stl"), material=MATERIAL).rodadas[0]
    assert r.cobertura is not None and r.cobertura.superficie_coberta_pct is not None and r.cobertura.superficie_coberta_pct < 80
    v = _verificacao(r, "cobertura")
    assert v.status == "FAIL" and "da superfície" in v.texto and not v.obrigatoria
    assert [x.tipo for x in r.inventario] == ["campo", "stl"] and r.inventario[1].coordenadas == "mm"
    assert r.cobertura.grandezas == ["tensao_vm"] and r.cobertura.pontos == [[len(topo)]]


# --------------------------------------------------------------------------- convergência de malha (Richardson e GCI)


def test_richardson_recupera_ordem_e_valor_exato() -> None:
    h = [2.0, 3.0, 4.5]
    x = convergencia.richardson(h, [300 + 2 * v**2 for v in h], 5)
    assert x.comportamento == "monotona" and x.ordem_p == pytest.approx(2, rel=1e-6) and x.extrapolado == pytest.approx(300, rel=1e-9)
    # GCI = 1,25 · (10/308) / (1,5² − 1)
    assert x.gci_fino_pct == pytest.approx(100 * 1.25 * (10 / 308) / 1.25, rel=1e-9) and x.atende
    assert x.assintotico == pytest.approx(1, rel=0.05)


def test_richardson_separa_divergencia_e_oscilacao() -> None:
    h = [1.0, 2.0, 4.0]
    diverge = convergencia.richardson(h, [300 + 50 / v for v in h], 5)
    assert diverge.comportamento == "diverge" and not diverge.atende and diverge.extrapolado is None
    oscila = convergencia.richardson(h, [300, 310, 305], 5)
    assert oscila.comportamento == "oscilante" and oscila.gci_fino_pct == pytest.approx(50 * 10 / 300) and oscila.atende
    perto = convergencia.richardson([1.0, 1.1, 1.21], [300 + 2 * v**2 for v in [1.0, 1.1, 1.21]], 5)
    assert any("Razão de refino" in a for a in perto.avisos)


def _malhas(campo: Callable[[np.ndarray, float], np.ndarray], tamanhos: tuple[float, ...] = (1.0, 2.0, 4.0)) -> tuple[_Guardados, list[s.Rodada]]:
    g, rodadas = _Guardados(), []
    for h in tamanhos:
        xyz = d.grade(int(40 / h) + 1, int(20 / h) + 1, dx=h)
        a = g.por(f"vm-{h:g}.csv", d.csv(np.arange(len(xyz)) + 1, xyz, campo(xyz, h)))
        rodadas.append(s.Rodada(chave=f"h{h:g}", nome=f"malha de {h:g} mm", arquivos=[a], tamanho_do_elemento_mm=h,
                                carga_de_verificacao=30, etapas=[s.Etapa(etapa=13, carga=30)]))
    return g, rodadas


def test_tres_malhas_convergem_e_viram_requisito_pelo_escopo() -> None:
    g, rodadas = _malhas(lambda xyz, h: np.full(len(xyz), 300 + 2 * h**2))
    escopo = _escopo("plastico")
    r = _analisar(g, *rodadas, material=MATERIAL, escopo=escopo)
    assert r.convergencia is not None and [m.h_mm for m in r.convergencia.malhas] == [1, 2, 4]
    pico = next(x for x in r.convergencia.resultados if x.grandeza == "maximo")
    assert pico.comportamento == "monotona" and pico.ordem_p == pytest.approx(2, rel=1e-6) and pico.extrapolado == pytest.approx(300)
    v = _verificacao(r.rodadas[0], "convergencia")
    assert v.status == "PASS" and not v.obrigatoria and v.regra == "FEA-41" and v.natureza == "exploratorio"
    escopo.convergencia = True
    exigida = _analisar(g, *rodadas, material=MATERIAL, escopo=escopo)
    v = _verificacao(exigida.rodadas[0], "convergencia")
    assert v.obrigatoria and v.natureza == "projeto"
    # Só a malha mais fina: a convergência exigida fica pendente e o parecer não aprova.
    so_uma = _analisar(g, rodadas[0], material=MATERIAL, escopo=escopo).rodadas[0]
    v = _verificacao(so_uma, "convergencia")
    assert v.status == "NOT_EVALUATED" and v.obrigatoria and "três" in v.texto and so_uma.conclusao == "INCOMPLETO"


def test_pico_que_cresce_com_o_refino_e_singularidade() -> None:
    def campo(xyz: np.ndarray, h: float) -> np.ndarray:
        v = np.full(len(xyz), 200.0)
        v[np.argmin(np.linalg.norm(xyz[:, :2] - [20, 10], axis=1))] = 300 + 50 / h
        return v

    g, rodadas = _malhas(campo)
    r = _analisar(g, *rodadas, material=MATERIAL)
    assert r.convergencia is not None
    maximo = next(x for x in r.convergencia.resultados if x.grandeza == "maximo")
    media = next(x for x in r.convergencia.resultados if x.grandeza == "media")
    assert maximo.comportamento == "diverge" and media.comportamento == "monotona" and media.atende
    v = _verificacao(r.rodadas[0], "convergencia")
    assert v.status == "FAIL" and "singularidade" in v.texto and "linearização" in v.proxima_acao


def test_memorial_traz_a_convergencia() -> None:
    g, rodadas = _malhas(lambda xyz, h: np.full(len(xyz), 300 + 2 * h**2))
    estudo = s.EstudoFea(rodadas=rodadas, material=MATERIAL, escopo=_escopo("plastico"))
    doc = Document(BytesIO(memorial.word(estudo, analise.analisar(estudo, g.__getitem__), g.__getitem__)))
    tabela = next(t for t in doc.tables if t.rows[0].cells[0].text == "Região")
    assert tabela.rows[1].cells[0].text == "Pico" and "300" in " ".join(c.text for c in tabela.rows[1].cells)
