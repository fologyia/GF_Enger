import { useQuery } from "@tanstack/react-query"

import { pedido, type Projetos } from "../projeto-consultas"

export const caminhoBiblioteca = (sufixo: string) => `/api/v1/platform/library/${sufixo}`

export function useBiblioteca<T>(sufixo: string, habilitada = true) {
  return useQuery({
    queryKey: ["biblioteca", sufixo], enabled: habilitada,
    queryFn: () => pedido<T>(caminhoBiblioteca(sufixo), "GET"),
  })
}

export function useUnidades() {
  return useBiblioteca<Projetos["CategoriaDeUnidade"][]>("units")
}

export const opcoes = (valores: string[]): [string, string][] => valores.map((x) => [x, x])

export const normalizarBusca = (valor: string) =>
  valor.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase()
