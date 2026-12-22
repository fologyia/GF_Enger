/** Abrir direto da tela de uma área: uma montagem pronta, uma fórmula recebida, um cálculo de peça. */
import type { QueryClient } from "@tanstack/react-query"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { create } from "zustand"

import { traduzir } from "@/idioma"
import { abrirNovaFolha } from "@/modules/formulas/formulas-de-artigos/lib/abrir"
import { criarDocumento, criarProjeto, mensagemDoErro, obterRecebida, type FormulaSalva } from "@/services/api"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"
import type { Grafo } from "@/types/montador"

/** O projeto aberto; sem nenhum, um novo, como faz a "Nova montagem". */
export async function projetoParaAbrir(cliente: QueryClient): Promise<string> {
  const { projetoId, abrirProjeto } = useEstacao.getState()
  if (projetoId) return projetoId
  const projeto = await criarProjeto(traduzir("projects.anonymous"))
  abrirProjeto(projeto.id)
  await cliente.invalidateQueries({ queryKey: ["projetos"] })
  return projeto.id
}

/** Uma montagem nova que já nasce com o modelo escolhido na prancheta. */
export async function abrirModelo(cliente: QueryClient, parte: string, modelo: string) {
  const projetoId = await projetoParaAbrir(cliente)
  const doc = await criarDocumento(projetoId, "formula", modelo, parte === "solidos" ? {} : { parte })
  await cliente.invalidateQueries({ queryKey: ["projeto", projetoId] })
  await useFormulas.getState().carregar(doc.id)
  await useFormulas.getState().executar(doc.id, [{ acao: "modelo", nome: modelo }])
  useEstacao.getState().abrirAba({ documentoId: doc.id, projetoId, tipo: "formula", nome: doc.nome })
}

/** A fórmula que o módulo Fórmulas enviou para a área, numa folha do projeto. */
export async function abrirRecebida(cliente: QueryClient, f: FormulaSalva, area: string) {
  const projetoId = await projetoParaAbrir(cliente)
  const completa = await obterRecebida(f.id, area)
  await abrirNovaFolha(cliente, projetoId, `${f.assunto}: ${f.subtitulo}`, f.parte, completa.grafo as unknown as Grafo)
}

/** Faz uma abertura por vez e mostra por que não deu. */
export function useAbertura() {
  const cliente = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const [abrindo, definirAbrindo] = useState(false)
  const abrir = async (fazer: (cliente: QueryClient) => Promise<unknown>) => {
    if (abrindo) return
    definirAbrindo(true)
    try {
      await fazer(cliente)
    } catch (erro) {
      avisar("erro", mensagemDoErro(erro))
    } finally {
      definirAbrindo(false)
    }
  }
  return { abrir, abrindo }
}

/** O cálculo de peça pedido fora do catálogo dele: a tela de Cálculo de peças abre e o esquece. */
export const usePecaPedida = create<{ caso: string | null; pedir: (caso: string | null) => void }>()((set) => ({
  caso: null, pedir: (caso) => set({ caso }),
}))
