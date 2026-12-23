/** Os cadernos no servidor: a lista, abrir, criar e o que se faz com cada um. */
import { useQuery, useQueryClient } from "@tanstack/react-query"

import type { Estudo } from "@/lib/calculo/estudo"
import type { LinhaDeConta, TabelaDoCaderno } from "@/lib/calculo/caderno"
import type { PlanilhaLida } from "@/lib/calculo/excel/importar"
import type { Planilha } from "@/lib/calculo/excel/planilha"
import { api, dados, ErroDaApi } from "@/services/api"
import type { components } from "@/types/api"

export type CadernoNaLista = components["schemas"]["CadernoNaLista"]
export type CadernoGuardado = components["schemas"]["Caderno"]
export type Resumo = components["schemas"]["ResumoDoCaderno"]
export type Bloco = Estudo | TabelaDoCaderno
export interface Conteudo { contas: LinhaDeConta[]; blocos: Bloco[] }

export const novoId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12)
const CHAVE = ["cadernos"]
const doServidor = ({ contas, blocos }: Conteudo) => ({ versao: 1 as const, contas, blocos: blocos as unknown as CadernoGuardado["conteudo"]["blocos"] })

/** O que veio do servidor, só com o que esta versão da tela sabe ler. */
export function lerConteudo(c: CadernoGuardado["conteudo"]): Conteudo {
  const blocos = (c.blocos ?? []) as unknown as Bloco[]
  return {
    contas: (c.contas ?? []).map((l) => ({ id: l.id, texto: l.texto, ...(l.casas == null ? {} : { casas: l.casas }) })),
    blocos: blocos.filter((b) => (b.tipo === "estudo" ? !!b.linhas : b.tipo === "tabela" && Array.isArray(b.colunas) && Array.isArray(b.linhas))),
  }
}

export const useCadernos = () => useQuery({ queryKey: CHAVE, queryFn: () => dados(api.GET("/api/v1/notebooks"), "calc.listError"), refetchOnMount: "always" })
export const abrirCaderno = (id: string) => dados(api.GET("/api/v1/notebooks/{id_}", { params: { path: { id_: id } } }), "calc.openError")
export const criarCaderno = (nome: string, conteudo: Conteudo, resumo: Resumo | null, pasta = "") => dados(api.POST("/api/v1/notebooks", { body: { nome, pasta, conteudo: doServidor(conteudo), resumo } }), "calc.createError")
export const salvarCaderno = (id: string, c: { nome: string; pasta: string; versao: number; resumo: Resumo | null; conteudo: Conteudo }) =>
  dados(api.PUT("/api/v1/notebooks/{id_}", { params: { path: { id_: id } }, body: { ...c, conteudo: doServidor(c.conteudo) } }), "calc.saveError")
export const mudarCaderno = (id: string, mudanca: { nome?: string; pasta?: string }) => dados(api.PATCH("/api/v1/notebooks/{id_}", { params: { path: { id_: id } }, body: mudanca }), "calc.saveError")
export async function excluirCaderno(id: string) {
  const { error, response } = await api.DELETE("/api/v1/notebooks/{id_}", { params: { path: { id_: id } } })
  if (error !== undefined || !response.ok) await dados(Promise.resolve({ error: error ?? {}, response }), "calc.deleteError")
}
export const restaurarCaderno = (id: string) => dados(api.POST("/api/v1/notebooks/{id_}/restore", { params: { path: { id_: id } } }), "calc.deleteError")
/** Relê a lista depois de mexer num caderno. */
export const useAtualizarLista = () => { const cliente = useQueryClient(); return () => cliente.invalidateQueries({ queryKey: CHAVE }) }
/** O caderno em .xlsx. As fórmulas já vão escritas; o servidor só monta o arquivo. */
export async function baixarPlanilha({ semFormula: _, ...planilha }: Planilha): Promise<Blob> {
  const resposta = await fetch("/api/v1/notebooks/excel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(planilha) })
  if (!resposta.ok) throw new ErroDaApi(await resposta.json(), resposta.status, "calc.xlsx.downloadError")
  return resposta.blob()
}
export async function lerDoExcel(arquivo: File): Promise<PlanilhaLida> {
  const corpo = new FormData()
  corpo.append("arquivo", arquivo)
  const resposta = await fetch("/api/v1/notebooks/read-excel", { method: "POST", body: corpo }), json = await resposta.json()
  if (!resposta.ok) throw new ErroDaApi(json, resposta.status, "calc.xlsx.readError")
  return json as PlanilhaLida
}
