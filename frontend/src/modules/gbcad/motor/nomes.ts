/**
 * Nome de face pela origem. Não conhece o OpenCASCADE nem a tela: recebe da operação o que entrou, o que saiu e o
 * histórico, e devolve os nomes. Medido na prova 1 (`experimentos/gbcad/prova1`): nenhuma face trocada sem aviso.
 *
 * Primeiro nível, a ORIGEM: a operação e o que a gerou ("E1/lado(l1)", "E1/topo"). Face que juntou duas guarda as duas
 * origens. Face sem explicação no histórico fica marcada, nunca recebe nome por semelhança.
 * Segundo nível, para face que se dividiu: os VIZINHOS e a ORDEM ao longo dos eixos da operação que a criou.
 */
import type { Motivo, RefDeFace, Vetor } from "./tipos"

export const chave = (origens: readonly string[]) => origens.join(" + ")

export interface Historico {
  /** Por entrada e face: a posição dela no resultado, ou -1. */
  iguais: number[][]
  modificadas: [entrada: number, face: number, posicoes: number[]][]
  deAresta: [entrada: number, aresta: number, posicoes: number[]][]
  fundo: number[]
  topo: number[]
}
export interface Entrada { faces: string[][]; aresta?: (i: number) => string | null }

export function nomear({ op, entradas, h, total, vizinhos }: { op: string; entradas: Entrada[]; h: Historico; total: number; vizinhos: number[][] }): string[][] {
  const origens = Array.from({ length: total }, () => new Set<string>())
  const herdar = (e: number, f: number, posicao: number) => { for (const o of entradas[e]!.faces[f]!) origens[posicao]!.add(o) }
  h.iguais.forEach((lista, e) => lista.forEach((p, f) => { if (p >= 0) herdar(e, f, p) }))
  for (const [e, f, ps] of h.modificadas) for (const p of ps) herdar(e, f, p)
  for (const [e, a, ps] of h.deAresta) {
    const rotulo = entradas[e]!.aresta?.(a)
    if (rotulo) for (const p of ps) origens[p]!.add(`${op}/${rotulo}`)
  }
  for (const p of h.fundo) origens[p]!.add(`${op}/fundo`)
  for (const p of h.topo) origens[p]!.add(`${op}/topo`)

  const nomes = origens.map((s) => [...s].sort())
  const semNome = nomes.flatMap((n, i) => (n.length ? [] : [i]))
  // O canto do filete nasce de um vértice, que o histórico de faces e arestas não cita: o nome dele é o das faces da
  // mesma operação que ele une. Se nem isso o explica, fica sem explicação.
  for (const i of semNome) {
    const daOperacao = vizinhos[i]!.map((v) => chave(nomes[v]!)).filter((n) => n.startsWith(`${op}/`) && !n.includes("/canto("))
    nomes[i] = daOperacao.length >= 2 ? [`${op}/canto(${[...new Set(daOperacao)].sort().join(", ")})`] : [`${op}/sem-explicacao`]
  }
  return nomes
}

/** Folga menor que isto, em mm, é ruído da conta do centro da face (medido: 7e-6 entre as versões 7.8.1 e 8.0.1). */
const RUIDO = 1e-3

export interface PecaNomeada { nomes: string[][]; vizinhos: number[][]; centros: readonly Vetor[]; eixos: Record<string, Vetor[]> }

/**
 * Em que lugar da fila cada face está, por eixo, e qual eixo as separa melhor. Eixo com folga de ruído, ou cem vezes
 * menor que a do melhor eixo, não serve para distinguir e fica `null`.
 */
function filas(posicoes: number[], centros: readonly Vetor[], eixos: Vetor[]): { lugares: (number[] | null)[]; principal: number | null } {
  const contas = eixos.map((eixo) => {
    const cota = posicoes.map((p) => centros[p]!.reduce((s, c, i) => s + c * eixo[i]!, 0))
    const ordem = cota.map((_, i) => i).sort((a, b) => cota[a]! - cota[b]!), lugar: number[] = []
    ordem.forEach((i, l) => { lugar[i] = l })
    const folga = Math.min(...ordem.slice(1).map((i, l) => cota[i]! - cota[ordem[l]!]!))
    return { lugar, folga }
  })
  const maior = Math.max(...contas.map((c) => c.folga)), minimo = Math.max(RUIDO, maior / 100)
  return { lugares: contas.map((c) => (c.folga >= minimo ? c.lugar : null)), principal: maior >= RUIDO ? contas.findIndex((c) => c.folga === maior) : null }
}

const assinatura = (peca: PecaNomeada, p: number) => [...new Set(peca.vizinhos[p]!.map((v) => chave(peca.nomes[v]!)))].sort().join(" | ")
const eixosDe = (peca: PecaNomeada, origens: string[]): Vetor[] => peca.eixos[origens[0]!.split("/")[0]!] ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
const comNome = (peca: PecaNomeada, nome: string) => peca.nomes.flatMap((n, i) => (chave(n) === nome ? [i] : []))

/** Guarda a referência de uma face: origem, quantas faces têm essa origem, vizinhos e lugar na fila. */
export function referenciar(peca: PecaNomeada, p: number): RefDeFace {
  const origem = peca.nomes[p]!, nome = chave(origem)
  const iguais = comNome(peca, nome), meu = iguais.indexOf(p)
  const { lugares, principal } = filas(iguais, peca.centros, eixosDe(peca, origem))
  return { nome, origem, quantas: iguais.length, vizinhos: assinatura(peca, p), lugar: lugares.map((l) => (l ? l[meu]! : null)), principal }
}

export type Achado = { estado: "ok"; face: number; aviso: Motivo | null } | { estado: "pergunta"; motivo: Motivo }
const pergunta = (codigo: string, dados?: Motivo["dados"]): Achado => ({ estado: "pergunta", motivo: { codigo, dados } })
const achou = (face: number, aviso: Motivo | null = null): Achado => ({ estado: "ok", face, aviso })

/** Acha a face de novo. Ou é ela, com certeza, ou é uma pergunta com o motivo. Nunca um palpite. */
export function resolver(peca: PecaNomeada, ref: RefDeFace): Achado {
  if (ref.nome.includes("/sem-explicacao")) return pergunta("faceSemOrigem")
  const achadas = comNome(peca, ref.nome)
  if (!achadas.length) return pergunta(peca.nomes.some((n) => n.some((o) => ref.origem.includes(o))) ? "faceMudou" : "faceSumiu")
  if (achadas.length !== ref.quantas) return pergunta("faceDividida", { eram: ref.quantas, sao: achadas.length })
  if (achadas.length === 1) return achou(achadas[0]!, assinatura(peca, achadas[0]!) === ref.vizinhos ? null : { codigo: "vizinhancaMudou" })
  const mesmosVizinhos = achadas.filter((p) => assinatura(peca, p) === ref.vizinhos)
  if (ref.principal === null) return mesmosVizinhos.length === 1 ? achou(mesmosVizinhos[0]!) : pergunta("facesIguais")
  const { lugares } = filas(achadas, peca.centros, eixosDe(peca, ref.origem))
  if (!lugares[ref.principal]) return pergunta("facesIguais")
  // O eixo principal decide; os outros que valem agora e valiam antes não podem contradizer.
  const certas = mesmosVizinhos.filter((p) => ref.lugar.every((l, e) => l === null || !lugares[e] || lugares[e]![achadas.indexOf(p)] === l))
  return certas.length === 1 ? achou(certas[0]!) : pergunta("facesIguais")
}
