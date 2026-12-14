import { useMutation, useQueryClient } from "@tanstack/react-query"

import { Botao } from "@/components/ui"
import { registrarDocumento } from "@/services/api"
import { useMensagens } from "@/stores/mensagens"

export function RegistrarNoProjeto({ projetoId, documentoId, versao, motivo }: {
  projetoId: string
  documentoId: string
  versao: number
  motivo?: string
}) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const registrar = useMutation({
    mutationFn: () => registrarDocumento(documentoId, versao),
    onSuccess: (registros) => {
      void consultas.invalidateQueries({ queryKey: ["registros", projetoId] })
      avisar("ok", registros.length > 1 ? `${registros.length} cálculos registrados no projeto.` : "Cálculo registrado no projeto.")
    },
    onError: (erro) => avisar("erro", erro.message),
  })
  return <Botao disabled={registrar.isPending || !!motivo || versao < 1} title={motivo}
    data-testid="registrar-no-projeto" onClick={() => registrar.mutate()}>
    {registrar.isPending ? "Registrando…" : "Registrar no projeto"}
  </Botao>
}
