"""Critérios do projeto (C1 a C7): os limites propostos no memorial da ferramenta, medidos nos resultados.

C1 acomodação, C2 abertura residual, C3 sobrecarga pelo método TES, C4 pinos, C5 engajamento, C6 protótipo e
C7 equilíbrio. A abertura da boca é a variação da distância entre dois nós frente a frente:

    Δa = ‖(r_D + u_D) − (r_E + u_E)‖ − ‖r_D − r_E‖

Os limites padrão são os propostos no memorial; quem aprova é o responsável técnico.
"""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

import numpy as np

from app.calculo.fea import solver
from app.calculo.fea.leitura import simples
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Conteudo

TITULOS = {
    "c1": "C1 · Acomodação", "c2": "C2 · Abertura residual", "c3": "C3 · Sobrecarga (TES)", "c4": "C4 · Pinos",
    "c5": "C5 · Engajamento", "c6": "C6 · Protótipo", "c7": "C7 · Equilíbrio nos picos",
}
_DO_PROJETO = "Critério do projeto (memorial da ferramenta, Rev. C)"
_EMPURRAO = "Há vínculo com deslocamento imposto: a abertura mistura a carga com esse empurrão."
_SEM_PARES = "Escolha os nós da boca em Critérios do projeto: clique num nó da peça e use-o como E ou D."


def _faltou(codigo: str, texto: str, *, equacao: str = "", obrigatoria: bool = True, referencia: str = _DO_PROJETO) -> s.VerificacaoFea:
    return s.VerificacaoFea(codigo=codigo, titulo=TITULOS[codigo], status="NOT_EVALUATED", obrigatoria=obrigatoria, texto=texto,
                            equacao=equacao, referencia=referencia)


def _resultado(codigo: str, passa: bool, demanda: float, capacidade: float, unidade: str, *, equacao: str, substituicao: str,
               texto: str = "", referencia: str = _DO_PROJETO, obrigatoria: bool = True, utilizacao: float | None = None) -> s.VerificacaoFea:
    return s.VerificacaoFea(
        codigo=codigo, titulo=TITULOS[codigo], status="PASS" if passa else "FAIL", obrigatoria=obrigatoria, demanda=demanda,
        capacidade=capacidade, unidade=unidade, utilizacao=utilizacao if utilizacao is not None else (demanda / capacidade if capacidade else None),
        equacao=equacao, substituicao=substituicao, texto=texto, referencia=referencia)


# --------------------------------------------------------------------------- abertura da boca


def aberturas(conteudo: Conteudo, pares: list[s.ParDeNos]) -> list[s.AberturaDoPar]:
    """Abertura de cada par em cada etapa que tem UX, UY e UZ nos dois nós."""
    por_etapa = [(e, d) for e in conteudo.etapas() if (d := solver.deslocamento(conteudo, e)) is not None]
    saida = []
    for k, par in enumerate(pares):
        if not par.e or not par.d or par.e == par.d:
            continue
        etapas: list[int | None] = []
        valores: list[float] = []
        distancia: float | None = None
        for etapa, (campo, u) in por_etapa:
            onde = {int(n): i for i, n in enumerate(campo.tabela.ids)}
            if par.e not in onde or par.d not in onde:
                continue
            i, j = onde[par.e], onde[par.d]
            r_e, r_d = campo.tabela.xyz[i], campo.tabela.xyz[j]
            distancia = float(np.linalg.norm(r_d - r_e))
            etapas.append(etapa)
            valores.append(float(np.linalg.norm(r_d + u[j] - r_e - u[i])) - distancia)
        if etapas and distancia is not None:
            saida.append(s.AberturaDoPar(nome=par.nome or f"Par {k + 1}", e=par.e, d=par.d, distancia_mm=distancia,
                                         etapas=etapas, abertura_mm=valores))
    return saida


def _na_etapa(a: s.AberturaDoPar, etapa: int | None) -> float | None:
    return a.abertura_mm[a.etapas.index(etapa)] if etapa in a.etapas else None


def _pior(pares: list[s.AberturaDoPar], etapa: int | None) -> tuple[s.AberturaDoPar, float] | None:
    """O par que mais abre na etapa, com o valor."""
    com = [(a, v) for a in pares if (v := _na_etapa(a, etapa)) is not None]
    return max(com, key=lambda x: x[1]) if com else None


def _nominais(r: s.ResultadoDaRodada, nominal: float | None) -> list[s.CicloDoEstudo]:
    """Ciclos com a carga nominal no pico e com o alívio exportado."""
    if not nominal:
        return []
    return [c for c in r.ciclos if c.alivio is not None and abs(abs(c.carga_do_pico) - nominal) <= 0.01 * nominal]


# --------------------------------------------------------------------------- C1, C2 e C5


def acomodacao(r: s.ResultadoDaRodada, nominal: float | None, limite: float, imposto: bool = False) -> s.VerificacaoFea:
    equacao = "|Δa(alívio 2) − Δa(alívio 1)| ≤ limite"
    ciclos = _nominais(r, nominal)
    if len(ciclos) < 2:
        return _faltou("c1", "Exporte dois ciclos seguidos com a carga nominal, com o pico e o alívio de cada um.", equacao=equacao)
    if not r.aberturas_da_boca:
        return _faltou("c1", _SEM_PARES, equacao=equacao)
    um, dois = ciclos[-2].alivio, ciclos[-1].alivio
    diferencas = [(a, abs(v2 - v1), v1, v2) for a in r.aberturas_da_boca
                  if (v1 := _na_etapa(a, um)) is not None and (v2 := _na_etapa(a, dois)) is not None]
    if not diferencas:
        return _faltou("c1", f"Os nós da boca não têm UX, UY e UZ nas etapas {um} e {dois}.", equacao=equacao)
    a, maior, v1, v2 = max(diferencas, key=lambda x: x[1])
    return _resultado(
        "c1", maior <= limite, maior, limite, "mm", equacao=equacao,
        substituicao=f"{a.nome}: |{num(v2, 3)} − {num(v1, 3)}| = {num(maior, 3)} mm, entre os alívios das etapas {um} e {dois}",
        texto="O incremento plástico entre os mesmos alívios está em “Segunda subida elástica” e no regime nos ciclos."
             + (" " + _EMPURRAO if imposto else ""))


def abertura_residual(r: s.ResultadoDaRodada, nominal: float | None, limite: float, imposto: bool) -> s.VerificacaoFea:
    equacao = "Δa no último alívio da carga nominal ≤ limite"
    ciclos = _nominais(r, nominal)
    if not ciclos:
        return _faltou("c2", "Exporte o alívio depois de um pico com a carga nominal.", equacao=equacao)
    if not r.aberturas_da_boca:
        return _faltou("c2", _SEM_PARES, equacao=equacao)
    etapa = ciclos[-1].alivio
    if (pior := _pior(r.aberturas_da_boca, etapa)) is None:
        return _faltou("c2", f"Os nós da boca não têm UX, UY e UZ na etapa {etapa}.", equacao=equacao)
    a, valor = pior
    texto = "Vale com a carga zerada e sem vínculo que empurre a peça." + (" " + _EMPURRAO if imposto else "")
    return _resultado("c2", valor <= limite, valor, limite, "mm", equacao=equacao,
                      substituicao=f"{a.nome}: Δa = {num(valor, 3)} mm no alívio da etapa {etapa}", texto=texto)


def engajamento(r: s.ResultadoDaRodada, nominal: float | None, p: s.CriteriosDoProjeto) -> s.VerificacaoFea:
    equacao = "índice = (entre cantos − boca inicial) / a(nominal) ≥ mínimo"
    if not p.entre_cantos_mm or not p.boca_inicial_mm:
        return _faltou("c5", "Informe a medida entre cantos da porca e a boca inicial.", equacao=equacao)
    if p.boca_inicial_mm >= p.entre_cantos_mm:
        return _faltou("c5", "A boca inicial precisa ser menor que a medida entre cantos da porca.", equacao=equacao)
    picos = [c.pico for c in r.ciclos if nominal and abs(abs(c.carga_do_pico) - nominal) <= 0.01 * nominal]
    if not picos:
        return _faltou("c5", "Exporte um pico com a carga nominal.", equacao=equacao)
    if not r.aberturas_da_boca:
        return _faltou("c5", _SEM_PARES, equacao=equacao)
    # Entre os picos da nominal, o que mais abre a boca.
    com = [(etapa, x) for etapa in picos if (x := _pior(r.aberturas_da_boca, etapa)) is not None]
    if not com or (pico := max(com, key=lambda k: k[1][1]))[1][1] <= 0:
        return _faltou("c5", "A boca não abre nos picos da carga nominal, ou os nós dela não têm UX, UY e UZ.", equacao=equacao)
    etapa, (a, abertura) = pico
    folga = p.entre_cantos_mm - p.boca_inicial_mm
    indice = folga / abertura
    sob_carga = p.boca_inicial_mm + abertura
    return _resultado(
        "c5", indice >= p.engajamento_minimo, p.engajamento_minimo, indice, "", equacao=equacao, utilizacao=p.engajamento_minimo / indice,
        substituicao=(f"({num(p.entre_cantos_mm, 1)} − {num(p.boca_inicial_mm, 1)}) / {num(abertura, 3)} = {num(indice, 2)}, "
                      f"com a abertura de {a.nome} na etapa {etapa}; boca sob carga {num(sob_carga, 2)} mm, giro livre "
                      f"{num(giro_livre(p.boca_inicial_mm, p.entre_cantos_mm), 2)}° → {num(giro_livre(sob_carga, p.entre_cantos_mm), 2)}°"),
        texto="Razão geométrica do projeto, não fator de segurança normativo. Exige contato estável nas faces da porca, "
              "sem escorregar nem sair, na carga e no alívio.")


def giro_livre(boca: float, entre_cantos: float) -> float:
    """Quanto o sextavado gira solto dentro da boca: φ = 30° − arccos(boca / entre cantos)."""
    return 30.0 - math.degrees(math.acos(min(boca / entre_cantos, 1.0)))


# --------------------------------------------------------------------------- C3: método TES


def curva_tes(r: s.ResultadoDaRodada, carga_do_escoamento: float | None) -> s.CurvaTes | None:
    """Carga × abertura na primeira subida, a rigidez inicial e o cruzamento com a reta de metade dela."""
    if not r.aberturas_da_boca:
        return None
    subida: list[s.PontoDaEvolucao] = []
    for e in r.evolucao:
        if e.carga is None:
            continue
        if subida and abs(e.carga) < abs(subida[-1].carga or 0.0) - 1e-9:
            break
        subida.append(e)
    if not subida:
        return None
    ultima = _pior(r.aberturas_da_boca, subida[-1].etapa)
    if ultima is None:
        return None
    a = ultima[0]
    # A geometria sem carga é a referência da abertura: o zero é um ponto da curva.
    pontos = [(0.0, 0.0)] + [(abs(e.carga or 0.0), v) for e in subida if (v := _na_etapa(a, e.etapa)) is not None]
    if len(pontos) < 3:
        return None
    t, d = np.array([p[0] for p in pontos]), np.array([p[1] for p in pontos])
    # Rigidez no trecho elástico: até a carga em que a peça começa a escoar; sem ela, o primeiro ponto.
    elasticos = (t <= carga_do_escoamento * 1.0001) if carga_do_escoamento else np.zeros(len(t), dtype=bool)
    elasticos[:2] = True
    if elasticos.sum() >= 3:
        inclinacao, corte = np.polyfit(d[elasticos], t[elasticos], 1)
        k0, origem = float(inclinacao), float(-corte / inclinacao) if inclinacao else 0.0
    else:
        k0, origem = (float(t[1] / d[1]) if d[1] > 0 else 0.0), 0.0
    if not math.isfinite(k0) or k0 <= 0:
        return None
    curva = s.CurvaTes(par=a.nome, carga=t.tolist(), abertura_mm=d.tolist(), rigidez=k0, origem_mm=origem)
    folga = t - 0.5 * k0 * (d - origem)
    for i in range(1, len(t)):
        if folga[i - 1] > 0 >= folga[i]:
            f = folga[i - 1] / (folga[i - 1] - folga[i])
            curva.carga_tes = float(t[i - 1] + f * (t[i] - t[i - 1]))
            curva.abertura_tes_mm = float(d[i - 1] + f * (d[i] - d[i - 1]))
            break
    return curva


def sobrecarga(r: s.ResultadoDaRodada, alvo: float | None, unidade: str) -> s.VerificacaoFea:
    equacao = "T = ½·k₀·(Δa − Δa₀); carga onde a curva cruza a reta ≥ sobrecarga"
    referencia = "Método TES (dupla inclinação elástica), por analogia; não demonstra conformidade com norma"
    if not alvo:
        return _faltou("c3", "Informe a carga de sobrecarga ou a carga de verificação.", equacao=equacao, referencia=referencia)
    if not r.aberturas_da_boca:
        return _faltou("c3", _SEM_PARES, equacao=equacao, referencia=referencia)
    c = r.tes
    if c is None:
        return _faltou("c3", "A primeira subida precisa de pelo menos dois pontos com carga e com a abertura da boca. Exporte "
                       "etapas da rampa.", equacao=equacao, referencia=referencia)
    reta = f"k₀ = {num(c.rigidez, 2)} {unidade}/mm, Δa₀ = {num(c.origem_mm, 3)} mm, no {c.par}"
    if c.carga_tes is not None:
        return _resultado("c3", c.carga_tes >= alvo, alvo, c.carga_tes, unidade, equacao=equacao, referencia=referencia,
                          substituicao=f"{reta}; cruza em {num(c.carga_tes, 2)} {unidade} (Δa = {num(c.abertura_tes_mm, 3)} mm)",
                          texto="Confira também a estabilidade, a deformação local e o engajamento nessa carga.")
    maior = max(c.carga)
    if maior >= alvo * 0.9999:
        return _resultado("c3", True, alvo, maior, unidade, equacao=equacao, referencia=referencia,
                          substituicao=f"{reta}; sem cruzamento até {num(maior, 2)} {unidade}",
                          texto="Sem cruzamento no intervalo: não há carga de colapso calculada até a sobrecarga.")
    return _faltou("c3", f"A primeira subida vai só até {num(maior, 2)} {unidade} e não cruza a reta. Rode uma rampa independente, "
                   f"desde a peça sem carga, até {num(alvo, 2)} {unidade}.", equacao=equacao, referencia=referencia)


# --------------------------------------------------------------------------- C4: pinos


def _picos(r: s.ResultadoDaRodada, nominal: float | None = None) -> list[int]:
    """Etapas dos picos: as dos ciclos, as da carga nominal e a de maior carga."""
    com = [e for e in r.evolucao if e.carga is not None and e.etapa is not None]
    picos = {c.pico for c in r.ciclos}
    if com:
        maior = max(abs(e.carga or 0.0) for e in com)
        picos |= {e.etapa for e in com if e.etapa is not None and (abs(e.carga or 0.0) >= maior * 0.9999
                                                                  or (nominal and abs(abs(e.carga or 0.0) - nominal) <= 0.01 * nominal))}
    return sorted(picos)


def pinos(r: s.ResultadoDaRodada, p: s.CriteriosDoProjeto, fy: float | None, nominal: float | None) -> list[s.PinoNaEtapa]:
    """Triagem elástica de cada conector de pino em cada pico, com a carga levada ao valor de cálculo uma vez só."""
    if not p.pino_diametro_mm or not (fy := p.pino_fy_MPa or fy):
        return []
    d = p.pino_diametro_mm
    area, modulo = math.pi * d**2 / 4, math.pi * d**3 / 32
    momento_resistente = 1.2 * modulo * fy / p.gama_a1  # N·mm
    cortante_resistente = 0.60 * 0.75 * area * fy / p.gama_a1  # N
    limite = fy / p.gama_a1
    cargas = {e.etapa: e.carga for e in r.evolucao}
    saida = []
    for etapa in _picos(r, nominal):
        carga = cargas.get(etapa)
        # A sobrecarga já é carga de cálculo: não se majora de novo.
        fator = max(1.0, p.gama_q * nominal / abs(carga)) if nominal and carga else p.gama_q
        for c in r.solver.conectores:
            if c.etapa != etapa or not any(x in simples(c.nome) for x in ("pino", "pin ")):
                continue
            v, n, m = fator * c.cortante_N, fator * c.axial_N, fator * c.fletor_Nm * 1000
            sigma, tau = abs(n) / area + abs(m) / modulo, 4 * v / (3 * area)
            saida.append(s.PinoNaEtapa(
                nome=c.nome, etapa=etapa, carga=carga, fator=fator, cortante_kN=v / 1000, axial_kN=n / 1000, fletor_kNm=m / 1e6,
                flexao=m / momento_resistente, cisalhamento=v / cortante_resistente, combinada=math.hypot(sigma, math.sqrt(3) * tau) / limite))
    return saida


def verificar_pinos(r: s.ResultadoDaRodada, p: s.CriteriosDoProjeto, fy: float | None) -> s.VerificacaoFea:
    equacao = "M/MRd, V/VRd e σ*VM/(fy/γa1) ≤ 1, com MRd = 1,2·W·fy/γa1 e VRd = 0,60·0,75·A·fy/γa1"
    referencia = "ABNT NBR 8800, por analogia, como no memorial da ferramenta; triagem elástica"
    if not any(any(x in simples(c.nome) for x in ("pino", "pin ")) for c in r.solver.conectores):
        return s.VerificacaoFea(codigo="c4", titulo=TITULOS["c4"], status="NOT_APPLICABLE", obrigatoria=False,
                                texto="O estudo não tem conector de pino.", equacao=equacao, referencia=referencia)
    if not p.pino_diametro_mm:
        return _faltou("c4", "Informe o diâmetro dos pinos em Critérios do projeto.", equacao=equacao, referencia=referencia)
    if not (p.pino_fy_MPa or fy):
        return _faltou("c4", "Informe o fy dos pinos.", equacao=equacao, referencia=referencia)
    if not r.pinos:
        return _faltou("c4", "Nenhum pico tem os esforços dos conectores de pino. Exporte com a macro, que grava os conectores.",
                       equacao=equacao, referencia=referencia)
    pior = max(r.pinos, key=lambda x: max(x.flexao, x.cisalhamento, x.combinada))
    taxa = max(pior.flexao, pior.cisalhamento, pior.combinada)
    return _resultado(
        "c4", taxa <= 1, taxa, 1.0, "", equacao=equacao, referencia=referencia, utilizacao=taxa,
        substituicao=(f"{pior.nome}, etapa {pior.etapa} (×{num(pior.fator, 2)}): V = {num(pior.cortante_kN, 2)} kN, "
                      f"N = {num(pior.axial_kN, 2)} kN, M = {num(pior.fletor_kNm, 3)} kN·m; flexão {num(pior.flexao, 2)}, "
                      f"cisalhamento {num(pior.cisalhamento, 2)}, combinada {num(pior.combinada, 2)}"),
        texto="Só o pino maciço. Faltam as orelhas, a retenção, o rasgamento, a distância à borda, a barra e o encaixe.")


# --------------------------------------------------------------------------- C6 e C7


def prototipo(p: s.CriteriosDoProjeto) -> s.VerificacaoFea:
    texto = (p.evidencia_do_prototipo.strip() or "Sem ensaio físico registrado.") + " Fica fora da conclusão da simulação."
    status: s.Status = {"pendente": "NOT_EVALUATED", "atende": "PASS", "nao_atende": "FAIL"}[p.prototipo]  # type: ignore[assignment]
    return s.VerificacaoFea(codigo="c6", titulo=TITULOS["c6"], status=status, obrigatoria=False, texto=texto,
                            equacao="Ensaio com torque calibrado, inspeção antes e depois", referencia=_DO_PROJETO)


def equilibrio_nos_picos(r: s.ResultadoDaRodada, limite: float, unidade: str, nominal: float | None = None) -> s.VerificacaoFea:
    equacao = "|carga − reação| / carga ≤ limite nos picos; sem carga, a reação que sobra"
    picos = set(_picos(r, nominal))
    nos_picos = [(e, abs(e.carga or 0.0), abs(e.reacao)) for e in r.evolucao if e.etapa in picos and e.reacao is not None and e.carga]
    if not nos_picos:
        return _faltou("c7", "Faltam as reações do Simulation nos picos (a macro grava; à mão, Listar força resultante).", equacao=equacao)
    e, carga, reacao = max(nos_picos, key=lambda x: abs(x[2] - x[1]) / x[1])
    desvio = 100 * abs(reacao - carga) / carga
    sem_carga = [abs(x.reacao) for x in r.evolucao if x.reacao is not None and x.carga is not None and abs(x.carga) < 1e-9]
    sobra = f"; sem carga, sobra até {num(max(sem_carga), 3)} {unidade}" if sem_carga else ""
    return _resultado("c7", desvio <= limite, desvio, limite, "%", equacao=equacao,
                      substituicao=f"etapa {e.etapa}: carga {num(carga, 3)} {unidade}, reação {num(reacao, 3)} {unidade}, "
                                   f"desvio {pct(desvio)}, o pior de {len(nos_picos)} pico(s){sobra}",
                      texto="Aprove o equilíbrio antes dos demais resultados.")


# --------------------------------------------------------------------------- todos


def aplicar(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada, conteudo: Conteudo, fy: float | None) -> None:
    """Mede a boca, monta a curva e os pinos e acrescenta C1 a C7 às verificações."""
    p = estudo.projeto
    nominal = rodada.carga_nominal
    r.aberturas_da_boca = aberturas(conteudo, p.pares)
    escoa = [x.carga_do_escoamento for x in r.pecas if x.verificada and not x.elastica and x.carga_do_escoamento]
    r.tes = curva_tes(r, min(escoa) if escoa else None)
    r.pinos = pinos(r, p, fy, nominal)
    imposto = any(v.codigo == "vinculo" and v.status == "FAIL" for v in r.verificacoes)
    r.verificacoes += [
        acomodacao(r, nominal, p.acomodacao_mm, imposto),
        abertura_residual(r, nominal, p.abertura_residual_mm, imposto),
        sobrecarga(r, p.sobrecarga or rodada.carga_de_verificacao, rodada.unidade_da_carga),
        verificar_pinos(r, p, fy),
        engajamento(r, nominal, p),
        prototipo(p),
        equilibrio_nos_picos(r, p.equilibrio_pct, rodada.unidade_da_carga, nominal),
    ]
