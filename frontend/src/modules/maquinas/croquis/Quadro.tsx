/**
 * O croqui na tela: o desenho em SVG e, por cima dele, as letras em tamanho de texto. A que é medida do
 * caso é uma etiqueta com o valor de agora; clicar nela abre a edição.
 */
import { ComIndice } from "@/modules/inicio/pecas"
import { cx } from "@/components/ui"
import { traduzir as t } from "@/idioma"
import type { Projetos } from "@/modules/plataforma/projeto-consultas"

import { texto, type Entrada } from "../comum"
import { CROQUIS } from "./index"
import { ALTURA, LARGURA, type Geometria, type Letra } from "./tipos"

export type CotaDoCaso = Projetos["CotaMaquina"]
export const identidade = (c: Pick<CotaDoCaso, "campo" | "linha" | "coluna">) => (c.linha == null ? c.campo : `${c.campo}|${c.linha}|${c.coluna}`)
/** Os campos que já aparecem no desenho deste caso. */
export const camposDoCroqui = (id: string, valores: Entrada, geometria?: Geometria | null) => new Set(CROQUIS[id]?.letras({ v: valores, g: geometria }).flatMap((l) => (l.campo ? [l.campo] : [])))
/** A letra como se escreve: palavra pela chave de tradução, e o resto como está. */
export const nomeDaLetra = (letra: string) => (letra.startsWith("machines.") ? t(letra) : letra)

const LADO = { e: "", m: "-translate-x-1/2", d: "-translate-x-full" }

/** O valor digitado agora, sem esperar a volta do servidor. */
function valorDeAgora(c: CotaDoCaso, valores: Entrada): number {
  const linhas = valores[c.campo], v = c.linha == null ? linhas : Array.isArray(linhas) ? (linhas[c.linha] as Entrada | undefined)?.[c.coluna ?? ""] : undefined
  return typeof v === "number" ? v : c.valor
}

function Etiqueta({ letra, cota, valor, ativa, escolher }: { letra: Letra; cota?: CotaDoCaso; valor: number; ativa: boolean; escolher: (c: CotaDoCaso) => void }) {
  const lugar = { left: `${(letra.em[0] / LARGURA) * 100}%`, top: `${(letra.em[1] / ALTURA) * 100}%` }
  const nome = nomeDaLetra(letra.letra), cor = letra.tom === "carga" ? "text-[var(--carga)]" : "text-muted"
  if (!cota) {
    return <span style={lugar} data-letra={letra.letra}
      className={cx("pointer-events-none absolute -translate-y-1/2 whitespace-nowrap rounded bg-[var(--papel)]/70 px-1 text-[13px]", LADO[letra.lado],
        letra.tom === "nota" ? "text-[11.5px] text-muted" : cx("font-semibold italic", cor))}><ComIndice texto={nome} /></span>
  }
  return <button type="button" style={lugar} data-cota={identidade(cota)} title={t(cota.nome)} aria-pressed={ativa} onClick={() => escolher(cota)}
    className={cx("absolute flex h-6 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-md border px-1.5 text-[12.5px] shadow-sm outline-none",
      "hover:border-accent focus-visible:ring-1 focus-visible:ring-accent", LADO[letra.lado], ativa ? "border-accent bg-accent-soft" : "border-line bg-panel")}>
    <span className={cx("font-semibold italic", cor)}><ComIndice texto={nome} /></span>
    <span className="font-semibold tabular-nums">{texto(valor)}</span>{cota.unidade && <span className="-ml-0.5 text-[11.5px] text-muted">{cota.unidade}</span>}
  </button>
}

export function QuadroDoCroqui({ id, valores, geometria, cotas, foco, escolher }: {
  id: string; valores: Entrada; geometria?: Geometria | null; cotas: readonly CotaDoCaso[]; foco: string; escolher: (c: CotaDoCaso) => void
}) {
  const croqui = CROQUIS[id]
  if (!croqui) return null
  const dados = { v: valores, g: geometria }, porCampo = new Map(cotas.map((c) => [identidade(c), c]))
  return <div data-testid="croqui-maquina" className="overflow-x-auto overflow-y-hidden rounded-lg border border-line bg-bg px-3 py-2 [--cor:var(--warn)] [--papel:var(--bg)]"
    style={{ backgroundImage: "radial-gradient(var(--grid) 1px, transparent 1px)", backgroundSize: "18px 18px" }}>
    <div className="relative mx-auto aspect-[2/1] w-full max-w-[min(100%,calc((66vh-322px)*2))] min-w-[34rem]">
      <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} className="absolute inset-0 size-full overflow-visible" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {croqui.desenho(dados)}
      </svg>
      {croqui.letras(dados).map((l, i) => {
        const cota = l.campo ? porCampo.get(l.campo) : undefined
        return <Etiqueta key={l.campo ?? `${l.letra}-${i}`} letra={l} cota={cota} valor={cota ? valorDeAgora(cota, valores) : 0} ativa={!!l.campo && l.campo === foco} escolher={escolher} />
      })}
    </div>
  </div>
}
