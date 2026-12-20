/** O documento do Montador ativo e o acesso à prancheta dele. */
import { useMemo } from "react"
import { create } from "zustand"

import { useCatalogo } from "@/services/consultas"
import { useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"
import { useMensagens } from "@/stores/mensagens"
import type { Acao, BlocoDoCatalogo } from "@/types/montador"

import type { ApiDaPrancheta } from "./Canvas"
import type { Densidade } from "./nodes/BlocoNode"

const CHAVE_DO_MODO = "gbenger-studio:folha-simples"
const modoGuardado = () => {
  try { return localStorage.getItem(CHAVE_DO_MODO) === "1" } catch { return false }
}

interface EstadoDaPrancheta {
  api: ApiDaPrancheta | null
  densidade: Densidade
  definirApi: (api: ApiDaPrancheta) => void
  definirDensidade: (d: Densidade) => void
  /** Folha de fórmulas: só os retângulos com a fórmula e uma linha entre eles. */
  simples: boolean
  definirSimples: (simples: boolean) => void
  /** Folha de fórmulas: a ligação escolhida, ``de=>para``. */
  ligacao: string | null
  escolherLigacao: (id: string | null) => void
}

export const usePrancheta = create<EstadoDaPrancheta>()((set) => ({
  api: null,
  densidade: "normal",
  definirApi: (api) => set({ api }),
  definirDensidade: (densidade) => set({ densidade }),
  simples: modoGuardado(),
  definirSimples: (simples) => {
    try { localStorage.setItem(CHAVE_DO_MODO, simples ? "1" : "0") } catch { /* vale só nesta janela */ }
    set({ simples })
  },
  ligacao: null,
  escolherLigacao: (ligacao) => set({ ligacao }),
}))

export function useDocumentoAtivo() {
  const abaAtiva = useEstacao((s) => s.abaAtiva)
  const abas = useEstacao((s) => s.abas)
  const aba = abas.find((a) => a.documentoId === abaAtiva && a.tipo === "formula") ?? null
  const doc = useFormulas((s) => (aba ? s.docs[aba.documentoId] : undefined))
  return { aba, doc }
}

/** A folha de fórmulas aberta; nulo numa montagem comum ou sem documento. */
export function useFolha() {
  const { aba, doc } = useDocumentoAtivo()
  const painel = doc?.avaliacao?.resultado.folha
  return aba && doc?.estado && painel ? { id: aba.documentoId, aba, doc, estado: doc.estado, painel } : null
}

/** Faz as ações na folha e mostra os recados dela, ou por que não deu. */
export async function fazerNaFolha(id: string, ...acoes: Acao[]): Promise<boolean> {
  const avisar = useMensagens.getState().avisar
  const avaliacao = await useFormulas.getState().executar(id, acoes)
  if (!avaliacao) {
    const erro = useFormulas.getState().docs[id]?.erro
    if (erro) avisar("alerta", erro)
    return false
  }
  for (const recado of avaliacao.resultado.folha?.recados ?? []) avisar("info", recado)
  return true
}

/** Depois de pôr fórmulas: organiza a folha, ou só enquadra se os blocos já foram arrastados. */
export function arrumarFolha(id: string) {
  window.setTimeout(() => {
    const { api } = usePrancheta.getState()
    if (useFormulas.getState().docs[id]?.folha.posicionada) api?.ajustar()
    else void api?.organizar()
  }, 150)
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
