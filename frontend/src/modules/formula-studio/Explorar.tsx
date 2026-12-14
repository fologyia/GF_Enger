import { useQuery } from "@tanstack/react-query"
import { lazy, Suspense, useState } from "react"

import { Botao } from "@/components/ui"
import { explorarResposta } from "@/services/api"
import { parteDe } from "@/stores/formulas"
import type { EstadoDaMontagem } from "@/types/montador"

const Grafico = lazy(() => import("./GraficoDeExploracao"))
const celula = "border-t border-line px-2 py-1.5 text-left"

function variacao(fracao: number | null) {
  if (fracao === null) return "—"
  const numero = fracao * 100
  if (Math.abs(numero) < 0.05) return "0 %"
  return `${numero > 0 ? "+" : "−"}${Math.abs(numero).toFixed(1).replace(".", ",")} %`
}

export function Explorar({ documento, estado, assinatura }: {
  documento: string
  estado: EstadoDaMontagem
  assinatura: string
}) {
  const [letra, escolher] = useState("")
  const chave = ["explorar", documento, assinatura, estado.unidades]
  const consulta = useQuery({
    queryKey: chave,
    queryFn: ({ signal }) => explorarResposta(estado, null, signal, parteDe(documento)),
    staleTime: Infinity,
    retry: false,
  })
  const info = consulta.data
  const escolhida = info?.letras?.some((i) => i.chave === letra) ? letra : ""
  const varredura = useQuery({
    queryKey: [...chave, escolhida],
    queryFn: ({ signal }) => explorarResposta(estado, escolhida, signal, parteDe(documento)),
    enabled: !!escolhida,
    staleTime: Infinity,
    retry: false,
  })

  if (consulta.isPending) return <p role="status" className="p-3 text-muted">Calculando a sensibilidade e as curvas…</p>
  if (consulta.isError) return (
    <div className="space-y-2 p-3">
      <p role="alert" className="text-err">{consulta.error.message}</p>
      <Botao onClick={() => void consulta.refetch()}>Tentar novamente</Botao>
    </div>
  )
  if (!info) return null
  const pesos = info.pesos ?? []
  const passa = pesos.some((p) => p.manda_depois)
  const maior = pesos[0]
  if (!maior && !info.quase_nada?.length && !info.uso && !info.letras?.length) {
    return <p className="p-3 text-muted">A montagem não tem valores disponíveis para explorar.</p>
  }
  const carregando = <p role="status" className="text-muted">Carregando o gráfico…</p>
  return (
    <section aria-label="Explorar a resposta" className="space-y-4 p-3 text-[12px]">
      {(maior || !!info.quase_nada?.length) && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-semibold">O que mais pesa</h3>
          {maior && (
            <>
              <p>
                Pesa mais <strong>{maior.letra}</strong> ({maior.nome.toLowerCase()}).
                Com 10 % a {maior.sobe == null ? "menos" : "mais"}, {info.alvo} muda em{" "}
                <strong>{variacao(maior.sobe ?? maior.desce)}</strong>.
              </p>
              <div className="overflow-x-auto">
                <table aria-label="Sensibilidade da resposta" className="w-full whitespace-nowrap">
                  <thead>
                    <tr>
                      {["Letra", "Valor", `${info.alvo} com +10 %`, `${info.alvo} com −10 %`, ...(passa ? ["Passa a mandar"] : [])]
                        .map((h) => <th key={h} scope="col" className="px-2 text-left">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>{pesos.map((p) => (
                    <tr key={p.letra}>
                      <th scope="row" className={celula}>{p.letra}: {p.nome}</th>
                      <td className={celula}>{p.valor}</td>
                      <td className={celula}>{variacao(p.sobe)}</td>
                      <td className={celula}>{variacao(p.desce)}</td>
                      {passa && <td className={celula}>{p.manda_depois}</td>}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          <p className="text-muted">A conta é refeita com cada entrada 10 % acima e abaixo do valor atual.
            {!!info.quase_nada?.length && ` Quase não mexem na resposta: ${info.quase_nada.join(", ")}.`}
          </p>
        </div>
      )}
      {info.uso && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-semibold">Em volta da resposta</h3>
          {info.curvas_limitadas && <p className="text-muted">O gráfico mostra as oito condições mais perto do limite.</p>}
          <Suspense fallback={carregando}><Grafico dados={info.uso} titulo="Curvas de uso por condição" limite /></Suspense>
        </div>
      )}
      {!!info.letras?.length && (
        <div className="space-y-2">
          <label className="block max-w-sm">
            Ver como a resposta muda com
            <select value={escolhida} onChange={(e) => escolher(e.target.value)}
              className="block h-7 w-full rounded border border-line bg-surface px-2">
              <option value="">Escolha uma letra</option>
              {info.letras.map((i) => <option value={i.chave} key={i.chave}>{i.texto}: {i.nome}</option>)}
            </select>
          </label>
          <p className="text-muted">A varredura refaz a conta da metade ao dobro do valor preenchido.</p>
          {escolhida && (varredura.isPending ? <p role="status">Calculando a varredura…</p>
            : varredura.isError ? <p role="alert" className="text-err">{varredura.error.message}</p>
            : varredura.data?.varredura
              ? <Suspense fallback={carregando}><Grafico dados={varredura.data.varredura} titulo="Gráfico da varredura" /></Suspense>
              : <p className="text-muted">Não saiu resposta nessa faixa.</p>
          )}
        </div>
      )}
    </section>
  )
}
