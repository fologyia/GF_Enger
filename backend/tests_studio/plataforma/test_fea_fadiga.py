"""Fadiga calculada no SolidWorks: leitura do pacote e da plotagem manual, comparação com a vida exigida, ressalvas e memorial."""

from __future__ import annotations

from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.calculo.fea import analise, cena, entrada, leitura, memorial
from app.schemas import resultados_fea as s
from tests_studio import dados_fea as d
from tests_studio.plataforma.test_fea_aceite import _texto
from tests_studio.plataforma.test_resultados_fea_api import RAIZ, _enviar

#: Pior nó do pacote padrão: 300 MPa de zero ao máximo, Goodman com fu = 450 e Kf = 0,8.
SIGMA_EQ = 150 / (1 - 150 / 450) / 0.8
VIDA = float(d.vida_na_curva(SIGMA_EQ))


def _juntar(arquivos: dict[str, bytes], *lotes: list[str]) -> tuple[s.EstudoFea, entrada.Carregar, list[str]]:
    """O estudo montado como a tela monta: os arquivos chegam nos lotes dados, ou todos de uma vez."""
    lidos = {nome: leitura.ler(nome, dados).meta for nome, dados in arquivos.items()}
    guardados = {m.sha256: (nome, arquivos[nome]) for nome, m in lidos.items()}
    estudo, avisos = s.EstudoFea(), []
    for lote in lotes or [list(arquivos)]:
        estudo, novos = entrada.juntar(estudo, [lidos[n] for n in lote], guardados.__getitem__)
        avisos += novos
    return estudo, guardados.__getitem__, avisos


def _rodar(arquivos: dict[str, bytes], escopo: dict[str, Any] | None = None, **criterios: Any) -> tuple[s.ResultadoFea, s.ResultadoDaRodada, s.VerificacaoFea]:
    estudo, carregar, _ = _juntar(arquivos)
    estudo.escopo = s.EscopoDoEstudo(**{"peca": "Barra", "uso": "Teste", "modos": ["fadiga"], **(escopo or {})})
    estudo.criterios = s.Criterios(**criterios)
    resultado = analise.analisar(estudo, carregar)
    r = resultado.rodadas[0]
    return resultado, r, next(v for v in r.verificacoes if v.codigo == "fadiga")


def _sem(pacote: dict[str, bytes], parte: str) -> dict[str, bytes]:
    return {n: b for n, b in pacote.items() if parte not in n}


# --------------------------------------------------------------------------- leitura


def test_pacote_da_macro_traz_metodo_eventos_curva_e_campos() -> None:
    _, r, v = _rodar(d.pacote_de_fadiga())
    (f,) = r.fadigas
    assert (f.estudo, f.vida and f.vida.no, f.vida and f.vida.componente) == ("Fadiga 1", 101, "Barra-1")
    assert f.vida and f.vida.valor == pytest.approx(VIDA, rel=1e-5) and f.vida.ponto == (100.0, 0.0, 0.0)
    assert f.dano and f.dano.valor == pytest.approx(100 * 50_000 / VIDA, rel=1e-5) and f.unidade_do_dano == "vida"
    assert f.fator and f.fator.valor == pytest.approx(220 / SIGMA_EQ, rel=1e-5)
    (ev,) = f.eventos
    assert (ev.nome, ev.tipo, ev.R, ev.ciclos, [e.estudo for e in ev.estudos]) == ("Evento-1", "repetido", 0, 50_000, ["Linear 1"])
    assert f.opcoes and (f.opcoes.tensao, f.opcoes.media, f.opcoes.kf) == ("von_mises", "goodman", 0.8)
    (curva,) = f.curvas
    assert curva.R == -1 and list(zip(curva.ciclos, curva.tensao_MPa, strict=True)) == [pytest.approx(x, rel=1e-5) for x in d.CURVA_SN]
    assert v.status == "PASS" and v.regra and v.utilizacao == pytest.approx(50_000 / VIDA, rel=1e-5)


@pytest.mark.parametrize("ordem", [("Linear", "Fadiga"), ("Fadiga", "Linear")])
def test_estatico_e_fadiga_ficam_na_mesma_rodada_em_qualquer_ordem(ordem: tuple[str, str]) -> None:
    pacote = d.pacote_de_fadiga()
    estudo, carregar, _ = _juntar(pacote, *[[n for n in pacote if parte in n] for parte in ordem])
    (rodada,) = estudo.rodadas
    assert (rodada.estudo, rodada.analise, len(rodada.arquivos), len(rodada.etapas)) == ("Linear 1", "linear", 4, 1)
    assert estudo.material.fy_MPa == pytest.approx(d.FY)  # vem do estático: a fadiga não preenche a tela
    assert analise.analisar(estudo, carregar).rodadas[0].fadigas


def test_so_a_fadiga_espera_o_estudo_associado() -> None:
    estudo, carregar, _ = _juntar(d.pacote_de_fadiga(estatico=False))
    r = analise.analisar(estudo, carregar)
    assert r.conclusao == "BLOQUEADO" and "Só veio o estudo de fadiga" in r.resumo and "“Linear 1”" in r.resumo


@pytest.mark.parametrize("em_pct", [True, False])
def test_unidade_do_dano_sai_dos_ciclos_e_da_vida(em_pct: bool) -> None:
    f = _rodar(d.pacote_de_fadiga(dano_em_pct=em_pct))[1].fadigas[0]
    assert f.dano and f.dano.valor == pytest.approx(100 * 50_000 / VIDA, rel=1e-5) and f.unidade_do_dano == "vida"


def test_curva_em_mpa_ou_em_pa_da_a_mesma_tensao() -> None:
    curvas = [_rodar(d.pacote_de_fadiga(unidade_da_curva=u))[1].fadigas[0].curvas[0].tensao_MPa for u in (1.0, 1e6)]
    assert curvas[0] == pytest.approx(curvas[1], rel=1e-5)


def test_plotagem_manual_de_vida_entra_pela_sonda() -> None:
    """Sem a macro: o CSV da sonda na plotagem "Fadiga(Vida)" vale para comparar, mas não diz o método."""
    pacote = d.pacote_de_fadiga()
    ids, xyz = np.array([1, 101]), np.array([[0.0, 0.0, 0.0], [100.0, 0.0, 0.0]])
    manual = d.csv(ids, xyz, np.array([1e6, 90_000.0]), resultado="Vida total", unidade="ciclo", plotagem="Fadiga(Vida) Resultados1", etapa=None,
                   modelo="barra", estudo="Fadiga 1", componente="Barra-1")
    _, r, v = _rodar({**_sem(pacote, "Fadiga"), "vida.csv": manual}, ciclos_exigidos=60_000)
    (f,) = r.fadigas
    assert f.vida and (f.vida.valor, f.vida.no) == (90_000, 101) and f.status == "PASS"
    assert [x.codigo for x in f.ressalvas] == ["metodo"] and v.status == "NOT_EVALUATED"


# --------------------------------------------------------------------------- vida exigida


@pytest.mark.parametrize(("exigidos", "limite", "esperado"), [(100_000, 100, "PASS"), (120_000, 100, "FAIL"), (100_000, 50, "FAIL")])
def test_ciclos_exigidos_e_limite_de_dano_decidem(exigidos: float, limite: float, esperado: str) -> None:
    resultado, r, v = _rodar(d.pacote_de_fadiga(), ciclos_exigidos=exigidos, limite_de_dano_pct=limite)
    assert v.status == esperado and r.fadigas[0].dano_exigido_pct == pytest.approx(100 * exigidos / VIDA, rel=1e-4)
    assert resultado.conclusao == ("APROVADO" if esperado == "PASS" else "REPROVADO")


def test_vida_no_fim_da_curva_nao_responde_alem_dela() -> None:
    pacote = d.pacote_de_fadiga(maximo=110.0)
    _, r, v = _rodar(pacote, ciclos_exigidos=500_000)
    assert r.fadigas[0].vida_no_teto and v.status == "PASS" and "≥ 1.000.000" in v.substituicao
    _, _, v = _rodar(pacote, ciclos_exigidos=5_000_000)
    assert v.status == "NOT_EVALUATED" and "Complete a curva S-N até 5.000.000" in v.proxima_acao


def test_varios_eventos_decidem_pelo_dano_somado() -> None:
    pacote = d.pacote_de_fadiga()
    dados = next(n for n in pacote if n.endswith("Fadiga 1-dados.csv"))
    pacote[dados] += "evento;Evento-2;0;;10000;\r\nevento_estudo;Evento-2;Linear 1;0,5;\r\n".encode("cp1252")
    _, r, v = _rodar(pacote, ciclos_exigidos=60_000)
    assert len(r.fadigas[0].eventos) == 2 and "2 eventos (60.000 ciclos)" in v.substituicao
    assert v.demanda == pytest.approx(100 * 50_000 / VIDA, rel=1e-5) and v.status == "PASS"
    _, _, v = _rodar(pacote, ciclos_exigidos=80_000)
    assert v.status == "NOT_EVALUATED" and "somam 60.000 ciclos" in v.texto


def test_fator_de_carga_exigido() -> None:
    fator = 220 / SIGMA_EQ
    assert _rodar(d.pacote_de_fadiga(), fator_de_fadiga_requerido=fator - 0.01)[2].status == "PASS"
    assert _rodar(d.pacote_de_fadiga(), fator_de_fadiga_requerido=fator + 0.01)[2].status == "FAIL"


# --------------------------------------------------------------------------- ressalvas do método


@pytest.mark.parametrize(("pacote", "codigo"), [
    (d.pacote_de_fadiga(media=0), "media"),
    (d.pacote_de_fadiga(kf=1.0), "kf"),
    (d.pacote_de_fadiga(maximo=400.0, ciclos=5_000), "escoa"),
])
def test_vida_que_atende_com_ressalva_so_aprova_justificada(pacote: dict[str, bytes], codigo: str) -> None:
    resultado, r, v = _rodar(pacote)
    assert r.fadigas[0].status == "PASS" and codigo in [x.codigo for x in r.fadigas[0].ressalvas]
    assert (v.status, v.destino, v.campo) == ("NOT_EVALUATED", "escopo", "justificativa_da_fadiga") and resultado.conclusao == "INCOMPLETO"
    _, _, v = _rodar(pacote, {"justificativa_da_fadiga": "Curva do ensaio já inclui o efeito"})
    assert v.status == "PASS" and "Curva do ensaio já inclui o efeito" in v.texto


def test_ressalva_nao_salva_quem_reprova() -> None:
    _, _, v = _rodar(d.pacote_de_fadiga(kf=1.0), {"justificativa_da_fadiga": "ok"}, ciclos_exigidos=900_000)
    assert v.status == "FAIL"


def test_conferencia_acusa_fadiga_de_outra_rodada_do_estatico() -> None:
    f = _rodar(d.pacote_de_fadiga())[1].fadigas[0]
    assert f.conferencia and f.conferencia.confere and f.conferencia.sigma_eq_MPa == pytest.approx(SIGMA_EQ, rel=1e-5)
    # O estático mudou para 260 MPa e a fadiga ficou a de antes.
    velho = d.pacote_de_fadiga()
    misto = {**_sem(velho, "Linear 1"), **_sem(d.pacote_de_fadiga(maximo=260.0), "Fadiga")}
    _, r, v = _rodar(misto)
    assert [x.codigo for x in r.fadigas[0].ressalvas] == ["conferencia"] and v.status == "NOT_EVALUATED"


def test_curva_asme_nao_sai_do_solidworks_e_dispensa_o_kf() -> None:
    f = _rodar(d.pacote_de_fadiga(fonte=2, kf=1.0))[1].fadigas[0]
    assert f.conferencia is None and "ASME" in f.sem_conferencia and "kf" not in [x.codigo for x in f.ressalvas]


def test_curva_asme_ainda_manda_o_ciclo_do_evento() -> None:
    """Alternado (R = −1) sem pontos da curva: σa é a tensão inteira, e não a metade do zero ao máximo."""
    r = _rodar(d.pacote_de_fadiga(fonte=2, tipo=0))[1]
    (p,) = r.para_fadiga
    assert r.fadigas[0].conferencia is None
    assert (p.metodo, p.evento, p.no, p.sigma_a_MPa, p.sigma_m_MPa) == ("evento", "Evento-1", 101, pytest.approx(300), pytest.approx(0))


@pytest.mark.parametrize(("tipo", "razao", "avisa"), [(0, "0,5", True), (1, "0,5", True), (0, "-1", False), (0, "0", False), (2, "0,5", False)])
def test_razao_digitada_que_o_evento_nao_usa_vira_aviso(tipo: int, razao: str, avisa: bool) -> None:
    pacote = {n: b.replace(f"evento;Evento-1;{tipo};;".encode(), f"evento;Evento-1;{tipo};{razao};".encode())
              for n, b in d.pacote_de_fadiga(tipo=tipo).items()}
    f = _rodar(pacote)[1].fadigas[0]
    assert any("razão de carga 0,5" in a for a in f.avisos) is avisa
    assert f.eventos[0].R == {0: -1, 1: 0, 2: 0.5}[tipo]


def test_lei_do_material_na_linear_vale_para_peca_elastica() -> None:
    """A macro marca toda peça do estudo linear como elástica: a lei se mede nela mesmo assim."""
    from app.calculo.fea import verificacoes
    pacote = d.pacote_de_fadiga()
    campo = next(n for n in pacote if "etapa-1" in n)
    linhas = pacote[campo].decode("cp1252").splitlines()
    i = next(k for k, x in enumerate(linhas) if x.startswith("No;"))
    razao = verificacoes.razao_teorica(s.Material(E_MPa=d.E_MPA, nu=0.29))
    elementos = [*linhas[:i], "Elemento;ESTRN;X (mm);Y (mm);Z (mm);Componente"]
    for x in linhas[i + 1:]:
        c = x.split(";")
        elementos.append(";".join([c[0], f"{float(c[1].replace(',', '.')) / 1e6 / razao:.6E}".replace(".", ","), *c[5:]]))
    pacote[campo.replace(".csv", "-elementos.csv")] = "\r\n".join(elementos).encode("cp1252")
    dados = next(n for n in pacote if n.endswith("Linear 1-dados.csv"))
    material = next(x for x in pacote[dados].decode("cp1252").splitlines() if x.startswith("material;")).split(";")
    pacote[dados] += ("peca;Barra-1;" + ";".join([material[1], "0", *material[2:6], "", "105"]) + "\r\n").encode("cp1252")
    r = _rodar(pacote)[1]
    lei = next(v for v in r.verificacoes if v.codigo == "lei")
    assert lei.status == "PASS" and r.lei and r.lei.razao_elastica_MPa == pytest.approx(razao, rel=1e-3)


@pytest.mark.parametrize(("status", "kf", "esperado"), [("Atende", 1.0, "PASS"), ("Não atende", 0.8, "FAIL"), ("Inconclusivo", 1.0, "NOT_EVALUATED")])
def test_analise_de_fadiga_ligada_confere_o_solidworks(status: str, kf: float, esperado: str) -> None:
    """A conta à mão resolve a ressalva que ela mesma trata; se reprova, vale o desfavorável."""
    pacote = d.pacote_de_fadiga(kf=kf)
    (ponto,) = _rodar(pacote)[1].para_fadiga
    ligada = {"documento_id": "a1", "versao": 1, "nome": "Ponto crítico", "peca": ponto.peca, "status": status,
              "sigma_a_MPa": ponto.sigma_a_MPa, "sigma_m_MPa": ponto.sigma_m_MPa}
    assert _rodar(pacote, {"fadiga_ligada": ligada})[2].status == esperado


def test_sem_o_modo_fadiga_no_escopo_a_linha_informa_e_nao_decide() -> None:
    _, r, v = _rodar(d.pacote_de_fadiga(), {"modos": ["elastico"]}, ciclos_exigidos=900_000, fs_requerido=1.0)
    assert v.status == "FAIL" and not v.obrigatoria and r.conclusao != "REPROVADO"


# --------------------------------------------------------------------------- 3D, memorial e API


def test_vida_vai_ao_3d_em_escala_logaritmica() -> None:
    estudo, carregar, _ = _juntar(d.pacote_de_fadiga())
    def campo_de(grandeza: str) -> s.CampoNaPeca:
        return cena.montar(s.PedidoDeCampo(estudo=estudo, rodada=estudo.rodadas[0].chave, grandeza=grandeza), carregar)  # type: ignore[arg-type]

    campo = campo_de("fadiga_vida")
    assert campo.logaritmica and campo.minimo == pytest.approx(np.log10(VIDA), rel=1e-4) and campo.maximo == pytest.approx(6)
    assert not campo_de("fadiga_dano").logaritmica


def test_memorial_registra_metodo_curva_e_conferencia() -> None:
    estudo, carregar, _ = _juntar(d.pacote_de_fadiga(kf=1.0))
    estudo.escopo = s.EscopoDoEstudo(peca="Barra", uso="Teste", modos=["fadiga"], justificativa_da_fadiga="Acabamento já na curva do ensaio")
    resultado = analise.analisar(estudo, carregar)
    texto = _texto(memorial.word(estudo, resultado, carregar))
    for trecho in ("Fadiga pelo SolidWorks", "Eventos de fadiga", "Pontos da curva S-N", "Conferência do ponto crítico", "Goodman",
                   "Acabamento já na curva do ensaio"):
        assert trecho in texto
    assert "Fadiga" in memorial.csv_do_resultado(resultado).decode("utf-8-sig")


def test_api_recebe_o_pacote_e_devolve_a_fadiga(cliente: TestClient) -> None:
    estudo = _enviar(cliente, d.pacote_de_fadiga())["estudo"]
    r = cliente.post(f"{RAIZ}/preview", json={"estudo": estudo}).json()["resultado"]["rodadas"][0]
    assert r["fadigas"][0]["vida"]["no"] == 101 and {"fadiga_vida", "fadiga_dano"} <= {c["grandeza"] for c in r["campos"]}


def test_conferencia_a_mao_usa_o_ponto_e_o_ciclo_do_evento() -> None:
    r = _rodar(d.pacote_de_fadiga())[1]
    c, vida = r.fadigas[0].conferencia, r.fadigas[0].vida
    assert c is not None and vida is not None
    (p,) = r.para_fadiga
    assert (p.metodo, p.evento, p.no) == ("evento", c.evento, vida.no)
    assert (p.sigma_a_MPa, p.sigma_m_MPa) == (c.sigma_a_MPa, c.sigma_m_MPa)
