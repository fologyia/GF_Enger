/**
 * O campo de tensões da seção em qualquer ponto (x, y) em mm, com os números da malha do núcleo.
 *
 * σ é exato (plano da flexão). τ e von Mises vêm dos nós da grade: dentro de cada célula a conta é
 * bilinear, a mesma função de forma Q4 da malha; nó sem valor fica de fora e os pesos se refazem.
 * τ interpola as componentes (é um vetor) e o módulo sai depois, com o mesmo teto do mapa original.
 */
import type { components } from "@/types/api"

export type CampoDeTensoes = components["schemas"]["CampoDeTensoes"]
export type TipoDeMapa = "sigma" | "tau" | "mises"

export interface CampoLido {
  bruto: CampoDeTensoes
  xs: number[]
  ys: number[]
  tauX: Float32Array
  tauY: Float32Array
  mises: Float32Array
}

function arranjo(base64: string): Float32Array {
  const texto = atob(base64)
  const bytes = new Uint8Array(texto.length)
  for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i)
  return new Float32Array(bytes.buffer)
}

export function lerCampo(campo: CampoDeTensoes): CampoLido {
  return { bruto: campo, xs: campo.xs, ys: campo.ys, tauX: arranjo(campo.tau_x), tauY: arranjo(campo.tau_y), mises: arranjo(campo.mises) }
}

/** Índice da célula que contém v (entre linhas[i] e linhas[i+1]), ou -1 fora da grade. */
export function celula(linhas: number[], v: number): number {
  const n = linhas.length
  if (n < 2 || v < linhas[0]! || v > linhas[n - 1]!) return -1
  let a = 0, b = n - 1
  while (b - a > 1) {
    const m = (a + b) >> 1
    if (linhas[m]! <= v) a = m
    else b = m
  }
  return a
}

export function sigmaEm(c: CampoLido, x: number, y: number): number {
  const s = c.bruto.sigma
  return s.a + s.b * (x - s.xc) + s.c * (y - s.yc)
}

/** Interpolação bilinear de um arranjo nodal na célula (i, j); null se a célula não tem nó com valor. */
export function bilinear(c: CampoLido, arr: Float32Array, i: number, j: number, x: number, y: number): number | null {
  const ny = c.ys.length
  const x0 = c.xs[i]!, x1 = c.xs[i + 1]!, y0 = c.ys[j]!, y1 = c.ys[j + 1]!
  const u = x1 > x0 ? (x - x0) / (x1 - x0) : 0
  const v = y1 > y0 ? (y - y0) / (y1 - y0) : 0
  const cantos: [number, number][] = [
    [arr[i * ny + j]!, (1 - u) * (1 - v)],
    [arr[(i + 1) * ny + j]!, u * (1 - v)],
    [arr[(i + 1) * ny + j + 1]!, u * v],
    [arr[i * ny + j + 1]!, (1 - u) * v],
  ]
  let soma = 0, peso = 0
  for (const [valor, w] of cantos) {
    if (Number.isFinite(valor)) { soma += valor * w; peso += w }
  }
  if (peso > 1e-12) return soma / peso
  // Canto oposto ao ponto: média dos que existem.
  const existentes = cantos.filter(([valor]) => Number.isFinite(valor)).map(([valor]) => valor)
  return existentes.length ? existentes.reduce((a, b) => a + b, 0) / existentes.length : null
}

export interface TensaoNoPonto { sigma: number; tau: number; mises: number }

/** σ, τ e von Mises no ponto (mm), ou null fora da grade da malha. */
export function tensaoEm(c: CampoLido, x: number, y: number, i = celula(c.xs, x), j = celula(c.ys, y)): TensaoNoPonto | null {
  if (i < 0 || j < 0) return null
  const sigma = sigmaEm(c, x, y)
  const tx = bilinear(c, c.tauX, i, j, x, y)
  const ty = bilinear(c, c.tauY, i, j, x, y)
  const vm = bilinear(c, c.mises, i, j, x, y)
  const teto = c.bruto.tau_max
  const tau = tx === null || ty === null ? 0 : Math.min(Math.hypot(tx, ty), teto > 0 ? teto : Infinity)
  return { sigma, tau, mises: vm ?? Math.abs(sigma) }
}

const BRANCO = [255, 255, 255] as const
const QUENTE = [194, 65, 93] as const  // as cores do mapa original
const FRIO = [11, 110, 153] as const

/** Cor do valor: σ em vermelho (tração) e azul (compressão); τ em azul e von Mises em vermelho. */
export function cor(tipo: TipoDeMapa, valor: number, c: CampoDeTensoes): [number, number, number] {
  let r: number, alvo: readonly number[]
  if (tipo === "sigma") {
    const maior = Math.max(Math.abs(c.sigma_max), Math.abs(c.sigma_min), 1e-9)
    r = Math.max(-1, Math.min(1, valor / maior))
    alvo = r >= 0 ? QUENTE : FRIO
    r = Math.abs(r)
  } else {
    const teto = Math.max(tipo === "tau" ? c.tau_max : c.mises_max, 1e-9)
    r = Math.max(0, Math.min(1, valor / teto))
    alvo = tipo === "tau" ? FRIO : QUENTE
  }
  return [0, 1, 2].map((k) => BRANCO[k]! + (alvo[k]! - BRANCO[k]!) * r) as [number, number, number]
}

export function valorDoTipo(t: TensaoNoPonto, tipo: TipoDeMapa): number {
  return tipo === "sigma" ? t.sigma : tipo === "tau" ? t.tau : t.mises
}
