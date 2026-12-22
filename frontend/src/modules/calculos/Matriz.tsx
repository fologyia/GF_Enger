/**
 * A matriz de um estudo: um resultado para cada combinação de dois dados. A cor diz o tamanho do número ou,
 * com um limite, o que atende. O anel marca onde o caderno está, e um clique leva o caderno para a célula.
 */
import { Check, X } from "lucide-react"
import { useRef, type KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { casasJuntas, escreverNumero } from "@/lib/calculo/escrever"
import type { Matriz } from "@/lib/calculo/estudo"
import { textoDaUnidade, type Unidade } from "@/lib/calculo/unidades"

import { useEscrita } from "./comum"

export type Lugar = readonly [linha: number, coluna: number]

const dinheiro = (u: Unidade) => Object.values(u.moeda).some((n) => n > 0)
/** De 0 a 1 na faixa da matriz. Quando os números vão longe um do outro, a cor anda por vezes, e não por soma. */
export function tamanhoNaFaixa(v: number, menor: number, maior: number): number {
  if (maior <= menor) return 0.5
  return menor > 0 && maior / menor > 25 ? Math.log(v / menor) / Math.log(maior / menor) : (v - menor) / (maior - menor)
}
export function corDaCelula(m: Matriz, i: number, j: number): string {
  const v = m.valores[i]?.[j] ?? null, passa = m.passa[i]?.[j] ?? null, teto = m.limites[i]?.[j] ?? null
  if (v === null) return "transparent"
  const pintar = (cor: string, quanto: number) => `color-mix(in oklab, var(${cor}) ${Math.round(quanto)}%, var(--panel))`
  if (passa === null || teto === null) return m.menor === null || m.maior === null ? "transparent" : pintar("--accent", 5 + 55 * tamanhoNaFaixa(v, m.menor, m.maior))
  // Quanto mais perto do limite, mais forte o verde; quanto mais longe dele, mais forte o vermelho.
  const uso = teto === 0 ? 1 : Math.min(Math.abs(v / teto), Math.abs(teto / v) || 0)
  return passa ? pintar("--ok", 12 + 26 * uso) : pintar("--err", 14 + 26 * (1 - uso))
}

/** Os valores de um eixo, com as mesmas casas. */
export const casasDoEixo = (valores: readonly (number | null)[]) => {
  for (let casas = 0; casas < 6; casas++) if (valores.every((v) => v === null || Math.abs(v * 10 ** casas - Math.round(v * 10 ** casas)) < 1e-6 * Math.max(1, Math.abs(v * 10 ** casas)))) return casas
  return casasJuntas(valores)
}

export function TabelaDaMatriz({ matriz: m, nomes, apontado, apontar, usar }: {
  matriz: Matriz; nomes: { linha: string; unidadeDaLinha: Unidade; coluna?: string; unidadeDaColuna?: Unidade; resultado: string }
  apontado: Lugar | null; apontar: (l: Lugar | null) => void; usar: (l: Lugar) => void
}) {
  const { t } = useTranslation(), escrita = useEscrita(), corpo = useRef<HTMLTableSectionElement>(null)
  const casas = casasJuntas(m.valores.flat(), dinheiro(m.u)), casasL = casasDoEixo(m.linhas), casasC = casasDoEixo(m.colunas)
  const naLinha = apontado?.[0] ?? m.agora?.[0], naColuna = apontado?.[1] ?? m.agora?.[1]
  const comUnidade = (nome: string, u?: Unidade) => { const texto = u ? textoDaUnidade(u) : ""; return texto ? `${nome} (${texto})` : nome }
  const andar = (e: KeyboardEvent, i: number, j: number) => {
    const passo = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!passo) return
    e.preventDefault()
    corpo.current?.querySelector<HTMLElement>(`[data-celula="${i + passo[0]}-${j + passo[1]}"]`)?.focus()
  }
  /** O risco entre o que atende e o que não atende: a leitura não depende da cor. */
  const divisa = (i: number, j: number) => {
    const aqui = m.passa[i]?.[j], sombra: string[] = []
    if (aqui === null || aqui === undefined) return undefined
    if (j > 0 && m.passa[i]?.[j - 1] === !aqui) sombra.push("-2px 0 0 var(--text)")
    if (i > 0 && m.passa[i - 1]?.[j] === !aqui) sombra.push("0 -2px 0 var(--text)")
    return sombra.length ? sombra.join(", ") : undefined
  }
  const foco = apontado ?? m.agora ?? [0, 0]
  return <div className="overflow-x-auto" onPointerLeave={() => apontar(null)}>
    <table className="w-full border-separate border-spacing-[2px] text-[13px] tabular-nums" data-testid="matriz">
      <caption className="sr-only">{t("calc.matrixOf", { nome: nomes.resultado })}</caption>
      <thead>
        {nomes.coluna && <tr><td /><th scope="colgroup" colSpan={m.colunas.length} className="pb-0.5 text-center text-[12px] font-medium text-muted">{comUnidade(nomes.coluna, nomes.unidadeDaColuna)}</th></tr>}
        <tr>
          <th scope="col" className="w-px px-2 pb-1 text-left text-[12px] font-medium whitespace-nowrap text-muted">{comUnidade(nomes.linha, nomes.unidadeDaLinha)}</th>
          {m.colunas.map((c, j) => <th key={j} scope="col" className={cx("px-2 pb-1 text-right font-medium whitespace-nowrap", j === naColuna && nomes.coluna ? "text-text" : "text-muted")}>
            {c === null ? comUnidade(nomes.resultado, m.u) : escreverNumero(c, escrita, casasC)}</th>)}
        </tr>
      </thead>
      <tbody ref={corpo}>
        {m.linhas.map((l, i) => <tr key={i}>
          <th scope="row" className={cx("px-2 text-right font-medium whitespace-nowrap", i === naLinha ? "text-text" : "text-muted")}>{escreverNumero(l, escrita, casasL)}</th>
          {m.colunas.map((_, j) => {
            const v = m.valores[i]![j]!, passa = m.passa[i]![j]!, agora = m.agora?.[0] === i && m.agora[1] === j
            return <td key={j} className="p-0">
              <button type="button" data-celula={`${i}-${j}`} data-agora={agora || undefined} data-passa={passa ?? undefined} tabIndex={foco[0] === i && foco[1] === j ? 0 : -1} disabled={v === null}
                aria-label={t("calc.cell", { valor: v === null ? "—" : escreverNumero(v, escrita, casas), linha: escreverNumero(l, escrita, casasL), coluna: m.colunas[j] === null ? "" : escreverNumero(m.colunas[j]!, escrita, casasC) })}
                onPointerEnter={() => apontar([i, j])} onFocus={() => apontar([i, j])} onBlur={() => apontar(null)} onClick={() => usar([i, j])} onKeyDown={(e) => andar(e, i, j)}
                className={cx("block h-[29px] w-full min-w-15 rounded-[3px] px-2 text-right outline-offset-[-2px] hover:outline-2 hover:outline-text/70 focus-visible:outline-2 focus-visible:outline-text disabled:cursor-default",
                  agora && "font-bold outline-2 outline-text", passa === false && !agora && "text-text/75")}
                style={{ background: corDaCelula(m, i, j), boxShadow: divisa(i, j) }}>{v === null ? "—" : escreverNumero(v, escrita, casas)}</button>
            </td>
          })}
        </tr>)}
      </tbody>
    </table>
  </div>
}

/** O que as cores querem dizer: a faixa de valores ou quantas combinações atendem. */
export function LegendaDaMatriz({ matriz: m }: { matriz: Matriz }) {
  const { t } = useTranslation(), escrita = useEscrita()
  const julgadas = m.passa.flat().filter((p) => p !== null), sim = julgadas.filter(Boolean).length
  if (julgadas.length) return <span className="flex items-center gap-3 text-[12px] text-muted">
    <span className="flex items-center gap-1.5"><i aria-hidden className="grid size-4 place-items-center rounded-[3px] text-ok" style={{ background: "color-mix(in oklab, var(--ok) 30%, var(--panel))" }}><Check size={11} strokeWidth={3} /></i>{t("calc.passing", { quantas: sim, total: julgadas.length })}</span>
    {sim < julgadas.length && <span className="flex items-center gap-1.5"><i aria-hidden className="grid size-4 place-items-center rounded-[3px] text-err" style={{ background: "color-mix(in oklab, var(--err) 30%, var(--panel))" }}><X size={11} strokeWidth={3} /></i>{t("calc.failing", { quantas: julgadas.length - sim })}</span>}
  </span>
  if (m.menor === null || m.maior === null) return null
  const casas = casasJuntas([m.menor, m.maior], dinheiro(m.u))
  return <span className="flex items-center gap-2 text-[12px] text-muted tabular-nums">{escreverNumero(m.menor, escrita, casas)}
    <i aria-hidden className="h-2 w-24 rounded-full" style={{ background: "linear-gradient(to right, color-mix(in oklab, var(--accent) 5%, var(--panel)), color-mix(in oklab, var(--accent) 60%, var(--panel)))" }} />{escreverNumero(m.maior, escrita, casas)}</span>
}

/** Só as cores, para um cartão: a forma do estudo de relance. */
export function MiniMatriz({ matriz: m, className }: { matriz: Matriz; className?: string }) {
  return <span aria-hidden className={cx("grid gap-[2px]", className)} style={{ gridTemplateColumns: `repeat(${m.colunas.length}, minmax(0, 1fr))` }}>
    {m.linhas.flatMap((_, i) => m.colunas.map((__, j) => <i key={`${i}-${j}`} className="rounded-[2px]" style={{ background: corDaCelula(m, i, j), ...(m.agora?.[0] === i && m.agora[1] === j ? { outline: "1.5px solid var(--text)", outlineOffset: -1 } : {}) }} />))}
  </span>
}
