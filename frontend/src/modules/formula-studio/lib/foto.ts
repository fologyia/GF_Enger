import type { EstadoDaMontagem } from "@/types/montador"

import { chaveSemPosicao } from "./grafo"

export function dadosDaFoto(estado: EstadoDaMontagem) {
  const { grafo, valores, origens, padroes, alvo, adotado, modelo_atual, casos } = estado
  return { grafo, valores, origens, padroes, alvo, adotado, modelo_atual, casos }
}

export interface FotoDaMontagem {
  dados: ReturnType<typeof dadosDaFoto>
  hora: number
}

/** As posições e os detalhes de salvamento não mudam a conta. */
export function chaveDaConta(estado: EstadoDaMontagem): string {
  return JSON.stringify([
    chaveSemPosicao(estado.grafo), estado.valores, estado.alvo,
    estado.adotado, estado.casos, estado.unidades,
  ])
}
