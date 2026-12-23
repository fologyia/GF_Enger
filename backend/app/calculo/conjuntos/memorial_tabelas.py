"""O modelo das tabelas (componentes, interfaces, fontes e casos) no memorial da estrutura, em blocos."""

from __future__ import annotations

from collections.abc import Mapping

from app.calculo.conjuntos import equilibrio
from app.calculo.conjuntos.desenho import n
from app.calculo.conjuntos.memorial import Bloco, bullets, paragrafo, subtitulo, tabela
from app.schemas import conjuntos as c

NOME_DO_ESTADO = {
    "valido": "válido", "desatualizado": "desatualizado", "indeterminado": "indeterminado",
    "incompativel": "incompatível", "fora_do_dominio": "fora do domínio", "sem_convergencia": "sem convergência",
    "sem_solucao_admissivel": "sem solução admissível",
}


def _n(valor: float | None) -> str:
    return "—" if valor is None else n(valor)


def _texto_afim(fixo: float, coeficientes: Mapping[str, float], fator: float, unidade: str, valor: float | None) -> str:
    """O valor ou, com um parâmetro solto, a conta dele: 5 + 35·λ kN."""
    if valor is not None:
        return f"{n(valor * fator)} {unidade}"
    termos = [f"{n(v * fator)}·{'λ' if p == 'lambda' else p}" for p, v in coeficientes.items() if v]
    partes = ([n(fixo * fator)] if fixo or not termos else []) + termos
    return " + ".join(partes).replace("+ -", "− ") + f" {unidade}"


def _esforco(valor: float | None, unidade: str) -> str:
    if valor is None:
        return "—"
    return f"{n(valor / 1e6)} kN·m" if unidade == "N·mm" else f"{n(valor / 1e3)} kN"


def capitulo(cj: c.Conjunto) -> tuple[list[Bloco], list[str], str]:
    """Os blocos do modelo, as limitações dele e uma linha para o resumo."""
    res = equilibrio.resolver(c.PedidoDeSolucao.model_validate({"conjunto": cj, "revisao_de_entrada": cj.revisao}))
    if res.metodo == "rigidez_linear":
        metodo = ("Rigidez linear: peças como corpos rígidos, molas com a lei força–deslocamento (ou momento–rotação) e as demais "
                  "interfaces rígidas, com compatibilidade dos movimentos.")
    else:
        metodo = ("Equilíbrio determinado no plano: três equações por corpo (ΣFx, ΣFy, ΣMz) e uma incógnita por grau transferido em "
                  "cada interface, transportando os esforços com M_O = M_P + r_OP × F.")
    blocos: list[Bloco] = [subtitulo("Premissas e método"), *bullets([
        metodo, "Reação: o esforço que o lado b (ou o solo) faz sobre o lado a, nos eixos da interface.",
        "As ações ligadas a um parâmetro (λ) entram como coeficientes: o problema é linear."])]

    blocos.append(subtitulo("Componentes, interfaces e ações"))
    blocos += tabela("Componentes", (("Componente", 1.3), ("Nome", 1.6), ("Portas (mm)", 3.5)), [
        (i.id, i.nome, " ".join(f"{q.id} ({n(q.ponto.coordenadas[0])}; {n(q.ponto.coordenadas[1])})" for q in i.portas)) for i in cj.instancias])
    blocos += tabela("Interfaces", (("Interface", 1.2), ("Tipo", 1.4), ("Lado a", 1.5), ("Lado b", 1.5), ("Graus", 1), ("Rigidez", 1.2)), [
        (itf.id, itf.tipo.value, f"{itf.a.instancia}.{itf.a.porta}", f"{itf.b.instancia}.{itf.b.porta}" if itf.b else "solo",
         " ".join(sorted(g.value for g in itf.graus())), f"{n(itf.rigidez.valor)} {itf.rigidez.unidade}" if itf.rigidez else "")
        for itf in cj.interfaces])
    blocos += tabela("Fontes de carga", (("Fonte", 1), ("Componente", 1.3), ("Ponto (mm)", 1.4), ("Vetor", 1.8), ("Multiplicador", 1.2)), [
        (f.id, f.instancia, f"({n(f.ponto.coordenadas[0])}; {n(f.ponto.coordenadas[1])})",
         f"({n(f.vetor.componentes[0])}; {n(f.vetor.componentes[1])}) {f.vetor.unidade}", f.variavel or "") for f in cj.fontes])
    if cj.casos:
        blocos.append(paragrafo("Casos: " + "; ".join(
            f"{k.nome} = " + " + ".join(f"{n(q.fator)}×{q.fonte}" if q.fator != 1 else q.fonte for q in k.parcelas) for k in cj.casos) + "."))

    estado = NOME_DO_ESTADO.get(res.estado.value, res.estado.value)
    blocos += [subtitulo("Resultados"), paragrafo(f"Estado: {estado}."), *bullets([f"Falta: {falta}" for falta in res.faltam])]
    nome_do_caso = {k.id: k.nome for k in cj.casos}
    blocos += tabela("Reações por interface", (("Interface", 1.3), ("Caso", 1.3), ("Grau", 0.8), ("Reação", 2)), [
        (r.interface, nome_do_caso.get(r.caso, r.caso), r.grau.value,
         _texto_afim(r.fixo, r.coeficientes, 1e-6 if r.unidade == "N·mm" else 1e-3, "kN·m" if r.unidade == "N·mm" else "kN", r.valor))
        for r in res.reacoes])
    blocos += tabela("Deslocamentos", (("Corpo", 1.3), ("Caso", 1.3), ("Grau", 0.8), ("Deslocamento", 2)), [
        (d.instancia, nome_do_caso.get(d.caso, d.caso), d.grau.value, _texto_afim(d.fixo, d.coeficientes, 1.0, d.unidade, d.valor))
        for d in res.deslocamentos])
    blocos += bullets([
        f"Equilíbrio em {nome_do_caso.get(caso, caso)}: maior resíduo {max(residuos.values(), default=0):.1e} (N ou N·mm)."
        for caso, residuos in res.equilibrio.items()
    ] + [
        f"Caminho de carga ({nome_do_caso.get(caso, caso)}): {' → '.join(caminho)}" for caso, caminhos in res.caminho.items() for caminho in caminhos])
    leitura = f"Estado: {estado}."
    if res.capacidade:
        novos, leitura = _capacidade(res.capacidade, nome_do_caso)
        blocos += novos
    limitacoes = [*res.avisos, "Modelo das tabelas: problema no plano (ux, uy, rz); peças como corpos rígidos na rigidez linear; momento "
                               "máximo só com cargas pontuais em peça reta."]
    if any(k.limite is not None and k.modelo is None for k in cj.criterios):
        limitacoes.append("Os limites R dos critérios foram dados à mão (não vêm de um subfluxo do Montador).")
    return blocos, limitacoes, leitura


def _capacidade(cap: c.Capacidade, nome_do_caso: Mapping[str, str]) -> tuple[list[Bloco], str]:
    t = "λ" if cap.parametro == "lambda" else (cap.parametro or "")
    blocos: list[Bloco] = [subtitulo("Solução global (critérios)")]
    leitura = ""
    if cap.parametro:
        alvo = "máximo" if cap.objetivo == "maximo" else "mínimo"
        leitura = f"Trajetória: {alvo} de {t}. Resultado: " + (f"{t} = {_n(cap.valor)}." if cap.valor is not None else f"nenhum {t} admissível.")
        blocos.append(paragrafo(leitura))
    governa = "; ".join(f"{k.criterio} — {k.instancia} ({k.condicao}), {nome_do_caso.get(k.caso, k.caso)}" for k in cap.condicoes if k.ativo)
    blocos.append(paragrafo("Governa: " + (governa or "nenhum critério") + "."))
    blocos += tabela("Critérios", (("Critério", 2), ("Peça", 1), ("Caso", 1), ("S", 1), ("R", 1), ("U", 0.6), ("Origem de S", 2)), [
        (f"{k.criterio} {k.condicao}", k.instancia, nome_do_caso.get(k.caso, k.caso), _esforco(k.solicitacao, k.unidade),
         _esforco(k.limite, k.unidade), _n(k.utilizacao), " ".join(k.trilha)) for k in cap.condicoes])
    return blocos, leitura or f"Governa: {governa or 'nenhum critério'}."
