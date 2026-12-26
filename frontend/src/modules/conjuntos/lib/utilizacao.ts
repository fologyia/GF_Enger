/**
 * Utilização U = S/R de cada peça e de cada ligação ou apoio, para colorir o desenho no modo Forças.
 *
 * Peça: o maior entre a tensão (σ máx. / Sy do material), a flecha (δ / admissível) e as verificações que
 * o servidor faz (cisalhamento, flambagem do conjunto, flambagem lateral com torção e normal com momento de
 * segunda ordem). A flecha é a relativa à corda entre as pontas (o deslocamento de corpo rígido não conta),
 * com vão L e admissível L / limite; no balanço (uma ponta solta) vale o deslocamento em relação à ponta
 * presa, com vão 2L, como de costume. Sem seção, nada: a peça fica "sem verificação".
 *
 * O que vale para a peça e não deu para conferir (a seção digitada não diz o outro eixo, por exemplo) vem do
 * servidor. Enquanto houver algo na lista, o U é só um piso: a tela escreve "U ≥" e não pinta de verde.
 * Ligação e apoio: o uso que o servidor já dá contra a capacidade informada.
 *
 * Com vários resultados (a envoltória), fica o pior entre eles, com o caso que governa.
 */
import { traduzir as t } from "@/idioma"
import type { components } from "@/types/api"

import { comprimento, fmt, trechoDoApoio, type Portico, type ResultadoDoCaso } from "./portico"

type Propriedades = components["schemas"]["PropriedadesDaPeca"]
export type Verificacao = components["schemas"]["VerificacaoDaPeca"]
export type NaoConferida = components["schemas"]["NaoConferida"]
export type Governante = "tensao" | "flecha" | Verificacao["tipo"]

export interface ParcelaDoUso { s: number; r: number; u: number }
export interface UsoDaPeca {
  u: number
  governa: Governante
  caso: string
  tensao: ParcelaDoUso | null
  flecha: ParcelaDoUso | null
  /** Cisalhamento, flambagem, flambagem lateral e normal com momento, do servidor, no mesmo caso. */
  outras: Verificacao[]
  /** O que ficou sem conferir em algum dos casos mostrados. */
  naoConferidas: NaoConferida[]
}
export interface UsoDoNo { u: number; alvo: string; tipo: string; caso: string }

export const LIMITE_DE_ATENCAO = 0.8
/** `parcial`: passa no que foi conferido, mas falta conferir alguma coisa. */
export type Faixa = "ok" | "atencao" | "falha" | "parcial" | "sem"
export const faixaDaUtilizacao = (u: number | null | undefined, incompleta = false): Faixa =>
  u == null || !Number.isFinite(u) ? "sem" : u > 1 + 1e-9 ? "falha" : incompleta ? "parcial" : u <= LIMITE_DE_ATENCAO ? "ok" : "atencao"
export const faixaDaPeca = (uso: UsoDaPeca | undefined): Faixa => faixaDaUtilizacao(uso?.u, !!uso?.naoConferidas.length)
export const COR_DA_FAIXA: Record<Faixa, string> = {
  ok: "#30a46c", atencao: "#f5a524", falha: "#e5484d", parcial: "#9b6ddb", sem: "var(--color-muted)",
}
export const nomeDaFaixa = (faixa: Faixa) => t(`structure.use.band.${faixa}`, { limite: LIMITE_DE_ATENCAO.toLocaleString("pt-BR") })
export const nomeDoGovernante = (g: Governante) => t(`structure.use.check.${g}`)

/** Pontas da peça que não chegam a nada (sem apoio e sem outra peça): o balanço. */
function pontasSoltas(portico: Portico, pecaId: string): { i: boolean; j: boolean } {
  const peca = portico.pecas.find((p) => p.id === pecaId)
  if (!peca) return { i: false, j: false }
  const presos = new Set((portico.apoios ?? []).map((a) => a.no))
  const usos = new Map<string, number>()
  for (const p of portico.pecas) for (const n of [p.no_i, p.no_j]) usos.set(n, (usos.get(n) ?? 0) + 1)
  // nó no meio de outra peça (ligação em T) também prende
  const solta = (n: string) => !presos.has(n) && (usos.get(n) ?? 0) <= 1 && !emT(portico, n, pecaId)
  // a ponta em cima de um apoio distribuído também está presa (a mesma folga do servidor)
  const bases = (portico.apoios_distribuidos ?? []).filter((a) => a.peca === pecaId).map((a) => trechoDoApoio(portico, a))
  const l = comprimento(portico, peca)
  const sobreBase = (s: number) => bases.some((t) => t && t.b > t.a && s >= t.a - 0.5 && s <= t.b + 0.5)
  return { i: solta(peca.no_i) && !sobreBase(0), j: solta(peca.no_j) && !sobreBase(l) }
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
  const faltas = new Map<string, Map<string, NaoConferida>>()
  for (const caso of resultados) {
    for (const r of caso.pecas) {
      const peca = portico.pecas.find((p) => p.id === r.peca)
      if (!peca || r.secao_padrao) continue  // sem seção (nem pela forma): rigidez padrão, nada a verificar
      const resist = sy.get(r.peca)
      const tensao = r.sigma_max_MPa != null && resist ? { s: r.sigma_max_MPa, r: resist, u: r.sigma_max_MPa / resist } : null
      const { delta, vao } = flechaVerificada(r.pontos, r.comprimento, pontasSoltas(portico, r.peca))
      const adm = vao / limite
      const flecha = adm > 0 ? { s: delta, r: adm, u: delta / adm } : null
      const outras = r.verificacoes ?? []
      const partes: [Governante, number][] = [
        ...(tensao ? [["tensao", tensao.u] as [Governante, number]] : []),
        ...(flecha ? [["flecha", flecha.u] as [Governante, number]] : []),
        ...outras.map((v) => [v.tipo, v.u] as [Governante, number]),
      ]
      if (!partes.length) continue
      const daPeca = faltas.get(r.peca) ?? new Map<string, NaoConferida>()
      for (const x of r.nao_conferidas ?? []) daPeca.set(x.tipo, x)
      faltas.set(r.peca, daPeca)
      const [governa, maior] = partes.reduce((a, b) => (b[1] > a[1] ? b : a))
      const antes = saida[r.peca]
      if (!antes || maior > antes.u) saida[r.peca] = { u: maior, governa, caso: caso.caso, tensao, flecha, outras, naoConferidas: [] }
    }
  }
  for (const [id, uso] of Object.entries(saida)) uso.naoConferidas = [...(faltas.get(id)?.values() ?? [])]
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

const metros = (mm: number) => (mm / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Uma verificação do servidor numa linha: o que solicita, o que resiste e o U. */
export function textoDaVerificacao(v: Verificacao): string {
  const u = textoDoUso(v.u)
  if (v.tipo === "cisalhamento") return t("structure.use.shear", { s: fmt(v.solicitante ?? 0), r: fmt(v.resistente ?? 0), u })
  if (v.tipo === "flambagem") {
    const fora = v.plano === "fora_do_plano"
    const plano = t(fora ? "structure.use.outOfPlane" : "structure.use.inPlane")
    const kl = v.comprimento_efetivo_mm != null ? `, KL = ${metros(v.comprimento_efetivo_mm)} m` : ""
    const conjunto = !fora && v.fator_do_conjunto != null ? t("structure.use.frameFactor", { x: fmt(v.fator_do_conjunto) }) : ""
    return t("structure.use.buckling", { onde: plano + kl, s: fmt((v.solicitante ?? 0) / 1000), r: fmt((v.resistente ?? 0) / 1000), u, conjunto })
  }
  if (v.tipo === "flambagem_lateral")
    return t("structure.use.lateral", {
      lb: metros(v.comprimento_efetivo_mm ?? 0), cb: textoDoUso(v.cb ?? 1), s: fmt((v.solicitante ?? 0) / 1e6), r: fmt((v.resistente ?? 0) / 1e6), u,
    })
  const vezes = v.amplificacao != null && Math.abs(v.amplificacao - 1) >= 0.005 ? t("structure.use.secondOrder", { x: textoDoUso(v.amplificacao) }) : ""
  return t("structure.use.axialMoment", { n: textoDoUso(v.parcela_normal ?? 0), m: textoDoUso(v.parcela_momento ?? 0), u, vezes })
}

/** "flambagem lateral (falta a inércia do outro eixo e a constante de torção J)". */
export const textoDaNaoConferida = (x: NaoConferida) => t("structure.use.uncheckedItem", {
  nome: t(`structure.use.unchecked.${x.tipo}`), dados: x.faltam.map((d) => t(`structure.use.missing.${d}`)).join(t("structure.use.and")),
})

/** "0,62", ou "≥ 0,62" quando falta conferir alguma coisa: o U de verdade pode ser maior. */
export const textoDoUsoDaPeca = (uso: UsoDaPeca) => (faixaDaPeca(uso) === "parcial" ? `≥ ${textoDoUso(uso.u)}` : textoDoUso(uso.u))

/** A dica do U de uma peça: o que governa e cada verificação, uma por linha. */
export function dicaDoUso(uso: UsoDaPeca): string {
  const sinal = uso.naoConferidas.length ? "≥" : "="
  const linhas = [t("structure.use.summary", { sinal, u: textoDoUso(uso.u), governa: nomeDoGovernante(uso.governa), caso: uso.caso })]
  for (const x of uso.naoConferidas) linhas.push(t("structure.use.notChecked", { item: textoDaNaoConferida(x) }))
  linhas.push(uso.tensao
    ? t("structure.use.stress", { s: fmt(uso.tensao.s), r: fmt(uso.tensao.r), u: textoDoUso(uso.tensao.u) }) : t("structure.use.noSy"))
  if (uso.flecha) linhas.push(t("structure.use.deflection", { s: fmt(uso.flecha.s), r: fmt(uso.flecha.r), u: textoDoUso(uso.flecha.u) }))
  for (const v of uso.outras) linhas.push(textoDaVerificacao(v))
  return linhas.join("\n")
}
