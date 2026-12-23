/**
 * Excluir um projeto ou um documento (a montagem, por exemplo). Pergunta antes, porque não tem volta;
 * depois fecha as abas do que sumiu e refaz as listas.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { traduzir } from "@/idioma"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { apagarDocumento, apagarProjeto, mensagemDoErro } from "./api"

/**
 * Os documentos que o usuário cria e pode excluir à mão. Os das ferramentas de projeto (cadastro,
 * cargas, modelo, cálculos de máquinas...) o servidor recusa: eles somem com o projeto.
 */
const EXCLUIVEIS = new Set(["formula", "drawing", "section", "assembly", "beam"])
export const podeExcluir = (tipo: string) => EXCLUIVEIS.has(tipo)

export interface DocumentoParaApagar { id: string; nome: string; tipo: string; projeto_id: string }
export interface ProjetoParaApagar { id: string; nome: string; documentos: ArrayLike<unknown> }

export function useApagarDocumento() {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const mutacao = useMutation({
    mutationFn: (doc: DocumentoParaApagar) => apagarDocumento(doc.id),
    onSuccess: async (_, doc) => {
      useEstacao.getState().fecharAba(doc.id)
      await consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
      await consultas.invalidateQueries({ queryKey: ["projetos"] })
      avisar("ok", traduzir("delete.documentDone", { nome: doc.nome }))
    },
    onError: (erro) => avisar("erro", mensagemDoErro(erro)),
  })
  return {
    pendente: mutacao.isPending,
    apagar: (doc: DocumentoParaApagar) => {
      const chave = doc.tipo === "formula" ? "delete.assemblyConfirm" : "delete.documentConfirm"
      if (window.confirm(traduzir(chave, { nome: doc.nome }))) mutacao.mutate(doc)
    },
  }
}

export function useApagarProjeto() {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const mutacao = useMutation({
    mutationFn: (projeto: ProjetoParaApagar) => apagarProjeto(projeto.id),
    onSuccess: async (_, projeto) => {
      const estacao = useEstacao.getState()
      estacao.abas.filter((a) => a.projetoId === projeto.id).forEach((a) => estacao.fecharAba(a.documentoId))
      if (useEstacao.getState().projetoId === projeto.id) {
        useEstacao.getState().abrirProjeto(null)
        // Na tela de uma área, a lista dos projetos continua ali.
        if (!useEstacao.getState().modulo.startsWith("area:")) useEstacao.getState().irPara("overview")
      }
      consultas.removeQueries({ queryKey: ["projeto", projeto.id] })
      await consultas.invalidateQueries({ queryKey: ["projetos"] })
      avisar("ok", traduzir("delete.projectDone", { nome: projeto.nome }))
    },
    onError: (erro) => avisar("erro", mensagemDoErro(erro)),
  })
  return {
    pendente: mutacao.isPending,
    apagar: (projeto: ProjetoParaApagar) => {
      const texto = traduzir("delete.projectConfirm", { nome: projeto.nome, count: projeto.documentos.length })
      if (window.confirm(texto)) mutacao.mutate(projeto)
    },
  }
}
