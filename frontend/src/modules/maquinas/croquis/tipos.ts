import type { ReactNode } from "react"

import type { Ponto } from "@/components/desenho/tracos"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

import type { Entrada } from "../comum"

/** O papel de todo croqui: 640 × 320. As letras ficam por cima, em tamanho de tela. */
export const LARGURA = 640, ALTURA = 320

type Lado = "e" | "m" | "d"
type Tom = "carga" | "medida" | "nota"
/**
 * Uma letra do desenho. Com `campo`, é uma medida do caso e vira etiqueta com o valor, que se clica para
 * mudar; sem ele, é um resultado e aparece só a letra. `lado`: começa no ponto, fica no meio ou termina nele.
 */
export interface Letra { letra: string; campo?: string; em: Ponto; lado: Lado; tom: Tom }
export type Geometria = Projetos["GeometriaDoCroqui"]
export interface Dados { v: Entrada; g?: Geometria | null }
export interface Croqui { desenho: (d: Dados) => ReactNode; letras: (d: Dados) => Letra[] }

export const medida = (letra: string, campo: string, x: number, y: number, lado: Lado = "m"): Letra => ({ letra, campo, em: [x, y], lado, tom: "medida" })
export const carga = (letra: string, campo: string, x: number, y: number, lado: Lado = "e"): Letra => ({ letra, campo, em: [x, y], lado, tom: "carga" })
/** Letra que o cálculo devolve: a reação, a força no dente, a pré-carga. */
export const sai = (letra: string, x: number, y: number, lado: Lado = "m", tom: Tom = "carga"): Letra => ({ letra, em: [x, y], lado, tom })
/** Uma palavra no desenho, pela chave de tradução. */
export const nota = (chave: string, x: number, y: number, lado: Lado = "m"): Letra => ({ letra: chave, em: [x, y], lado, tom: "nota" })

/** O número do campo, ou o do exemplo enquanto ele está vazio ou errado. */
export function num(v: Entrada, chave: string, padrao: number): number {
  const x = v[chave]
  return typeof x === "number" && Number.isFinite(x) ? x : padrao
}
export const escolha = (v: Entrada, chave: string) => String(v[chave] ?? "")
export const comeca = (v: Entrada, chave: string, ...inicios: string[]) => inicios.some((i) => escolha(v, chave).startsWith(i))
export const linhasDe = (v: Entrada, chave: string) => (Array.isArray(v[chave]) ? (v[chave] as Entrada[]).filter((l) => l && typeof l === "object") : [])
/** Dentro da faixa; conta que ainda não fecha (0 ÷ 0) fica no mínimo. */
export const limitar = (x: number, minimo: number, maximo: number) => (Number.isNaN(x) ? minimo : Math.min(maximo, Math.max(minimo, x)))
/** Um retângulo de `a` × `b` no maior tamanho que cabe, sem deixar um lado sumir. */
export function caber(a: number, b: number, maxA: number, maxB: number, minimo = 0.16): [number, number] {
  const k = Math.min(maxA / Math.max(a, 1e-9), maxB / Math.max(b, 1e-9))
  return [Math.max(a * k, maxA * minimo), Math.max(b * k, maxB * minimo)]
}
