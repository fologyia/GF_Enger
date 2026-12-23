/** O que está escolhido e buscado em cada biblioteca: voltar a ela encontra a mesma ficha, e a busca geral já abre no item. */
import { create } from "zustand"

interface Escolhas {
  valores: Record<string, string>
  escolher: (novos: Record<string, string>) => void
}

export const useEscolhas = create<Escolhas>()((set) => ({
  valores: {},
  escolher: (novos) => set((s) => ({ valores: { ...s.valores, ...novos } })),
}))

export function useEscolha(chave: string, padrao = ""): [string, (valor: string) => void] {
  const valor = useEscolhas((s) => s.valores[chave])
  const escolher = useEscolhas((s) => s.escolher)
  return [valor ?? padrao, (novo) => escolher({ [chave]: novo })]
}
