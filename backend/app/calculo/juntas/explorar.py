"""Exploração da junta: capacidade máxima por modo, sensibilidade e dimensionamento inverso (P1).

Tudo roda sobre ``analisar``: o motor é rápido e determinístico, então varrer é só chamar de novo.
Nenhuma alternativa é viável com modo obrigatório sem cálculo (INCOMPLETO) ou bloqueado.
"""

from math import ceil

from app.calculo.juntas import analisar, catalogo
from app.schemas import juntas as s

MAX_CANDIDATAS = 600


# --------------------------------------------------------------------------- adaptador de esforços
def transformar_esforcos(p: s.PedidoEsforcos) -> s.EsforcosLocais:
    """F_local = R·F_global; M_local = R·(M_global + r × F_global), com r do novo ponto ao antigo (spec §11)."""
    R = p.R
    ortogonal = all(
        abs(sum(R[i][k] * R[j][k] for k in range(3)) - (1.0 if i == j else 0.0)) < 1e-6
        for i in range(3) for j in range(3)
    )
    if not ortogonal:
        raise ValueError("A matriz de rotação precisa ser ortogonal (linhas ortonormais).")
    F, M, r = p.F_global_N, p.M_global_Nmm, p.r_mm
    rxf = [r[1] * F[2] - r[2] * F[1], r[2] * F[0] - r[0] * F[2], r[0] * F[1] - r[1] * F[0]]
    soma = [M[k] + rxf[k] for k in range(3)]
    return s.EsforcosLocais(
        F_local_N=[sum(R[i][k] * F[k] for k in range(3)) for i in range(3)],
        M_local_Nmm=[sum(R[i][k] * soma[k] for k in range(3)) for i in range(3)],
    )


# --------------------------------------------------------------------------- capacidade máxima
def _escalar(j: s.Junta, caso: int, lam: float) -> s.Junta:
    c = j.cargas[caso]
    novo = c.model_copy(update={k: getattr(c, k) * lam for k in ("Fx_N", "Fy_N", "Fz_N", "Mx_Nmm", "My_Nmm", "Mz_Nmm")})
    return j.model_copy(update={"cargas": [novo]})


def _utils(j: s.Junta) -> dict[str, tuple[float, str, str]]:
    r = analisar(j)
    return {v.id: (v.utilizacao, v.titulo, v.parafuso) for v in r.verificacoes
            if v.status in {"PASS", "FAIL"} and v.utilizacao is not None and v.grupo not in {"Pré-carga e montagem"}}


def capacidade_maxima(j: s.Junta, caso: int = 0) -> s.ResultadoDeCapacidade:
    """Para o caminho de carga ``λ·caso`` (pré-carga e demais condições fixas), o primeiro λ de cada modo.

    Varre λ em escala geométrica e refina por bisseção onde a utilização cruza 1 (respeita a mudança de
    regime e não assume monotonicidade: vale o primeiro cruzamento). λ > 1 significa folga.
    """
    if not 0 <= caso < len(j.cargas):
        raise ValueError("Caso de carga inexistente.")
    c = j.cargas[caso]
    if not any((c.Fx_N, c.Fy_N, c.Fz_N, c.Mx_Nmm, c.My_Nmm, c.Mz_Nmm)):
        return s.ResultadoDeCapacidade(caso=c.nome, modos=[], primeiro=None, aviso="O caso não tem carga: nada a escalar.")
    base = analisar(_escalar(j, caso, 1.0))
    if base.conclusao == "BLOQUEADO":
        return s.ResultadoDeCapacidade(caso=c.nome, modos=[], primeiro=None, aviso=base.resumo)
    lambdas = [10 ** (k / 20 - 3) for k in range(0, 121)]  # 1e-3 … 1e3
    ids = [v.id for v in base.verificacoes if v.status in {"PASS", "FAIL"} and v.grupo != "Pré-carga e montagem"
           and v.utilizacao is not None]
    limites: dict[str, float | None] = dict.fromkeys(ids)
    titulos = {v.id: (v.titulo, v.parafuso) for v in base.verificacoes}
    cache = {lam: _utils(_escalar(j, caso, lam)) for lam in lambdas}
    for id_ in ids:
        anterior = None
        for lam in lambdas:
            u = cache[lam].get(id_)
            if u is None:
                continue
            if u[0] >= 1.0:
                if anterior is None:
                    limites[id_] = lam
                else:
                    baixo, alto = anterior, lam
                    for _ in range(40):
                        meio = (baixo + alto) / 2
                        um = _utils(_escalar(j, caso, meio)).get(id_)
                        if um is not None and um[0] >= 1.0:
                            alto = meio
                        else:
                            baixo = meio
                    limites[id_] = alto
                break
            anterior = lam
    modos = [s.ModoLimite(verificacao_id=i, titulo=titulos[i][0], parafuso=titulos[i][1], lambda_limite=limites[i],
                          situacao="limite" if limites[i] is not None else "sem limite até 1000×")
             for i in ids]
    modos.sort(key=lambda m: (m.lambda_limite is None, m.lambda_limite or 0.0))
    primeiro = next((m for m in modos if m.lambda_limite is not None), None)
    aviso = ("Caminho de carga proporcional ao caso escolhido; pré-carga e demais condições fixas. "
             "λ é o multiplicador do caso em que a utilização (com o fator n requerido) chega a 100 %.")
    return s.ResultadoDeCapacidade(caso=c.nome, modos=modos, primeiro=primeiro, aviso=aviso)


# --------------------------------------------------------------------------- sensibilidade
_PARAMETROS: list[tuple[str, str]] = [
    ("pretensao.fracao_prova", "Fração da prova na pré-carga"),
    ("pretensao.K", "Fator de torque K"),
    ("pretensao.dispersao_pct", "Dispersão do aperto (%)"),
    ("pretensao.perda_pct", "Perda de pré-carga (%)"),
    ("atrito.mu", "Atrito da interface μ"),
    ("fs_requerido", "Fator de segurança requerido"),
    ("carga", "Carga externa (todos os casos)"),
    ("rigidez.semiangulo_deg", "Semiângulo do cone (°)"),
]


def _ler(j: s.Junta, caminho: str) -> float:
    if caminho == "carga":
        return 1.0
    obj: object = j
    for parte in caminho.split("."):
        obj = getattr(obj, parte)
    return float(obj)  # type: ignore[arg-type]


def _com(j: s.Junta, caminho: str, valor: float) -> s.Junta:
    if caminho == "carga":
        return j.model_copy(update={"cargas": [
            c.model_copy(update={k: getattr(c, k) * valor for k in
                                 ("Fx_N", "Fy_N", "Fz_N", "Mx_Nmm", "My_Nmm", "Mz_Nmm")}) for c in j.cargas]})
    partes = caminho.split(".")
    if len(partes) == 1:
        return j.model_copy(update={partes[0]: valor})
    interno = getattr(j, partes[0])
    return j.model_copy(update={partes[0]: interno.model_copy(update={partes[1]: valor})})


def _util_global(r: s.ResultadoDaJunta) -> float | None:
    return r.governante.utilizacao if r.governante else None


def sensibilidade(j: s.Junta, variacao_pct: float = 10.0) -> s.ResultadoDeSensibilidade:
    """Varia cada parâmetro (um por vez) em ±variação e mostra a utilização governante e o status."""
    base = analisar(j)
    linhas = []
    for caminho, rotulo in _PARAMETROS:
        v0 = _ler(j, caminho)
        if v0 == 0 and caminho != "carga":
            continue
        baixo, alto = v0 * (1 - variacao_pct / 100), v0 * (1 + variacao_pct / 100)
        rb, ra = analisar(_com(j, caminho, baixo)), analisar(_com(j, caminho, alto))
        linhas.append(s.Sensibilidade(
            parametro=caminho, rotulo=rotulo, valor_base=v0, valor_baixo=baixo, valor_alto=alto,
            util_baixo=_util_global(rb), util_alto=_util_global(ra), util_base=_util_global(base),
            status_baixo=rb.conclusao, status_alto=ra.conclusao,
        ))
    return s.ResultadoDeSensibilidade(linhas=linhas, variacao_pct=variacao_pct)


# --------------------------------------------------------------------------- dimensionamento inverso
def _massa_do_parafuso_kg(Ad_mm2: float, At_mm2: float, L: float, LT: float, d: float) -> float:
    haste = Ad_mm2 * max(L - LT, 0.0) + At_mm2 * min(LT, L)
    cabeca = 0.6 * d * 1.6 * d * d * 0.8  # cabeça sextavada aproximada (altura 0,6 d, ~1,6 d de largura)
    return (haste + cabeca) * 7.85e-6


def _com_quantidade(j: s.Junta, quantidade: int) -> s.Junta:
    g = j.grupo
    if g.tipo in {"circular", "linha"}:
        return j.model_copy(update={"grupo": g.model_copy(update={"n": quantidade})})
    if g.tipo == "retangular":
        # Mantém nx (a direção da carga) e ajusta ny para chegar perto da quantidade pedida.
        linhas = max(1, ceil(quantidade / g.nx))
        return j.model_copy(update={"grupo": g.model_copy(update={"ny": linhas})})
    return j


def _quantidade_real(j: s.Junta) -> int:
    r = analisar(j)
    return r.grupo.n if r.grupo else 0


def dimensionar(p: s.PedidoDimensionamento) -> s.ResultadoDoDimensionamento:
    """Busca discreta de rosca, classe, quantidade e pré-carga; compara todas as verificações obrigatórias."""
    base = p.junta
    familia = base.fixador.rosca.familia
    if familia == "personalizada" and not p.designacoes:
        raise ValueError("Rosca personalizada não entra na busca: escolha uma família do catálogo.")
    todas = [r for r in catalogo.roscas_do_catalogo() if r.familia == familia]
    designacoes = p.designacoes or [r.designacao for r in todas if 6 <= r.d_mm <= 36]
    classes = p.classes or [base.fixador.classe]
    quantidades = p.quantidades or [_quantidade_real(base)]
    fracoes = p.pre_carga_prova or [base.pretensao.fracao_prova]
    if len(designacoes) * len(classes) * len(quantidades) * len(fracoes) > MAX_CANDIDATAS:
        raise ValueError(f"Busca grande demais (mais de {MAX_CANDIDATAS} candidatas): reduza as listas.")
    alternativas: list[s.Alternativa] = []
    avaliadas = 0
    for desig in designacoes:
        item = catalogo.achar_rosca(familia, desig)
        if item is None:
            continue
        for classe in classes:
            for q in quantidades:
                for frac in fracoes:
                    avaliadas += 1
                    cand = _com_quantidade(base, q).model_copy(update={
                        "fixador": base.fixador.model_copy(update={
                            "rosca": s.Rosca(familia=familia, designacao=item.designacao), "classe": classe,
                            "comprimento_mm": None, "comprimento_roscado_mm": None, "furo_mm": None,
                            "Sp_MPa": None, "Sy_MPa": None, "Sut_MPa": None, "Se_MPa": None,
                        }),
                        "pretensao": base.pretensao.model_copy(update={"metodo": "percentual_prova",
                                                                       "fracao_prova": frac}),
                    })
                    r = analisar(cand)
                    if r.geometria is None:
                        continue
                    util = r.governante.utilizacao if r.governante else None
                    fs = r.governante.fs if r.governante else None
                    viavel = r.conclusao == "APROVADO"
                    massa = r.grupo.n * _massa_do_parafuso_kg(
                        r.geometria.Ad_mm2, r.geometria.At_mm2, r.geometria.L_mm or 0.0,
                        r.geometria.LT_mm or 0.0, r.geometria.d_mm,
                    ) if r.grupo else 0.0
                    nota = "" if viavel else (r.bloqueios[0] if r.bloqueios else (
                        r.ausentes[0] if r.conclusao == "INCOMPLETO" and r.ausentes else r.resumo))
                    alternativas.append(s.Alternativa(
                        designacao=item.designacao, classe=classe, quantidade=r.grupo.n if r.grupo else q,
                        comprimento_mm=r.geometria.L_mm or 0.0, fracao_prova=frac, conclusao=r.conclusao,
                        viavel=viavel, util_max=util, fs_min=fs, massa_kg=massa,
                        custo=(p.custo_por_parafuso * (r.grupo.n if r.grupo else q)
                               if p.custo_por_parafuso is not None else None),
                        governante=r.governante.titulo if r.governante else "", nota=nota,
                    ))
    alternativas.sort(key=lambda a: (not a.viavel, a.massa_kg, a.quantidade, a.util_max or 9e9))
    return s.ResultadoDoDimensionamento(
        alternativas=alternativas[:200], avaliadas=avaliadas,
        aviso="Viável = APROVADO (todas as verificações obrigatórias calculadas e atendidas). "
              "Comprimento do parafuso sugerido por alternativa; massa aproximada só do parafuso.",
    )


def catalogo_para_api() -> s.CatalogoDeFixadores:
    """As roscas e classes de resistência que a tela oferece, com a fonte e o aviso de edição."""
    return s.CatalogoDeFixadores(
        roscas=[
            s.ItemDoCatalogoDeRoscas(familia=r.familia, designacao=r.designacao, d_mm=r.d_mm, p_mm=r.p_mm,  # type: ignore[arg-type]
                                     At_mm2=r.At_mm2, Ar_mm2=r.Ar_mm2)
            for r in catalogo.roscas_do_catalogo()
        ],
        classes=[
            s.ClasseDoCatalogo(id=c.id, norma=c.norma, faixa=c.faixa, d_min_mm=c.d_min, d_max_mm=c.d_max,
                               Sp_MPa=c.Sp, Sy_MPa=c.Sy, Sut_MPa=c.Sut, Se_MPa=c.Se, material=c.material, fonte=c.fonte)
            for c in catalogo.CLASSES
        ],
        fonte=catalogo.FONTE, edicao=catalogo.EDICAO,
        aviso="Tabelas do Shigley (valores históricos): confira a norma vigente e o certificado do lote antes de usar em projeto.",
        materiais_empiricos=catalogo.MATERIAIS_EMPIRICOS,
    )
