/** Cargas que chegam de outra ferramenta (os parafusos dos Resultados do SolidWorks) e abrem as Juntas aparafusadas. */
import { create } from "zustand"

import { useEstacao } from "@/stores/workspace"

import type { Carga } from "./modelo"

export type RepasseDaJunta = { nome: string; parafuso: string; diametro_mm: number | null; cargas: Carga[] }

export const useRepasseJunta = create<{ atual: RepasseDaJunta | null }>(() => ({ atual: null }))

export function abrirJunta(repasse: RepasseDaJunta) {
  useRepasseJunta.setState({ atual: repasse })
  useEstacao.getState().irPara("ferramenta:maquinas/juntas_aparafusadas")
}
