"""O parecer: de onde vem cada regra, quais o escopo torna obrigatórias e em que ordem elas decidem.

Cada verificação sai das funções de ``verificacoes`` e ``criterios`` com a conta feita. Aqui ela recebe a regra
(ID, natureza, revisão), passa a ser obrigatória ou só informativa conforme o escopo do estudo, e ganha a próxima
ação quando não fecha. A precedência é: BLOQUEADO, REPROVADO, INCOMPLETO, APROVADO. Uma lista sem requisito
obrigatório nunca aprova.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass
from typing import Literal

from app.calculo.fea import ligacoes
from app.calculo.fea.verificacoes import num
from app.schemas import resultados_fea as s

#: Muda quando uma regra, um limite padrão ou a precedência mudar. Vai para a tela, o Word e o registro.
REVISAO_DAS_REGRAS = "FEA-R2 · 21/12/2026"


@dataclass(frozen=True)
class Regra:
    id: str
    natureza: s.Natureza
    #: O que fazer quando a verificação fica sem avaliar (falta dado ou definição).
    acao: str = ""
    #: O que fazer quando ela não atende, se houver algo além de mudar o projeto.
    se_falha: str = ""


#: Natureza de cada regra. Analogia e indicador exploratório começam como informativos; controle é coerência dos dados,
#: que age pelos bloqueios. Requisito de projeto decide quando o escopo o pede.
REGRAS: dict[str, Regra] = {
    "escopo": Regra("FEA-00", "projeto", "Preencha o escopo do estudo: peça, uso e modos de falha."),
    "pecas_fora": Regra("FEA-01", "projeto", "Justifique cada peça fora da verificação, com o papel dela no caminho da carga."),
    "pecas_sem_dado": Regra("FEA-02", "projeto", "Exporte a tensão das peças que faltam, ou desmarque Verificar nelas e justifique."),
    "escoamento": Regra("FEA-10", "projeto", "Envie a tensão de von Mises e confira o fy."),
    "fos": Regra("FEA-11", "projeto", "Exporte o fator de segurança da peça inteira."),
    "inicio": Regra("FEA-12", "exploratorio", "Exporte as etapas da primeira subida e informe a carga nominal."),
    "plastica": Regra("FEA-20", "analogia", "Exporte a deformação do tipo Plástica no pico e no alívio."),
    "falha_plastica": Regra("FEA-21", "projeto", "Justifique no escopo o limite de deformação plástica adotado, ou defina outro critério."),
    "falha_local": Regra("FEA-22", "projeto", "Falta um método qualificado para a falha local. Justifique no escopo o limite plástico como método, "
                                              "ou verifique por outro caminho."),
    "carga": Regra("FEA-23", "projeto", "Informe a carga de verificação e exporte a etapa em que ela é atingida."),
    "deslocamento": Regra("FEA-24", "projeto", "Informe o limite de deslocamento em Critérios e exporte o deslocamento."),
    "fadiga": Regra("FEA-30", "projeto", "Rode a macro no estudo de fadiga do SolidWorks e envie o pacote, ou mande o ponto crítico à Análise de "
                                          "fadiga e use o resultado no parecer."),
    "faixa": Regra("FEA-31", "exploratorio", "Exporte as seis componentes de tensão no pico e no alívio."),
    "acomodacao": Regra("FEA-32", "exploratorio", "Rode ao menos quatro ciclos iguais e exporte cada pico e cada alívio."),
    "segunda_subida": Regra("FEA-33", "exploratorio"),
    "baixo_ciclo": Regra("FEA-34", "exploratorio", "Exporte os picos e os alívios de ciclos iguais."),
    "convergencia": Regra("FEA-41", "exploratorio", "Rode o estudo com três malhas (razão de refino de pelo menos 1,3), informe o "
                                                    "tamanho do elemento de cada uma e envie as três rodadas.",
                          "Refine a malha na região e rode de novo. Se for singularidade, verifique pela média da região ou pela "
                          "linearização na espessura."),
    "linearizacao": Regra("FEA-40", "analogia", "Rode a macro com I e o número da etapa (por exemplo, P;I34)."),
    "unidades": Regra("FEA-89", "controle", "", "Confira a unidade da exportação no Simulation (Opções do sistema › Unidades) e "
                                              "envie os arquivos de novo."),
    "material": Regra("FEA-90", "controle", "Informe o fy do material.", "Acerte o material do estudo ou o informado e rode de novo."),
    "lei": Regra("FEA-91", "controle", "Exporte a deformação total junto com a tensão.",
                 "Confira o modelo de material no Simulation (plasticidade de von Mises, fy, Et)."),
    "cobertura": Regra("FEA-92", "controle", "Exporte a tensão da peça inteira, e não só de algumas faces.",
                       "Exporte a tensão da peça inteira, e não só de algumas faces."),
    "pico": Regra("FEA-93", "controle"),
    "equilibrio": Regra("FEA-94", "controle", "Informe a carga e a reação de cada etapa, ou marque as forças de corpo livre."),
    "vinculo": Regra("FEA-95", "controle", "", "Diga se o deslocamento imposto representa montagem, operação ou erro. Se for erro, corrija "
                                             "no Simulation e envie a rodada nova."),
    "sem_carga": Regra("FEA-96", "controle"),
    "qualidade": Regra("FEA-97", "controle", "", "Refine a malha nas transições e rode de novo."),
    "malha": Regra("FEA-98", "controle", "Compare rodadas do mesmo problema com material e carga iguais."),
    **{f"c{i}": Regra(f"FEA-C{i}", "projeto") for i in range(1, 8)},
}


#: Onde cada ação se resolve: o grupo do painel de dados e o campo que recebe o foco.
DESTINOS: dict[str, tuple[s.Destino, str]] = {
    "escopo": ("escopo", "peca"), "pecas_fora": ("rodada", "pecas"), "inicio": ("rodada", "carga_nominal"),
    "falha_plastica": ("escopo", "justificativa_plastica"), "falha_local": ("escopo", "justificativa_plastica"),
    "carga": ("rodada", "carga_de_verificacao"), "deslocamento": ("criterios", "limite_deslocamento_mm"),
    "fadiga": ("escopo", "fadiga"), "linearizacao": ("linhas", ""), "material": ("material", "fy_MPa"),
    "equilibrio": ("rodada", "etapas"), "vinculo": ("rodada", "vinculos_declarados"), "sem_carga": ("rodada", "vinculos_declarados"),
    "c1": ("projeto", "pares"), "c2": ("projeto", "pares"), "c3": ("projeto", "sobrecarga"), "c4": ("projeto", "pino_diametro_mm"),
    "c5": ("projeto", "entre_cantos_mm"), "c6": ("projeto", "prototipo"), "c7": ("rodada", "etapas"),
}

#: As pendências de dados digitados. As demais pedem exportar no SolidWorks e enviar de novo.
DESTINOS_DAS_PENDENCIAS: dict[str, tuple[s.Destino, str]] = {
    "vinculo": ("rodada", "vinculos_declarados"), "fy": ("material", "fy_MPa"), "carga_verificacao": ("rodada", "carga_de_verificacao"),
    "carga_etapa": ("rodada", "etapas"), "reacao": ("rodada", "etapas"), "modelo": ("rodada", "vinculos"),
}

#: O destino em palavras, para o Word.
ONDE: dict[s.Destino, str] = {
    "escopo": "Dados › Escopo", "identificacao": "Dados › Memorial", "material": "Dados › Material",
    "criterios": "Dados › Critérios", "projeto": "Dados › Critérios (C1 a C7)",
    "rodada": "Dados › Cargas", "linhas": "Dados › Medições (linhas na espessura)",
    "regioes": "Dados › Medições (regiões de convergência)", "arquivos": "Exporte no SolidWorks e envie em Arquivos",
}


def destino(codigo: str, *, pendencia: bool = False) -> tuple[s.Destino, str]:
    return (DESTINOS_DAS_PENDENCIAS if pendencia else DESTINOS).get(codigo, ("arquivos", ""))


def roteiro(r: s.ResultadoDaRodada) -> list[s.PassoDoRoteiro]:
    """O que falta para fechar o estudo, em ordem: o que bloqueia, o que o escopo exige e o que completa os dados.
    Uma pendência com o mesmo código de uma verificação já listada não se repete."""
    passos: list[s.PassoDoRoteiro] = []

    def passo(v: s.VerificacaoFea, prioridade: Literal["bloqueia", "obrigatoria"]) -> s.PassoDoRoteiro:
        alvo, campo = v.destino or "arquivos", v.campo
        return s.PassoDoRoteiro(codigo=v.codigo, origem="verificacao", prioridade=prioridade,
                                titulo=v.titulo, acao=v.proxima_acao or v.texto, destino=alvo, campo=campo, onde=ONDE[alvo])

    passos += [passo(v, "bloqueia") for v in r.verificacoes if v.natureza == "controle" and v.status == "FAIL" and r.bloqueios]
    passos += [passo(v, "obrigatoria") for v in r.verificacoes
               if v.obrigatoria and v.natureza != "controle" and (v.status == "NOT_EVALUATED" or (v.status == "FAIL" and v.proxima_acao))]
    vistos = {p.codigo for p in passos}
    for p in r.pendencias:
        if p.codigo in vistos:
            continue
        alvo = p.destino or "arquivos"
        passos.append(s.PassoDoRoteiro(codigo=p.codigo, origem="pendencia", prioridade="complementa", titulo=p.texto, acao=p.como,
                                       destino=alvo, campo=p.campo, onde=ONDE[alvo]))
    return passos


#: Os campos em que cada verificação se apoia, para citar o arquivo de onde veio o número.
_DO_CAMPO: dict[str, tuple[str, ...]] = {
    "escoamento": ("tensao_vm",), "fos": ("fos",), "deslocamento": ("ures", "ux", "uy", "uz"),
    "plastica": ("deformacao_plastica", "deformacao_total"), "cobertura": ("tensao_vm", "fos"), "pico": ("tensao_vm",),
    "pecas_sem_dado": ("tensao_vm", "fos"),
}


def _simples(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return " ".join(sem_acento.lower().split())


def _lista(itens: list[str]) -> str:
    return itens[0] if len(itens) == 1 else ", ".join(itens[:-1]) + " e " + itens[-1]


def escopo_definido(e: s.EscopoDoEstudo) -> bool:
    return bool(e.peca.strip() and e.uso.strip() and e.modos)


def _requisito(codigo: str, titulo: str, status: s.Status, texto: str, *, substituicao: str = "") -> s.VerificacaoFea:
    return s.VerificacaoFea(codigo=codigo, titulo=titulo, status=status, obrigatoria=True, texto=texto, substituicao=substituicao)


def _requisitos(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada) -> list[s.VerificacaoFea]:
    """O que o escopo pede e nenhuma conta do programa fecha sozinha."""
    e = estudo.escopo
    lista = []
    if not escopo_definido(e):
        faltam = [n for n, ok in (("a peça", e.peca.strip()), ("o uso previsto", e.uso.strip()), ("os modos de falha", e.modos)) if not ok]
        lista.append(_requisito("escopo", "Escopo do estudo definido", "NOT_EVALUATED",
                                "Sem escopo não há requisito para aprovar. Falta " + _lista(faltam) + "."))
    fora = [p for p in rodada.pecas if not p.verificar]
    if fora:
        sem = [p.nome for p in fora if not p.justificativa.strip()]
        lista.append(_requisito(
            "pecas_fora", "Peças fora da verificação justificadas", "NOT_EVALUATED" if sem else "PASS",
            "Uma peça fora da verificação precisa de justificativa e do papel dela no caminho da carga."
            if sem else "Todas as peças fora da verificação têm justificativa.",
            substituicao=("sem justificativa: " + ", ".join(sem)) if sem else "; ".join(f"{p.nome}: {p.justificativa}" for p in fora)))
    if r.analise == "nao_linear" and {"plastico", "local"} & set(e.modos) and not e.justificativa_plastica.strip():
        if "plastico" in e.modos:
            lista.append(_requisito("falha_plastica", "Critério da deformação plástica excessiva", "NOT_EVALUATED",
                                    "O limite de deformação plástica do programa é analogia (EN 1993-1-5, Anexo C). Ele aparece como "
                                    "referência, mas só decide com uma justificativa técnica no escopo."))
        if "local" in e.modos:
            lista.append(_requisito("falha_local", "Falha local", "NOT_EVALUATED",
                                    "A falha local é obrigatória neste escopo e o programa não tem um método qualificado para ela."))
    if "fadiga" in e.modos or r.fadigas:
        lista.append(_fadiga(estudo, r))
    return lista


def _da_analise_ligada(e: s.EscopoDoEstudo, r: s.ResultadoDaRodada) -> s.VerificacaoFea | None:
    """O resultado da Análise de fadiga do programa, se o ponto ainda é o do estudo."""
    lig = e.fadiga_ligada
    if lig is None or (lig.rodada and lig.rodada != r.chave):
        return None
    de = f"“{lig.nome}” (versão {lig.versao})" + (f", peça {lig.peca}" if lig.peca else "")
    gravado = f"σa = {num(lig.sigma_a_MPa, 1)} MPa, σm = {num(lig.sigma_m_MPa, 1)} MPa"
    atual = next((p for p in r.para_fadiga if p.peca == lig.peca), None)
    if atual is None or not ligacoes.mesmo_ponto(lig, atual):
        agora = f"σa = {num(atual.sigma_a_MPa, 1)} MPa, σm = {num(atual.sigma_m_MPa, 1)} MPa" if atual else "sem o ponto"
        v = _requisito("fadiga", "Fadiga", "NOT_EVALUATED",
                       "O ponto crítico mudou desde a Análise de fadiga ligada: mande o ponto de novo e use o novo resultado.",
                       substituicao=f"Na análise {de}: {gravado}; no estudo: {agora}.")
        v.proxima_acao = "Envie o ponto crítico de novo à Análise de fadiga e use o resultado no parecer."
        return v
    status: s.Status = {"Atende": "PASS", "Não atende": "FAIL"}.get(lig.status, "NOT_EVALUATED")  # type: ignore[assignment]
    fator = f"; n = {num(lig.fator, 2)}" if lig.fator is not None else ""
    return _requisito("fadiga", "Fadiga", status, "Resultado da Análise de fadiga feita com o ponto crítico deste estudo.",
                      substituicao=f"Análise de fadiga {de}: {gravado}{fator}; {lig.vida or lig.status}.")


#: O que a Análise de fadiga do programa resolve por conta própria: ela aplica acabamento, tamanho, confiabilidade e tensão média.
_RESOLVIDAS_PELA_ANALISE = {"media", "kf", "metodo", "conferencia"}


def _do_solid(e: s.EscopoDoEstudo, r: s.ResultadoDaRodada, lig: s.VerificacaoFea | None, limite_pct: float) -> s.VerificacaoFea:
    """O estudo de fadiga do SolidWorks decide; a Análise de fadiga e o registro à mão conferem.

    Quem não atende reprova, venha de onde vier. O que atende só aprova sem ressalva aberta: a justificativa no escopo resolve
    todas, e a Análise de fadiga do programa resolve as que ela mesma trata.
    """
    pior = r.fadigas[0]
    v = _requisito("fadiga", "Fadiga (estudo do SolidWorks)", pior.status, pior.texto, substituicao=f"“{pior.estudo}”: {pior.substituicao}")
    v.demanda, v.capacidade, v.unidade = pior.dano_exigido_pct, limite_pct, "%"
    v.utilizacao = pior.dano_exigido_pct / limite_pct if pior.dano_exigido_pct is not None else None
    v.equacao = "D = Σ (ciclos exigidos / vida) ≤ limite"
    v.referencia = "SolidWorks Simulation, estudo de fadiga (curva S-N e regra de Miner)"
    v.evidencia = "; ".join(pior.arquivos)
    v.proxima_acao = pior.proxima_acao
    if len(r.fadigas) > 1:
        v.texto += f" É o pior de {len(r.fadigas)} estudos de fadiga."
    if pior.status == "FAIL":
        return v
    if lig is not None and lig.status == "FAIL":
        lig.texto = "O estudo do SolidWorks não reprova, mas a conferência pela Análise de fadiga sim: vale o resultado desfavorável."
        return lig
    if e.fadiga == "nao_atende":
        return _requisito("fadiga", "Fadiga", "FAIL", "O escopo registra que a fadiga não atende.", substituicao=e.evidencia_da_fadiga)
    if pior.status != "PASS":
        if lig is not None and lig.status == "PASS":
            lig.texto += f" O estudo de fadiga do SolidWorks não conclui: {pior.texto}"
            return lig
        if e.fadiga == "atende" and e.evidencia_da_fadiga.strip():
            return _requisito("fadiga", "Fadiga", "PASS", f"Resultado registrado no escopo. O estudo de fadiga do SolidWorks não conclui: {pior.texto}",
                              substituicao=e.evidencia_da_fadiga)
        v.destino, v.campo = ("criterios", "ciclos_exigidos") if pior.vida_exigida is None and pior.vida is not None else (None, "")
        return v
    resolvidas = _RESOLVIDAS_PELA_ANALISE if lig is not None and lig.status == "PASS" else set()
    abertas = [x for f in r.fadigas for x in f.ressalvas if x.codigo not in resolvidas]
    if resolvidas:
        v.texto += " A Análise de fadiga do programa, no mesmo ponto, também atende."
    if abertas and (porque := e.justificativa_da_fadiga.strip()):
        v.texto += f" Ressalvas aceitas pelo responsável: {porque}"
    elif abertas:
        v.status = "NOT_EVALUATED"
        v.texto = "A vida lida atende, mas o método tem ressalva aberta. " + " ".join(dict.fromkeys(x.texto for x in abertas))
        v.proxima_acao = ("Resolva no estudo de fadiga do SolidWorks e exporte de novo, confira o ponto na Análise de fadiga do programa ou "
                          "justifique no escopo por que a vida vale.")
        v.destino, v.campo = "escopo", "justificativa_da_fadiga"
    return v


def _fadiga(estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> s.VerificacaoFea:
    """Pelo estudo de fadiga do SolidWorks; sem ele, pela Análise de fadiga ligada; sem as duas, pelo registro à mão."""
    e = estudo.escopo
    lig = _da_analise_ligada(e, r)
    if r.fadigas:
        return _do_solid(e, r, lig, estudo.criterios.limite_de_dano_pct)
    if lig is not None:
        return lig
    situacao: dict[str, s.Status] = {"pendente": "NOT_EVALUATED", "atende": "PASS", "nao_atende": "FAIL"}
    return _requisito("fadiga", "Fadiga", situacao[e.fadiga],
                      "A vida estimada pelos ciclos é ordem de grandeza e não encerra a fadiga." if e.fadiga == "pendente"
                      else "Resultado registrado no escopo.", substituicao=e.evidencia_da_fadiga)


def _obrigatoria(v: s.VerificacaoFea, estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> bool:
    """Se a verificação decide o parecer neste escopo."""
    e, modos = estudo.escopo, set(estudo.escopo.modos)
    if v.codigo in {"escopo", "pecas_fora", "pecas_sem_dado", "falha_plastica", "falha_local"}:
        return True
    if v.codigo == "fadiga":  # estudo de fadiga enviado sem o modo no escopo: aparece, mas não decide
        return "fadiga" in modos
    if v.codigo.startswith("c") and v.codigo[1:].isdigit():
        p = estudo.projeto
        da_peca = not e.peca.strip() or not p.peca.strip() or _simples(p.peca) in _simples(e.peca) or _simples(e.peca) in _simples(p.peca)
        return v.obrigatoria and da_peca
    if not escopo_definido(e):
        return False
    if v.codigo == "escoamento":
        # Na linear, é o requisito de resposta elástica; na não linear, só vale para as peças modeladas como elásticas.
        return "elastico" in modos if r.analise == "linear" else True
    if v.codigo == "fos":
        return r.analise == "linear" and "elastico" in modos
    if v.codigo == "inicio":
        return "elastico" in modos
    if v.codigo == "plastica":
        return bool({"plastico", "local"} & modos) and bool(e.justificativa_plastica.strip())
    if v.codigo == "carga":
        return r.analise == "nao_linear"
    if v.codigo == "deslocamento":
        return "deslocamento" in modos
    if v.codigo == "convergencia":
        return e.convergencia
    return False


def _natureza(v: s.VerificacaoFea, estudo: s.EstudoFea) -> s.Natureza:
    regra = REGRAS.get(v.codigo)
    if regra is None:
        return "controle"
    if v.codigo == "plastica" and estudo.escopo.justificativa_plastica.strip():
        return "projeto"
    if v.codigo == "convergencia" and estudo.escopo.convergencia:
        return "projeto"
    return regra.natureza


def aplicar(estudo: s.EstudoFea, rodada: s.Rodada, r: s.ResultadoDaRodada) -> None:
    """Acrescenta os requisitos do escopo e marca regra, natureza, obrigação e próxima ação em cada verificação."""
    r.verificacoes = _requisitos(estudo, rodada, r) + r.verificacoes
    for v in r.verificacoes:
        _anotar(v, estudo, r)


def acrescentar(estudo: s.EstudoFea, r: s.ResultadoDaRodada, novas: list[s.VerificacaoFea]) -> None:
    """Verificações que dependem de várias rodadas (malhas): entram depois, com as mesmas regras, e o parecer é refeito."""
    for v in novas:
        _anotar(v, estudo, r)
    r.verificacoes += novas
    r.conclusao, r.governa = concluir(r.verificacoes, r.bloqueios)


def _anotar(v: s.VerificacaoFea, estudo: s.EstudoFea, r: s.ResultadoDaRodada) -> None:
    regra = REGRAS.get(v.codigo)
    v.regra = regra.id if regra else ""
    v.natureza = _natureza(v, estudo)
    v.revisao = REVISAO_DAS_REGRAS
    v.obrigatoria = _obrigatoria(v, estudo, r)
    if v.codigo == "plastica" and v.natureza == "projeto":
        v.referencia = f"{v.referencia}; adotado como limite pelo responsável: {estudo.escopo.justificativa_plastica.strip()}"
    if v.codigo.startswith("c") and v.codigo[1:].isdigit() and not v.obrigatoria and v.status != "NOT_APPLICABLE" and estudo.projeto.peca:
        v.texto = (v.texto + " " if v.texto else "") + (f"Limite da {estudo.projeto.peca} {estudo.projeto.revisao}: "
                                                        "só informa nesta peça, até ser confirmado para ela.")
    if (grandezas := _DO_CAMPO.get(v.codigo)) is not None:
        v.etapa = r.etapa_avaliada if v.etapa is None else v.etapa
        usados = [c for c in r.campos if c.grandeza in grandezas and c.etapa == v.etapa]
        v.evidencia = v.evidencia or "; ".join(f"{c.arquivo} (SHA-256 {c.sha256[:12]})" for c in usados)
    if regra and not v.proxima_acao:
        v.proxima_acao = {"NOT_EVALUATED": regra.acao, "FAIL": regra.se_falha}.get(v.status, "")
    if v.destino is None:
        v.destino, v.campo = destino(v.codigo)


def aproveitamento(verificacoes: list[s.VerificacaoFea]) -> float | None:
    """O maior uso entre as obrigatórias que têm número: é ele que a lista de estudos mostra."""
    return max((v.utilizacao for v in verificacoes if v.obrigatoria and v.utilizacao is not None), default=None)


def concluir(verificacoes: list[s.VerificacaoFea], bloqueios: list[str]) -> tuple[s.Conclusao, str]:
    """BLOQUEADO, REPROVADO, INCOMPLETO ou APROVADO, e o código da verificação que governa um REPROVADO."""
    if bloqueios:
        return "BLOQUEADO", ""
    obrigatorias = [v for v in verificacoes if v.obrigatoria]
    falhas = [v for v in obrigatorias if v.status == "FAIL"]
    if falhas:
        return "REPROVADO", max(falhas, key=lambda v: v.utilizacao if v.utilizacao is not None else float("inf")).codigo
    if not obrigatorias or any(v.status == "NOT_EVALUATED" for v in obrigatorias):
        return "INCOMPLETO", ""
    return "APROVADO", ""
