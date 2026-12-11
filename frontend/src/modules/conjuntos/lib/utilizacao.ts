/**
 * Utilização U = S/R de cada peça e de cada ligação ou apoio, para colorir o desenho no modo Forças.
 *
 * Peça: o maior entre a tensão (σ máx. / Sy do material) e a flecha (δ / admissível). A flecha é a
 * relativa à corda entre as pontas (o deslocamento de corpo rígido não conta), com vão L e
 * admissível L / limite; no balanço (uma ponta solta) vale o deslocamento em relação à ponta presa,
 * com vão 2L, como de costume. Sem seção, nem tensão nem flecha: a peça fica "sem verificação".
 * Ligação e apoio: o uso que o servidor já dá contra a capacidade informada.
 *
 * Com vários resultados (a envoltória), fica o pior entre eles, com o caso que governa.
 */
import type { components } from "@/types/api"

import type { Portico, ResultadoDoCaso } from "./portico"

type Propriedades = components["schemas"]["PropriedadesDaPeca"]

export interface ParcelaDoUso { s: number; r: number; u: number }
export interface UsoDaPeca {
  u: number
  governa: "tensao" | "flecha"
  caso: string
  tensao: ParcelaDoUso | null
  flecha: ParcelaDoUso | null
}
export interface UsoDoNo { u: number; alvo: string; tipo: string; caso: string }

export const LIMITE_DE_ATENCAO = 0.8
export type Faixa = "ok" | "atencao" | "falha" | "sem"
export const faixaDaUtilizacao = (u: number | null | undefined): Faixa =>
  u == null || !Number.isFinite(u) ? "sem" : u <= LIMITE_DE_ATENCAO ? "ok" : u <= 1 + 1e-9 ? "atencao" : "falha"
export const COR_DA_FAIXA: Record<Faixa, string> = { ok: "#30a46c", atencao: "#f5a524", falha: "#e5484d", sem: "var(--color-muted)" }
export const NOME_DA_FAIXA: Record<Faixa, string> = {
  ok: `U ≤ ${LIMITE_DE_ATENCAO.toLocaleString("pt-BR")}`, atencao: `${LIMITE_DE_ATENCAO.toLocaleString("pt-BR")} < U ≤ 1`,
  falha: "U > 1 (não passa)", sem: "sem verificação",
}
export const NOME_DO_GOVERNANTE = { tensao: "tensão", flecha: "flecha" } as const

/** Pontas da peça que não chegam a nada (sem apoio e sem outra peça): o balanço. */
function pontasSoltas(portico: Portico, pecaId: string): { i: boolean; j: boolean } {
  const peca = portico.pecas.find((p) => p.id === pecaId)
  if (!peca) return { i: false, j: false }
  const presos = new Set((portico.apoios ?? []).map((a) => a.no))
  const usos = new Map<string, number>()
  for (const p of portico.pecas) for (const n of [p.no_i, p.no_j]) usos.set(n, (usos.get(n) ?? 0) + 1)
  // nó no meio de outra peça (ligação em T) também prende
  const solta = (n: string) => !presos.has(n) && (usos.get(n) ?? 0) <= 1 && !emT(portico, n, pecaId)
  return { i: solta(peca.no_i), j: solta(peca.no_j) }
}

function emT(portico: Portico, no: string, alem: string): boolean {
  const n = portico.nos.find((x) => x.id === no)
  if (!n) return false
  return portico.pecas.some((p) => {
    if (p.id === alem || p.no_i === no || p.no_j === no) return false
    const a = portico.nos.find((x) => x.id === p.no_i), b = portico.nos.find((x) => x.id === p.no_j)
    if (!a || !b) return false
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    if (L < 1e-9) return false
    const t = ((n.x - a.x) * (b.x - a.x) + (n.y - a.y) * (b.y - a.y)) / (L * L)
    const d = Math.abs((n.x - a.x) * (b.y - a.y) - (n.y - a.y) * (b.x - a.x)) / L
    return t > 1e-6 && t < 1 - 1e-6 && d < 0.5
  })
}

/** A flecha que se verifica (mm) e o vão de referência (mm). */
export function flechaVerificada(pontos: { s: number; flecha: number }[], comprimento: number, soltas: { i: boolean; j: boolean }): { delta: number; vao: number } {
  if (pontos.length < 2 || comprimento <= 0) return { delta: 0, vao: comprimento }
  const v0 = pontos[0]!.flecha, v1 = pontos[pontos.length - 1]!.flecha
  if (soltas.i !== soltas.j) {
    const presa = soltas.j ? v0 : v1
    return { delta: Math.max(...pontos.map((p) => Math.abs(p.flecha - presa))), vao: 2 * comprimento }
  }
  const delta = Math.max(...pontos.map((p) => Math.abs(p.flecha - (v0 + ((v1 - v0) * p.s) / comprimento))))
  return { delta, vao: comprimento }
}

export function utilizacaoDasPecas(portico: Portico, resultados: ResultadoDoCaso[], propriedades: Propriedades[] = []): Record<string, UsoDaPeca> {
  const limite = portico.limite_flecha ?? 350
  const sy = new Map(propriedades.map((p) => [p.peca, p.material?.Sy_MPa ?? null]))
  const saida: Record<string, UsoDaPeca> = {}
  for (const caso of resultados) {
    for (const r of caso.pecas) {
      const peca = portico.pecas.find((p) => p.id === r.peca)
      if (!peca || r.secao_padrao) continue  // sem seção (nem pela forma): rigidez padrão, nada a verificar
      const resist = sy.get(r.peca)
      const tensao = r.sigma_max_MPa != null && resist ? { s: r.sigma_max_MPa, r: resist, u: r.sigma_max_MPa / resist } : null
      const { delta, vao } = flechaVerificada(r.pontos, r.comprimento, pontasSoltas(portico, r.peca))
      const adm = vao / limite
      const flecha = adm > 0 ? { s: delta, r: adm, u: delta / adm } : null
      const partes = [tensao && (["tensao", tensao] as const), flecha && (["flecha", flecha] as const)].filter((x) => !!x)
      if (!partes.length) continue
      const [governa, maior] = partes.reduce((a, b) => (b[1].u > a[1].u ? b : a))
      const antes = saida[r.peca]
      if (!antes || maior.u > antes.u) saida[r.peca] = { u: maior.u, governa, caso: caso.caso, tensao, flecha }
    }
  }
  return saida
}

/** Por nó: o maior uso entre o apoio e a ligação daquele nó, nos resultados dados. */
export function utilizacaoDosNos(resultados: ResultadoDoCaso[]): Record<string, UsoDoNo> {
  const saida: Record<string, UsoDoNo> = {}
  for (const caso of resultados) {
    for (const x of caso.usos ?? []) {
      const antes = saida[x.no]
      if (!antes || x.uso > antes.u) saida[x.no] = { u: x.uso, alvo: x.alvo, tipo: x.tipo, caso: caso.caso }
    }
  }
  return saida
}

export const textoDoUso = (u: number) => u.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
