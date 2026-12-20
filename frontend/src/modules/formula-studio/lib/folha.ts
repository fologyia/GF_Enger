/**
 * O desenho da folha de fórmulas de artigos sobre o mesmo grafo do Montador.
 *
 * Os dois modos de tela são duas vistas do mesmo grafo. No detalhado há um fio por variável; no
 * simples, uma linha só entre duas fórmulas, que vale por todos os fios delas.
 */
import type { Edge } from "@xyflow/react"

import type { Grafo, PainelDaFolha } from "@/types/montador"

import type { NoDoBloco } from "./grafo"
import { idDoFio } from "./grafo"
import { alcanca } from "./portas"

/** Uma folha de fórmulas, gravada ou recém-criada, e não uma montagem comum. */
export const ehFolha = (conteudo: unknown): boolean => {
  const c = conteudo as { modo?: string; estado?: { modo?: string } | null } | undefined
  return (c?.estado?.modo ?? c?.modo) === "artigos"
}

/** Alguma fórmula já deu valor, ou alguma verificação se fecha: há o que pôr no memorial. */
export const temConta = (painel: PainelDaFolha) =>
  Object.values(painel.formulas).some((f) => !!f.valor || f.uso != null)

/** O bloco Em função de, que a folha mantém e não mostra. */
export const FIM = "fim"

export const semFim = (grafo: Grafo): Grafo => ({
  ...grafo,
  nos: grafo.nos.filter((n) => n.id !== FIM),
  fios: grafo.fios.filter((f) => f.para !== FIM),
})

export const idDaLigacao = (de: string, para: string) => `${de}=>${para}`

/** Os fios por trás de uma linha; um fio comum é ele mesmo. */
export function fiosDaLigacao(grafo: Grafo, id: string): string[] {
  const fios = grafo.fios.filter((f) => idDaLigacao(f.de, f.para) === id)
  return fios.length ? fios.map(idDoFio) : [id]
}

/** Ligar ``de`` em ``para`` faria a fórmula depender dela mesma. */
export const fecharia = (grafo: Grafo, de: string, para: string) => de === para || alcanca(semFim(grafo).fios, para, de)

export function naFolha(
  base: { nos: NoDoBloco[]; arestas: Edge[] }, painel: PainelDaFolha, simples: boolean,
): { nos: NoDoBloco[]; arestas: Edge[] } {
  const nos = base.nos.map((no) => ({
    ...no,
    type: simples ? "formulaSimples" as const : "formula" as const,
    data: { ...no.data, formula: painel.formulas[no.id], comparacao: painel.comparacoes[no.id] },
  }))
  if (!simples) return { nos, arestas: base.arestas.map((a) => ({ ...a, style: { stroke: "var(--accent)", strokeWidth: 1.6 } })) }
  const linhas = new Map<string, Edge>()
  for (const { source, target, className } of base.arestas) {
    const id = idDaLigacao(source, target)
    if (!linhas.has(id)) {
      linhas.set(id, {
        id, source, target, sourceHandle: "saida", targetHandle: "entrada", className,
        style: { stroke: "var(--muted)", strokeWidth: 1.6 },
      })
    }
  }
  return { nos, arestas: [...linhas.values()] }
}

/** As letras de ``para`` que podem receber o resultado de ``de`` (modo simples): mesma grandeza, e
 *  ainda sem fio. Sem grandeza igual, todas as livres: a proposta do programa pode estar errada. */
export function letrasQueRecebem(painel: PainelDaFolha, de: string, para: string): string[] {
  const nome = painel.formulas[de]?.nome ?? painel.comparacoes[de]?.nome
  const livres = (painel.formulas[para]?.letras ?? []).filter((l) => !l.vem_de && l.nome !== painel.formulas[para]?.nome)
  const dimensao = (letra: string | undefined) => painel.variaveis.find((v) => v.nome === letra)?.dimensao
  const iguais = livres.filter((l) => dimensao(l.nome) === dimensao(nome))
  return (iguais.length ? iguais : livres).map((l) => l.nome)
}

/** A comparação escrita como conta, para o modo simples e o passo a passo. */
export function latexDaComparacao(c: PainelDaFolha["comparacoes"][string]): string {
  const nomes = c.linhas.map((l) => l.latex).join(",\\,")
  if (c.criterio === "Menor valor") return `${c.latex} = \\min\\left(${nomes}\\right)`
  if (c.criterio === "Maior valor") return `${c.latex} = \\max\\left(${nomes}\\right)`
  if (c.criterio === "Média" && c.linhas.length) return `${c.latex} = \\frac{${c.linhas.map((l) => l.latex).join(" + ")}}{${c.linhas.length}}`
  return `${c.latex} = ${c.linhas.find((l) => l.escolhida)?.latex ?? "\\ldots"}`
}
