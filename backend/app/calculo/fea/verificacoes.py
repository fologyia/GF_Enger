"""Verificações dos resultados, uma função por regra.

Cada função recebe só números já medidos e devolve a verificação pronta, com a equação e a substituição.
"Obrigatória" decide a conclusão; as outras, quando não atendem, viram alerta.
"""

from __future__ import annotations

from math import dist, sqrt

from app.schemas import resultados_fea as s

EN_1993 = "EN 1993-1-5:2006, Anexo C (C.8), por analogia"
BAUMEL_SEEGER = "Bäumel e Seeger (1990), lei uniforme de materiais para aço não ligado"
VON_MISES = "Critério de von Mises"
EQUIVALENTE = "Deformação equivalente do SolidWorks Simulation: ESTRN = √(2/3 · e:e)"


def num(valor: float | None, casas: int = 2) -> str:
    """Número em pt-BR: vírgula decimal e milhar separado por ponto."""
    if valor is None:
        return "—"
    valor = round(valor, casas) + 0.0  # sem "−0,00"
    return f"{valor:,.{casas}f}".replace(",", "\0").replace(".", ",").replace("\0", ".").replace("-", "−")


def pct(valor: float | None, casas: int = 2) -> str:
    return f"{num(valor, casas)}\u00a0%" if valor is not None else "—"


def uso(utilizacao: float | None) -> str:
    """Demanda sobre limite em %. Passou de 999 %, o número exato não ajuda: a demanda e o limite estão ao lado."""
    if utilizacao is None:
        return "—"
    return "> 999\u00a0%" if 100 * utilizacao >= 999.5 else pct(100 * utilizacao, 0)


def razao_teorica(m: s.Material) -> float:
    """σvM/ESTRN no regime elástico: 3G = 3E/[2(1+ν)]."""
    return 3 * m.E_MPa / (2 * (1 + m.nu))


def deformacao_de_escoamento(m: s.Material, fy: float) -> float:
    """Deformação equivalente do Simulation quando a tensão chega ao fy."""
    return fy / razao_teorica(m)


def neuber(m: s.Material, fy: float, sigma_e: float) -> tuple[float, float]:
    """Tensão e deformação plástica locais pela regra de Neuber, com a lei bilinear (informativo)."""
    et = m.Et_MPa or 0.0
    energia = sigma_e**2 / m.E_MPa
    ey = fy / m.E_MPa
    b = fy - et * ey
    e = energia / fy if et == 0 else (-b + sqrt(b * b + 4 * et * energia)) / (2 * et)
    tensao = fy + et * (e - ey)
    return tensao, max(0.0, e - tensao / m.E_MPa)


def plastica_na_bilinear(m: s.Material, fy: float, sigma: float) -> float | None:
    """Deformação plástica que a lei bilinear exige para chegar à tensão ``sigma``."""
    if not m.Et_MPa or sigma <= fy or m.Et_MPa >= m.E_MPa:
        return None
    encruamento = m.E_MPa * m.Et_MPa / (m.E_MPa - m.Et_MPa)
    return (sigma - fy) / encruamento


def _faltou(codigo: str, titulo: str, texto: str, *, obrigatoria: bool = True, equacao: str = "",
            referencia: str = "") -> s.VerificacaoFea:
    return s.VerificacaoFea(codigo=codigo, titulo=titulo, status="NOT_EVALUATED", obrigatoria=obrigatoria, texto=texto,
                         equacao=equacao, referencia=referencia)


def escoamento(m: s.Material, fy: float | None, sigma: float | None, fs: float, *, fator_de_carga: float = 1.0,
               obrigatoria: bool = True, do_fos: bool = False, peca: str = "") -> s.VerificacaoFea:
    titulo, equacao = "Escoamento pela tensão de von Mises", "σvM,máx ≤ fy / FS"
    if sigma is None:
        return _faltou("escoamento", titulo, "Falta o CSV da tensão de von Mises.", obrigatoria=obrigatoria,
                       equacao=equacao, referencia=VON_MISES)
    if fy is None:
        return _faltou("escoamento", titulo, "Informe o fy do material.", obrigatoria=obrigatoria,
                       equacao=equacao, referencia=VON_MISES)
    demanda, admissivel = sigma * fator_de_carga, fy / fs
    inicio = fy / demanda if demanda > 0 else None
    partes = [f"σvM,máx = {num(demanda, 1)} MPa{_em(peca)}; fy/FS = {num(fy, 0)}/{num(fs, 2)} = {num(admissivel, 1)} MPa"]
    if fator_de_carga != 1.0:
        partes.append(f"tensão levada à carga nominal pelo fator {num(fator_de_carga, 3)} (análise linear)")
    textos = []
    if inicio:
        textos.append(f"O escoamento começa com {num(inicio, 3)} vez(es) a carga considerada.")
    if do_fos:
        textos.append("A tensão máxima foi deduzida do fator de segurança, porque o pico está fora do CSV de tensão.")
    return s.VerificacaoFea(
        codigo="escoamento", titulo=titulo, status="PASS" if demanda <= admissivel else "FAIL", obrigatoria=obrigatoria,
        demanda=demanda, capacidade=admissivel, unidade="MPa", utilizacao=demanda / admissivel, equacao=equacao,
        substituicao="; ".join(partes), referencia=VON_MISES, texto=" ".join(textos),
    )


def _da_etapa(etapa: int | None) -> str:
    return f" na etapa {etapa}" if etapa is not None else ""


def _em(nome: str) -> str:
    return f" em {nome}" if nome else ""


def deformacao_plastica(limite_pct: float, pecas: list[s.PecaLida], evolucao: list[s.PontoDaEvolucao]) -> s.VerificacaoFea:
    """Pior deformação plástica entre as peças e as etapas: a lida ou, sem ela, os limites pela total e pela tensão."""
    titulo, equacao = "Deformação plástica máxima", "εp,máx ≤ limite"
    pontos = [(p, i, p.plastica_min_pct[i], p.plastica_max_pct[i]) for p in pecas for i in range(len(p.etapas))]
    certas = [(p, i, x) for p, i, x, _ in pontos if x is not None]
    if not certas:
        fase = {e.etapa: e.fase for e in evolucao}
        so_alivio = any(x is not None and fase.get(p.etapas[i]) == "alivio" for p in pecas for i, x in enumerate(p.deformacao_pct))
        return _faltou("plastica", titulo, "Na etapa de alívio a deformação total não limita a plástica acumulada. Exporte a deformação do tipo Plástica."
                       if so_alivio else "Falta o CSV da deformação plástica (ou, com a tensão, o da total).", equacao=equacao, referencia=EN_1993)
    p, i, minimo = max(certas, key=lambda k: k[2])
    if p.plastica_lida and (minimo > limite_pct or all(q.plastica_lida for q in pecas)):
        return s.VerificacaoFea(
            codigo="plastica", titulo=titulo, status="PASS" if minimo <= limite_pct else "FAIL", demanda=minimo,
            capacidade=limite_pct, unidade="%", utilizacao=minimo / limite_pct, equacao=equacao, referencia=EN_1993,
            substituicao=f"εp,máx = {pct(minimo, 3)}{_em(p.nome)}{_da_etapa(p.etapas[i])}; limite = {pct(limite_pct)}",
        )
    if minimo > limite_pct:
        total = p.deformacao_pct[i] or 0.0
        return s.VerificacaoFea(
            codigo="plastica", titulo=titulo, status="FAIL", demanda=minimo, capacidade=limite_pct, unidade="%", utilizacao=minimo / limite_pct,
            equacao="εp,máx ≥ ESTRN,máx − σvM,máx/(3G) > limite", referencia=EN_1993,
            substituicao=f"ESTRN,máx = {pct(total, 3)}{_em(p.nome)}{_da_etapa(p.etapas[i])}; parte elástica de no máximo "
                         f"{pct(total - minimo, 3)}; εp,máx ≥ {pct(minimo, 3)}; limite = {pct(limite_pct)}",
            texto="Sem o CSV da plástica, a deformação total menos a maior parte elástica possível já passa do limite.",
        )
    if any(x is not None and y is None for _, _, x, y in pontos):
        return _faltou("plastica", titulo, "Na etapa de alívio falta a tensão para limitar a plástica acumulada. Exporte a deformação do tipo Plástica.",
                       equacao=equacao, referencia=EN_1993)
    p, i, maximo = max(((q, k, y) for q, k, _, y in pontos if y is not None), key=lambda k: k[2])
    if maximo > limite_pct:
        return _faltou("plastica", titulo, f"Pela deformação total, a plástica{_em(p.nome)}{_da_etapa(p.etapas[i])} fica entre "
                       f"{pct(p.plastica_min_pct[i], 3)} e {pct(maximo, 3)}, dos dois lados do limite. Exporte a deformação do tipo Plástica.",
                       equacao=equacao, referencia=EN_1993)
    total = p.deformacao_pct[i] or 0.0
    crescente = maximo <= total + 1e-12
    return s.VerificacaoFea(
        codigo="plastica", titulo=titulo, status="PASS", demanda=maximo, capacidade=limite_pct, unidade="%", utilizacao=maximo / limite_pct,
        equacao="εp,máx ≤ ESTRN,máx ≤ limite" if crescente else "εp,máx ≤ ESTRN,máx + σvM,máx/(3G) ≤ limite", referencia=EN_1993,
        substituicao=f"ESTRN,máx = {pct(total, 3)}" + ("" if crescente else f"; εp,máx ≤ {pct(maximo, 3)}")
                     + f"{_em(p.nome)}{_da_etapa(p.etapas[i])}; limite = {pct(limite_pct)}",
        texto="Sem o CSV da plástica, a deformação total serve de teto"
              + (": com carga crescente a plástica é sempre menor." if crescente else ", somada à maior parte elástica possível."),
    )


# --------------------------------------------------------------------------- subida e ciclos


def inicio_do_escoamento(pecas: list[s.PecaLida], nominal: float | None, unidade: str, *, sem_pico: bool = False) -> s.VerificacaoFea:
    """Carga em que cada peça começa a escoar na primeira subida, contra a carga nominal."""
    titulo, equacao = "Início do escoamento", "carga de escoamento ≥ carga nominal"
    com = sorted((p for p in pecas if p.carga_do_escoamento is not None), key=lambda p: p.carga_do_escoamento or 0.0)
    if not com and sem_pico:
        return _faltou("inicio", titulo, "Nenhuma peça escoa nas etapas exportadas, mas o pico da carga não está entre elas.",
                       obrigatoria=False, equacao=equacao, referencia=VON_MISES)
    if not com:
        return s.VerificacaoFea(codigo="inicio", titulo=titulo, status="PASS", obrigatoria=False, equacao=equacao, referencia=VON_MISES,
                             texto="Nenhuma peça escoa na primeira subida da carga.")
    primeira = com[0].carga_do_escoamento or 0.0
    partes = [f"{p.nome or 'modelo'}: {'abaixo de ' if p.escoou_antes else ''}{num(p.carga_do_escoamento, 2)} {unidade}" for p in com]
    if nominal is None:
        return _faltou("inicio", titulo, "Primeiro escoamento, em " + "; ".join(partes) + ". Informe a carga nominal para comparar.",
                       obrigatoria=False, equacao=equacao, referencia=VON_MISES)
    return s.VerificacaoFea(
        codigo="inicio", titulo=titulo, status="PASS" if primeira >= nominal and not com[0].escoou_antes else "FAIL",
        obrigatoria=False, demanda=nominal, capacidade=primeira, unidade=unidade, equacao=equacao, referencia=VON_MISES,
        utilizacao=nominal / primeira if primeira > 0 else None,
        substituicao="; ".join(partes) + f"; nominal = {num(nominal, 2)} {unidade}",
        texto="Carga estimada pela última etapa ainda elástica. Escoar num ponto é permitido na análise não linear; "
              "o que decide é a deformação plástica.")


def faixa_de_tensao(ciclos: list[s.CicloDoEstudo], p: s.PecaLida, razao: float) -> s.VerificacaoFea:
    """Se o alívio é elástico: a faixa de tensão entre pico e alívio não chega a duas vezes o fy."""
    titulo, equacao = "Alívio sem escoar de volta", "ΔσvM ≤ 2 · fy e Δε ≤ 2 · fy / (3G)"
    com = [c for c in ciclos if c.faixa_de_tensao_MPa is not None]
    if not com or not p.fy_MPa:
        return _faltou("faixa", titulo, "Precisa das seis componentes de tensão no pico e no alívio, e do fy.", obrigatoria=False,
                       equacao=equacao, referencia=VON_MISES)
    limite = 2 * p.fy_MPa
    elastica = 100 * limite / razao
    # A tensão quase não passa de 2·fy num aço que encrua pouco; é a deformação que mostra se o alívio foi elástico.
    pior = max(com, key=lambda c: max((c.faixa_de_tensao_MPa or 0.0) / limite, (c.faixa_de_deformacao_pct or 0.0) / elastica))
    faixa, deformacao = pior.faixa_de_tensao_MPa or 0.0, pior.faixa_de_deformacao_pct
    passa = faixa <= limite and (deformacao is None or deformacao <= 1.1 * elastica)
    pela_tensao = deformacao is None or faixa / limite >= deformacao / elastica
    demanda, capacidade = (faixa, limite) if pela_tensao else (deformacao or 0.0, elastica)
    return s.VerificacaoFea(
        codigo="faixa", titulo=titulo, status="PASS" if passa else "FAIL", obrigatoria=False, demanda=demanda, capacidade=capacidade,
        unidade="MPa" if pela_tensao else "%", utilizacao=demanda / capacidade, equacao=equacao, referencia=VON_MISES,
        substituicao=f"ΔσvM = {num(faixa, 0)} MPa{_em(p.nome)}, da etapa {pior.pico} para a {pior.alivio}; 2 · {num(p.fy_MPa, 0)} = {num(limite, 0)} MPa"
                     + (f"; Δε = {pct(deformacao, 3)}; limite elástico {pct(elastica, 3)}" if deformacao is not None else ""),
        texto="Ao tirar a carga, a peça volta em regime elástico." if passa else
        "Ao tirar a carga, a peça escoa no sentido contrário: cada ciclo soma deformação plástica e conta como fadiga de baixo ciclo.")


def deformacao_progressiva(ciclos: list[s.CicloDoEstudo], p: s.PecaLida) -> s.VerificacaoFea:
    """Dois picos de mesma carga deixam a mesma deformação depois do alívio? Se ela cresce, a peça não se acomodou."""
    titulo, equacao = "Acomodação entre ciclos iguais", "(εres,2 − εres,1) / εres,1 ≤ 10 %"
    pares = [(a, b) for a, b in zip(ciclos[:-1], ciclos[1:], strict=True)
             if abs(a.carga_do_pico - b.carga_do_pico) <= 0.01 * abs(a.carga_do_pico)
             and a.deformacao_residual_pct is not None and b.deformacao_residual_pct is not None]
    if not pares:
        return _faltou("acomodacao", titulo, "Precisa de dois picos seguidos com a mesma carga e da deformação depois de cada alívio. "
                       "Uma curva 0-1-0-1-0 já serve.", obrigatoria=False, equacao=equacao)
    a, b = pares[-1]
    ra, rb = a.deformacao_residual_pct or 0.0, b.deformacao_residual_pct or 0.0
    # Abaixo de 0,02 % de acréscimo não há o que acumular: é arredondamento da solução.
    cresce = 100 * (rb - ra) / max(ra, 1e-9) if rb - ra > 0.02 else 0.0
    passa = cresce <= 10
    return s.VerificacaoFea(
        codigo="acomodacao", titulo=titulo, status="PASS" if passa else "FAIL", obrigatoria=False, demanda=cresce, capacidade=10, unidade="%",
        utilizacao=cresce / 10, equacao=equacao,
        substituicao=f"deformação que sobra{_em(p.nome)}: {pct(ra, 3)} na etapa {a.alivio} e {pct(rb, 3)} na etapa {b.alivio}",
        texto="Repetir a mesma carga não soma deformação: a peça se acomodou." if passa else
        "Repetir a mesma carga soma deformação. Dois ciclos não dizem se isso para: rode mais ciclos iguais antes de aceitar a peça.")


def segunda_subida(x: s.RegimeDosCiclos) -> s.VerificacaoFea:
    """Ao repetir a mesma carga, algum ponto volta a escoar?"""
    ruins = sorted((p for p in x.pecas if p.acumula_pct or p.alterna_pct), key=lambda p: -p.somada_max_pct)
    quais = "; ".join(f"{p.nome or 'modelo'}: {pct(p.acumula_pct, 1)} dos elementos somam deformação, {pct(p.alterna_pct, 1)} escoam nos dois "
                      f"sentidos; maior acréscimo {pct(p.somada_max_pct, 3)}" for p in ruins)
    return s.VerificacaoFea(
        codigo="segunda_subida", titulo="Segunda subida elástica", status="FAIL" if ruins else "PASS", obrigatoria=False,
        equacao="Δε entre picos e entre alívios ≤ 0,02 % e Δε no alívio ≤ 2 · fy / (3G)", referencia=VON_MISES,
        substituicao=quais or f"etapas {x.picos[0]} → {x.alivios[0]} e {x.picos[1]} → {x.alivios[1]}",
        texto="Ao repetir a mesma carga, parte da peça escoa de novo: ela ainda não se acomodou." if ruins else
        "Ao repetir a mesma carga, nenhum ponto escoa de novo: a peça responde em regime elástico.")


def baixo_ciclo(ciclos: list[s.CicloDoEstudo], p: s.PecaLida, exigidos: float | None) -> s.VerificacaoFea:
    """Ciclos até a trinca, pela faixa de deformação do pior ciclo e a lei uniforme de materiais."""
    titulo, equacao = "Fadiga de baixo ciclo (estimativa)", "Δε/2 = 1,5·(fu/E)·(2N)^−0,087 + 0,59·ψ·(2N)^−0,58"
    com = [c for c in ciclos if c.vida_em_ciclos is not None]
    if not com:
        return _faltou("baixo_ciclo", titulo, "Precisa das componentes de deformação no pico e no alívio (a macro exporta) e do fu.",
                       obrigatoria=exigidos is not None, equacao=equacao, referencia=BAUMEL_SEEGER)
    pior = min(com, key=lambda c: c.vida_em_ciclos or 0.0)
    vida = pior.vida_em_ciclos or 0.0
    substituicao = (f"Δε = {pct(pior.faixa_de_deformacao_pct, 3)}{_em(p.nome)}, da etapa {pior.pico} para a {pior.alivio}; "
                    + ("N > 1.000.000 de ciclos" if vida >= 1e6 else f"N ≈ {num(float(f'{vida:.2g}'), 0)} ciclos"))
    texto = ("Estimativa a partir do fu, sem solda, corrosão nem tensão média. Dá a ordem de grandeza; "
             "para liberar a peça por fadiga, use ensaio ou norma.")
    if exigidos is None:
        return s.VerificacaoFea(codigo="baixo_ciclo", titulo=titulo, status="NOT_EVALUATED", obrigatoria=False, demanda=vida, unidade="ciclos",
                             equacao=equacao, referencia=BAUMEL_SEEGER, substituicao=substituicao,
                             texto="Informe os ciclos exigidos nos critérios para comparar. " + texto)
    return s.VerificacaoFea(codigo="baixo_ciclo", titulo=titulo, status="PASS" if vida >= exigidos else "FAIL", demanda=exigidos, capacidade=vida,
                         unidade="ciclos", utilizacao=exigidos / vida if vida > 0 else None, equacao=equacao, referencia=BAUMEL_SEEGER,
                         substituicao=substituicao + f"; exigidos {num(exigidos, 0)}", texto=texto)


# --------------------------------------------------------------------------- coerência do modelo


def deslocamento_imposto(vinculos: list[s.VinculoDoEstudo]) -> s.VerificacaoFea:
    titulo, equacao = "Vínculos sem deslocamento imposto", "deslocamento prescrito = 0"
    impostos = [(v, d, x) for v in vinculos for d, x in zip(v.direcoes, v.imposto_mm, strict=False) if x]
    if not impostos:
        return s.VerificacaoFea(codigo="vinculo", titulo=titulo, status="PASS", obrigatoria=False, equacao=equacao,
                             texto="Nenhum vínculo do estudo empurra a peça.")
    nomes = "; ".join(f"“{v.nome}”{_em(v.pecas)} impõe {num(x, 3)} mm na direção {d.removeprefix('direção ')}" for v, d, x in impostos)
    return s.VerificacaoFea(
        codigo="vinculo", titulo=titulo, status="FAIL", obrigatoria=False, equacao=equacao, substituicao=nomes,
        texto="Esse vínculo empurra a peça e cria tensão que não vem da carga. Se a intenção era só travar, o valor tem de ser zero.")


def tensao_sem_carga(pecas: list[s.PecaLida], evolucao: list[s.PontoDaEvolucao], *, sem_pico: bool = False) -> s.VerificacaoFea:
    """Peça mais tensionada sem carga do que com ela: algo além da carga está agindo."""
    titulo, equacao = "Tensão que não vem da carga", "σvM no alívio < σvM no pico anterior"
    maior = max((abs(e.carga) for e in evolucao if e.carga is not None), default=0.0)
    if sem_pico:
        return _faltou("sem_carga", titulo, "Precisa do pico da carga para comparar com a etapa sem carga.", obrigatoria=False, equacao=equacao)
    if not maior:
        return _faltou("sem_carga", titulo, "Informe a carga de cada etapa.", obrigatoria=False, equacao=equacao)
    achadas, conferiu = [], False
    for p in pecas:
        pico = 0.0
        pior: tuple[float, int | None] | None = None
        for e, sigma in zip(evolucao, p.tensao_MPa, strict=True):
            if sigma is None or e.carga is None:
                continue
            if abs(e.carga) > 0.01 * maior:
                pico = max(pico, sigma)
            elif pico:
                conferiu = True
                if sigma > 1.02 * pico and (pior is None or sigma > pior[0]):
                    pior = (sigma, e.etapa)
        if pior is not None:
            achadas.append(f"{p.nome or 'modelo'}: {num(pior[0], 0)} MPa{_da_etapa(pior[1])}, sem carga")
    if not conferiu:
        return s.VerificacaoFea(codigo="sem_carga", titulo=titulo, status="NOT_APPLICABLE", obrigatoria=False, equacao=equacao,
                             texto="Nenhuma etapa sem carga depois de um pico foi exportada.")
    return s.VerificacaoFea(
        codigo="sem_carga", titulo=titulo, status="FAIL" if achadas else "PASS", obrigatoria=False, equacao=equacao, substituicao="; ".join(achadas),
        texto="Sem a carga, a tensão passa da que havia no pico. Procure vínculo com deslocamento imposto, ajuste com interferência ou contato preso."
        if achadas else "Sem a carga, a tensão de cada peça cai em relação ao pico.")


def qualidade_da_malha(q: s.QualidadeDaMalha, pico: s.PontoMedido | None) -> s.VerificacaoFea:
    titulo, equacao = "Qualidade da malha", "razão de aspecto ≤ 3 em 90 % dos elementos; jacobiano ≤ 40"
    passa = q.ate_3_pct >= 90 and (q.pior_jacobiano or 0) <= 40
    texto = "A forma dos elementos é boa no geral." if passa else "Muitos elementos alongados ou distorcidos. Refine a malha nas transições."
    if q.pior_ponto is not None:
        x, y, z = q.pior_ponto
        texto += f" O pior elemento está em ({num(x, 0)}; {num(y, 0)}; {num(z, 0)}) mm"
        texto += f", a {num(dist(q.pior_ponto, pico.ponto), 0)} mm do ponto de maior tensão." if pico is not None else "."
    return s.VerificacaoFea(
        codigo="qualidade", titulo=titulo, status="PASS" if passa else "FAIL", obrigatoria=False, demanda=90, capacidade=q.ate_3_pct, unidade="%",
        utilizacao=90 / q.ate_3_pct if q.ate_3_pct else None, equacao=equacao, texto=texto,
        referencia="SolidWorks Simulation, ajuda: verificação da qualidade da malha",
        substituicao=f"{pct(q.ate_3_pct, 1)} até 3; {pct(q.acima_de_10_pct)} acima de 10; pior {num(q.pior_razao, 0)}"
                     + (f"; jacobiano máximo {num(q.pior_jacobiano, 1)}" if q.pior_jacobiano else ""))


def carga_de_verificacao(na_etapa: float | None, exigida: float | None, unidade: str, *, sem_pico: bool = False) -> s.VerificacaoFea:
    titulo, equacao = "Carga de verificação atingida", "carga na etapa ≥ carga de verificação"
    if exigida is None or na_etapa is None:
        falta = "a carga de verificação" if exigida is None else "a carga aplicada na etapa exportada"
        return _faltou("carga", titulo, f"Informe {falta}.", equacao=equacao)
    if sem_pico and na_etapa < exigida:
        return _faltou("carga", titulo, f"A maior carga exportada é {num(na_etapa, 2)} {unidade}; a exigida é {num(exigida, 2)} {unidade}. "
                       "O estudo tem um pico maior, que não foi exportado.", equacao=equacao)
    return s.VerificacaoFea(
        codigo="carga", titulo=titulo, status="PASS" if na_etapa >= exigida * (1 - 1e-9) else "FAIL", demanda=exigida,
        capacidade=na_etapa, unidade=unidade, utilizacao=exigida / na_etapa if na_etapa > 0 else None, equacao=equacao,
        substituicao=f"{num(na_etapa, 2)} {unidade} na etapa; exigido {num(exigida, 2)} {unidade}",
    )


def fator_de_seguranca(minimo: float | None, requerido: float, saturados: int, total: int, teto: float | None, *,
                       obrigatoria: bool) -> s.VerificacaoFea:
    titulo, equacao = "Fator de segurança mínimo do Simulation", "FOS,mín ≥ FS requerido"
    if minimo is None:
        return s.VerificacaoFea(codigo="fos", titulo=titulo, status="NOT_APPLICABLE", obrigatoria=False, equacao=equacao,
                             texto="Nenhum CSV de fator de segurança foi enviado.")
    texto = f"{saturados} de {total} nós estão no teto de {num(teto, 2)} da plotagem: neles o FOS real é maior." if saturados else ""
    return s.VerificacaoFea(
        codigo="fos", titulo=titulo, status="PASS" if minimo >= requerido else "FAIL", obrigatoria=obrigatoria,
        demanda=minimo, capacidade=requerido, utilizacao=requerido / minimo if minimo > 0 else None, equacao=equacao,
        substituicao=f"FOS,mín = {num(minimo, 3)}; requerido = {num(requerido, 2)}", texto=texto,
    )


def coerencia_do_material(informado: float | None, deduzido: float | None, nos: int, tolerancia_pct: float, *,
                          obrigatoria: bool) -> s.VerificacaoFea:
    titulo, equacao = "fy do estudo contra o informado", "fy,estudo = σvM · FOS"
    if deduzido is None:
        return s.VerificacaoFea(codigo="material", titulo=titulo, status="NOT_APPLICABLE", obrigatoria=False, equacao=equacao,
                             texto="Precisa dos CSVs de tensão e de fator de segurança da mesma etapa, com nós em comum abaixo do teto.")
    if informado is None:
        return _faltou("material", titulo, f"O estudo usou fy = {num(deduzido, 1)} MPa. Confirme esse valor nos dados do material.",
                       obrigatoria=False, equacao=equacao)
    desvio = 100 * abs(deduzido - informado) / informado
    return s.VerificacaoFea(
        codigo="material", titulo=titulo, status="PASS" if desvio <= tolerancia_pct else "FAIL", obrigatoria=obrigatoria,
        demanda=desvio, capacidade=tolerancia_pct, unidade="%", utilizacao=desvio / tolerancia_pct, equacao=equacao,
        substituicao=f"mediana de σvM · FOS em {nos} nós = {num(deduzido, 1)} MPa; informado = {num(informado, 1)} MPa",
    )


def lei_do_material(lei: s.LeiDoMaterial | None, analise: s.Analise) -> s.VerificacaoFea:
    titulo, equacao = "Lei do material nos pontos", "σvM / ESTRN = 3E / [2(1 + ν)] até o fy"
    nao_linear = analise == "nao_linear"
    if lei is None or lei.comportamento == "indefinido":
        return _faltou("lei", titulo, "Precisa da tensão de von Mises e da deformação da mesma etapa, em pontos próximos.",
                       obrigatoria=False, equacao=equacao, referencia=EQUIVALENTE)
    partes = [f"teórico = {num(lei.razao_teorica_MPa, 0)} MPa"]
    if lei.razao_elastica_MPa:
        partes.append(f"medido abaixo do fy = {num(lei.razao_elastica_MPa, 0)} MPa")
    if lei.razao_acima_fy_MPa:
        partes.append(f"medido acima do fy = {num(lei.razao_acima_fy_MPa, 0)} MPa ({lei.n_acima_fy} pontos)")
    falha = nao_linear and lei.comportamento == "elastico"
    texto = {
        "elastico": "A tensão passa do fy e a deformação não cresce além da lei elástica: o material não escoou nesta rodada."
        if nao_linear else "Resposta proporcional, como se espera da análise linear.",
        "elastoplastico": "Acima do fy a deformação cresce mais que a tensão: o material escoou, como se espera.",
        "abaixo_do_escoamento": "Nenhum ponto passa do fy; a resposta medida é a elástica.",
    }[lei.comportamento]
    return s.VerificacaoFea(codigo="lei", titulo=titulo, status="FAIL" if falha else "PASS", obrigatoria=nao_linear,
                         demanda=lei.razao_acima_fy_MPa or lei.razao_elastica_MPa, capacidade=lei.razao_teorica_MPa,
                         unidade="MPa", equacao=equacao, substituicao="; ".join(partes), referencia=EQUIVALENTE, texto=texto)


def cobertura(fora: list[str], conferiu: bool) -> s.VerificacaoFea:
    titulo = "Pico dentro das faces exportadas"
    if not conferiu:
        return _faltou("cobertura", titulo, "Um só campo não permite conferir. Envie também o fator de segurança ou a deformação.",
                       obrigatoria=False)
    return s.VerificacaoFea(codigo="cobertura", titulo=titulo, status="FAIL" if fora else "PASS", obrigatoria=False,
                         equacao="pico do FOS e da deformação dentro do CSV de tensão",
                         texto=" ".join(fora) or "Os picos dos outros campos caem nas faces do CSV de tensão.")


def pico_localizado(decaimento: list[s.RaioDoPico], maximo: float, raio: float, aresta: str) -> s.VerificacaoFea:
    titulo, equacao = "Pico localizado", "σméd,r / σmáx ≥ 0,75"
    no_raio = [d for d in decaimento if d.raio_mm <= raio + 1e-9 and d.n >= 3]
    if not no_raio or maximo <= 0:
        return _faltou("pico", titulo, "Há poucos nós em volta do pico para medir a queda da tensão.", obrigatoria=False,
                       equacao=equacao)
    d = no_raio[-1]
    razao = d.media / maximo
    local = razao < 0.75
    texto = ("O pico cai rápido: pode ser concentração real ou singularidade (canto vivo, apoio, contato). "
             "Refine a malha ali e compare; o valor continua valendo na verificação." if local
             else "A tensão se mantém em volta do pico: é uma região carregada, não um ponto isolado.")
    if aresta:
        texto += " " + aresta
    return s.VerificacaoFea(codigo="pico", titulo=titulo, status="FAIL" if local else "PASS", obrigatoria=False,
                         demanda=razao, capacidade=0.75, equacao=equacao, texto=texto,
                         substituicao=f"média em r = {num(d.raio_mm, 0)} mm ({d.n} nós) = {num(d.media, 0)} MPa; "
                                      f"máximo = {num(maximo, 0)} MPa; razão = {num(razao, 2)}")


def deslocamento(maximo: float | None, limite: float | None) -> s.VerificacaoFea:
    titulo, equacao = "Deslocamento máximo", "δmáx ≤ δlim"
    if maximo is None or limite is None:
        texto = "Nenhum CSV de deslocamento foi enviado." if maximo is None else \
            f"δmáx = {num(maximo, 3)} mm. Informe o limite para verificar."
        return s.VerificacaoFea(codigo="deslocamento", titulo=titulo,
                             status="NOT_EVALUATED" if limite is not None or maximo is not None else "NOT_APPLICABLE",
                             obrigatoria=limite is not None, equacao=equacao, texto=texto, demanda=maximo, unidade="mm")
    return s.VerificacaoFea(codigo="deslocamento", titulo=titulo, status="PASS" if maximo <= limite else "FAIL", demanda=maximo,
                         capacidade=limite, unidade="mm", utilizacao=maximo / limite, equacao=equacao,
                         substituicao=f"{num(maximo, 3)} mm; limite {num(limite, 3)} mm")


def equilibrio(evolucao: list[s.PontoDaEvolucao], etapa: int | None, tolerancia_pct: float, unidade: str, *,
               pico: float = 0.0) -> s.VerificacaoFea:
    """Reação contra carga em todas as etapas. Sem carga, a reação que sobra é medida contra o maior pico."""
    titulo, equacao = "Equilíbrio entre carga e reação", "|reação − carga| / carga ≤ tolerância"
    maior = max((abs(e.carga) for e in evolucao if e.carga is not None), default=0.0)
    maior = max(maior, pico) if maior else 0.0
    com = [(e, abs(e.carga), abs(e.reacao)) for e in evolucao if e.carga is not None and e.reacao is not None]
    if not maior or not any(e.etapa == etapa for e, _, _ in com):
        return _faltou("equilibrio", titulo, "Informe a carga na etapa e a reação do Simulation (Listar força resultante).",
                       obrigatoria=False, equacao=equacao)

    def desvio(carga: float, reacao: float) -> float:
        return 100 * abs(reacao - carga) / (carga if carga >= 0.05 * maior else maior)

    e, carga, reacao = max(com, key=lambda k: desvio(k[1], k[2]))
    pior = desvio(carga, reacao)
    return s.VerificacaoFea(
        codigo="equilibrio", titulo=titulo, status="PASS" if pior <= tolerancia_pct else "FAIL", demanda=pior, capacidade=tolerancia_pct,
        unidade="%", utilizacao=pior / tolerancia_pct, equacao=equacao,
        substituicao=f"reação = {num(reacao, 3)} {unidade}; carga = {num(carga, 3)} {unidade}; desvio = {pct(pior)}"
                     + (f", na etapa {e.etapa}, a pior de {len(com)}" if len(com) > 1 else ""))


def entre_malhas(linhas: list[s.LinhaDeComparacao], tolerancia_pct: float) -> s.VerificacaoFea:
    titulo, equacao = "Variação do pico entre rodadas", "|σ₂ − σ₁| / σ₁ ≤ tolerância"
    comparaveis = [x for x in linhas if x.comparavel and x.diferenca_pct is not None]
    if not comparaveis:
        return _faltou("malha", titulo, "Nenhuma outra rodada com o mesmo modelo e a mesma carga foi enviada.",
                       obrigatoria=False, equacao=equacao)
    pior = max(comparaveis, key=lambda x: abs(x.diferenca_pct or 0))
    desvio = abs(pior.diferenca_pct or 0)
    return s.VerificacaoFea(codigo="malha", titulo=titulo, status="PASS" if desvio <= tolerancia_pct else "FAIL", obrigatoria=False,
                         demanda=desvio, capacidade=tolerancia_pct, unidade="%", utilizacao=desvio / tolerancia_pct,
                         equacao=equacao, substituicao=f"maior diferença: {pct(desvio)} em {pior.nome}")


def concluir(verificacoes: list[s.VerificacaoFea], bloqueios: list[str]) -> s.Conclusao:
    if bloqueios:
        return "BLOQUEADO"
    obrigatorias = [v for v in verificacoes if v.obrigatoria]
    if any(v.status == "FAIL" for v in obrigatorias):
        return "REPROVADO"
    if not obrigatorias or any(v.status == "NOT_EVALUATED" for v in obrigatorias):
        return "INCOMPLETO"
    return "APROVADO"
