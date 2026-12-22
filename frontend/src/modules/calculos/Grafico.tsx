/**
 * As curvas de um estudo: o resultado contra um dado, uma curva para cada valor do outro. As cores vão do
 * azul apagado ao forte na ordem dos valores, cada curva leva o nome na ponta, e o ponto do caderno aparece.
 */
import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react"
import { useTranslation } from "react-i18next"

import { cx } from "@/components/ui"
import { casasJuntas, escreverNumero } from "@/lib/calculo/escrever"
import { passoRedondo, type Curvas, type Matriz } from "@/lib/calculo/estudo"
import { textoDaUnidade, type Unidade } from "@/lib/calculo/unidades"

import { useEscrita } from "./comum"
import { casasDoEixo, type Lugar } from "./Matriz"

export function useLargura<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [largura, medir] = useState(0)
  useLayoutEffect(() => {
    const e = ref.current
    if (!e) return
    medir(e.clientWidth)
    const olho = new ResizeObserver(() => medir(e.clientWidth))
    olho.observe(e)
    return () => olho.disconnect()
  }, [])
  return [ref, largura]
}

/** Marcas redondas dentro da faixa. */
export function marcas(de: number, ate: number, quantas: number): number[] {
  if (!(ate > de)) return [de]
  const passo = passoRedondo((ate - de) / Math.max(1, quantas)), inicio = Math.ceil(de / passo - 1e-9)
  return Array.from({ length: Math.floor(ate / passo + 1e-9) - inicio + 1 }, (_, i) => Number(((inicio + i) * passo).toPrecision(12)))
}
/** O que o eixo mostra. Com um limite, as curvas que passam muito dele saem por cima: o que importa é perto dele. */
export function faixaDoEixo(valores: readonly number[], limites: readonly number[]): [number, number] {
  let a = Math.min(...valores), b = Math.max(...valores)
  if (limites.length) {
    const teto = Math.max(...limites)
    a = Math.min(a, ...limites)
    b = teto > 0 && b > teto * 3 ? teto * 3 : Math.max(b, teto)
  }
  if (a > 0 && a < b * 0.4) a = 0
  if (b < 0 && b > a * 0.4) b = 0
  if (a === b) return a === 0 ? [0, 1] : [a - Math.abs(a) * 0.1, b + Math.abs(b) * 0.1]
  const folga = (b - a) * 0.05
  return [a === 0 ? 0 : a - folga, b === 0 ? 0 : b + folga]
}
const corDaCurva = (i: number, quantas: number) => (quantas === 1 ? "var(--curva-3)" : `var(--curva-${Math.round((i * 5) / (quantas - 1)) + 1})`)

/** Afasta os nomes que cairiam um em cima do outro, sem trocar a ordem. */
export function afastar(ys: readonly number[], vao: number, de: number, ate: number): number[] {
  const ordem = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y)
  for (let k = 1; k < ordem.length; k++) ordem[k]!.y = Math.max(ordem[k]!.y, ordem[k - 1]!.y + vao)
  const sobra = (ordem.at(-1)?.y ?? 0) - ate
  if (sobra > 0) for (let k = ordem.length - 1; k >= 0; k--) ordem[k]!.y = Math.min(ordem[k]!.y, k === ordem.length - 1 ? ate : ordem[k + 1]!.y - vao)
  const saida = [...ys]
  for (const { y, i } of ordem) saida[i] = Math.max(de, y)
  return saida
}

export function Grafico({ curvas: c, matriz: m, colunas, nomes, limite, apontado, apontar, usar, altura = 300 }: {
  curvas: Curvas; matriz: Matriz; /** A coluna da matriz de cada curva. */ colunas: readonly number[]
  nomes: { linha: string; unidadeDaLinha: Unidade; coluna?: string; unidadeDaColuna?: Unidade; resultado: string }; /** O limite por extenso, para o nome da linha dele. */ limite?: string
  apontado: Lugar | null; apontar: (l: Lugar | null) => void; usar: (l: Lugar) => void; altura?: number
}) {
  const { t } = useTranslation(), escrita = useEscrita(), corte = useId(), [caixa, largura] = useLargura<HTMLDivElement>()
  const numeros = c.curvas.flatMap((k) => k.valores.filter((v): v is number => v !== null)), limites = c.limites.flat().filter((v): v is number => v !== null)
  if (!numeros.length) return null
  const [yde, yate] = faixaDoEixo(numeros, limites), xs = c.x, [xde, xate] = [xs[0]!, xs.at(-1)!]
  const naVertical = marcas(yde, yate, Math.max(3, Math.round(altura / 60))), dinheiro = Object.values(m.u.moeda).some((n) => n > 0), casasY = casasDoEixo(naVertical), casasX = casasDoEixo(m.linhas), casasC = casasDoEixo(m.colunas), casasV = casasJuntas(m.valores.flat(), dinheiro)
  const rotulosY = naVertical.map((v) => escreverNumero(v, escrita, casasY)), varias = c.curvas.length > 1
  const nomeDaSerie = (v: number | null) => (v === null ? "" : escreverNumero(v, escrita, casasC))
  const margem = { esq: Math.max(...rotulosY.map((r) => r.length)) * 7 + 14, dir: varias || limite ? Math.max(...(varias ? c.curvas.map((k) => nomeDaSerie(k.coluna).length) : []), limite?.length ?? 0, 2) * 6.8 + 18 : 14, cima: 24, baixo: 38 }
  const w = Math.max(0, largura - margem.esq - margem.dir), h = altura - margem.cima - margem.baixo
  const x = (v: number) => margem.esq + (xate === xde ? 0.5 : (v - xde) / (xate - xde)) * w, y = (v: number) => margem.cima + (1 - (v - yde) / (yate - yde)) * h
  const caminho = (valores: readonly (number | null)[]) => valores.map((v, i) => (v === null ? "" : `${valores[i - 1] == null ? "M" : "L"}${x(xs[i]!).toFixed(1)} ${Math.max(-4000, Math.min(4000, y(v))).toFixed(1)}`)).join("")
  const uni = (u?: Unidade) => (u ? textoDaUnidade(u) : ""), comUnidade = (nome: string, u?: Unidade) => (uni(u) ? `${nome} (${uni(u)})` : nome)
  // O nome na ponta; a curva que sai por cima leva o nome onde ela sai.
  const pontas = c.curvas.map((k) => {
    const ultimo = k.valores.findLastIndex((v) => v !== null), v = k.valores[ultimo] ?? null
    const sai = v !== null && v > yate ? k.valores.findIndex((q) => q !== null && q > yate) : -1
    return { v, fora: sai >= 0 ? x(xs[sai]!) : null, y: v === null ? 0 : y(v) }
  })
  const fimDoLimite = limite && c.limites.length === 1 ? c.limites[0]!.at(-1) ?? null : null, limiteNaPonta = fimDoLimite !== null && fimDoLimite >= yde && fimDoLimite <= yate
  const naPonta = pontas.flatMap((p, i) => (varias && p.v !== null && p.fora === null ? [i] : []))
  const lugares = afastar([...naPonta.map((i) => pontas[i]!.y), ...(limiteNaPonta ? [y(fimDoLimite)] : [])], 14, margem.cima + 4, margem.cima + h), arrumadas = lugares.slice(0, naPonta.length), doLimite = lugares[naPonta.length]
  const daCurva = (j: number) => colunas.indexOf(j), atual = m.agora && daCurva(m.agora[1])
  const lugar = apontado && daCurva(apontado[1]) >= 0 ? apontado : null, emFoco = lugar ? daCurva(lugar[1]) : atual ?? -1
  const passar = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top
    const i = m.linhas.reduce((melhor, v, k) => (Math.abs(x(v) - px) < Math.abs(x(m.linhas[melhor]!) - px) ? k : melhor), 0)
    const j = colunas.reduce((melhor, k) => { const longe = (q: number) => { const v = m.valores[i]?.[q]; return v == null ? Infinity : Math.abs(Math.max(margem.cima, y(v)) - py) }; return longe(k) < longe(melhor) ? k : melhor }, colunas[0]!)
    if (apontado?.[0] !== i || apontado[1] !== j) apontar([i, j])
  }
  const linhaApontada = lugar ? m.linhas[lugar[0]]! : null, dicaX = linhaApontada === null ? 0 : x(linhaApontada)
  return <div ref={caixa} className="relative" data-testid="grafico">
    {largura > 0 && <svg width={largura} height={altura} role="img" aria-label={t("calc.chartOf", { nome: nomes.resultado, dado: nomes.linha })} className="block touch-pan-y select-none"
      onPointerMove={passar} onPointerLeave={() => apontar(null)} onClick={() => { if (lugar && m.valores[lugar[0]]?.[lugar[1]] != null) usar(lugar) }}>
      <defs><clipPath id={corte}><rect x={margem.esq} y={margem.cima} width={w} height={h} /></clipPath></defs>
      <text x={4} y={12} className="fill-muted text-[11.5px]">{comUnidade(nomes.resultado, m.u)}</text>
      {varias && <text x={largura - 4} y={12} textAnchor="end" className="fill-muted text-[11.5px]">{comUnidade(nomes.coluna ?? "", nomes.unidadeDaColuna)}</text>}
      {naVertical.map((v, i) => <g key={v}><line x1={margem.esq} x2={margem.esq + w} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--line)" : "var(--grid)"} /><text x={margem.esq - 8} y={y(v) + 4} textAnchor="end" className="fill-muted text-[11.5px] tabular-nums">{rotulosY[i]}</text></g>)}
      <line x1={margem.esq} x2={margem.esq + w} y1={margem.cima + h} y2={margem.cima + h} stroke="var(--line)" />
      {marcas(xde, xate, Math.max(2, Math.round(w / 90))).map((v, _, todas) => <text key={v} x={x(v)} y={margem.cima + h + 16} textAnchor="middle" className="fill-muted text-[11.5px] tabular-nums">{escreverNumero(v, escrita, casasDoEixo(todas))}</text>)}
      <text x={margem.esq + w / 2} y={altura - 5} textAnchor="middle" className="fill-muted text-[11.5px]">{comUnidade(nomes.linha, nomes.unidadeDaLinha)}</text>
      <g clipPath={`url(#${corte})`}>
        {c.limites.map((l, i) => <path key={i} d={caminho(l)} fill="none" stroke="var(--text)" strokeOpacity={0.75} strokeWidth={1.5} strokeDasharray="6 4" />)}
        {c.curvas.map((k, i) => <path key={i} d={caminho(k.valores)} fill="none" stroke={corDaCurva(i, c.curvas.length)} strokeWidth={i === emFoco ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" />)}
        {linhaApontada !== null && <line x1={dicaX} x2={dicaX} y1={margem.cima} y2={margem.cima + h} stroke="var(--muted)" strokeWidth={1} />}
      </g>
      {limiteNaPonta && <g>{Math.abs(doLimite! - y(fimDoLimite)) > 3 && <path d={`M${margem.esq + w + 1} ${y(fimDoLimite)}L${margem.esq + w + 7} ${doLimite}`} stroke="var(--text)" strokeOpacity={0.6} fill="none" />}
        <text x={margem.esq + w + 9} y={doLimite! + 4} className="fill-text text-[11.5px]">{limite}</text></g>}
      {pontas.map((p, i) => p.fora !== null && varias && <text key={i} x={Math.min(p.fora, margem.esq + w - 4)} y={margem.cima - 4} textAnchor="middle" className={cx("text-[11.5px] tabular-nums", i === emFoco ? "fill-text font-semibold" : "fill-muted")}>{nomeDaSerie(c.curvas[i]!.coluna)}</text>)}
      {naPonta.map((i, k) => <g key={i}>
        {Math.abs(arrumadas[k]! - pontas[i]!.y) > 3 && <path d={`M${margem.esq + w + 1} ${pontas[i]!.y}L${margem.esq + w + 7} ${arrumadas[k]}`} stroke="var(--muted)" strokeOpacity={0.6} fill="none" />}
        <text x={margem.esq + w + 9} y={arrumadas[k]! + 4} className={cx("text-[11.5px] tabular-nums", i === emFoco ? "fill-text font-semibold" : "fill-muted")}>{nomeDaSerie(c.curvas[i]!.coluna)}</text></g>)}
      {m.agora && atual !== null && atual >= 0 && (() => { const v = m.valores[m.agora[0]]![m.agora[1]]; return v == null || v > yate || v < yde ? null : <circle data-testid="ponto-de-agora" cx={x(m.linhas[m.agora[0]]!)} cy={y(v)} r={5.5} fill="var(--text)" stroke="var(--panel)" strokeWidth={2} /> })()}
      {lugar && (() => { const v = m.valores[lugar[0]]![lugar[1]]; return v == null || v > yate || v < yde ? null : <circle cx={dicaX} cy={y(v)} r={5} fill={corDaCurva(emFoco, c.curvas.length)} stroke="var(--text)" strokeWidth={2} /> })()}
    </svg>}
    {lugar && linhaApontada !== null && <div className={cx("pointer-events-none absolute z-10 rounded-md border border-line bg-panel/95 px-2.5 py-2 text-[12px] whitespace-nowrap shadow-xl")}
      style={{ top: margem.cima + 4, ...(dicaX > margem.esq + w / 2 ? { right: largura - dicaX + 12 } : { left: dicaX + 12 }) }}>
      <p className="mb-1 text-muted">{nomes.linha} = {escreverNumero(linhaApontada, escrita, casasX)} {uni(nomes.unidadeDaLinha)}</p>
      <ul className="space-y-0.5">{[...c.curvas.keys()].reverse().map((i) => { const v = m.valores[lugar[0]]?.[colunas[i]!] ?? null; return <li key={i} className={cx("flex items-center gap-2 tabular-nums", i === emFoco ? "" : "opacity-75")}>
        <i aria-hidden className="h-[3px] w-3 rounded-full" style={{ background: corDaCurva(i, c.curvas.length) }} /><strong className="min-w-14 text-right">{v === null ? "—" : escreverNumero(v, escrita, casasV)}</strong>{varias && <span className="text-muted">{nomeDaSerie(c.curvas[i]!.coluna)} {uni(nomes.unidadeDaColuna)}</span>}</li> })}</ul>
    </div>}
  </div>
}
