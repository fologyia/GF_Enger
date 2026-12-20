/** Para onde a fórmula vai: as áreas do programa e as escritas à mão. */
import type { AreaDeDestino } from "@/services/api"

/** Sem escolha, a fórmula vai para as áreas da parte dela, como no servidor. */
export const AREAS_DA_PARTE: Record<string, string[]> = {
  solidos: ["montador", "maquinas"], fluidos: ["montador", "fluidos"], termico: ["montador", "termica"],
  processos: ["montador", "fluidos", "termica"], geral: ["geral"],
}

export const areasPadrao = (parte: string) => AREAS_DA_PARTE[parte] ?? ["montador"]

const chave = (texto: string) => texto.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR")

/** O nome da área no idioma da tela; a escrita à mão volta como veio. */
export function tituloDaArea(id: string, areas: readonly AreaDeDestino[] | undefined, ingles = false) {
  const area = areas?.find((a) => a.id === id)
  return area ? (ingles ? area.titulo_en : area.titulo_pt_br) : id
}

/** A área escrita vira a que já existe com o mesmo nome, em qualquer idioma ou caixa. */
export function areaEscrita(texto: string, areas: readonly AreaDeDestino[] | undefined): string {
  const limpo = texto.trim().replace(/\s+/g, " ")
  const igual = areas?.find((a) => [a.id, a.titulo_pt_br, a.titulo_en].some((n) => chave(n) === chave(limpo)))
  return igual?.id ?? limpo
}
