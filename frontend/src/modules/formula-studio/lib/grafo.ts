/**
 * Conversão entre o grafo do núcleo (`{nos, fios}`) e os nós e arestas do React Flow.
 *
 * O grafo do núcleo é a fonte da verdade: o React Flow só desenha. Posição (`x`, `y`) é
 * informação visual — mudar a posição não pede conta nenhuma ao servidor (a assinatura do
 * documento ignora `x` e `y`, como `rg.assinatura` do original).
 */
import type { Edge, Node } from "@xyflow/react"

import type { BlocoDoCatalogo, ComparacaoDaFolha, Face, FormulaDaFolha, Grafo, Luz, No } from "@/types/montador"

import { corDaPorta, portasDoNo, type PortasDoNo } from "./portas"

export interface DadosDoBloco extends Record<string, unknown> {
  no: No
  nome: string
  grupo: string
  classe: string
  portas: PortasDoNo
  face?: Face
  luz?: Luz
  erro?: string
  destaque: boolean
  densidade: "compacto" | "normal" | "expandido"
  /** Só na folha de fórmulas de artigos. */
  formula?: FormulaDaFolha
  comparacao?: ComparacaoDaFolha
}

export type NoDoBloco = Node<DadosDoBloco, "bloco" | "formula" | "formulaSimples">

const LARGURA = 220

/** Tipo de dado do arrasto da biblioteca para a prancheta. */
export const TIPO_ARRASTADO = "application/x-gbenger-bloco"

export function nomeDoNo(no: No, porChave: Map<string, BlocoDoCatalogo>): string {
  if (no.tipo === "conjunto") return String(no.nome ?? "Conjunto")
  return porChave.get(no.tipo)?.nome ?? no.tipo
}

/** Os conjuntos abertos, até o último nível que ainda existe na montagem. */
export function subfluxo(grafo: Grafo, caminho: string[]) {
  const conjuntos: No[] = []
  let atual = grafo
  for (const id of caminho) {
    const no = atual.nos.find((n) => n.id === id && n.tipo === "conjunto")
    if (!no?.grafo) break
    conjuntos.push(no)
    atual = no.grafo
  }
  return { grafo: atual, conjuntos }
}

export function comSubfluxo(raiz: Grafo, caminho: string[], grafo: Grafo): Grafo {
  const [id, ...resto] = caminho
  if (id === undefined) return grafo
  return {
    ...raiz,
    nos: raiz.nos.map((n) => n.id === id && n.grafo ? { ...n, grafo: comSubfluxo(n.grafo, resto, grafo) } : n),
  }
}

export function noPeloCaminho(grafo: Grafo, id: string) {
  const caminho = id.split("/")
  const local = caminho.pop()
  const nivel = subfluxo(grafo, caminho)
  return nivel.conjuntos.length === caminho.length ? nivel.grafo.nos.find((n) => n.id === local) : undefined
}

export function paraReactFlow(
  grafo: Grafo,
  porChave: Map<string, BlocoDoCatalogo>,
  marcas: { faces?: Record<string, Face>; luzes?: Record<string, Luz>; erros?: Record<string, string> } | undefined,
  destacados: Set<string> | null,
  selecionados: Set<string>,
  densidade: DadosDoBloco["densidade"] = "normal",
  prefixo = "",
): { nos: NoDoBloco[]; arestas: Edge[] } {
  const nos: NoDoBloco[] = grafo.nos.map((no, i) => {
    const bloco = porChave.get(no.tipo)
    const idCompleto = `${prefixo}${no.id}`
    const atenuado = destacados !== null && !destacados.has(no.id)
    return {
      id: no.id,
      type: "bloco",
      position: { x: no.x ?? 40 + (i % 4) * (LARGURA + 60), y: no.y ?? 40 + Math.floor(i / 4) * 170 },
      selected: selecionados.has(no.id),
      className: atenuado ? "atenuado" : undefined,
      data: {
        no,
        nome: nomeDoNo(no, porChave),
        grupo: no.tipo === "conjunto" ? "Conjunto" : (bloco?.grupo ?? ""),
        classe: no.tipo === "conjunto" ? "g-conjunto" : (bloco?.classe ?? "g-secao"),
        portas: portasDoNo(no, porChave),
        face: marcas?.faces?.[idCompleto],
        luz: marcas?.luzes?.[idCompleto],
        erro: marcas?.erros?.[idCompleto],
        destaque: destacados?.has(no.id) ?? false,
        densidade,
      },
    }
  })
  const arestas: Edge[] = grafo.fios.map((f) => {
    const origem = grafo.nos.find((n) => n.id === f.de)
    const porta = origem ? portasDoNo(origem, porChave).saidas.find((p) => p.chave === f.saida) : undefined
    const atenuado = destacados !== null && !(destacados.has(f.de) && destacados.has(f.para))
    return {
      id: idDoFio(f),
      source: f.de,
      sourceHandle: f.saida,
      target: f.para,
      targetHandle: f.entrada,
      className: atenuado ? "atenuado" : undefined,
      style: { stroke: porta ? corDaPorta(porta) : "var(--gray)", strokeWidth: destacados?.has(f.de) ? 2.4 : 1.6 },
    }
  })
  return { nos, arestas }
}

export function idDoFio(f: { de: string; saida: string; para: string; entrada: string }): string {
  return `${f.de}:${f.saida}->${f.para}:${f.entrada}`
}

/** Só as posições mudaram: o grafo novo, sem mexer em nada que entre na conta. */
export function comPosicoes(grafo: Grafo, posicoes: Record<string, { x: number; y: number }>): Grafo {
  return {
    ...grafo,
    nos: grafo.nos.map((no) => {
      const p = posicoes[no.id]
      return p ? { ...no, x: Math.round(p.x), y: Math.round(p.y) } : no
    }),
  }
}

/** A chave de engenharia do grafo: tudo menos as posições (como `rg.assinatura`). */
export function chaveSemPosicao(grafo: Grafo): string {
  const sem = (g: Grafo): unknown => ({
    nos: g.nos.map(({ x: _x, y: _y, ...resto }) => (resto.grafo ? { ...resto, grafo: sem(resto.grafo as Grafo) } : resto)),
    fios: g.fios,
  })
  return JSON.stringify(sem(grafo))
}

/** Os blocos de onde um bloco recebe (para destacar a origem de uma condição). */
export function ateOInicio(grafo: Grafo, ids: string[]): Set<string> {
  const achados = new Set<string>()
  const pilha = [...ids]
  while (pilha.length) {
    const atual = pilha.pop() as string
    if (achados.has(atual)) continue
    achados.add(atual)
    for (const f of grafo.fios) if (f.para === atual) pilha.push(f.de)
  }
  return achados
}
