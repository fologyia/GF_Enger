"""Verificações dos resultados, uma função por regra.

Cada função recebe só números já medidos e devolve a verificação pronta, com a equação e a substituição.
"Obrigatória" decide a conclusão; as outras, quando não atendem, viram alerta.
"""

from __future__ import annotations

from math import sqrt

from app.schemas import resultados_fea as s

EN_1993 = "EN 1993-1-5:2006, Anexo C (C.8), por analogia"
VON_MISES = "Critério de von Mises"
EQUIVALENTE = "Deformação equivalente do SolidWorks Simulation: ESTRN = √(2/3 · e:e)"


def num(valor: float | None, casas: int = 2) -> str:
    """Número em pt-BR: vírgula decimal e milhar separado por ponto."""
    if valor is None:
        return "—"
    return f"{valor:,.{casas}f}".replace(",", "\0").replace(".", ",").replace("\0", ".").replace("-", "−")


def pct(valor: float | None, casas: int = 2) -> str:
    return f"{num(valor, casas)}\u00a0%" if valor is not None else "—"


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
               obrigatoria: bool = True, do_fos: bool = False) -> s.VerificacaoFea:
    titulo, equacao = "Escoamento pela tensão de von Mises", "σvM,máx ≤ fy / FS"
    if sigma is None:
        return _faltou("escoamento", titulo, "Falta o CSV da tensão de von Mises.", obrigatoria=obrigatoria,
                       equacao=equacao, referencia=VON_MISES)
    if fy is None:
        return _faltou("escoamento", titulo, "Informe o fy do material.", obrigatoria=obrigatoria,
                       equacao=equacao, referencia=VON_MISES)
    demanda, admissivel = sigma * fator_de_carga, fy / fs
    inicio = fy / demanda if demanda > 0 else None
    partes = [f"σvM,máx = {num(demanda, 1)} MPa; fy/FS = {num(fy, 0)}/{num(fs, 2)} = {num(admissivel, 1)} MPa"]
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


def deformacao_plastica(limite_pct: float, plastica: float | None, total: float | None, *, alivio: bool) -> s.VerificacaoFea:
    titulo, equacao = "Deformação plástica máxima", "εp,máx ≤ limite"
    limite = limite_pct / 100
    if plastica is not None:
        return s.VerificacaoFea(
            codigo="plastica", titulo=titulo, status="PASS" if plastica <= limite else "FAIL", demanda=100 * plastica,
            capacidade=limite_pct, unidade="%", utilizacao=plastica / limite, equacao=equacao, referencia=EN_1993,
            substituicao=f"εp,máx = {pct(100 * plastica, 3)}; limite = {pct(limite_pct)}",
        )
    if total is None:
        return _faltou("plastica", titulo, "Falta o CSV da deformação plástica (ou, com carga crescente, o da total).",
                       equacao=equacao, referencia=EN_1993)
    if alivio:
        return _faltou("plastica", titulo, "Na etapa de alívio a deformação total não limita a plástica acumulada. "
                       "Exporte a deformação do tipo Plástica.", equacao=equacao, referencia=EN_1993)
    if total > limite:
        return _faltou("plastica", titulo, f"A deformação total chega a {pct(100 * total, 3)} e passa do limite; só a plástica "
                       "decide. Exporte a deformação do tipo Plástica.", equacao=equacao, referencia=EN_1993)
    return s.VerificacaoFea(
        codigo="plastica", titulo=titulo, status="PASS", demanda=100 * total, capacidade=limite_pct, unidade="%",
        utilizacao=total / limite, equacao="εp,máx ≤ εtotal,máx ≤ limite", referencia=EN_1993,
        substituicao=f"εtotal,máx = {pct(100 * total, 3)}; limite = {pct(limite_pct)}",
        texto="Sem o CSV da plástica, a deformação total serve de teto: com carga crescente a plástica é sempre menor.",
    )


def carga_de_verificacao(na_etapa: float | None, exigida: float | None, unidade: str) -> s.VerificacaoFea:
    titulo, equacao = "Carga de verificação atingida", "carga na etapa ≥ carga de verificação"
    if exigida is None or na_etapa is None:
        falta = "a carga de verificação" if exigida is None else "a carga aplicada na etapa exportada"
        return _faltou("carga", titulo, f"Informe {falta}.", equacao=equacao)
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


def equilibrio(carga: float | None, reacao: float | None, tolerancia_pct: float, unidade: str) -> s.VerificacaoFea:
    titulo, equacao = "Equilíbrio entre carga e reação", "|reação − carga| / carga ≤ tolerância"
    if carga is None or reacao is None or carga == 0:
        return _faltou("equilibrio", titulo, "Informe a carga na etapa e a reação do Simulation (Listar força resultante).",
                       obrigatoria=False, equacao=equacao)
    desvio = 100 * abs(abs(reacao) - abs(carga)) / abs(carga)
    return s.VerificacaoFea(codigo="equilibrio", titulo=titulo, status="PASS" if desvio <= tolerancia_pct else "FAIL",
                         demanda=desvio, capacidade=tolerancia_pct, unidade="%", utilizacao=desvio / tolerancia_pct,
                         equacao=equacao, substituicao=f"reação = {num(reacao, 3)} {unidade}; carga = {num(carga, 3)} {unidade}; "
                                                       f"desvio = {pct(desvio)}")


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
