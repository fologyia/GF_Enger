/** Uma folha nova no projeto: vazia, com o desenho de uma fórmula salva ou com as fórmulas digitadas. */
import type { QueryClient } from "@tanstack/react-query"

import { criarDocumento } from "@/services/api"
import { useFormulas } from "@/stores/formulas"
import { useEstacao } from "@/stores/workspace"
import type { Grafo } from "@/types/montador"

export async function abrirNovaFolha(
  cliente: QueryClient, projetoId: string, nome: string, parte: string, grafo: Grafo | null, digitadas: readonly string[] = [],
) {
  const doc = await criarDocumento(projetoId, "formula", nome, { parte, modo: "artigos" })
  await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
  if (grafo || digitadas.length) {
    await useFormulas.getState().carregar(doc.id)
    await useFormulas.getState().executar(doc.id, [grafo
      ? { acao: "folha", operacao: "juntar", grafo }
      : { acao: "folha", operacao: "incluir", formulas: digitadas.map((texto) => ({ texto, fixa: false })) }])
  }
  useEstacao.getState().abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
  return doc
}
