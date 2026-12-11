"""Comparação de duas montagens, seguindo a tabela do Montador original."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from app.calculo.formulas import sessao
from app.schemas.montador import Comparacao, FotoDeMontagem, LinhaDaComparacao
from core import montador as mt
from core import montador_blocos as mb
from core import montador_casos as mcs
from core import montador_grandezas as g
from core import montador_historico as mh
from core import montador_registro as rg
from core.montador_grandezas import Unidades


@dataclass(frozen=True)
class _Conta:
    foto: FotoDeMontagem
    base: mt.Montagem
    resposta: mt.Resposta | None

    def area(self) -> float | None:
        if self.base.area is None:
            return None
        valor = mt.numero_de(self.base.area, sessao.numeros_de(self.foto.valores, self.resposta))
        return None if valor is None else float(valor)

    def blocos(self) -> Counter[str]:
        nomes: Counter[str] = Counter()
        for no in mh.blocos(self.foto.grafo).values():
            tipo = no.get("tipo")
            if tipo != mt.CONJUNTO:
                bloco = mb.POR_CHAVE.get(str(tipo))
                nomes[bloco.nome if bloco else "Bloco"] += 1
        return nomes


def _conta_da_foto(foto: FotoDeMontagem) -> _Conta:
    base = mt.montar(mt.grafo_de_dados(foto.grafo))
    resposta = None
    if foto.alvo and base.condicoes and foto.alvo in {x.chave for x in sessao.opcoes_de_alvo(base)}:
        try:
            conta = base
            caso_base, casos = mcs.para_a_conta(foto.casos)
            if casos:
                conta, _ = mt.com_casos(base, foto.valores, foto.alvo, caso_base, casos)
            resposta = mt.isolar(conta, foto.alvo, foto.valores, foto.adotado)
        except ValueError:
            pass  # também se comparam montagens que ainda não têm resposta
    return _Conta(foto, base, resposta)


def _variacao(antes: float | None, depois: float | None) -> str:
    if antes is None or depois is None or antes == 0.0:
        return ""
    porcento = (depois / antes - 1.0) * 100.0
    if abs(porcento) < 0.05:
        return "igual"
    return f"{'+' if porcento > 0 else ''}{sessao.numero(porcento)} %"


def _usos(resposta: mt.Resposta | None) -> dict[str, float]:
    if resposta is None:
        return {}
    linhas = resposta.conferencia_adotada or resposta.conferencia
    return {x.nome: x.uso for x in linhas if not x.igualdade}


def comparar(a: FotoDeMontagem, b: FotoDeMontagem, u: Unidades) -> Comparacao:
    conta_a, conta_b = _conta_da_foto(a), _conta_da_foto(b)
    resp_a, resp_b = conta_a.resposta, conta_b.resposta
    linhas: list[LinhaDaComparacao] = []

    def linha(rotulo: str, de_a: str, de_b: str, diferenca: str = "") -> None:
        linhas.append(LinhaDaComparacao(rotulo=rotulo, a=de_a, b=de_b, diferenca=diferenca))

    def resposta(r: mt.Resposta | None) -> str:
        return str(rg.texto_da_resposta(r, u)) if r is not None else "sem resposta"

    linha(
        "Resposta",
        resposta(resp_a),
        resposta(resp_b),
        _variacao(resp_a.valor, resp_b.valor)
        if resp_a and resp_b and resp_a.alvo == resp_b.alvo
        else "",
    )
    linha(
        "Quem manda",
        resp_a.manda.condicao.nome if resp_a and resp_a.manda else "—",
        resp_b.manda.condicao.nome if resp_b and resp_b.manda else "—",
    )
    usos_a, usos_b = _usos(resp_a), _usos(resp_b)
    for nome in dict.fromkeys([*usos_b, *usos_a]):
        uso_a, uso_b = usos_a.get(nome), usos_b.get(nome)
        diferenca = ""
        if uso_a is not None and uso_b is not None and abs(uso_b - uso_a) >= 5e-4:
            pontos = (uso_b - uso_a) * 100.0
            diferenca = f"{'+' if pontos > 0 else ''}{sessao.numero(pontos)} p.p."
        linha(
            f"Uso: {nome}",
            "—" if uso_a is None else f"{sessao.numero(uso_a * 100.0)} %",
            "—" if uso_b is None else f"{sessao.numero(uso_b * 100.0)} %",
            diferenca,
        )

    def texto_area(area: float | None) -> str:
        if area is None:
            return "—"
        return f"{sessao.numero(area / u.fator(g.AREA))} {u.rotulo(g.AREA)}".strip()

    area_a, area_b = conta_a.area(), conta_b.area()
    if area_a is not None or area_b is not None:
        linha("Área da seção", texto_area(area_a), texto_area(area_b), _variacao(area_a, area_b))

    pedidas = {a.alvo, b.alvo}
    letras = {letra.chave: letra for letra in (*conta_a.base.grandezas, *conta_b.base.grandezas)}
    for chave, letra in letras.items():
        if chave in pedidas:
            continue
        de_a, de_b = a.valores.get(chave), b.valores.get(chave)
        presente_a = conta_a.base.grandeza(chave) is not None
        presente_b = conta_b.base.grandeza(chave) is not None
        if presente_a and presente_b and de_a == de_b:
            continue
        linha(
            letra.texto,
            sessao.com_unidade(de_a, letra, u) if presente_a and de_a is not None else "—",
            sessao.com_unidade(de_b, letra, u) if presente_b and de_b is not None else "—",
            _variacao(de_a, de_b) if presente_a and presente_b else "",
        )
    blocos_a, blocos_b = conta_a.blocos(), conta_b.blocos()
    if so_a := blocos_a - blocos_b:
        linha("Blocos só em A", ", ".join(sorted(so_a.elements())), "—")
    if so_b := blocos_b - blocos_a:
        linha("Blocos só na de agora", "—", ", ".join(sorted(so_b.elements())))
    return Comparacao(linhas=linhas)
