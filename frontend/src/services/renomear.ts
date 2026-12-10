/** Renomear um documento: grava no servidor, troca o nome da aba aberta e refaz a lista do projeto. */
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"

import { renomearDocumento } from "./api"

export function useRenomearDocumento() {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const renomearAba = useEstacao((s) => s.renomearAba)
  return useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string }) => renomearDocumento(id, nome),
    onSuccess: (doc) => {
      renomearAba(doc.id, doc.nome)
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
    },
    onError: (erro) => avisar("erro", erro.message),
  })
}
