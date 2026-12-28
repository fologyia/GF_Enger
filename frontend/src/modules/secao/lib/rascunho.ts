/** O documento de Desenhar seção aberto e como ele é gravado no projeto. */
import type { Rascunho, TipoDeRascunho } from "@/services/rascunho"

export type Esboco = Record<string, unknown>
export type RascunhoDaSecao = Rascunho & {
  esboco: Esboco | null
  modelo: string | null
  configuracoes: unknown[]
  /** O nome com que a seção foi gravada no catálogo: liga os blocos do Montador a este documento. */
  catalogo: string | null
}

export const FORMATO = "gbenger-studio/secao/v1"

export const SECAO: TipoDeRascunho<RascunhoDaSecao> = {
  chave: (documento) => ["rascunho-da-secao", documento],
  conteudo: ({ esboco, modelo, configuracoes, catalogo }) => ({ formato: FORMATO, esboco, modelo, configuracoes, catalogo }),
  partes: ["esboco", "modelo", "configuracoes", "catalogo"],
}
