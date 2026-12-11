import { createContext, useContext } from "react"

import type { SessaoPublica } from "@/services/api"

export const CHAVE_DA_SESSAO = ["sessao"] as const
export const ContextoDaConta = createContext<SessaoPublica | null>(null)

export function useContaAtual() {
  const sessao = useContext(ContextoDaConta)
  if (!sessao) throw new Error("Conta indisponível.")
  return sessao
}
