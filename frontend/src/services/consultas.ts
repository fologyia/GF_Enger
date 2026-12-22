/** Consultas do TanStack Query compartilhadas pelos módulos. */
import { useQuery } from "@tanstack/react-query"

import {
  listarAreasDeFormulas, listarFormulasSalvas, listarModulos, listarProjetos, listarRecebidas, listarRecentes, listarTodasAsFormulas, obterCatalogo, obterMotor,
  obterProjeto, type AreaDeTrabalho,
} from "./api"

/** Prefixo das bibliotecas do Montador: invalidar por ele refaz a de todas as partes. */
export const chaveDoCatalogo = ["catalogo"] as const

export const useCatalogo = (habilitado = true, parte = "solidos") =>
  useQuery({ queryKey: [...chaveDoCatalogo, parte], queryFn: () => obterCatalogo(parte), staleTime: Infinity, enabled: habilitado })

/** As fórmulas de artigos salvas na biblioteca comum, por parte do Montador. */
export const useFormulasSalvas = (parte = "solidos") =>
  useQuery({ queryKey: ["formulas-salvas", parte], queryFn: () => listarFormulasSalvas(parte), staleTime: 30_000 })

export const useTodasAsFormulas = () =>
  useQuery({ queryKey: ["formulas-salvas", "todas"], queryFn: listarTodasAsFormulas, staleTime: 30_000 })

export const useAreasDeFormulas = (ligada = true) =>
  useQuery({ queryKey: ["formulas-salvas", "areas"], queryFn: listarAreasDeFormulas, staleTime: 30_000, enabled: ligada })

export const useRecebidas = (area: string) =>
  useQuery({ queryKey: ["formulas-salvas", "recebidas", area], queryFn: () => listarRecebidas(area), staleTime: 30_000 })

export const useMotor = () => useQuery({ queryKey: ["motor"], queryFn: obterMotor, staleTime: Infinity })

export const useModulos = () => useQuery({ queryKey: ["modulos"], queryFn: listarModulos, staleTime: 30_000 })

export const useProjetos = () => useQuery({ queryKey: ["projetos"], queryFn: listarProjetos })

export const useProjeto = (id: string | null) =>
  useQuery({ queryKey: ["projeto", id], queryFn: () => obterProjeto(id as string), enabled: !!id })

/** "Continuar": sempre relido ao abrir a tela, porque gravar em qualquer ferramenta muda a ordem. */
export const useRecentes = (area?: AreaDeTrabalho, projeto?: string | null, quantos = 4) =>
  useQuery({
    queryKey: ["projetos", "recentes", area ?? null, projeto ?? null, quantos],
    queryFn: () => listarRecentes({ area, project: projeto ?? undefined, limit: quantos }), refetchOnMount: "always",
  })
