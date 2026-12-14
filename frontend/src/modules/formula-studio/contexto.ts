/** O documento do Montador ativo e o acesso à prancheta dele. */
import { useMemo } from "react"
import { create } from "zustand"

import { useCatalogo } from "@/services/consultas"
import { useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"
import type { BlocoDoCatalogo } from "@/types/montador"

import type { ApiDaPrancheta } from "./Canvas"
import type { Densidade } from "./nodes/BlocoNode"

interface EstadoDaPrancheta {
  api: ApiDaPrancheta | null
  densidade: Densidade
  definirApi: (api: ApiDaPrancheta) => void
  definirDensidade: (d: Densidade) => void
}

export const usePrancheta = create<EstadoDaPrancheta>()((set) => ({
  api: null,
  densidade: "normal",
  definirApi: (api) => set({ api }),
  definirDensidade: (densidade) => set({ densidade }),
}))

export function useDocumentoAtivo() {
  const abaAtiva = useEstacao((s) => s.abaAtiva)
  const abas = useEstacao((s) => s.abas)
  const aba = abas.find((a) => a.documentoId === abaAtiva && a.tipo === "formula") ?? null
  const doc = useFormulas((s) => (aba ? s.docs[aba.documentoId] : undefined))
  return { aba, doc }
}

/** A parte do documento ativo; sem documento, os sólidos. */
export function useParte(): string {
  return useDocumentoAtivo().doc?.parte ?? "solidos"
}

/** A biblioteca da parte do documento ativo. */
export const useCatalogoDaParte = () => useCatalogo(true, useParte())

export function usePorChave(): Map<string, BlocoDoCatalogo> {
  const { data } = useCatalogoDaParte()
  return useMemo(() => new Map((data?.blocos ?? []).map((b) => [b.chave, b])), [data])
}
