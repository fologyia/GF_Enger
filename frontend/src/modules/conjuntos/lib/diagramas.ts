/**
 * Os diagramas sobre as peças: valor num ponto, extremos com a posição e o texto com a unidade.
 * Base do motor: N, N·mm e mm; na tela, kN, kN·m e mm.
 */
import { fmt, type ResultadoDoCaso } from "./portico"

export type Grandeza = "N" | "V" | "M" | "flecha"
type Ponto = ResultadoDoCaso["pecas"][number]["pontos"][number]

export const NOME: Record<Grandeza, string> = { N: "N", V: "V", M: "M", flecha: "δ" }

/** O valor na unidade da tela, com a unidade. */
export function texto(g: Grandeza, v: number): string {
  if (g === "M") return `${fmt(v / 1e6)} kN·m`
  if (g === "flecha") return `${fmt(v)} mm`
  return `${fmt(v / 1000)} kN`
}

/** Valor em s por interpolação linear entre os pontos do motor (s fora da peça fica na ponta). */
export function valorEm(pontos: readonly { s: number }[], valores: readonly number[], s: number): number {
  if (!pontos.length) return 0
  if (s <= pontos[0]!.s) return valores[0] ?? 0
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!, b = pontos[i]!
    if (s <= b.s) {
      const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 1
      return (valores[i - 1] ?? 0) + t * ((valores[i] ?? 0) - (valores[i - 1] ?? 0))
    }
  }
  return valores[valores.length - 1] ?? 0
}

export function leitura(pontos: readonly Ponto[], s: number): Record<Grandeza, number> {
  const ler = (g: Grandeza) => valorEm(pontos, pontos.map((p) => p[g]), s)
  return { N: ler("N"), V: ler("V"), M: ler("M"), flecha: ler("flecha") }
}

export type Extremo = { s: number; v: number }

/**
 * O maior positivo e o menor negativo de uma curva, para pôr o valor no desenho. Some quem é
 * desprezível frente ao maior da estrutura (``referencia``): ruído de conta não vira rótulo.
 */
export function extremos(s: readonly number[], v: readonly number[], referencia: number): Extremo[] {
  const piso = Math.max(1e-9, 0.02 * Math.abs(referencia))
  let max: Extremo | null = null, min: Extremo | null = null
  for (let i = 0; i < v.length; i++) {
    const x = v[i]!
    if (x > piso && (!max || x > max.v)) max = { s: s[i]!, v: x }
    if (x < -piso && (!min || x < min.v)) min = { s: s[i]!, v: x }
  }
  const saida: Extremo[] = []
  if (max) saida.push(max)
  if (min) saida.push(min)
  return saida
}

/** Multiplicadores da escala dos desenhos (diagrama e deformada), do menor ao maior. */
export const ESCALAS = [0.25, 0.5, 1, 2, 4, 8] as const
export function proximaEscala(atual: number, passo: 1 | -1): number {
  const i = ESCALAS.findIndex((e) => e >= atual - 1e-9)
  const j = Math.min(ESCALAS.length - 1, Math.max(0, (i < 0 ? ESCALAS.length - 1 : i) + passo))
  return ESCALAS[j]!
}
