/** O que se faz com o estudo da bancada: guardar no projeto, aceitar, abrir revisão nova, emitir o memorial e apagar. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

import { baixarArquivo } from "@/modules/documentacao/emissao"
import { pedido, useAtenderPedido, useDocumentoPedido } from "@/modules/plataforma/projeto-consultas"
import { baixarEmissao, criarProjeto } from "@/services/api"
import { useEstacao } from "@/stores/workspace"

import { abrirNaBancada, podeTrocar, useEstudoAberto, useEstudoDaTela } from "./aberto"
import { rota, type Gravado } from "./modelo"

export type DadosDoAceite = { nome: string; funcao: string; registro: string; observacao: string }

/** Os estudos do projeto aberto. */
export function useEstudosDoProjeto() {
  const projetoId = useEstacao((s) => s.projetoId)
  return useQuery({
    queryKey: ["documentos-fea", projetoId], queryFn: () => pedido<Gravado[]>(`${rota}/projects/${projetoId}`, "GET"), enabled: !!projetoId,
  })
}

/** Abre o estudo pedido de fora (a lista da área, o "Continuar", a busca). `true` enquanto ele ainda não chegou. */
export function useAbrirPedido(): boolean {
  const lista = useEstudosDoProjeto()
  const { id, pedir } = useDocumentoPedido()
  useAtenderPedido(lista.data, (d) => {
    if (d.documento.id !== useEstudoAberto.getState().doc?.documento.id && podeTrocar()) abrirNaBancada(d)
  })
  // Não está mais no projeto, ou a lista não veio: a bancada fica com o que tinha.
  const parada = !!id && !lista.isFetching
  useEffect(() => { if (parada) pedir(null) }, [parada])
  return !!id && lista.isFetching
}

export function useDocumento() {
  const { estudo, doc, titulo, alterado } = useEstudoDaTela()
  const projetoId = useEstacao((s) => s.projetoId)
  const cache = useQueryClient()
  const caminho = `${rota}/projects/${projetoId}`
  const invalidar = () => [["documentos-fea"], ["estudos-de-pecas"], ["projetos"], ["projeto"]].forEach((queryKey) => void cache.invalidateQueries({ queryKey }))
  const gravado = (novo: Gravado, como: string) => {
    useEstudoAberto.setState({ projeto: novo.documento.projeto_id, doc: novo, nome: novo.documento.nome, como })
    invalidar()
  }
  const salvar = useMutation({
    mutationFn: async (comoNovo: boolean) => {
      const atual = comoNovo ? undefined : doc?.documento
      const como = JSON.stringify(estudo)
      let projeto = projetoId
      if (!projeto) {
        // Sem projeto aberto, um com o nome do estudo. Fica aberto já: se a gravação falhar, a próxima não cria outro.
        projeto = (await criarProjeto(titulo)).id
        useEstacao.getState().abrirProjeto(projeto)
      }
      const lugar = `${rota}/projects/${projeto}`
      return { como, novo: await pedido<Gravado>(atual ? `${lugar}/${atual.id}` : lugar, atual ? "PUT" : "POST", { estudo, nome: titulo, versao: atual?.versao ?? 0 }) }
    },
    onSuccess: ({ novo, como }) => gravado(novo, como),
  })
  // Aceite: travado depois; o memorial do aceite fica guardado. Revisão nova: outro estudo, que aponta para este.
  const aceitar = useMutation({
    mutationFn: (dados: DadosDoAceite) => pedido<Gravado>(`${caminho}/${doc!.documento.id}/accept`, "POST", { ...dados, versao: doc!.documento.versao }),
    onSuccess: (novo) => gravado(novo, useEstudoAberto.getState().como),
  })
  const revisar = useMutation({
    mutationFn: () => pedido<Gravado>(`${caminho}/${doc!.documento.id}/revision`, "POST", { versao: doc!.documento.versao }),
    onSuccess: (novo) => { abrirNaBancada(novo); invalidar() },
  })
  const baixarAceito = useMutation({
    mutationFn: async () => baixarArquivo(await baixarEmissao(`${caminho}/${doc!.documento.id}/memorial`), doc!.aceite!.memorial_nome || `${titulo}.docx`),
  })
  const apagar = useMutation({
    mutationFn: () => pedido<void>(`${caminho}/${doc!.documento.id}?versao=${doc!.documento.versao}`, "DELETE"),
    onSuccess: () => { abrirNaBancada(null); invalidar() },
  })
  const emitir = useMutation({
    mutationFn: async (formato: "docx" | "csv") => baixarArquivo(await baixarEmissao(`${rota}/report/${formato}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ estudo: { ...estudo, nome: titulo } }),
    }), `${titulo.replace(/[\\/:*?"<>|]/g, "-")}.${formato}`),
  })
  const fechado = doc?.conclusao === "APROVADO" || doc?.conclusao === "REPROVADO"
  // O servidor refaz a análise ao gravar e ao emitir: não é preciso esperar a tela terminar de recalcular.
  const temEstudo = estudo.rodadas.length > 0
  return {
    doc, titulo, alterado, salvar, aceitar, revisar, baixarAceito, apagar, emitir,
    podeSalvar: temEstudo && !salvar.isPending && !doc?.aceite && (!doc || alterado || doc.desatualizado),
    podeSalvarComoNovo: temEstudo && !salvar.isPending && !!doc,
    podeAceitar: !!doc && !doc.aceite && !alterado && !doc.desatualizado && fechado, fechado,
    podeEmitir: temEstudo && !emitir.isPending,
    erro: salvar.error ?? aceitar.error ?? revisar.error ?? baixarAceito.error ?? apagar.error ?? emitir.error,
  }
}

export type AcoesDoDocumento = ReturnType<typeof useDocumento>
