import { create } from "zustand"

import { useEstacao } from "@/stores/workspace"

export type FerramentaAnalise = "analise_estatica" | "circulo_mohr" | "analise_fadiga" | "analise_sensibilidade"
export type Entrada = Record<string, unknown>

type Repasse = { ferramenta: FerramentaAnalise; entrada: Entrada; origem?: string }

export const useRepasseAnalise = create<{ atual: Repasse | null }>(() => ({ atual: null }))

export function abrirAnalise(ferramenta: FerramentaAnalise, entrada: Entrada, origem?: string) {
  useRepasseAnalise.setState({ atual: { ferramenta, entrada, origem } })
  useEstacao.getState().irPara(`ferramenta:analises/${ferramenta}`)
}
