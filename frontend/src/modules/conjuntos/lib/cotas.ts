/**
 * Cotas automáticas do desenho, em mm (y para cima). Duas famílias:
 * - das peças: o comprimento de cada peça (e o ângulo, se for inclinada), partido nos pontos onde há
 *   carga concentrada ou ponta de carga ou apoio distribuído, com o total no nível de fora;
 * - dos eixos: as distâncias entre os nós em x (embaixo) e em y (à esquerda), como numa planta.
 * A posição das linhas de cota na tela (deslocamento em px) é decidida por quem desenha. Cada cota
 * sabe como mudar o desenho quando se digita outra medida nela (paramétrica: o resto anda junto).
 */
import type { EdicaoDaCota } from "./esticar"
import { comprimento, noPorId, pontoNaPeca, type Portico } from "./portico"

export interface Cota {
  id: string
  /** Pontos medidos, no mundo. */
  a: { x: number; y: number }
  b: { x: number; y: number }
  /** Os pontos de origem das linhas de chamada (onde está o que se mede). */
  origemA: { x: number; y: number }
  origemB: { x: number; y: number }
  /** Direção do afastamento da linha de cota, no mundo (unitário). */
  normal: { x: number; y: number }
  /** 0 = a mais perto do desenho; 1, 2… = mais para fora. */
  nivel: number
  texto: string
  tipo: "peca" | "eixo-x" | "eixo-y"
  /** A medida de agora (mm) e como mudá-la clicando na cota (ver lib/esticar). */
  valor: number
  edicao: EdicaoDaCota
  /** O que a cota mede, para o campo que abre ao clicar ("Viga: comprimento"). */
  rotulo: string
}

/** 1250 → "1.250 mm"; acima de 10 m escreve em m. */
export function textoDoComprimento(mm: number): string {
  const v = Math.abs(mm)
  if (v >= 10000) return `${Number((v / 1000).toPrecision(5)).toLocaleString("pt-BR")} m`
  return `${Math.round(v).toLocaleString("pt-BR")} mm`
}

const graus = (rad: number) => Math.round(((rad * 180) / Math.PI) * 100) / 100

/** Cotas de cada peça. O lado de fora é o oposto ao centro do desenho. */
export function cotasDasPecas(p: Portico): Cota[] {
  const nos = p.nos ?? []
  if (!nos.length) return []
  const cx = nos.reduce((s, n) => s + n.x, 0) / nos.length, cy = nos.reduce((s, n) => s + n.y, 0) / nos.length
  const saida: Cota[] = []
  for (const peca of p.pecas ?? []) {
    const a = noPorId(p, peca.no_i), b = noPorId(p, peca.no_j)
    if (!a || !b) continue
    const l = comprimento(p, peca)
    if (l < 1) continue
    const t = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }
    let normal = { x: -t.y, y: t.x }
    const mx = (a.x + b.x) / 2 - cx, my = (a.y + b.y) / 2 - cy
    if (mx * normal.x + my * normal.y < 0) normal = { x: -normal.x, y: -normal.y }
    // Pontos de quebra: onde há carga concentrada ou ponta de distribuída (carga ou apoio) no meio da peça.
    const cortes = new Set<number>()
    for (const c of p.cargas ?? []) {
      if (c.tipo === "distribuida") { if (c.peca === peca.id) { cortes.add(c.a ?? 0); cortes.add(c.b ?? l) } }
      else if (c.peca === peca.id) cortes.add(c.s ?? 0)
    }
    for (const d of p.apoios_distribuidos ?? []) if (d.peca === peca.id) { cortes.add(d.a ?? 0); cortes.add(d.b ?? l) }
    const pontos = [0, ...[...cortes].filter((s) => s > 1 && s < l - 1).sort((x, y) => x - y), l]
      .filter((s, i, v) => i === 0 || Math.abs(s - v[i - 1]!) > 1)
    const inclinada = Math.abs(t.x) > 1e-6 && Math.abs(t.y) > 1e-6
    const angulo = inclinada ? ` · ${graus(Math.atan2(Math.abs(t.y), Math.abs(t.x))).toLocaleString("pt-BR")}°` : ""
    const dividida = pontos.length > 2
    const nome = peca.nome || peca.id
    // A distribuída desenha setas e um texto do lado de fora: a cota sobe um nível e meio.
    const folga = (p.cargas ?? []).some((c) => c.tipo === "distribuida" && c.peca === peca.id) ? 1.5 : 0
    for (let i = 1; i < pontos.length; i++) {
      const s0 = pontos[i - 1]!, s1 = pontos[i]!
      const p0 = pontoNaPeca(p, peca, s0), p1 = pontoNaPeca(p, peca, s1)
      saida.push({
        id: `${peca.id}-${i}`, a: { x: p0.x, y: p0.y }, b: { x: p1.x, y: p1.y }, origemA: { x: p0.x, y: p0.y }, origemB: { x: p1.x, y: p1.y },
        normal, nivel: folga, texto: textoDoComprimento(s1 - s0) + (dividida ? "" : angulo), tipo: "peca", valor: s1 - s0,
        edicao: dividida ? { tipo: "trecho", peca: peca.id, s0, s1 } : { tipo: "peca", peca: peca.id },
        rotulo: dividida ? `${nome}: trecho de ${textoDoComprimento(s0)} a ${textoDoComprimento(s1)}` : `${nome}: comprimento`,
      })
    }
    if (dividida) {
      saida.push({ id: `${peca.id}-total`, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, origemA: { x: a.x, y: a.y }, origemB: { x: b.x, y: b.y },
        normal, nivel: folga + 1, texto: textoDoComprimento(l) + angulo, tipo: "peca", valor: l,
        edicao: { tipo: "peca", peca: peca.id }, rotulo: `${nome}: comprimento` })
    }
  }
  return saida
}

function unicos(valores: number[]): number[] {
  const ord = [...valores].sort((a, b) => a - b)
  return ord.filter((v, i) => i === 0 || v - ord[i - 1]! > 0.5)
}

/** Distâncias entre os nós em x (linha embaixo do desenho) e em y (linha à esquerda), mais o total. */
export function cotasDosEixos(p: Portico): Cota[] {
  const nos = p.nos ?? []
  if (nos.length < 2) return []
  const xs = unicos(nos.map((n) => n.x)), ys = unicos(nos.map((n) => n.y))
  const x0 = xs[0]!, y0 = ys[0]!
  const saida: Cota[] = []
  // Origem da linha de chamada: o nó mais perto da linha de cota (embaixo para x, à esquerda para y).
  const baixoDe = (x: number) => nos.filter((n) => Math.abs(n.x - x) <= 0.5).reduce((m, n) => (n.y < m.y ? n : m))
  const esquerdaDe = (y: number) => nos.filter((n) => Math.abs(n.y - y) <= 0.5).reduce((m, n) => (n.x < m.x ? n : m))
  const cadeia = (v: number[], tipo: "eixo-x" | "eixo-y") => {
    const ponto = (t: number) => (tipo === "eixo-x" ? { x: t, y: y0 } : { x: x0, y: t })
    const orig = (t: number) => { const n = tipo === "eixo-x" ? baixoDe(t) : esquerdaDe(t); return { x: n.x, y: n.y } }
    const normal = tipo === "eixo-x" ? { x: 0, y: -1 } : { x: -1, y: 0 }
    const eixo = tipo === "eixo-x" ? "x" : "y"
    for (let i = 1; i < v.length; i++) {
      saida.push({ id: `${tipo}-${i}`, a: ponto(v[i - 1]!), b: ponto(v[i]!), origemA: orig(v[i - 1]!), origemB: orig(v[i]!), normal, nivel: 0,
        texto: textoDoComprimento(v[i]! - v[i - 1]!), tipo, valor: v[i]! - v[i - 1]!,
        edicao: { tipo: "eixo", eixo, v0: v[i - 1]!, v1: v[i]!, total: false },
        rotulo: eixo === "x" ? "Distância em x entre as linhas de nós" : "Distância em y entre as linhas de nós" })
    }
    if (v.length > 2) {
      saida.push({ id: `${tipo}-total`, a: ponto(v[0]!), b: ponto(v[v.length - 1]!), origemA: orig(v[0]!), origemB: orig(v[v.length - 1]!), normal, nivel: 1,
        texto: textoDoComprimento(v[v.length - 1]! - v[0]!), tipo, valor: v[v.length - 1]! - v[0]!,
        edicao: { tipo: "eixo", eixo, v0: v[0]!, v1: v[v.length - 1]!, total: true },
        rotulo: eixo === "x" ? "Total em x (as distâncias crescem juntas)" : "Total em y (as distâncias crescem juntas)" })
    }
  }
  cadeia(xs, "eixo-x")
  cadeia(ys, "eixo-y")
  return saida
}
