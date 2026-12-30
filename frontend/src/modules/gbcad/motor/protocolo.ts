/** O que a tela pede ao Worker do desenho e o que ele responde. */
import type { EsbocoNaFace, FaceEscolhida, Montada, Operacao } from "./tipos"

/** `vez`: a montagem que está na tela. Uma pergunta sobre uma face de outra montagem não tem resposta. */
export type Pedido = { id: number } & (
  | { tipo: "montar"; operacoes: Operacao[]; ate: number }
  | { tipo: "face"; face: number; vez: number }
  | { tipo: "esboco"; operacao: number }
  | { tipo: "step" }
  | { tipo: "arquivo"; sha: string; dados: ArrayBuffer }
)
export interface NaTela extends Montada { vez: number }
export interface Respostas {
  montar: NaTela
  face: FaceEscolhida | null
  esboco: EsbocoNaFace | null
  step: string | null
  arquivo: null
}
/** `caiu`: o motor inteiro parou, e é preciso começar outro. */
export type Resposta = { id: number } & ({ valor: Respostas[keyof Respostas] } | { erro: string; caiu: boolean })
