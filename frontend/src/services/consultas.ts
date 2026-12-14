/** Consultas do TanStack Query compartilhadas pelos módulos. */
import { useQuery } from "@tanstack/react-query"

import { listarModulos, listarProjetos, obterCatalogo, obterMotor, obterProjeto } from "./api"

/** Prefixo das bibliotecas do Montador: invalidar por ele refaz a de todas as partes. */
export const chaveDoCatalogo = ["catalogo"] as const

export const useCatalogo = (habilitado = true, parte = "solidos") =>
  useQuery({ queryKey: [...chaveDoCatalogo, parte], queryFn: () => obterCatalogo(parte), staleTime: Infinity, enabled: habilitado })

export const useMotor = () => useQuery({ queryKey: ["motor"], queryFn: obterMotor, staleTime: Infinity })

export const useModulos = () => useQuery({ queryKey: ["modulos"], queryFn: listarModulos, staleTime: 30_000 })

export const useProjetos = () => useQuery({ queryKey: ["projetos"], queryFn: listarProjetos })

export const useProjeto = (id: string | null) =>
  useQuery({ queryKey: ["projeto", id], queryFn: () => obterProjeto(id as string), enabled: !!id })
