/**
 * O encaixe do cursor na prancheta: o que ele "pegou" (nó, ponto médio, ponto da peça, alinhamento com
 * outro ponto, grade) e as guias tracejadas que mostram o porquê. Funções puras, em mm, y para cima.
 *
 * Prioridade: nó > ponto médio da peça > ponto da peça (de 10 em 10 mm) > alinhamento > grade.
 * Com o modo ortogonal e um ponto de partida, o ponto fica preso ao eixo x ou y que passa por ele.
 */
import { comprimento, naGrade, noPerto, pecaPerto, pontoNaPeca, type Peca, type Portico } from "./portico"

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

export function encaixarPonto(p: Portico, x: number, y: number, o: OpcoesDeEncaixe): Encaixe {
  let px = x, py = y
  const ort = o.ortogonalDe
  if (ort) {
    if (Math.abs(x - ort.x) >= Math.abs(y - ort.y)) py = ort.y
    else px = ort.x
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
      return { x: limpo(qx), y: limpo(qy), tipo: "polar", guias: [], rotulo: `Polar ${norm}° · ${Math.round(l)} mm` }
    }
  }
  if (!ort) {
    const sobre = pecaPerto(p, px, py, o.tol)
    if (sobre) {
      const l = comprimento(p, sobre.peca)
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
