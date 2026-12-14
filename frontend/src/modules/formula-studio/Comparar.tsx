import { useQuery } from "@tanstack/react-query"

import { Botao, Vazio } from "@/components/ui"
import { compararMontagens } from "@/services/api"
import { useFormulas } from "@/stores/formulas"
import type { components } from "@/types/api"

import { chaveDaConta, dadosDaFoto, type FotoDaMontagem } from "./lib/foto"

const celula = "border-t border-line px-2.5 py-1.5 text-left"

function paraApi(dados: FotoDaMontagem["dados"]): components["schemas"]["FotoDeMontagem"] {
  const casos = dados.casos
  return {
    grafo: { ...dados.grafo },
    valores: dados.valores,
    alvo: dados.alvo,
    adotado: dados.adotado,
    casos: casos && typeof casos === "object" && !Array.isArray(casos)
      ? casos as Record<string, unknown>
      : null,
  }
}

export function Comparar({ documentoId }: { documentoId: string }) {
  const doc = useFormulas((s) => s.docs[documentoId])
  const guardar = useFormulas((s) => s.guardarA)
  const esquecer = useFormulas((s) => s.esquecerA)
  const voltar = useFormulas((s) => s.voltarParaA)
  const a = doc?.fotoA
  const atual = doc?.estado
  const ocupado = doc?.calculando || doc?.gravando
  const consulta = useQuery({
    queryKey: ["comparacao", documentoId, a?.hora, atual ? chaveDaConta(atual) : null],
    queryFn: ({ signal }) => {
      if (!a || !atual) throw new Error("Guarde uma montagem como A antes de comparar.")
      return compararMontagens({
        parte: doc?.parte ?? "solidos", a: paraApi(a.dados), b: paraApi(dadosDaFoto(atual)), unidades: atual.unidades,
      }, signal)
    },
    enabled: !!a && !!atual,
    staleTime: 60_000,
    retry: false,
  })
  if (!atual) return <Vazio titulo="Montagem não disponível" />

  const igual = !!a && JSON.stringify(a.dados) === JSON.stringify(dadosDaFoto(atual))
  return (
    <section aria-label="Comparar duas montagens" className="space-y-2 p-3 text-[12px]">
      {!a ? (
        <>
          <p className="text-muted">Guarde a montagem atual como A. Depois, altere a montagem e compare os resultados lado a lado.</p>
          <Botao variante="primario" disabled={ocupado} onClick={() => guardar(documentoId)}>Guardar como A</Botao>
        </>
      ) : (
        <>
          <p className="text-muted">
            A foi guardada às {new Date(a.hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.
            {igual ? " As duas montagens estão iguais." : " A coluna Agora acompanha a montagem aberta."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Botao onClick={() => guardar(documentoId)} disabled={ocupado}>Trocar A pela de agora</Botao>
            <Botao onClick={() => void voltar(documentoId)} disabled={ocupado || igual}>Voltar para A</Botao>
            <Botao onClick={() => esquecer(documentoId)} disabled={ocupado}>Esquecer A</Botao>
          </div>
          {doc?.erro && <p role="alert" className="text-err">{doc.erro}</p>}
          {consulta.isPending ? <p role="status" className="text-muted">Comparando as montagens…</p>
            : consulta.isError ? (
              <div className="space-y-1">
                <p role="alert" className="text-err">{consulta.error.message}</p>
                <Botao onClick={() => void consulta.refetch()}>Tentar novamente</Botao>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Comparação A/B" className="w-full">
                  <thead><tr>
                    {["Item", "A", "Agora", "Diferença"].map((h) =>
                      <th scope="col" key={h} className="px-2.5 py-1 text-left">{h}</th>,
                    )}
                  </tr></thead>
                  <tbody>{consulta.data.linhas.map((l, i) => (
                    <tr key={i}>
                      <th scope="row" className={`${celula} font-medium`}>{l.rotulo}</th>
                      <td className={celula}>{l.a}</td>
                      <td className={celula}>{l.b}</td>
                      <td className={celula}>{l.diferenca}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
        </>
      )}
    </section>
  )
}
