/**
 * "Verificar no Montador": os esforços de uma peça (M, V, N) ou de uma ligação (força no pino) viram
 * uma montagem nova no projeto, já preenchida; o resto (material, medidas, coeficiente) vem do modelo.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ExternalLink } from "lucide-react"

import { Botao, Secao } from "@/components/ui"
import { criarDocumento, verificacoesNoMontador } from "@/services/api"
import { useMotivoDoModulo } from "@/services/liberacao"
import { useFormulas } from "@/stores/formulas"
import { useMensagens } from "@/stores/mensagens"
import { useEstacao } from "@/stores/workspace"
import type { components } from "@/types/api"

import type { Portico } from "./lib/portico"

type Verificacao = components["schemas"]["VerificacaoNoMontador"]

export function VerificarNoMontador({ portico, caso, peca, no, documento, nome }: {
  portico: Portico; caso: string; peca?: string; no?: string; documento: string; nome: string
}) {
  const levar = useLevarAoMontador(documento, nome)
  const opcoes = useQuery({
    queryKey: ["verificacoes-do-conjunto", portico, caso, peca, no],
    queryFn: () => verificacoesNoMontador({ portico, caso, peca: peca ?? null, no: no ?? null }),
    enabled: !levar.motivo,
  })
  if (levar.motivo) return (
    <Secao titulo="Montador de fórmulas">
      <Botao disabled title={levar.motivo}>Verificar no Montador <ExternalLink size={12} /></Botao>
      <p className="mt-1 text-[11px] text-warn">{levar.motivo}</p>
    </Secao>
  )
  return (
    <Secao titulo="Verificar no Montador">
      {opcoes.isError && <p className="text-[12px] text-warn">{opcoes.error.message}</p>}
      {opcoes.isPending && <p className="text-[12px] text-muted">Procurando as contas que servem…</p>}
      <div className="space-y-1.5" data-testid="verificar-no-montador">
        {(opcoes.data ?? []).map((v) => (
          <div key={v.modelo} className="rounded border border-line p-1.5">
            <Botao className="w-full justify-between" disabled={levar.isPending} onClick={() => levar.mutate(v)}
              data-testid={`verificar-${v.modelo}`}>
              {v.rotulo} <ExternalLink size={12} />
            </Botao>
            <p className="mt-0.5 text-[11px] text-muted">{v.explicacao}</p>
          </div>
        ))}
      </div>
    </Secao>
  )
}

/** Abre uma montagem nova no projeto com a conta do Montador já preenchida (de um conjunto ou de uma viga). */
export function useLevarAoMontador(documento: string, nome: string) {
  const consultas = useQueryClient()
  const avisar = useMensagens((s) => s.avisar)
  const motivo = useMotivoDoModulo("calculo")
  const mutacao = useMutation({
    mutationFn: async (v: Verificacao) => {
      if (motivo) throw new Error(motivo)
      const projeto = useEstacao.getState().abas.find((a) => a.documentoId === documento)?.projetoId
      if (!projeto) throw new Error("Abra o documento num projeto.")
      const doc = await criarDocumento(projeto, "formula", `${v.rotulo} — ${nome}`)
      useEstacao.getState().abrirAba({ documentoId: doc.id, tipo: "formula", nome: doc.nome, projetoId: doc.projeto_id })
      await useFormulas.getState().carregar(doc.id)
      await useFormulas.getState().executar(doc.id, [{
        acao: "abrir_com_valores", nome: v.modelo, valores: v.valores, chave: v.alvo, valor: null,
      }], { historia: false })
      void consultas.invalidateQueries({ queryKey: ["projeto", doc.projeto_id] })
      return v
    },
    onSuccess: (v) => avisar("ok", `Montagem "${v.rotulo}" aberta com os esforços de ${nome}. Ajuste material e medidas.`),
    onError: (erro) => avisar("erro", erro.message),
  })
  return { ...mutacao, motivo }
}
