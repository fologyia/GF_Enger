"""Texto do memorial a partir dos números, por regras fixas: os mesmos dados dão sempre o mesmo texto."""

from __future__ import annotations

from app.calculo.fea import fadiga, historico
from app.calculo.fea import verificacoes as v
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s


def _campo(r: s.ResultadoDaRodada, grandeza: str) -> s.CampoLido | None:
    return next((c for c in r.campos if c.grandeza == grandeza and c.etapa == r.etapa_avaliada), None)


def lugar(p: s.PontoMedido, face: str = "") -> str:
    x, y, z = p.ponto
    nome = face or p.face
    return f"({num(x, 2)}; {num(y, 2)}; {num(z, 2)}) mm" + (f", em “{nome}”" if nome else "")


def _tensao(r: s.ResultadoDaRodada, vm: s.CampoLido, fy: float | None) -> str:
    e = vm.estatistica
    etapa = f" na etapa {r.etapa_avaliada}" if r.etapa_avaliada is not None else ""
    face = r.pico.face if r.pico is not None and r.tensao_maxima_origem == "campo" else ""
    texto = (f"Foram lidos {num(e.n, 0)} nós de tensão{etapa}. A tensão de von Mises tem média de {num(e.media, 1)} MPa, "
             f"mediana de {num(e.mediana, 1)} MPa e percentil 95 de {num(e.p95, 1)} MPa. O máximo do arquivo é "
             f"{num(e.maximo, 1)} MPa, no nó {vm.maximo.id}, em {lugar(vm.maximo, face)}.")
    if fy:
        acima = sum(f.acima_fy_n for f in r.faces)
        texto += (f" {num(acima, 0)} nós ({pct(100 * acima / e.n, 1)}) passam do fy de {num(fy, 0)} MPa." if acima
                  else f" Nenhum nó do arquivo passa do fy de {num(fy, 0)} MPa.")
    return texto


def _faces(r: s.ResultadoDaRodada) -> str | None:
    carregadas = [f for f in r.faces if not f.sem_carga]
    vazias = [f for f in r.faces if f.sem_carga]
    if len(r.faces) < 2 or not carregadas:
        return None
    pior = max(carregadas, key=lambda f: f.estatistica.maximo)
    texto = (f"A face mais solicitada é “{pior.nome}”, com média de {num(pior.estatistica.media, 1)} MPa e máximo de "
             f"{num(pior.estatistica.maximo, 1)} MPa.")
    if len(vazias) > 4:
        texto += f" Nesta etapa, {len(vazias)} faces quase não têm tensão: não transmitem carga."
    elif vazias:
        nomes = "; ".join(f"“{f.nome}” (máximo de {num(f.estatistica.maximo, 0)} MPa)" for f in vazias)
        texto += f" Nesta etapa, quase não há tensão em: {nomes}. Essa região não transmite carga."
    return texto


def _pecas(r: s.ResultadoDaRodada, rodada: s.Rodada) -> list[str]:
    """O que cada peça aguentou, a subida da carga e o que sobra depois de cada alívio."""
    textos = []
    if len(r.pecas) > 1 and r.etapa_avaliada in r.pecas[0].etapas:
        i = r.pecas[0].etapas.index(r.etapa_avaliada)
        partes = [f"{p.nome}, {num(p.tensao_MPa[i], 0)} MPa" + (f" ({pct(100 * (p.tensao_MPa[i] or 0) / p.fy_MPa, 0)} do fy)" if p.fy_MPa else "")
                  for p in sorted(r.pecas, key=lambda p: -(p.tensao_MPa[i] or 0) / (p.fy_MPa or 1)) if p.verificada and p.tensao_MPa[i] is not None]
        texto = "Tensão máxima por peça: " + "; ".join(partes) + "."
        fora = [p for p in r.pecas if not p.verificada]
        if fora:
            texto += (" Fora da verificação: " + "; ".join(p.nome + (" (material elástico linear)" if p.elastica else "") for p in fora)
                      + ". Nelas a tensão não é real acima do fy.")
        textos.append(texto)
    nome = r.peca_dos_ciclos
    dona = next((p for p in r.pecas if p.nome == nome), None)
    u = rodada.unidade_da_carga
    quem = f"Em {nome}" if nome else "No modelo"
    if dona is not None and (k := historico.rigidez(dona, rodada)) is not None:
        perda = 100 * (1 - k[1] / k[0])
        textos.append(f"{quem}, a rigidez na subida passa de {num(k[0], 1)} para {num(k[1], 1)} {u}/mm até {num(k[2], 2)} {u}: "
                      + (f"cai {pct(perda, 0)}, sinal de escoamento ou de contato que abre." if perda > 10 else
                         "a resposta segue praticamente linear." if perda > -10 else "a peça enrijece, sinal de contato que fecha."))
    com = [c for c in r.ciclos if c.alivio is not None]
    if com:
        partes = []
        for c in com:
            medidas = [f"{pct(c.deformacao_residual_pct, 2)} de deformação" if c.deformacao_residual_pct is not None else "",
                       f"{num(c.deslocamento_residual_mm, 2)} mm de deslocamento" if c.deslocamento_residual_mm is not None else "",
                       f"{num(c.tensao_residual_MPa, 0)} MPa" if c.tensao_residual_MPa is not None else ""]
            partes.append(f"depois de {num(c.carga_do_pico, 2)} {u} (etapa {c.alivio}), " + ", ".join(m for m in medidas if m))
        textos.append(f"{quem}, o que sobra em cada alívio: " + "; ".join(partes) + ".")
    crescem = [c for c in com if (c.ponto_ficou_pct or 0.0) > 1.05 * (c.ponto_no_pico_pct or 0.0) + 0.02]
    if crescem:
        c = crescem[0]
        textos.append(f"{quem}, a deformação do ponto mais solicitado cresce ao tirar a carga: {pct(c.ponto_no_pico_pct, 2)} na etapa {c.pico} e "
                      f"{pct(c.ponto_ficou_pct, 2)} na {c.alivio}. O esperado é ela cair: algo além da carga está empurrando a peça, como um vínculo "
                      "com deslocamento imposto ou um contato preso.")
    if r.regime is not None:
        x = r.regime
        for p in sorted(x.pecas, key=lambda p: -p.somada_max_pct):
            if p.elastico_pct >= 100:
                continue
            inicio = f"Ao repetir {num(x.carga, 2)} {u}, " + (f"em {p.nome} " if p.nome else "")
            if p.acumula_pct or p.alterna_pct:
                partes = [f"{pct(p.acumula_pct, 1)} dos elementos somam deformação plástica nova (até {pct(p.somada_max_pct, 2)})" if p.acumula_pct else "",
                          f"{pct(p.alterna_pct, 1)} escoam na subida e no alívio" if p.alterna_pct else "",
                          f"{pct(p.acomodou_pct, 1)} escoaram uma vez e voltaram ao regime elástico" if p.acomodou_pct else ""]
                textos.append(inicio + "; ".join(x for x in partes if x) + ".")
            else:
                textos.append(f"{inicio}a segunda subida é elástica: {pct(p.acomodou_pct, 1)} dos elementos escoaram na primeira vez e se acomodaram.")
    return textos


def _zonas(r: s.ResultadoDaRodada) -> str | None:
    if not r.zonas or not r.zonas_total:
        return None
    z = r.zonas[0]
    oque = "nós" if r.zonas_grandeza == "tensao_vm" else "elementos"
    dx, dy, dz = z.caixa_mm
    x, y, w = z.centro
    quantas = "1 zona" if len(r.zonas) == 1 else f"{len(r.zonas)} zonas"
    return (f"{num(r.zonas_n, 0)} de {num(r.zonas_total, 0)} {oque} ({pct(100 * r.zonas_n / r.zonas_total, 1)}) passam do limite de "
            f"escoamento, em {quantas}. A maior tem {z.n} {oque} e ocupa {num(dx, 1)} × {num(dy, 1)} × {num(dz, 1)} mm, com centro em "
            f"({num(x, 1)}; {num(y, 1)}; {num(w, 1)}) mm.")


def _da_fadiga(f: s.FadigaDoSolid) -> str:
    metodo = fadiga.descrever_metodo(f)
    texto = f"O estudo de fadiga “{f.estudo}” do SolidWorks ({metodo}) dá " if f.vida or f.dano else ""
    if f.vida is not None:
        texto += (f"todos os pontos com vida de pelo menos {num(f.vida.valor, 0)} {f.unidade_da_vida}, o fim da curva S-N" if f.vida_no_teto else
                  f"vida mínima de {num(f.vida.valor, 0)} {f.unidade_da_vida} no nó {f.vida.no}" + (f" ({f.vida.componente})" if f.vida.componente else ""))
    elif f.dano is not None:
        texto += f"dano máximo de {pct(f.dano.valor, 1)} no nó {f.dano.no}" + (f" ({f.dano.componente})" if f.dano.componente else "")
    if texto and f.dano_exigido_pct is not None:
        texto += f". A exigência consome {'até ' if f.vida_no_teto else ''}{pct(f.dano_exigido_pct, 1)} da vida"
    if (c := f.conferencia) is not None and c.confere:
        texto += (f". A tensão do ponto, {num(c.sigma_eq_MPa, 1)} MPa já corrigida, bate com a curva S-N na vida lida")
    return texto + "." if texto else ""


def escrever(estudo: s.EstudoFea, resultado: s.ResultadoFea, r: s.ResultadoDaRodada) -> list[str]:
    m = estudo.material
    fy = m.fy_MPa or r.fy_deduzido_MPa
    textos: list[str | None] = []
    if (vm := _campo(r, "tensao_vm")) is not None:
        textos.append(_tensao(r, vm, fy))
    if r.tensao_maxima_origem == "fos" and r.pico is not None:
        textos.append(f"Pelo fator de segurança, a tensão máxima é {num(r.tensao_maxima_MPa, 0)} MPa, no nó {r.pico.id}, em "
                      f"{lugar(r.pico)}. É esse valor que entra nas verificações, porque o CSV de tensão não cobre o ponto.")
    if r.fy_deduzido_MPa:
        textos.append(f"O produto σvM · FOS em {r.fy_deduzido_n} nós comuns dá {num(r.fy_deduzido_MPa, 1)} MPa: "
                      "é o fy que o estudo usou.")
    textos.append(_faces(r))
    rodada = next(x for x in estudo.rodadas if x.chave == r.chave)
    textos += _pecas(r, rodada)
    if r.mohr is not None:
        estado = {"tracao": "tração", "compressao": "compressão", "misto": "cisalhamento, com tração e compressão da mesma ordem"}[r.mohr.estado]
        textos.append(f"No nó de maior tensão predomina {estado}: P1 = {num(r.mohr.p1, 1)} MPa e P3 = {num(r.mohr.p3, 1)} MPa.")
    if r.aberturas:
        a = r.aberturas[0]
        k = max(range(len(a.etapas)), key=lambda i: abs(a.variacao_mm[i]))
        texto = (f"A distância entre “{a.nome.replace(' a ', '” e “')}” varia até {num(a.variacao_mm[k], 3)} mm"
                 + (f", na etapa {a.etapas[k]}" if a.etapas[k] is not None else "") + ".")
        alivio = [v_ for e, v_ in zip(a.etapas, a.variacao_mm, strict=True)
                  if next((x.fase for x in r.evolucao if x.etapa == e), "") == "alivio"]
        textos.append(texto + (f" Depois do alívio, sobram {num(alivio[-1], 3)} mm." if alivio else ""))
    avaliados = [c for c in r.solver.conectores if c.etapa == r.etapa_avaliada]
    if avaliados:
        pior = max(avaliados, key=lambda c: c.cortante_N)
        textos.append(f"Entre os conectores, “{pior.nome}” leva a maior cortante, {num(pior.cortante_N / 1000, 2)} kN, com "
                      f"{num(pior.axial_N / 1000, 2)} kN axiais e {num(pior.fletor_Nm, 0)} N·m de fletor.")
    contatos = [c for c in r.solver.contatos if c.etapa == r.etapa_avaliada]
    if len(contatos) > 1:
        textos.append("A força normal de contato se divide assim: " + "; ".join(f"{c.nome}, {pct(c.parte_pct, 0)}" for c in contatos) + ".")
    for x in r.simetria:
        grau = "equilibrada" if x.diferenca_mediana_pct < 5 else "pouco desigual" if x.diferenca_mediana_pct < 12 else "desigual"
        textos.append(f"Em relação ao plano {x.eixo} = {num(x.plano_mm, 2)} mm, a distribuição é {grau}: entre {num(x.pares, 0)} pontos com "
                      f"par espelhado, a diferença mediana é {pct(x.diferenca_mediana_pct, 1)} e 90 % ficam abaixo de "
                      f"{pct(x.diferenca_p90_pct, 1)}.")
    textos.append(_zonas(r))
    lei = next((x for x in r.verificacoes if x.codigo == "lei"), None)
    if lei is not None and lei.status != "NOT_EVALUATED":
        textos.append(f"Lei do material (σvM / ESTRN): {lei.substituicao}. {lei.texto}")
    if r.analise == "linear" and fy and r.tensao_maxima_MPa and r.tensao_maxima_MPa > fy:
        tensao, plastica = v.neuber(m, fy, r.tensao_maxima_MPa)
        textos.append(f"Como a tensão elástica passa do fy, a regra de Neuber estima no ponto uma tensão real de {num(tensao, 0)} MPa "
                      f"com {pct(100 * plastica, 2)} de deformação plástica. É uma estimativa; a análise não linear é que confirma.")
    total, plastica_lida = _campo(r, "deformacao_total"), _campo(r, "deformacao_plastica")
    if plastica_lida is not None:
        textos.append(f"A deformação plástica chega a {pct(plastica_lida.estatistica.maximo, 3)} em {lugar(plastica_lida.maximo)}.")
    elif total is not None and r.analise == "nao_linear":
        textos.append(f"A deformação total chega a {pct(total.estatistica.maximo, 3)} em {lugar(total.maximo)}. "
                      "O CSV não separa a parte plástica.")
    textos += [_da_fadiga(f) for f in r.fadigas]
    outras = [x for x in resultado.comparacao if x.chave != r.chave]
    iguais = [x for x in outras if x.comparavel and x.diferenca_pct is not None]
    if iguais:
        textos.append("Entre rodadas iguais em modelo e carga, o pico varia "
                      + "; ".join(f"{pct(x.diferenca_pct, 1)} em “{x.nome}”" for x in iguais) + ".")
    elif outras:
        textos.append("As outras rodadas ficam só para registro, sem comparação direta: "
                      + "; ".join(f"“{x.nome}” ({x.motivo})" for x in outras) + ".")
    return [t for t in textos if t]


def hipoteses(estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> list[str]:
    c = estudo.criterios
    lista = [
        "Os valores são os exportados pelo SolidWorks Simulation; o programa não refaz a análise por elementos finitos.",
        "A conclusão vale para as faces e os elementos dos arquivos enviados, na etapa avaliada.",
        "Máximos, percentis e verificações usam o valor bruto do nó ou do elemento. A interpolação serve só para colorir o 3D.",
        *(["Entram na verificação só as peças marcadas. As outras aparecem no 3D e no quadro por peça."] if any(not p.verificada for p in r.pecas) else []),
        "Picos isolados são sinalizados e continuam nas verificações; nenhum ponto foi descartado.",
    ]
    if r.analise == "linear":
        lista.append(f"Análise linear: critério de von Mises com FS requerido de {num(c.fs_requerido, 2)}.")
    else:
        lista.append(f"Análise não linear: deformação plástica limitada a {pct(c.limite_plastico_pct, 1)} e carga de verificação atingida.")
    if r.fadigas:
        lista.append("Fadiga: a vida e o dano são os calculados pelo SolidWorks Simulation; o programa compara com a exigência e não refaz a conta.")
    if estudo.material.origem.strip():
        lista.append(f"Origem dos dados do material: {estudo.material.origem.strip()}.")
    elif estudo.material.fy_MPa is None and r.fy_deduzido_MPa:
        lista.append(f"O fy de {num(r.fy_deduzido_MPa, 1)} MPa foi deduzido dos próprios resultados e precisa de confirmação.")
    return lista
