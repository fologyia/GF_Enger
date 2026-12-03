/** Consultas do TanStack Query compartilhadas pelos módulos. */
import { useQuery } from "@tanstack/react-query"

import { listarProjetos, obterCatalogo, obterMotor, obterProjeto } from "./api"

export const chaveDoCatalogo = ["catalogo", "solidos"] as const

export const useCatalogo = () =>
  useQuery({ queryKey: chaveDoCatalogo, queryFn: () => obterCatalogo("solidos"), staleTime: Infinity })

export const useMotor = () => useQuery({ queryKey: ["motor"], queryFn: obterMotor, staleTime: Infinity })

export const useProjetos = () => useQuery({ queryKey: ["projetos"], queryFn: listarProjetos })

export const useProjeto = (id: string | null) =>
  useQuery({ queryKey: ["projeto", id], queryFn: () => obterProjeto(id as string), enabled: !!id })
