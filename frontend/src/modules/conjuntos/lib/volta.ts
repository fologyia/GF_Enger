/** Volta da Seção para o Conjunto: a seção salva no catálogo entra na peça que a pediu. */
import type { QueryClient } from "@tanstack/react-query"

import { secaoDaPeca } from "@/services/api"

import type { Portico } from "./portico"

export const chaveDoRascunho = (documento: string) => ["rascunho-do-conjunto", documento]

type ComPortico = { portico: Portico; alterado: boolean }

export async function levarSecaoAoConjunto(consultas: QueryClient, documento: string, peca: string, nome: string): Promise<boolean> {
  const atual = consultas.getQueryData<ComPortico>(chaveDoRascunho(documento))
  if (!atual?.portico.pecas?.some((p) => p.id === peca)) return false
  const secao = await secaoDaPeca(nome)
  consultas.setQueryData<ComPortico>(chaveDoRascunho(documento), (r) => r && {
    ...r,
    alterado: true,
    portico: { ...r.portico, pecas: (r.portico.pecas ?? []).map((p) => (p.id === peca ? { ...p, secao: { ...secao, origem: "secao" } } : p)) },
  })
  return true
}
