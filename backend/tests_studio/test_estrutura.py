"""Estruturas: um modelo, dois motores. Na barra reta o pórtico plano e o núcleo de vigas do original
têm de dar as mesmas reações e os mesmos esforços; a viga antiga vira estrutura sem perder nada."""

from __future__ import annotations

import math

import pytest

from app.calculo import estrutura as es
from app.calculo import vigas
from app.schemas import barras as b
from app.schemas import portico as p
from app.schemas import vigas as v

RET = b.SecaoDaViga(tipo="retangular", medidas=[100, 200])


def _interp(xs: list[float], ys: list[float], x: float) -> float:
    if x <= xs[0]:
        return ys[0]
    for k in range(1, len(xs)):
        if x <= xs[k]:
            x0, x1 = xs[k - 1], xs[k]
            if x1 - x0 < 1e-12:
                return ys[k]
            return ys[k - 1] + (ys[k] - ys[k - 1]) * (x - x0) / (x1 - x0)
    return ys[-1]


def _barra(angulo: float = 0.0, L: float = 6000.0, n: int = 1, inverter: bool = False, origem=(500.0, -300.0)):
    """Nós N0..Nn numa linha com o ângulo dado; peças P1..Pn (opcionalmente de j para i)."""
    c, s = math.cos(math.radians(angulo)), math.sin(math.radians(angulo))
    nos = [p.No(id=f"N{k}", x=origem[0] + c * L * k / n, y=origem[1] + s * L * k / n) for k in range(n + 1)]
    pecas = [
        p.Peca(id=f"P{k}", no_i=f"N{k}" if inverter else f"N{k - 1}", no_j=f"N{k - 1}" if inverter else f"N{k}", forma=RET)
        for k in range(1, n + 1)
    ]
    return nos, pecas, (c, s)


def _confere(portico: p.Portico, tol_reacao: float = 1.0, tol_m: float = 2e3) -> None:
    """Mesmas reações (globais) e o mesmo M e V ao longo da linha nos dois motores."""
    res = es.resolver(portico)
    assert res.estado in ("isostatico", "hiperestatico"), (res.estado, res.pendencias)
    assert res.reta, res.por_que_nao_reta
    det = es.detalhe(portico, portico.casos[0])
    assert not det.erro, det.erro
    preparado, _ = es.preparar(portico)
    modelo, _ = es.para_viga(preparado, portico.casos[0])
    assert modelo is not None
    caso = res.casos[0]
    # direção da linha como a barra a vê
    pos = {n.id: (n.x, n.y) for n in portico.nos}
    a = min(pos.values(), key=lambda q: (q[0], q[1]))
    z = max(pos.values(), key=lambda q: math.hypot(q[0] - a[0], q[1] - a[1]))
    Lm = math.hypot(z[0] - a[0], z[1] - a[1])
    ux, uy = (z[0] - a[0]) / Lm, (z[1] - a[1]) / Lm
    por_apoio = {r.apoio: r for r in det.reacoes}
    for r in caso.reacoes:
        rv = por_apoio[r.apoio]
        fx, fy = rv.fx_kN * 1e3, rv.fy_kN * 1e3
        rx, ry = fx * ux - fy * uy, fx * uy + fy * ux
        assert r.rx == pytest.approx(rx, abs=tol_reacao), r
        assert r.ry == pytest.approx(ry, abs=tol_reacao), r
        assert r.mz == pytest.approx(rv.mz_kNm * 1e6, abs=tol_m), r
    d = det.diagramas
    assert d is not None
    xs = [x * 1000.0 for x in d.x_m]
    for pc, rp in zip(preparado.pecas, caso.pecas, strict=True):
        (xi, yi), (xj, yj) = pos[pc.no_i], pos[pc.no_j]
        sg = 1.0 if (xj - xi) * ux + (yj - yi) * uy > 0 else -1.0
        x0 = (xi - a[0]) * ux + (yi - a[1]) * uy
        for pt in rp.pontos:
            x = x0 + sg * pt.s
            # evita o salto exato de uma carga pontual
            if any(abs(x - xp) < 1.0 for xp in xs[1:-1] if xs.count(xp) > 1):
                continue
            M = _interp(xs, [m * 1e6 for m in d.M_kNm], x)
            V = _interp(xs, [q * 1e3 for q in d.V_kN], x)
            N = _interp(xs, [q * 1e3 for q in d.N_kN], x)
            # o M de cada peça é no eixo dela: a peça desenhada de j para i o vê com o sinal trocado
            assert sg * pt.M == pytest.approx(M, abs=tol_m + 1e-3 * abs(M)), (pc.id, pt.s, pt.M, M)
            assert pt.V == pytest.approx(V, abs=tol_reacao * 5 + 1e-3 * abs(V)), (pc.id, pt.s, pt.V, V)
            assert pt.N == pytest.approx(N, abs=tol_reacao * 5 + 1e-3 * abs(N)), (pc.id, pt.s, pt.N, N)


def test_biapoiada_horizontal_os_dois_motores_concordam():
    nos, pecas, _ = _barra()
    po = p.Portico(
        nos=nos, pecas=pecas,
        apoios=[p.Apoio(id="A", no="N0", tipo="pino"), p.Apoio(id="B", no="N1", tipo="rolete")],
        cargas=[p.Distribuida(id="q1", peca="P1", wi=-10), p.Forca(id="F", peca="P1", s=2000, fy=-10000)],
    )
    _confere(po)
    r = {x.apoio: x for x in es.resolver(po).casos[0].reacoes}
    assert r["A"].ry == pytest.approx(36666.67, abs=1)


@pytest.mark.parametrize("angulo", [30.0, -45.0, 90.0])
@pytest.mark.parametrize("inverter", [False, True])
def test_barra_inclinada_e_peca_ao_contrario(angulo: float, inverter: bool):
    nos, pecas, _ = _barra(angulo, n=2, inverter=inverter)
    po = p.Portico(
        nos=nos, pecas=pecas,
        apoios=[p.Apoio(id="A", no="N0", tipo="engaste")],
        cargas=[
            p.Distribuida(id="q1", peca="P1", a=500, b=2500, wi=-4, wf=-8),
            p.Distribuida(id="q2", peca="P2", wi=3, direcao="local"),
            p.Distribuida(id="n1", peca="P2", a=0, b=1500, wi=2, direcao="axial"),
            p.Forca(id="F", no="N2", fx=3000, fy=-5000),
            p.Forca(id="G", peca="P1", s=1000, fx=2000, direcao="local"),
            p.Momento(id="M", peca="P2", s=1200, mz=4e6),
        ],
    )
    _confere(po)


def test_rotula_mola_e_deslizante():
    nos, pecas, _ = _barra(n=3, L=9000)
    nos[1] = nos[1].model_copy(update={"ligacao": "pino"})
    po = p.Portico(
        nos=nos, pecas=pecas,
        apoios=[
            p.Apoio(id="A", no="N0", tipo="engaste"),
            p.Apoio(id="B", no="N2", tipo="mola", ky_N_mm=500.0),
            p.Apoio(id="C", no="N3", tipo="deslizante", angulo_graus=90),
        ],
        cargas=[p.Distribuida(id="q", peca=pc.id, wi=-6) for pc in pecas],
    )
    _confere(po)
    modelo, _ = es.para_viga(po)
    assert modelo is not None
    assert [a.tipo for a in modelo.apoios] == ["engaste", "mola", "deslizante"]
    assert [r.x_m for r in modelo.rotulas] == [3.0]


def test_axial_excentrica_soma_momento_igual_nos_dois():
    nos, pecas, _ = _barra()
    po = p.Portico(
        nos=nos, pecas=pecas,
        apoios=[p.Apoio(id="A", no="N0", tipo="pino"), p.Apoio(id="B", no="N1", tipo="rolete")],
        cargas=[p.Forca(id="N", peca="P1", s=6000, fx=-50000, excentricidade_mm=40)],
    )
    _confere(po)
    M = [pt.M for pt in es.resolver(po).casos[0].pecas[0].pontos]
    assert max(abs(m) for m in M) == pytest.approx(2e6, rel=1e-6)


def test_portico_nao_e_reta_e_torque_pede_eixo():
    po = p.Portico(
        nos=[p.No(id="A", x=0, y=0), p.No(id="B", x=0, y=3000), p.No(id="C", x=4000, y=3000)],
        pecas=[p.Peca(id="P1", no_i="A", no_j="B"), p.Peca(id="P2", no_i="B", no_j="C")],
        apoios=[p.Apoio(id="S", no="A", tipo="engaste")],
        cargas=[p.Forca(id="F", no="C", fy=-1000), p.Torque(id="T", peca="P2", s=100, t=1e6)],
    )
    res = es.resolver(po)
    assert not res.reta and "pórtico" in res.por_que_nao_reta
    assert res.estado == "invalido" and res.pendencias[0].alvo == "T"
    sem_torque = po.model_copy(update={"cargas": po.cargas[:1]})
    assert es.resolver(sem_torque).estado == "isostatico"


def test_peso_proprio_e_combinacoes_com_envoltoria():
    nos, pecas, _ = _barra()
    po = p.Portico(
        nos=nos, pecas=pecas, casos=["Permanente", "Vento"], peso_proprio=True,
        apoios=[p.Apoio(id="A", no="N0", tipo="pino"), p.Apoio(id="B", no="N1", tipo="rolete")],
        cargas=[
            p.Distribuida(id="g", peca="P1", wi=-2, caso="Permanente"),
            p.Distribuida(id="w", peca="P1", wi=3, caso="Vento"),
        ],
        combinacoes=[
            b.CombinacaoDaViga(nome="ELU1", fatores={"Permanente": 1.4}),
            b.CombinacaoDaViga(nome="ELU2", fatores={"Permanente": 1.0, "Vento": 1.4}),
        ],
    )
    res = es.resolver(po)
    peso = 100 * 200 * 1e-6 * 7850 * 9.80665 / 1000  # N/mm
    perm = {r.apoio: r for r in res.casos[0].reacoes}
    assert perm["A"].ry == pytest.approx((2 + peso) * 3000, rel=1e-6)
    elu1 = {r.apoio: r for r in res.combinacoes[0].reacoes}
    elu2 = {r.apoio: r for r in res.combinacoes[1].reacoes}
    assert elu1["A"].ry == pytest.approx(1.4 * (2 + peso) * 3000, rel=1e-6)
    assert elu2["A"].ry == pytest.approx(((2 + peso) - 1.4 * 3) * 3000, rel=1e-6)
    env = res.envoltoria[0]
    meio = len(env.s) // 2
    assert env.M_max[meio] > 0 > env.M_min[meio]
    governa_m = next(g for g in res.governantes if g.grandeza == "M")
    assert governa_m.combinacao == "ELU1"
    # o detalhe pelo núcleo de vigas dá a mesma reação da combinação
    det = es.detalhe(po, "ELU2")
    assert next(r for r in det.reacoes if r.apoio == "A").fy_kN * 1e3 == pytest.approx(elu2["A"].ry, rel=1e-4)


def test_sem_combinacao_dois_casos_somam_todas_as_cargas():
    nos, pecas, _ = _barra()
    po = p.Portico(
        nos=nos, pecas=pecas, casos=["C1", "C2"],
        apoios=[p.Apoio(id="A", no="N0", tipo="engaste")],
        cargas=[p.Forca(id="F", no="N1", fy=-1000, caso="C1"), p.Forca(id="G", no="N1", fy=-500, caso="C2")],
    )
    res = es.resolver(po)
    assert [c.caso for c in res.combinacoes] == [es.TODAS]
    assert res.combinacoes[0].reacoes[0].ry == pytest.approx(1500, rel=1e-9)
    assert res.envoltoria == []


def test_forma_da_secao_da_a_rigidez_e_a_tensao():
    nos, pecas, _ = _barra()
    po = p.Portico(
        nos=nos, pecas=[pecas[0].model_copy(update={"material": b.MaterialDaViga(tipo="pronto", nome="aluminio")})],
        apoios=[p.Apoio(id="A", no="N0", tipo="engaste")],
        cargas=[p.Forca(id="F", no="N1", fy=-1000)],
    )
    preparado, pend = es.preparar(po)
    assert not pend
    pc = preparado.pecas[0]
    assert pc.secao is not None and pc.secao.inercia_mm4 == pytest.approx(100 * 200**3 / 12)
    assert pc.modulo_elasticidade_MPa == pytest.approx(69000, rel=0.05)
    res = es.resolver(po)
    ponta = res.casos[0].pecas[0].pontos[-1]
    assert ponta.flecha == pytest.approx(-1000 * 6000**3 / (3 * pc.modulo_elasticidade_MPa * pc.secao.inercia_mm4), rel=1e-3)
    assert res.casos[0].pecas[0].sigma_max_MPa == pytest.approx(6e6 / (100 * 200**2 / 6), rel=1e-6)
    ruim = po.model_copy(update={"pecas": [pc.model_copy(update={"forma": b.SecaoDaViga(tipo="perfil", perfil="NÃO EXISTE")})]})
    assert es.resolver(ruim).estado == "invalido"


@pytest.mark.parametrize("nome", [m.nome for m in vigas.modelos_prontos()])
def test_os_modelos_de_viga_viram_estrutura_sem_perder_nada(nome: str):
    """Cada exemplo de Vigas e eixos, convertido, dá as mesmas reações no pórtico e no núcleo."""
    modelo = next(m for m in vigas.modelos_prontos() if m.nome == nome).modelo
    original = vigas.resolver(modelo)
    po = es.de_viga(modelo)
    tem_torque = any(c.tipo == "torque" for c in modelo.cargas)
    res = es.resolver(po)
    assert res.reta
    if original.erro:
        assert res.estado in ("invalido", "mecanismo")
        return
    det = es.detalhe(po)
    assert not det.erro, det.erro
    assert {r.apoio: round(r.fy_kN, 6) for r in det.reacoes} == {r.apoio: round(r.fy_kN, 6) for r in original.reacoes}
    assert {r.apoio: round(r.mz_kNm, 6) for r in det.reacoes} == {r.apoio: round(r.mz_kNm, 6) for r in original.reacoes}
    if tem_torque:
        assert res.estado == "invalido" or res.casos  # o plano ignora o torque; o detalhe o tem
        return
    # o pórtico (soma de todos os casos) bate com o núcleo (todas as cargas)
    r_det = {r.apoio: r for r in det.reacoes}
    for k, r in enumerate(res.casos[0].reacoes):
        ry = sum(c.reacoes[k].ry for c in res.casos)
        mz = sum(c.reacoes[k].mz for c in res.casos)
        assert ry == pytest.approx(r_det[r.apoio].fy_kN * 1e3, abs=1.0), (nome, r)
        assert mz == pytest.approx(r_det[r.apoio].mz_kNm * 1e6, abs=2e3), (nome, r)


def test_viga_com_trecho_que_cruza_rotula_e_apoio_no_meio():
    modelo = v.ModeloDaViga(
        L_m=10, secao=RET,
        apoios=[v.ApoioDaViga(id="A", tipo="engaste", x_m=0), v.ApoioDaViga(id="B", tipo="rolete", x_m=7),
                v.ApoioDaViga(id="C", tipo="rolete", x_m=10)],
        rotulas=[v.RotulaDaViga(id="R", x_m=4)],
        cargas=[v.CargaDaViga(id="q", tipo="distribuida", x_m=9, x2_m=1, valor=-2, valor2=-6),
                v.CargaDaViga(id="N", tipo="axial", x_m=10, valor=-20, excentricidade_mm=25)],
    )
    po = es.de_viga(modelo)
    assert len(po.pecas) == 2 and [n.ligacao for n in po.nos].count("pino") == 1
    assert len([c for c in po.cargas if isinstance(c, p.Distribuida)]) == 2
    _confere(po)
    original = {r.apoio: r for r in vigas.resolver(modelo).reacoes}
    for r in es.resolver(po).casos[0].reacoes:
        assert r.ry == pytest.approx(original[r.apoio].fy_kN * 1e3, abs=1.0)


def test_rotas_e_memorial_com_forma_torque_e_peso():
    from fastapi.testclient import TestClient

    from app.main import app
    from app.modules.conjuntos import memorial

    nos, pecas, _ = _barra(n=2)
    po = p.Portico(
        nos=nos, pecas=pecas, peso_proprio=True,
        apoios=[p.Apoio(id="A", no="N0", tipo="engaste")],
        cargas=[p.Torque(id="T", peca="P2", s=3000, t=2e6), p.Forca(id="N", no="N2", fx=-1000, excentricidade_mm=10)],
    )
    cliente = TestClient(app)
    res = cliente.post("/api/v1/assemblies/frame/solve", json=po.model_dump(mode="json")).json()
    assert res["reta"] is True and res["estado"] == "isostatico"
    det = cliente.post("/api/v1/assemblies/frame/detail", json={"portico": po.model_dump(mode="json")}).json()
    assert not det["erro"]
    assert next(r for r in det["reacoes"] if r["apoio"] == "A")["mt_kNm"] == pytest.approx(-2.0)
    viga = next(m for m in vigas.modelos_prontos()).modelo
    convertido = cliente.post("/api/v1/assemblies/frame/from-beam", json=viga.model_dump(mode="json")).json()
    assert convertido["pecas"]
    assert memorial.gerar("Eixo", 1, po, None)[:2] == b"PK"


def test_viga_gravada_como_estrutura_tem_memorial_de_estrutura():
    from types import SimpleNamespace

    from app.modules import memorial

    modelo = next(m for m in vigas.modelos_prontos()).modelo
    antiga = SimpleNamespace(tipo="beam", nome="Viga", versao=1, conteudo={"formato": "gbenger-studio/viga/v1", "modelo": modelo.model_dump(mode="json")})
    nova = SimpleNamespace(tipo="beam", nome="Viga", versao=2, conteudo={
        "formato": "gbenger-studio/conjunto/v1", "portico": es.de_viga(modelo).model_dump(mode="json"),
    })
    for doc in (antiga, nova):
        arquivos = memorial._memoriais(doc)  # type: ignore[arg-type]
        assert arquivos and arquivos[0][1][:2] == b"PK"


# ----------------------------------------------------------------------------- seção de uma peça


def _portal(inverter_coluna: bool = False) -> p.Portico:
    """Pórtico engastado de 3 m × 2 m (coluna direita desenhada de cima para baixo, se pedido),
    q na viga (C1), vento no topo (C2), uma força no meio de uma coluna e uma combinação."""
    nos = [p.No(id="N1", x=0, y=0), p.No(id="N2", x=0, y=2000), p.No(id="N3", x=3000, y=2000), p.No(id="N4", x=3000, y=0)]
    direita = ("N3", "N4") if inverter_coluna else ("N4", "N3")
    return p.Portico(
        nos=nos,
        pecas=[
            p.Peca(id="P1", no_i="N1", no_j="N2", forma=RET),
            p.Peca(id="P2", no_i="N2", no_j="N3", forma=RET),
            p.Peca(id="P3", no_i=direita[0], no_j=direita[1], forma=RET),
        ],
        apoios=[p.Apoio(id="A1", no="N1", tipo="engaste"), p.Apoio(id="A2", no="N4", tipo="pino")],
        cargas=[
            p.Distribuida(id="q", peca="P2", a=0, wi=-4.0, caso="C1"),
            p.Forca(id="F", no="N2", fx=2000.0, caso="C2"),
            p.Forca(id="Fc", peca="P1", s=800.0, fx=1500.0, caso="C2"),
        ],
        casos=["C1", "C2"],
        combinacoes=[b.CombinacaoDaViga(nome="ELU", fatores={"C1": 1.4, "C2": 0.84})],
    )


@pytest.mark.parametrize("inverter", [False, True])
@pytest.mark.parametrize("selecao", ["C1", "C2", "ELU"])
def test_secao_da_peca_no_portico_bate_com_os_diagramas(inverter: bool, selecao: str) -> None:
    """A peça isolada (ligações como cargas, engaste na ponta j) dá os mesmos N, V e M do pórtico."""
    portico = _portal(inverter)
    res = es.resolver(portico)
    alvo = next(c for c in [*res.casos, *res.combinacoes] if c.caso == selecao)
    for peca in ("P1", "P2", "P3"):
        rp = next(r for r in alvo.pecas if r.peca == peca)
        xs = [q.s for q in rp.pontos]
        for s in (130.0, 0.37 * rp.comprimento, 0.81 * rp.comprimento):
            sec = es.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=portico, selecao=selecao, peca=peca, s_mm=s))
            assert sec.x_m == pytest.approx(s / 1000, abs=0.005)  # a estação do núcleo mais perto
            s = sec.x_m * 1000
            assert sec.N_kN == pytest.approx(_interp(xs, [q.N for q in rp.pontos], s) / 1e3, abs=2e-3), (peca, s)
            assert sec.V_kN == pytest.approx(_interp(xs, [q.V for q in rp.pontos], s) / 1e3, abs=2e-3), (peca, s)
            # Entre estações do pórtico a interpolação linear corta a parábola do M (até q·h²/8).
            assert sec.M_kNm == pytest.approx(_interp(xs, [q.M for q in rp.pontos], s) / 1e6, abs=0.015), (peca, s)
            assert sec.flecha_mm == pytest.approx(_interp(xs, [q.flecha for q in rp.pontos], s))
            assert sec.von_mises_MPa > 0


def test_secao_da_peca_na_barra_reta_usa_a_linha_toda() -> None:
    """Biapoiada de 6 m com 10 kN/m: M = 45 kN·m no meio; σ = M/W da seção 100×200."""
    portico = p.Portico(
        nos=[p.No(id="N1", x=0, y=0), p.No(id="N2", x=6000, y=0)],
        pecas=[p.Peca(id="P1", no_i="N2", no_j="N1", forma=RET)],  # desenhada da direita para a esquerda
        apoios=[p.Apoio(id="A", no="N1", tipo="pino"), p.Apoio(id="B", no="N2", tipo="rolete")],
        cargas=[p.Distribuida(id="q", peca="P1", a=0, wi=-10.0)],
    )
    sec = es.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=portico, peca="P1", s_mm=3000.0))
    rp = es.resolver(portico).casos[0].pecas[0]
    m_meio = _interp([q.s for q in rp.pontos], [q.M for q in rp.pontos], 3000.0) / 1e6
    assert sec.M_kNm == pytest.approx(m_meio, abs=1e-3)
    assert abs(sec.M_kNm) == pytest.approx(45.0, rel=1e-6)
    assert abs(sec.sigma_MPa) == pytest.approx(45e6 / (100 * 200**2 / 6), rel=1e-3)
    assert any("altura" in o.rotulo or "altura" in o.modelo for o in sec.montador)


def test_secao_da_peca_recusa_peca_ou_caso_que_nao_existe() -> None:
    with pytest.raises(ValueError, match="não existe"):
        es.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=_portal(), peca="P9", s_mm=0))
    with pytest.raises(ValueError, match="não existe"):
        es.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=_portal(), selecao="C7", peca="P1", s_mm=0))


def test_secao_da_peca_sem_forma_diz_o_que_falta() -> None:
    """Só A e I: o núcleo não tem Q e t para o cisalhamento; a mensagem pede a forma da seção."""
    portico = p.Portico(
        nos=[p.No(id="N1", x=0, y=0), p.No(id="N2", x=6000, y=0)],
        pecas=[p.Peca(id="P1", no_i="N1", no_j="N2", secao=p.SecaoDaPeca(area_mm2=5000, inercia_mm4=5e7))],
        apoios=[p.Apoio(id="A", no="N1", tipo="pino"), p.Apoio(id="B", no="N2", tipo="rolete")],
        cargas=[p.Distribuida(id="q", peca="P1", a=0, wi=-10.0)],
    )
    with pytest.raises(ValueError, match="Pela forma"):
        es.secao_da_peca(p.PedidoDeSecaoDaPeca(portico=portico, peca="P1", s_mm=1000.0))


def _texto_do_word(dados: bytes) -> str:
    from io import BytesIO

    from docx import Document

    doc = Document(BytesIO(dados))
    partes = [x.text for x in doc.paragraphs]
    for tabela in doc.tables:
        partes += [c.text for linha in tabela.rows for c in linha.cells]
    return "\n".join(partes)


def test_memorial_da_estrutura_reta_traz_o_nucleo_de_vigas() -> None:
    from app.modules.conjuntos import memorial as mc

    portico = es.de_viga(next(iter(vigas.modelos_prontos())).modelo)
    texto = _texto_do_word(mc.gerar("Viga", 1, portico, None))
    assert "Memorial da estrutura" in texto
    assert "Barra reta pelo núcleo do programa original" in texto
    assert "Reações de apoio" in texto and "Modelo em texto" in texto


def test_memorial_do_portico_traz_combinacoes_e_quem_governa() -> None:
    from app.modules.conjuntos import memorial as mc

    texto = _texto_do_word(mc.gerar("Pórtico", 1, _portal(), None))
    assert "Combinação ELU" in texto and "Envoltória: quem governa" in texto
    assert "Barra reta pelo núcleo" not in texto


@pytest.mark.parametrize("k", range(9))
def test_texto_da_barra_volta_ao_mesmo_desenho(k: int) -> None:
    """Estrutura → texto → viga → estrutura: as mesmas reações (os 9 exemplos do original)."""
    exemplo = list(vigas.modelos_prontos())[k]
    portico = es.de_viga(exemplo.modelo)
    t = es.texto(portico)
    assert t.texto and not t.motivo
    de_novo = es.de_viga(vigas.do_texto(t.texto))
    r1, r2 = es.resolver(portico), es.resolver(de_novo)
    assert r1.estado == r2.estado
    for a, b_ in zip(r1.casos[0].reacoes, r2.casos[0].reacoes, strict=True):
        assert (a.rx, a.ry, a.mz) == pytest.approx((b_.rx, b_.ry, b_.mz), abs=1e-3)


def test_texto_de_um_portico_diz_por_que_nao() -> None:
    t = es.texto(_portal())
    assert not t.texto and "pórtico" in t.motivo
