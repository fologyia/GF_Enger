/** O documento de Análise sobre desenho aberto e como ele é gravado no projeto. */
import type { Rascunho, TipoDeRascunho } from "@/services/rascunho"
import type { components } from "@/types/api"

export type Estado = {
  fundo: components["schemas"]["PedidoDeAnalise"]["fundo"]; escala: number | null; marcas: components["schemas"]["Marca"][]
}
export type RascunhoDaAnalise = Rascunho & { estado: Estado }

export const FORMATO = "gbenger-studio/analise-desenho/v1"

export const ANALISE: TipoDeRascunho<RascunhoDaAnalise> = {
  chave: (documento) => ["rascunho-da-analise", documento],
  conteudo: ({ estado }) => ({ formato: FORMATO, estado }),
  partes: ["estado"],
}
