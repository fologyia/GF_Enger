import { useMutation } from "@tanstack/react-query"

import { baixarTrecho } from "@/services/api"

export function baixarArquivo(arquivo: Blob, nome: string) {
  const url = URL.createObjectURL(arquivo)
  const link = document.createElement("a")
  link.href = url
  link.download = nome
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function useMemorialSeparado(projetoId: string) {
  return useMutation({
    mutationFn: (id: string) => baixarTrecho(projetoId, id),
    onSuccess: (arquivo) => baixarArquivo(arquivo, "memorial-do-componente.docx"),
  })
}
