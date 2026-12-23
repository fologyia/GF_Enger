/**
 * O que se escreveu e ainda não foi gravado. Trocar de tela não perde o texto: ele fica aqui, com o aviso de que
 * falta gravar, até ser gravado ou descartado.
 */
import { create } from "zustand"

interface Rascunhos {
  guardados: Record<string, unknown>
  guardar: (chave: string, valor: unknown) => void
}

export const useRascunhos = create<Rascunhos>()((set) => ({
  guardados: {},
  guardar: (chave, valor) => set((s) => {
    const { [chave]: _, ...outros } = s.guardados
    return { guardados: valor === undefined ? outros : { ...outros, [chave]: valor } }
  }),
}))

/** Um formulário que parte do que está gravado. Voltar ao texto gravado deixa de ser rascunho. */
export function useRascunho<T>(chave: string, gravado: T) {
  const rascunho = useRascunhos((s) => s.guardados[chave]) as T | undefined
  const guardar = useRascunhos((s) => s.guardar)
  return {
    valor: rascunho ?? gravado,
    mudado: rascunho !== undefined,
    mudar: (valor: T) => guardar(chave, JSON.stringify(valor) === JSON.stringify(gravado) ? undefined : valor),
    descartar: () => guardar(chave, undefined),
  }
}
