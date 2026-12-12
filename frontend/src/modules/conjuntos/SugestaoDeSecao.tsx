/**
 * O pop-up da peça que não passa (U > 1): que seção da mesma família faz ela passar.
 *
 * O servidor procura entre os perfis da mesma família do catálogo (ou a mesma forma, maior), da mais leve
 * para a mais pesada, e confere cada uma resolvendo a estrutura de novo com ela. "Usar" troca a forma da peça.
 */
import { useQuery } from "@tanstack/react-query"
import { X } from "lucide-react"

import { sugerirSecao } from "@/services/api"
import type { components } from "@/types/api"

import type { Portico } from "./lib/portico"
import { COR_DA_FAIXA, NOME_DO_GOVERNANTE, faixaDaUtilizacao, textoDoUso } from "./lib/utilizacao"

type Forma = components["schemas"]["SecaoDaViga"]

const kg = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1 })

export function SugestaoDeSecao({ portico, peca, nome, esquerda, topo, aoTrocar, aoFechar }: {
  portico: Portico
  peca: string
  nome: string
  esquerda: number
  topo: number
  aoTrocar: (forma: Forma) => void
  aoFechar: () => void
}) {
  const q = useQuery({
    queryKey: ["sugestao-de-secao", peca, portico],
    queryFn: ({ signal }) => sugerirSecao({ portico: portico as components["schemas"]["Portico"], peca }, signal),
    staleTime: Infinity,
    retry: false,
  })
  const d = q.data
  return (
    <div className="absolute z-30 w-[280px] rounded border border-line bg-panel px-3 py-2 text-[12.5px] shadow-xl"
      style={{ left: esquerda, top: topo }} role="dialog" aria-label={`Seção que faz ${nome} passar`} data-testid="sugestao-de-secao"
      onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-semibold">{nome} não passa</span>
        <button type="button" onClick={aoFechar} aria-label="Fechar" className="rounded p-0.5 text-muted hover:text-text" data-testid="fechar-sugestao">
          <X size={13} />
        </button>
      </div>
      {q.isPending && <div className="text-muted" role="status">Procurando uma seção que passe…</div>}
      {q.isError && <div className="text-err">{q.error instanceof Error ? q.error.message : "Não foi possível procurar uma seção."}</div>}
      {d && (
        <>
          {d.u != null && d.governa && (
            <div className="text-muted">
              Hoje: U <b className="font-mono" style={{ color: COR_DA_FAIXA[faixaDaUtilizacao(d.u)] }}>{textoDoUso(d.u)}</b>, governa {NOME_DO_GOVERNANTE[d.governa]}
            </div>
          )}
          {d.opcoes.length > 0 ? (
            <ul className="mt-1.5 flex flex-col gap-1" data-testid="opcoes-de-secao">
              {d.opcoes.map((o, i) => (
                <li key={o.nome} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <b className={i === 0 ? "text-accent" : ""}>{o.nome}</b>
                    <span className="ml-1.5 text-[11.5px] whitespace-nowrap text-muted">
                      U <span className="font-mono" style={{ color: COR_DA_FAIXA[faixaDaUtilizacao(o.u)] }}>{textoDoUso(o.u)}</span>
                      {o.massa_kg_m != null && ` · ${kg(o.massa_kg_m)} kg/m`}
                    </span>
                  </span>
                  <button type="button" onClick={() => aoTrocar(o.forma)} data-testid={`usar-secao-${i}`}
                    className="shrink-0 rounded border border-accent/60 px-1.5 py-0.5 text-[11.5px] text-accent hover:bg-accent-soft">
                    Usar
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1 text-warn" data-testid="sem-opcao-de-secao">{d.aviso || "Nenhuma seção desta família passa."}</div>
          )}
          {d.opcoes.length > 0 && d.origem && (
            <div className="mt-1.5 text-[11px] leading-snug text-muted">
              {d.origem[0]!.toUpperCase() + d.origem.slice(1)}, em ordem de peso. Cada opção já foi conferida resolvendo a estrutura de novo.
            </div>
          )}
        </>
      )}
    </div>
  )
}
