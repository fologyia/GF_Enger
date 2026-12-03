/**
 * Salvar, registrar revisão, abrir e exportar montagens, e o salvamento automático.
 *
 * Salvar grava o documento do Studio (com controle de versão no servidor). Abrir e exportar usam
 * o arquivo `mecanica-toolkit/montagem/v1`, o mesmo do botão "Salvar" do programa antigo.
 */
import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

import { exportarMontagem, importarMontagem } from "@/services/api"
import { useComandos } from "@/stores/comandos"
import { precisaGravar, useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { useDocumentoAtivo } from "./contexto"

const ESPERA_DO_AUTOSALVAMENTO = 2500

export function useArquivosDoMontador() {
  const { aba, doc } = useDocumentoAtivo()
  const registrar = useComandos((s) => s.registrar)
  const { gravar, receber } = useFormulas()
  const avisar = useMensagens((s) => s.avisar)
  const cliente = useQueryClient()
  const renomearAba = useEstacao((s) => s.renomearAba)
  const id = aba?.documentoId

  useEffect(() => {
    if (!id) return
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
            const avaliacao = await importarMontagem(arquivo)
            // Aberto do arquivo: entra no documento atual, que passa a ter alterações a gravar.
            receber(id, { ...avaliacao, assinatura_salva: null })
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
          const arquivo = await exportarMontagem(estado)
          const link = document.createElement("a")
          link.href = URL.createObjectURL(arquivo)
          link.download = `${(aba?.nome ?? "montagem").replace(/[\\/:*?"<>|]+/g, "_")}.json`
          link.click()
          URL.revokeObjectURL(link.href)
        } catch (erro) {
          avisar("erro", erro instanceof Error ? erro.message : String(erro))
        }
      },
    })
  }, [id, aba?.nome, registrar, gravar, receber, avisar, cliente, renomearAba])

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
