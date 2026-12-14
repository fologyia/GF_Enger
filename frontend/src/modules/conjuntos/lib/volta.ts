/**
 * Volta da Seção para o Conjunto: a seção salva no catálogo entra na peça que a pediu, com o vínculo
 * (documento e versão) que o memorial confere: se a seção mudar depois, a peça fica desatualizada.
 */
import type { QueryClient } from "@tanstack/react-query"

import { secaoDaPeca } from "@/services/api"

import type { Portico } from "./portico"

export const chaveDoRascunho = (documento: string) => ["rascunho-do-conjunto", documento]

type ComPortico = { portico: Portico; alterado: boolean }

export type VinculoDaSecao = { documento: string; versao: number }

export async function levarSecaoAoConjunto(
  consultas: QueryClient, documento: string, peca: string, nome: string, vinculo: VinculoDaSecao | null = null,
): Promise<boolean> {
  const atual = consultas.getQueryData<ComPortico>(chaveDoRascunho(documento))
  if (!atual?.portico.pecas?.some((p) => p.id === peca)) return false
  const secao = await secaoDaPeca(nome)
  consultas.setQueryData<ComPortico>(chaveDoRascunho(documento), (r) => r && {
    ...r,
    alterado: true,
    // A seção desenhada passa a valer: sai a forma (que mandaria na conta) e fica o material (E e peso).
    portico: { ...r.portico, pecas: (r.portico.pecas ?? []).map((p) => (p.id === peca ? { ...p, forma: null, secao: { ...secao, origem: "secao", ...vinculo } } : p)) },
  })
  return true
}
