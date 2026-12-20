/**
 * Salvar, registrar revisão, abrir e exportar montagens, e o salvamento automático.
 *
 * Salvar grava o documento do Studio (com controle de versão no servidor). Abrir e exportar usam
 * o arquivo `mecanica-toolkit/montagem/v1`, o mesmo do botão "Salvar" do programa antigo.
 */
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { baixarRelatorio, exportarMontagem, importarMontagem } from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { parteDe, precisaGravar, useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"

import { useDocumentoAtivo } from "./contexto"
import { temConta } from "./lib/folha"

const ESPERA_DO_AUTOSALVAMENTO = 2500

function baixarArquivo(arquivo: Blob, nome: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(arquivo)
  link.download = nome
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function useArquivosDoMontador() {
  const { aba, doc } = useDocumentoAtivo()
  const registrar = useComandos((s) => s.registrar)
  const { gravar, receber } = useFormulas()
  const avisar = useMensagens((s) => s.avisar)
  const cliente = useQueryClient()
  const [exportando, definirExportando] = useState(false)
  const id = aba?.documentoId
  const resposta = doc?.avaliacao?.resultado.resposta
  const painel = doc?.avaliacao?.resultado.folha
  const completa = painel ? temConta(painel) : resposta != null && resposta.valor != null && resposta.faltam.length === 0
  const podeBaixar = completa && !exportando

  useEffect(() => {
    if (!id) return
    async function relatorio(formato: "docx" | "xlsx") {
      if (!id) return
      const atual = useFormulas.getState().docs[id]
      if (!atual?.estado || atual.calculando) return
      definirExportando(true)
      try {
        const arquivo = await baixarRelatorio(atual.estado, formato, atual.parte, atual.folha.identificacao)
        baixarArquivo(arquivo, `${painel ? "formulas-de-artigos" : "montagem"}.${formato}`)
      } catch (erro) {
        avisar("erro", erro instanceof Error ? erro.message : String(erro))
      } finally {
        definirExportando(false)
      }
    }

    return registrar({
      async salvar() {
        const atual = useFormulas.getState().docs[id]
        if (!atual?.avaliacao || atual.calculando || atual.gravando) return
        await gravar(id)
        const d = useFormulas.getState().docs[id]
        if (d?.erroAoGravar) avisar("erro", d.erroAoGravar)
        else avisar("ok", "Montagem salva.")
        void cliente.invalidateQueries({ queryKey: ["projeto"] })
      },
      async salvarRevisao() {
        const atual = useFormulas.getState().docs[id]
        if (!atual?.avaliacao || atual.calculando || atual.gravando) return
        const motivo = window.prompt("Motivo da revisão (fica no histórico do documento):")
        if (!motivo) return
        await gravar(id, motivo)
        const d = useFormulas.getState().docs[id]
        avisar(d?.erroAoGravar ? "erro" : "ok", d?.erroAoGravar ?? `Revisão registrada: ${motivo}.`)
      },
      importar() {
        const entrada = document.createElement("input")
        entrada.type = "file"
        entrada.accept = ".json,application/json"
        entrada.onchange = async () => {
          const arquivo = entrada.files?.[0]
          if (!arquivo) return
          try {
            const avaliacao = await importarMontagem(arquivo, parteDe(id))
            // Aberto do arquivo: entra no documento atual, que passa a ter alterações a gravar.
            receber(id, { ...avaliacao, assinatura_salva: null })
            useFormulas.getState().navegar(id, [])
            useFormulas.setState((s) => {
              const d = s.docs[id]
              return d ? { docs: { ...s.docs, [id]: { ...d, assinaturaSalva: null, passado: [], futuro: [] } } } : s
            })
            avisar("ok", `Montagem aberta de ${arquivo.name}.`)
          } catch (erro) {
            avisar("erro", erro instanceof Error ? erro.message : String(erro))
          }
        }
        entrada.click()
      },
      async exportar() {
        const estado = useFormulas.getState().docs[id]?.estado
        if (!estado) return
        try {
          const arquivo = await exportarMontagem(estado, parteDe(id))
          baixarArquivo(arquivo, `${(aba?.nome ?? "montagem").replace(/[\\/:*?"<>|]+/g, "_")}.json`)
        } catch (erro) {
          avisar("erro", erro instanceof Error ? erro.message : String(erro))
        }
      },
      ...(podeBaixar ? { baixarWord: () => void relatorio("docx"), baixarExcel: () => void relatorio("xlsx") } : {}),
    })
  }, [id, aba?.nome, registrar, gravar, receber, avisar, cliente, podeBaixar, painel])

  // Salvamento automático: alguns segundos depois da última mudança, sem conta em andamento.
  const pendente = precisaGravar(doc) && !doc?.calculando && !doc?.gravando && !doc?.erroAoGravar
  const assinatura = doc?.avaliacao?.resultado.assinatura
  const grafo = doc?.estado?.grafo
  useEffect(() => {
    if (!id || !pendente) return
    const espera = window.setTimeout(() => void gravar(id), ESPERA_DO_AUTOSALVAMENTO)
    return () => window.clearTimeout(espera)
  }, [id, pendente, assinatura, grafo, gravar])
}
