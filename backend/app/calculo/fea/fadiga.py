"""O estudo de fadiga do SolidWorks: a vida, o dano e o fator de carga que ele calculou, contra a vida exigida.

O programa não refaz a fadiga. Ele compara a vida lida com a exigida, diz com que método e curva ela foi calculada e
levanta o que o Simulation não avisa: ponto que escoa (a curva S-N não vale), tensão média sem correção, Kf igual a 1 e
vida que é só o fim da curva. A tensão do ponto crítico, lida do estudo associado, volta à curva S-N para conferir se o
estudo de fadiga e o estático são da mesma rodada.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import numpy as np

from app.calculo.fea import campos, historico
from app.calculo.fea.leitura import DadosDaFadiga, simples
from app.calculo.fea.verificacoes import num, pct
from app.schemas import resultados_fea as s

if TYPE_CHECKING:
    from app.calculo.fea.analise import Campo, Conteudo

#: A tensão do ponto pode diferir da que a curva pede para a vida lida: média nos nós e interpolação da curva.
TOLERANCIA_DA_CONFERENCIA = 0.10
#: Deformação plástica acima disto conta como escoamento.
PLASTICA = 1e-5

TENSAO = {"intensidade": "intensidade de tensão (P1 − P3)", "von_mises": "von Mises", "principal": "principal de maior módulo"}
MEDIA = {"nenhuma": "sem correção", "goodman": "Goodman", "gerber": "Gerber", "soderberg": "Soderberg"}
EVENTO = {"alternado": "alternado (R = −1)", "repetido": "de zero ao máximo (R = 0)", "razao": "com razão de carga",
          "picos": "picos entre estudos ou etapas", "variavel": "amplitude variável"}
CURVA = {"usuario": "definida pelo usuário", "asme_inox": "ASME, aço inoxidável austenítico", "asme_carbono": "ASME, aço carbono",
         "equacao": "por equação"}
#: Menos grave primeiro. Entre dois estudos com a mesma situação, decide o de maior dano.
_GRAVIDADE = {"NOT_APPLICABLE": 0, "PASS": 1, "NOT_EVALUATED": 2, "FAIL": 3}


@dataclass(slots=True)
class FadigaLida:
    """Os arquivos de um estudo de fadiga, já juntos."""

    nome: str
    campos: dict[str, Campo] = field(default_factory=dict)
    dados: DadosDaFadiga | None = None
    arquivos: list[str] = field(default_factory=list)
    #: De onde veio a unidade do dano.
    unidade_do_dano: str = ""
    dano_em_pct: bool = False
    fator_do_dano: float = 1.0


# --------------------------------------------------------------------------- leitura


def _ciclos_do_evento(f: FadigaLida) -> float | None:
    eventos = f.dados.eventos if f.dados else []
    return eventos[0].ciclos if len(eventos) == 1 and eventos[0].tipo != "variavel" else None


def acertar_dano(f: FadigaLida) -> None:
    """Leva o dano a fração da vida.

    Com um evento só, dano = ciclos/vida em cada nó: a razão entre os dois diz se o arquivo está em % ou em fração.
    Sem a vida ao lado, vale a ajuda do SolidWorks, que define o dano como porcentagem da vida.
    """
    dano, vida, ciclos = f.campos.get("fadiga_dano"), f.campos.get("fadiga_vida"), _ciclos_do_evento(f)
    extremos = f.dados.extremos if f.dados else {}
    if dano is None and "fadiga_dano" not in extremos:
        return
    if f.dano_em_pct:  # a coluna dizia %, e a leitura já converteu
        f.unidade_do_dano = "arquivo"
        f.fator_do_dano = 0.01
        return
    razao = None
    if ciclos and dano is not None and vida is not None:
        _, i, j = np.intersect1d(dano.tabela.ids, vida.tabela.ids, return_indices=True)
        d, v = dano.valores[i], vida.valores[j]
        bons = (d > 0) & (v > 0)
        razao = float(np.median(d[bons] * v[bons] / ciclos)) if bons.any() else None
    elif ciclos and {"fadiga_dano", "fadiga_vida"} <= extremos.keys():
        razao = extremos["fadiga_dano"][3] * extremos["fadiga_vida"][1] / ciclos
    if razao is not None and 0.5 < razao < 2:
        f.fator_do_dano, f.unidade_do_dano = 1.0, "vida"
    else:
        f.fator_do_dano, f.unidade_do_dano = 0.01, "vida" if razao is not None and 50 < razao < 200 else "ajuda"
    if dano is not None:
        dano.valores = dano.valores * f.fator_do_dano


def gravidade_dos_campos(f: FadigaLida) -> float:
    """Para pôr na frente o estudo de maior dano, ou de menor vida quando não há dano."""
    if (d := f.campos.get("fadiga_dano")) is not None:
        return float(d.valores.max())
    if (v := f.campos.get("fadiga_vida")) is not None:
        return 1 / max(float(v.valores.min()), 1e-9)
    return 0.0


# --------------------------------------------------------------------------- medidas


def _do_ponto(c: Campo, no: int, ponto: s.Ponto | None) -> float | None:
    """Valor de um campo no nó. A malha é a do estudo associado: vale o mesmo número; senão, o ponto mais perto."""
    if c.tabela.local == "no" and len(i := np.flatnonzero(c.tabela.ids == no)):
        k = int(i[0])
        if ponto is None or float(np.linalg.norm(c.tabela.xyz[k] - np.array(ponto))) < 0.05:
            return float(c.valores[k])
    if ponto is None:
        return None
    v = campos.na_posicao(c.tabela, c.valores, np.array([ponto]), 1.5 * campos.espacamento(c.tabela.xyz))[0]
    return float(v[0]) if np.isfinite(v[0]) else None


def _onde(conteudo: Conteudo, no: int) -> tuple[s.Ponto, str] | None:
    """Posição e peça de um nó, por qualquer campo por nó da rodada."""
    for c in conteudo.campos:
        if c.tabela.local == "no" and len(i := np.flatnonzero(c.tabela.ids == no)):
            m = campos.medido(c.tabela, c.valores, int(i[0]))
            return m.ponto, m.componente
    return None


def _extremo(f: FadigaLida, g: str, quais: list[str] | None, conteudo: Conteudo, avisos: list[str], *, menor: bool) -> s.ExtremoDaFadiga | None:
    """O pior ponto nas peças verificadas. O extremo do modelo inteiro, dado pela API, vale quando é pior que o do arquivo."""
    from app.calculo.fea.analise import so_das_pecas

    saida = None
    if (c := so_das_pecas(f.campos.get(g), quais)) is not None:
        m = campos.medido(c.tabela, c.valores, int(np.argmin(c.valores) if menor else np.argmax(c.valores)))
        saida = s.ExtremoDaFadiga(valor=m.valor, no=m.id, ponto=m.ponto, componente=m.componente)
    lido = f.dados.extremos.get(g) if f.dados else None
    if lido is None:
        return saida
    no, valor = (lido[0], lido[1]) if menor else (lido[2], lido[3])
    if g == "fadiga_dano":
        valor *= f.fator_do_dano
    if saida is not None and (valor >= saida.valor * (1 - 1e-4) if menor else valor <= saida.valor * (1 + 1e-4)):
        return saida
    achado = _onde(conteudo, no)
    peca = achado[1] if achado else ""
    if quais is not None and peca not in quais:
        avisos.append(f"O pior ponto do modelo inteiro (nó {no}) " + (f"fica em {peca}, fora da verificação." if peca else
                      "não está nos arquivos: confira se ele fica numa peça verificada."))
        return saida
    return s.ExtremoDaFadiga(valor=valor, no=no, ponto=achado[0] if achado else None, componente=peca)


def curva_do_ponto(curvas: list[s.CurvaSN], material: str, razao: float | None) -> s.CurvaSN | None:
    """A curva S-N da peça. Com várias razões de carga no mesmo material, a que tem a razão do evento."""
    com = [c for c in curvas if len(c.ciclos) >= 2]
    if len({simples(c.material) for c in com}) > 1:
        com = [c for c in com if simples(c.material) == simples(material)]
    if len(com) <= 1:
        return com[0] if com else None
    return next((c for c in com if razao is not None and c.R is not None and abs(c.R - razao) < 0.01), None)


def _na_curva(c: s.CurvaSN, x: float, *, vida: bool) -> float:
    """Interpola a curva em log-log: a vida para uma tensão ou a tensão para uma vida. Fora dela, a ponta."""
    n, t = np.log10(np.array(c.ciclos)), np.log10(np.maximum(np.array(c.tensao_MPa), 1e-9))
    if vida:
        ordem = np.argsort(t, kind="stable")
        return float(10 ** np.interp(np.log10(max(x, 1e-9)), t[ordem], n[ordem]))
    return float(10 ** np.interp(np.log10(max(x, 1e-9)), n, t))


def _entre_as_retas(c: s.CurvaSN, vida: float) -> tuple[float, float]:
    """Faixa de tensão da curva nessa vida, com os três jeitos de interpolar que o Simulation tem (log-log, semilog e linear)."""
    n, t = np.array(c.ciclos), np.array(c.tensao_MPa)
    log = _na_curva(c, vida, vida=False)
    semi = float(np.interp(np.log10(max(vida, 1e-9)), np.log10(n), t))
    linear = float(np.interp(vida, n, t))
    return min(log, semi, linear), max(log, semi, linear)


def corrigir_media(sa: float, sm: float, metodo: str, sut: float | None, sy: float | None) -> float | None:
    """Tensão alternada equivalente. ``None`` quando falta a resistência que o método usa."""
    if metodo == "nenhuma" or sm <= 0:
        return sa
    base = sy if metodo == "soderberg" else sut
    if not base:
        return None
    folga = 1 - (sm / base) ** (2 if metodo == "gerber" else 1)
    return sa / folga if folga > 0 else float("inf")


# --------------------------------------------------------------------------- tensão no ponto crítico


@dataclass(slots=True)
class _Ponto:
    no: int
    ponto: s.Ponto | None
    material: s.Material
    fy: float | None


def _etapas_do_evento(ev: s.EventoDeFadiga, rodada: s.Rodada, conteudo: Conteudo) -> list[tuple[int | None, float]]:
    """Etapas da rodada que o evento usa, com a escala. No linear a etapa vem vazia e é a única que existe."""
    existem = conteudo.etapas()
    saida: list[tuple[int | None, float]] = []
    for e in ev.estudos:
        if simples(e.estudo) != simples(rodada.estudo):
            continue
        etapa = e.etapa if e.etapa in existem else existem[0] if len(existem) == 1 else e.etapa
        saida.append((etapa, abs(e.escala) if e.escala else 1.0))
    return saida


def _tensao_da_opcao(conteudo: Conteudo, etapa: int | None, opcao: str, p: _Ponto) -> float | None:
    """A tensão que o Simulation leva à fadiga, no ponto: von Mises, P1 − P3 ou a principal de maior módulo."""
    def ler(g: str) -> float | None:
        c = conteudo.campo(g, etapa)
        return _do_ponto(c, p.no, p.ponto) if c is not None else None

    if opcao == "von_mises":
        return ler("tensao_vm")
    if opcao == "intensidade" and (direto := ler("tensao_int")) is not None:
        return direto
    p1, p3 = ler("tensao_p1"), ler("tensao_p3")
    if p1 is None or p3 is None:
        return None
    return p1 - p3 if opcao == "intensidade" else p1 if abs(p1) >= abs(p3) else p3


def _alternada_e_media(conteudo: Conteudo, rodada: s.Rodada, ev: s.EventoDeFadiga, opcao: str, p: _Ponto) -> tuple[float, float] | str:
    """σa e σm do evento no ponto, ou o motivo de não dar para calcular."""
    etapas = _etapas_do_evento(ev, rodada, conteudo)
    if not etapas:
        return "o evento usa um estudo que não está nesta rodada"
    if ev.tipo == "picos":
        if opcao != "von_mises" or len(etapas) < 2 or p.ponto is None:
            return "o evento combina estudos ou etapas que não estão todos nos arquivos"
        tensores = []
        for etapa, escala in etapas:
            lidos = [conteudo.campo(g, etapa) for g in ("tensao_sx", "tensao_sy", "tensao_sz", "tensao_txy", "tensao_txz", "tensao_tyz")]
            v = [_do_ponto(c, p.no, p.ponto) if c is not None else None for c in lidos]
            if any(x is None for x in v):
                return "faltam as seis componentes da tensão nas etapas do evento"
            tensores.append(np.array([x for x in v if x is not None]) * escala)
        if len(ev.estudos) > len(etapas):
            return "o evento usa também outro estudo"
        pares = [(historico.von_mises((a - b)[None])[0] / 2, historico.von_mises(((a + b) / 2)[None])[0])
                 for i, a in enumerate(tensores) for b in tensores[i + 1:]]
        maior = max(pares, key=lambda x: x[0])
        return float(maior[0]), float(maior[1])
    if ev.R is None or len(etapas) != 1:
        return "o evento não tem uma razão de carga só"
    tensao = _tensao_da_opcao(conteudo, etapas[0][0], opcao, p)
    if tensao is None:
        return "a tensão do ponto não está nos arquivos do estudo associado"
    tensao *= etapas[0][1]
    return abs(tensao) * abs(1 - ev.R) / 2, tensao * (1 + ev.R) / 2


def _ciclo(saida: s.FadigaDoSolid, conteudo: Conteudo, rodada: s.Rodada, p: _Ponto) -> s.CicloDaFadiga | None:
    """O ciclo do único evento no ponto de menor vida. Não precisa da curva S-N."""
    if len(saida.eventos) != 1 or saida.vida is None or saida.opcoes is None or saida.opcoes.tensao is None:
        return None
    ev = saida.eventos[0]
    if ev.tipo == "variavel":
        return None
    lido = _alternada_e_media(conteudo, rodada, ev, saida.opcoes.tensao, p)
    return None if isinstance(lido, str) else s.CicloDaFadiga(evento=ev.nome, sigma_a_MPa=lido[0], sigma_m_MPa=lido[1])


def _razoes_sem_uso(eventos: list[s.EventoDeFadiga]) -> list[str]:
    return [f"o evento “{ev.nome}” guarda a razão de carga {num(ev.R_sem_uso, 2)}, mas o tipo de carga dele é {EVENTO[ev.tipo]}, e o SolidWorks "
            f"calculou assim. Se a carga real tem R = {num(ev.R_sem_uso, 2)}, troque o tipo do evento para razão de carga e rode a fadiga de novo."
            for ev in eventos if ev.R_sem_uso is not None and ev.tipo is not None]


def _conferir(saida: s.FadigaDoSolid, conteudo: Conteudo, rodada: s.Rodada, p: _Ponto) -> s.ConferenciaDaFadiga | str:
    """Leva a tensão do ponto à curva S-N. A comparação é em tensão: na vida, 10 % de tensão viram um fator de 2 ou mais."""
    if len(saida.eventos) != 1 or saida.vida is None:
        return "o estudo tem mais de um evento, e a vida não sai do Simulation" if len(saida.eventos) > 1 else "faltam os eventos ou a vida"
    ev, op = saida.eventos[0], saida.opcoes
    if ev.tipo == "variavel":
        return "o evento é de amplitude variável"
    if op is None or op.tensao is None or op.media is None:
        return "o método do estudo de fadiga não veio"
    curva = curva_do_ponto(saida.curvas, p.material.nome, ev.R)
    if curva is None:
        asme = next((c.origem for c in saida.curvas if c.origem in ("asme_inox", "asme_carbono")), None)
        return f"a curva S-N é a {CURVA[asme]}, e o SolidWorks não exporta os pontos dela" if asme else "os pontos da curva S-N não vieram"
    lido = _alternada_e_media(conteudo, rodada, ev, op.tensao, p)
    if isinstance(lido, str):
        return lido
    sa, sm = lido
    corrigida = corrigir_media(sa, sm, op.media, p.material.fu_MPa, p.fy)
    if corrigida is None:
        return "falta a resistência do material para corrigir a tensão média"
    eq = min(corrigida / (op.kf or 1.0), 1e9)
    vida = saida.vida.valor
    baixo, alto = _entre_as_retas(curva, vida)
    folga = TOLERANCIA_DA_CONFERENCIA
    if saida.vida_no_teto:
        confere = eq <= alto * (1 + folga)
    elif vida <= curva.ciclos[0] * 1.001:
        confere = eq >= baixo * (1 - folga)
    else:
        confere = baixo * (1 - folga) <= eq <= alto * (1 + folga)
    return s.ConferenciaDaFadiga(evento=ev.nome, sigma_a_MPa=sa, sigma_m_MPa=sm, sigma_eq_MPa=eq, confere=confere,
                                 sigma_da_curva_MPa=_na_curva(curva, vida, vida=False), vida_pela_curva=_na_curva(curva, eq, vida=True))


# --------------------------------------------------------------------------- ressalvas


def _escoa(saida: s.FadigaDoSolid, conteudo: Conteudo, rodada: s.Rodada, p: _Ponto, avaliada: int | None,
           regime: Campo | None) -> str:
    """O ponto escoa sob a carga do evento: a curva S-N, feita com tensão elástica, deixa de valer."""
    if p.fy is None:
        return ""
    etapas = [x for ev in saida.eventos for x in _etapas_do_evento(ev, rodada, conteudo)] or [(avaliada, 1.0)]
    maior = 0.0
    plastica = 0.0
    for etapa, escala in etapas:
        if (c := conteudo.campo("tensao_vm", etapa)) is not None:
            maior = max(maior, escala * (_do_ponto(c, p.no, p.ponto) or 0.0))
        if (c := conteudo.campo("deformacao_plastica", etapa)) is not None:
            plastica = max(plastica, _do_ponto(c, p.no, p.ponto) or 0.0)
    if maior <= 1.001 * p.fy and plastica <= PLASTICA:
        return ""
    if regime is not None and p.ponto is not None:
        i = int(np.argmin(np.linalg.norm(regime.tabela.xyz - np.array(p.ponto), axis=1)))
        if regime.valores[i] in (historico.ELASTICO, historico.ACOMODOU):
            return ""  # escoou uma vez e voltou ao regime elástico: a faixa de tensão continua elástica
    medida = f"σvM = {num(maior, 0)} MPa passa do fy de {num(p.fy, 0)} MPa" if maior > 1.001 * p.fy else f"a deformação plástica é {pct(100 * plastica, 2)}"
    return (f"O ponto crítico escoa ({medida}): a curva S-N vale para tensão elástica, e a fadiga ali é de baixo ciclo, pela deformação.")


def _ressalvas(saida: s.FadigaDoSolid, conteudo: Conteudo, rodada: s.Rodada, p: _Ponto | None, avaliada: int | None,
               regime: Campo | None) -> list[s.RessalvaDaFadiga]:
    lista: list[s.RessalvaDaFadiga] = []

    def nova(codigo: str, texto: str) -> None:
        if texto:
            lista.append(s.RessalvaDaFadiga(codigo=codigo, texto=texto))  # type: ignore[arg-type]

    op = saida.opcoes
    associados = [e.estudo for ev in saida.eventos for e in ev.estudos]
    if associados and simples(rodada.estudo) not in {simples(x) for x in associados}:
        nova("estudo", f"Os eventos usam “{'”, “'.join(dict.fromkeys(associados))}”, e a rodada é “{rodada.estudo}”: a fadiga pode ser de outra análise.")
    if p is not None:
        nova("escoa", _escoa(saida, conteudo, rodada, p, avaliada, regime))
    if op is None or not saida.eventos or not saida.curvas:
        nova("metodo", "O arquivo não diz os eventos, a curva S-N e o método do estudo de fadiga. A macro exporta tudo; à mão, descreva-os na justificativa.")
    if op is not None:
        com_media = [ev for ev in saida.eventos if ev.R is None or abs(ev.R + 1) > 0.01]
        propria = bool(com_media) and all(any(c.R is not None and ev.R is not None and abs(c.R - ev.R) < 0.01 for c in saida.curvas) for ev in com_media)
        if op.media == "nenhuma" and com_media and not propria:
            nova("media", "O ciclo tem tensão média (R diferente de −1) e o estudo não a corrige: a vida lida é maior que a real quando a média é de tração. "
                          "Use Goodman, Gerber ou Soderberg nas propriedades do estudo, ou uma curva S-N com a razão de carga do evento.")
        asme = bool(saida.curvas) and all(c.origem in ("asme_inox", "asme_carbono") for c in saida.curvas)
        if (op.kf is None or op.kf >= 0.999) and not asme:
            nova("kf", "O fator de redução da resistência à fadiga (Kf) está em 1: acabamento, tamanho, solda e confiabilidade só contam se já estiverem na curva S-N.")
    c = saida.conferencia
    if c is not None and not c.confere:
        nova("conferencia", f"A tensão do ponto no estudo enviado ({num(c.sigma_eq_MPa, 1)} MPa, já corrigida) não leva à vida lida: para ela, a curva S-N pede "
                            f"{num(c.sigma_da_curva_MPa, 1)} MPa. O estudo de fadiga pode ser anterior à última rodada do estático: atualize-o e exporte de novo.")
    return lista


# --------------------------------------------------------------------------- avaliação


def _vida(v: float) -> str:
    return num(v, 0)


def _julgar(saida: s.FadigaDoSolid, c: s.Criterios) -> None:
    """Compara com a exigência. A conta é sempre a mesma: a parte da vida que os ciclos exigidos consomem contra o limite."""
    limite = c.limite_de_dano_pct / 100
    onde = saida.unidade_da_vida
    pior = saida.vida or saida.dano
    lugar = (f" no nó {pior.no}" + (f" ({pior.componente})" if pior.componente else "")) if pior else ""
    unico = saida.eventos[0] if len(saida.eventos) == 1 else None
    if saida.vida is not None and len(saida.eventos) <= 1:
        do_evento = None if unico is None else unico.repeticoes if unico.tipo == "variavel" else unico.ciclos
        saida.vida_exigida, saida.origem_da_exigida = (c.ciclos_exigidos, "criterio") if c.ciclos_exigidos else (do_evento, "evento" if do_evento else "")
        lida = ("≥ " if saida.vida_no_teto else "") + f"{_vida(saida.vida.valor)} {onde}{lugar}"
        if saida.vida_exigida is None:
            saida.texto, saida.substituicao = "Falta a vida exigida para comparar.", f"vida mínima {lida}"
            saida.proxima_acao = "Informe os ciclos exigidos em Critérios."
            return
        uso = saida.vida_exigida / max(saida.vida.valor, 1e-9)
        saida.dano_exigido_pct = 100 * uso
        saida.substituicao = (f"vida mínima {lida}; exigidos {_vida(saida.vida_exigida)}"
                              + (" (os do evento)" if saida.origem_da_exigida == "evento" else "")
                              + f": {'até ' if saida.vida_no_teto else ''}{pct(100 * uso, 1)} da vida, limite {pct(c.limite_de_dano_pct, 0)}")
        if saida.vida_no_teto and uso > limite:
            saida.texto = ("A vida lida é o fim da curva S-N, e a exigida passa dele: o Simulation não diz quanto a peça dura além daí.")
            saida.proxima_acao = f"Complete a curva S-N até {_vida(saida.vida_exigida / limite)} {onde} no material e rode a fadiga de novo."
            saida.dano_exigido_pct = None
            return
        saida.status = "PASS" if uso <= limite else "FAIL"
        saida.texto = ("Todos os pontos lidos ficam no fim da curva S-N: a vida real é maior que a lida." if saida.vida_no_teto
                       else "A menor vida calculada pelo SolidWorks contra os ciclos exigidos, pela regra de Miner.")
    elif saida.dano is not None:
        saida.origem_da_exigida, k = "evento", 1.0
        soma = sum(ev.ciclos or 0.0 for ev in saida.eventos)
        quantos = f"nos {len(saida.eventos)} eventos ({_vida(soma)} ciclos)" if len(saida.eventos) > 1 else "nos ciclos do estudo de fadiga"
        if c.ciclos_exigidos and unico is not None and unico.ciclos:
            k, saida.vida_exigida, saida.origem_da_exigida = c.ciclos_exigidos / unico.ciclos, c.ciclos_exigidos, "criterio"
            quantos = f"em {_vida(c.ciclos_exigidos)} ciclos"
        elif soma:
            saida.vida_exigida = soma
        uso = saida.dano.valor / 100 * k
        saida.dano_exigido_pct = 100 * uso
        saida.substituicao = f"dano máximo {pct(100 * uso, 1)}{lugar} {quantos}, limite {pct(c.limite_de_dano_pct, 0)}"
        if uso <= limite and c.ciclos_exigidos and len(saida.eventos) > 1 and c.ciclos_exigidos > soma * 1.001:
            saida.texto = f"Os eventos somam {_vida(soma)} ciclos, menos que os {_vida(c.ciclos_exigidos)} exigidos."
            saida.proxima_acao = "Acerte os ciclos dos eventos no estudo de fadiga e exporte de novo."
            return
        saida.status = "PASS" if uso <= limite else "FAIL"
        saida.texto = "O dano somado pelo SolidWorks (regra de Miner) contra o limite adotado."
    else:
        saida.texto = "O estudo de fadiga veio sem a vida e sem o dano."
        saida.proxima_acao = "Exporte a plotagem de vida ou de dano, ou rode a macro no estudo de fadiga."
        return
    if c.fator_de_fadiga_requerido is None:
        return
    if saida.fator is None:
        if saida.status == "PASS":
            saida.status = "NOT_EVALUATED"
            saida.texto = "Os critérios pedem um fator de carga, e o estudo de fadiga não o trouxe."
            saida.proxima_acao = "Exporte o fator de carga (só existe com um evento), ou tire a exigência dos critérios."
        return
    atende = saida.fator.valor >= c.fator_de_fadiga_requerido
    saida.substituicao += f"; fator de carga {num(saida.fator.valor, 2)} {'≥' if atende else '<'} {num(c.fator_de_fadiga_requerido, 2)}"
    if not atende:
        saida.status, saida.texto = "FAIL", "O fator de carga à fadiga fica abaixo do exigido."


def _teto(lida: FadigaLida, saida: s.FadigaDoSolid, material: str) -> float | None:
    """A maior vida que o estudo consegue mostrar: a vida infinita ligada, o fim da curva ou o patamar do próprio campo."""
    if saida.opcoes is not None and saida.opcoes.vida_infinita:
        return saida.opcoes.vida_infinita
    razao = saida.eventos[0].R if len(saida.eventos) == 1 else None
    if (curva := curva_do_ponto(saida.curvas, material, razao)) is not None:
        return max(curva.ciclos)
    if (c := lida.campos.get("fadiga_vida")) is not None:
        maior = float(c.valores.max())
        return maior if int((c.valores >= maior * 0.999).sum()) > 1 else None
    return None


def avaliar(estudo: s.EstudoFea, rodada: s.Rodada, conteudo: Conteudo, avaliada: int | None, fy: float | None,
            regime: Campo | None) -> list[s.FadigaDoSolid]:
    """Cada estudo de fadiga ligado à rodada, do pior para o melhor."""
    from app.calculo.fea.analise import verificadas

    quais = verificadas(rodada)
    saidas = []
    for lida in conteudo.fadigas:
        dados = lida.dados or DadosDaFadiga()
        saida = s.FadigaDoSolid(estudo=lida.nome, arquivos=lida.arquivos, eventos=dados.eventos, opcoes=dados.opcoes, curvas=dados.curvas,
                                unidade_do_dano=lida.unidade_do_dano)  # type: ignore[arg-type]
        if len(dados.eventos) == 1 and dados.eventos[0].tipo == "variavel":
            saida.unidade_da_vida = "blocos"
        saida.vida = _extremo(lida, "fadiga_vida", quais, conteudo, saida.avisos, menor=True)
        saida.dano = _extremo(lida, "fadiga_dano", quais, conteudo, saida.avisos, menor=False)
        if saida.dano is not None:
            saida.dano.valor *= 100
        saida.fator = _extremo(lida, "fadiga_fator", quais, conteudo, saida.avisos, menor=True)
        saida.avisos = list(dict.fromkeys(saida.avisos))
        pior = saida.vida or saida.dano or saida.fator
        ponto = None
        if pior is not None:
            peca = next((x for x in rodada.pecas if x.nome == pior.componente), None)
            material = peca.material if peca is not None else estudo.material
            ponto = _Ponto(pior.no, pior.ponto, material, material.fy_MPa or fy)
        teto = _teto(lida, saida, ponto.material.nome if ponto else "")
        saida.vida_no_teto = bool(saida.vida is not None and teto is not None and saida.vida.valor >= 0.999 * teto)
        saida.avisos += _razoes_sem_uso(saida.eventos)
        if ponto is not None:
            saida.ciclo = _ciclo(saida, conteudo, rodada, ponto)
            conferida = _conferir(saida, conteudo, rodada, ponto)
            if isinstance(conferida, str):
                saida.sem_conferencia = conferida
            else:
                saida.conferencia = conferida
        _julgar(saida, estudo.criterios)
        saida.ressalvas = _ressalvas(saida, conteudo, rodada, ponto, avaliada, regime)
        saidas.append(saida)
    return sorted(saidas, key=lambda x: (-_GRAVIDADE[x.status], -(x.dano_exigido_pct or 0.0)))


# --------------------------------------------------------------------------- textos


def descrever_metodo(f: s.FadigaDoSolid) -> str:
    """O método numa frase, para o memorial e a leitura."""
    if f.opcoes is None:
        return "método não informado no arquivo"
    o = f.opcoes
    partes = [f"tensão alternada por {TENSAO[o.tensao]}" if o.tensao else "", f"tensão média: {MEDIA[o.media]}" if o.media else "",
              f"Kf = {num(o.kf, 2)}" if o.kf is not None else "", f"vida infinita em {_vida(o.vida_infinita)} ciclos" if o.vida_infinita else "",
              ("interação aleatória entre eventos" if o.interacao == "aleatoria" else "sem interação entre eventos") if o.interacao and len(f.eventos) > 1 else ""]
    return "; ".join(x for x in partes if x)
