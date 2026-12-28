/**
 * O encaixe do cursor na prancheta: o que ele "pegou" (nó, ponto médio, ponto da peça, alinhamento com
 * outro ponto, grade) e as guias tracejadas que mostram o porquê. Funções puras, em mm, y para cima.
 *
 * Prioridade: nó > ponto médio da peça > ponto da peça (de 10 em 10 mm) > alinhamento > grade.
 * Com o modo ortogonal e um ponto de partida, o ponto fica preso ao eixo x ou y que passa por ele. Perto de uma
 * peça, encaixa onde o eixo a cruza: a peça nova sai reta e fica ligada. O mesmo vale para o ângulo polar.
 */
import { comprimento, naGrade, noPerto, pecaPerto, pontoNaPeca, projetar, type Peca, type Portico } from "./portico"

export type TipoDeEncaixe = "no" | "meio" | "peca" | "alinhado" | "polar" | "grade" | "livre"

/** Uma linha tracejada de alinhamento: o eixo, a coordenada e o ponto de referência de onde ela sai. */
export interface Guia { eixo: "x" | "y"; valor: number; de: { x: number; y: number }; nome: string }

export interface Encaixe {
  x: number
  y: number
  tipo: TipoDeEncaixe
  no?: string
  peca?: Peca
  s?: number
  guias: Guia[]
  /** O que foi pego, em palavras: "Nó N2", "Ponto médio de Peça 1"… */
  rotulo: string
}

export interface OpcoesDeEncaixe {
  /** Tolerância em mm (px de encaixe ÷ escala). */
  tol: number
  /** Arredonda para a grade quando nada mais pega. */
  grade: boolean
  /** Passo ao longo da peça, mm. */
  passoNaPeca: number
  /** Passo da grade, mm. */
  passoDaGrade: number
  /** Pontos de referência que ainda não são nós (o início da peça que está sendo desenhada). */
  referencias?: { x: number; y: number; nome: string }[]
  /** Modo ortogonal: o ponto fica preso ao eixo x ou y que passa por este ponto. */
  ortogonalDe?: { x: number; y: number } | null
  /** Ângulo polar: a direção a partir deste ponto anda de `passoPolar` em `passoPolar` graus. */
  polarDe?: { x: number; y: number } | null
  /** Graus (padrão 15). */
  passoPolar?: number
}

export const NOME_DO_ENCAIXE: Record<TipoDeEncaixe, string> = {
  no: "Nó", meio: "Meio", peca: "Na peça", alinhado: "Alinhado", polar: "Polar", grade: "Grade", livre: "Livre",
}

const nomeDaPeca = (p: Peca) => p.nome || p.id

type Ponto = { x: number; y: number }
type Cruzamento = Ponto & { peca: Peca; s: number }

/** Onde a reta que sai de `de` na direção (ux, uy) cruza a peça, se cruza; `t` é a distância até lá. */
function cruzar(p: Portico, peca: Peca, de: Ponto, ux: number, uy: number): (Cruzamento & { t: number }) | null {
  const { x, y, c, sn } = pontoNaPeca(p, peca, 0)
  const det = ux * sn - uy * c
  if (Math.abs(det) < 1e-6) return null  // paralelas
  const dx = x - de.x, dy = y - de.y
  const t = (dx * sn - dy * c) / det, s = (uy * dx - ux * dy) / det
  if (s < -1e-6 || s > comprimento(p, peca) + 1e-6) return null
  return { peca, s, t, x: de.x + t * ux, y: de.y + t * uy }
}

/** O cruzamento da reta com a peça que está sob o cursor (x, y); (px, py) é o cursor levado para a reta. */
function cruzamentoPerto(p: Portico, de: Ponto, ux: number, uy: number, x: number, y: number, px: number, py: number, tol: number): Cruzamento | null {
  let melhor: Cruzamento | null = null, menor = Infinity
  for (const peca of p.pecas ?? []) {
    const q = cruzar(p, peca, de, ux, uy)
    if (!q || Math.abs(q.t) < 1) continue  // a peça de onde se está saindo
    const d = Math.hypot(q.x - px, q.y - py)
    // Com o cursor em cima da peça, o cruzamento pode estar um pouco mais longe.
    const alcance = projetar(p, peca, x, y).fora <= tol ? 6 * tol : tol
    if (d <= alcance && d < menor) { melhor = q; menor = d }
  }
  return melhor
}

const encaixeNaPeca = (p: Portico, q: Cruzamento, como: string): Encaixe => {
  const n = noPerto(p, q.x, q.y, 0.01)
  return n
    ? { x: n.x, y: n.y, tipo: "no", no: n.id, guias: [], rotulo: `Nó ${n.id}` }
    : { x: q.x, y: q.y, tipo: "peca", peca: q.peca, s: q.s, guias: [], rotulo: `${como} · na ${nomeDaPeca(q.peca)}` }
}

export function encaixarPonto(p: Portico, x: number, y: number, o: OpcoesDeEncaixe): Encaixe {
  let px = x, py = y
  const ort = o.ortogonalDe
  if (ort) {
    if (Math.abs(x - ort.x) >= Math.abs(y - ort.y)) py = ort.y
    else px = ort.x
  }
  if (ort) {
    const vertical = px === ort.x
    const naReta = { ...p, nos: (p.nos ?? []).filter((q) => Math.abs(vertical ? q.x - ort.x : q.y - ort.y) < 0.01) }
    const cruza = noPerto(naReta, px, py, o.tol) ? null : cruzamentoPerto(p, ort, vertical ? 0 : 1, vertical ? 1 : 0, x, y, px, py, o.tol)
    if (cruza) return encaixeNaPeca(p, cruza, "Ortogonal")
  }
  const n = noPerto(p, px, py, o.tol)
  if (n) return { x: n.x, y: n.y, tipo: "no", no: n.id, guias: [], rotulo: `Nó ${n.id}` }
  const pol = !ort ? o.polarDe : null
  if (pol) {
    // Direção de passo em passo; o comprimento anda na grade (ou de 1 em 1 mm sem grade).
    const dx = x - pol.x, dy = y - pol.y, r = Math.hypot(dx, dy)
    if (r > o.tol) {
      const passo = o.passoPolar ?? 15
      const ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI / passo) * passo
      const l = o.grade ? Math.max(o.passoDaGrade, naGrade(r, o.passoDaGrade)) : Math.max(1, Math.round(r))
      const qx = pol.x + l * Math.cos((ang * Math.PI) / 180), qy = pol.y + l * Math.sin((ang * Math.PI) / 180)
      const limpo = (v: number) => Math.round(v * 1000) / 1000
      const alvo = noPerto(p, qx, qy, o.tol)
      if (alvo) return { x: alvo.x, y: alvo.y, tipo: "no", no: alvo.id, guias: [], rotulo: `Nó ${alvo.id}` }
      const norm = ((ang % 360) + 360) % 360
      const ux = Math.cos((ang * Math.PI) / 180), uy = Math.sin((ang * Math.PI) / 180)
      const cruza = cruzamentoPerto(p, pol, ux, uy, x, y, pol.x + r * ux, pol.y + r * uy, o.tol)
      if (cruza) return encaixeNaPeca(p, cruza, `Polar ${norm}°`)
      return { x: limpo(qx), y: limpo(qy), tipo: "polar", guias: [], rotulo: `Polar ${norm}° · ${Math.round(l)} mm` }
    }
  }
  if (!ort) {
    const sobre = pecaPerto(p, px, py, o.tol)
    if (sobre) {
      const l = comprimento(p, sobre.peca)
      // Na vertical ou na horizontal da outra ponta: vale mais que o passo de 10 em 10 mm.
      let reto: { q: Cruzamento; d: number; guia: Guia } | null = null
      for (const r of o.referencias ?? []) {
        for (const eixo of ["x", "y"] as const) {
          const q = cruzar(p, sobre.peca, r, eixo === "x" ? 0 : 1, eixo === "x" ? 1 : 0)
          const d = q ? Math.hypot(q.x - px, q.y - py) : Infinity
          if (q && Math.abs(q.t) >= 1 && d <= o.tol && d < (reto?.d ?? Infinity)) reto = { q, d, guia: { eixo, valor: r[eixo], de: { x: r.x, y: r.y }, nome: r.nome } }
        }
      }
      if (reto && reto.d <= Math.abs(sobre.s - l / 2)) return { ...encaixeNaPeca(p, reto.q, `Alinhado com ${reto.guia.nome}`), guias: [reto.guia] }
      const meio = Math.abs(sobre.s - l / 2) <= o.tol
      const s = meio ? l / 2 : Math.min(l, Math.max(0, naGrade(sobre.s, o.passoNaPeca)))
      const pt = pontoNaPeca(p, sobre.peca, s)
      return {
        x: pt.x, y: pt.y, tipo: meio ? "meio" : "peca", peca: sobre.peca, s, guias: [],
        rotulo: meio ? `Ponto médio de ${nomeDaPeca(sobre.peca)}` : `${nomeDaPeca(sobre.peca)} · ${Math.round(s)} mm`,
      }
    }
  }
  // Alinhamento com outro ponto (nó ou referência): fixa a coordenada e mostra a guia.
  const pontos = [...(p.nos ?? []).map((q) => ({ x: q.x, y: q.y, nome: `nó ${q.id}` })), ...(o.referencias ?? [])]
  const guias: Guia[] = []
  type Candidato = { d: number; q: (typeof pontos)[number] }
  let melhorX = null as Candidato | null
  let melhorY = null as Candidato | null
  if (!ort) {
    for (const q of pontos) {
      const dx = Math.abs(q.x - px), dy = Math.abs(q.y - py)
      if (dx <= o.tol && (!melhorX || dx < melhorX.d)) melhorX = { d: dx, q }
      if (dy <= o.tol && (!melhorY || dy < melhorY.d)) melhorY = { d: dy, q }
    }
  }
  const ax = melhorX ? melhorX.q.x : null, ay = melhorY ? melhorY.q.y : null
  const livre = (v: number) => (o.grade ? naGrade(v, o.passoDaGrade) : Math.round(v * 10) / 10)
  // No modo ortogonal a coordenada presa ao eixo fica exata (o início pode estar fora da grade).
  const rx = ax ?? (ort && px === ort.x ? ort.x : livre(px))
  const ry = ay ?? (ort && py === ort.y ? ort.y : livre(py))
  if (melhorX) guias.push({ eixo: "x", valor: melhorX.q.x, de: { x: melhorX.q.x, y: melhorX.q.y }, nome: melhorX.q.nome })
  if (melhorY) guias.push({ eixo: "y", valor: melhorY.q.y, de: { x: melhorY.q.x, y: melhorY.q.y }, nome: melhorY.q.nome })
  if (guias.length) {
    return { x: rx, y: ry, tipo: "alinhado", guias, rotulo: `Alinhado com ${guias.map((g) => g.nome).join(" e ")}` }
  }
  if (ort) {
    return { x: rx, y: ry, tipo: o.grade ? "grade" : "livre", guias: [], rotulo: `Ortogonal${o.grade ? " · grade" : ""}` }
  }
  return { x: rx, y: ry, tipo: o.grade ? "grade" : "livre", guias: [], rotulo: o.grade ? "Grade" : "Livre" }
}
