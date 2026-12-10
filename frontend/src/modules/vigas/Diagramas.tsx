/**
 * Os diagramas da barra, um embaixo do outro e na mesma escala de x da prancheta: a linha do mouse
 * atravessa tudo e lê o valor de cada diagrama naquele x. Cada um marca o maior e o menor valor.
 * Um clique fixa a consulta da seção naquele x.
 */
import { useRef, type ReactNode } from "react"

import { cx } from "@/components/ui"

import { escalaX } from "./Prancheta"
import { fmt, valorNaSerie, type SerieDoDiagrama } from "./lib/viga"

export interface DefinicaoDoDiagrama {
  id: string
  titulo: string
  unidade: string
  serie: SerieDoDiagrama
  cor: string
  /** Segunda série no mesmo gráfico (σ inferior junto da superior). */
  serie2?: SerieDoDiagrama
  cor2?: string
}

export const DIAGRAMAS: DefinicaoDoDiagrama[] = [
  { id: "V", titulo: "Cortante V", unidade: "kN", serie: "V_kN", cor: "#2563eb" },
  { id: "M", titulo: "Momento fletor M", unidade: "kN·m", serie: "M_kNm", cor: "#dc2626" },
  { id: "flecha", titulo: "Flecha v (linha elástica)", unidade: "mm", serie: "flecha_mm", cor: "#7c3aed" },
  { id: "rotacao", titulo: "Rotação θ", unidade: "mrad", serie: "rotacao_mrad", cor: "#9333ea" },
  { id: "N", titulo: "Esforço normal N", unidade: "kN", serie: "N_kN", cor: "#0f766e" },
  { id: "T", titulo: "Torque T", unidade: "kN·m", serie: "T_kNm", cor: "#ea580c" },
  { id: "sigma", titulo: "Tensão normal σ (sup. e inf.)", unidade: "MPa", serie: "sigma_sup_MPa", cor: "#0891b2", serie2: "sigma_inf_MPa", cor2: "#0e7490" },
  { id: "vm", titulo: "von Mises", unidade: "MPa", serie: "von_mises_MPa", cor: "#be123c" },
]

const ALTURA = 132
const TOPO = 30
const BASE = 10

export function Diagrama({ id, titulo, unidade, cor, cor2, xs, ys, ys2, largura, L, cursorX, fixado, inverter, aoCursor, aoFixar }: {
  id: string; titulo: string; unidade: string; cor: string; cor2?: string; xs: number[]; ys: number[]; ys2?: number[]
  largura: number; L: number; cursorX: number | null; fixado: number | null
  inverter?: boolean; aoCursor: (x: number | null) => void; aoFixar: (x: number) => void
}) {
  const def = { id, titulo, unidade, cor, cor2 }
  const { px, xDe } = escalaX(largura, L)
  const svg = useRef<SVGSVGElement>(null)
  const series = [ys, ...(ys2 ? [ys2] : [])]
  const todos = series.flat()
  let min = Math.min(0, ...todos), max = Math.max(0, ...todos)
  if (max - min < 1e-12) { max += 1; min -= 1 }
  const folga = (max - min) * 0.08
  min -= folga; max += folga
  const sinal = inverter ? -1 : 1
  const py = (v: number) => {
    const t = (sinal * v - (inverter ? -max : min)) / (max - min)
    return ALTURA - BASE - t * (ALTURA - TOPO - BASE)
  }
  const zero = py(0)
  const caminho = (ys: number[]) => xs.map((x, k) => `${k ? "L" : "M"}${px(x).toFixed(1)},${py(ys[k]!).toFixed(1)}`).join(" ")
  const area = (ys: number[]) => `${caminho(ys)} L${px(xs[xs.length - 1]!).toFixed(1)},${zero} L${px(xs[0]!).toFixed(1)},${zero} Z`
  const principal = ys
  // O maior e o menor de todas as séries (na envoltória, o máximo da cheia e o mínimo da tracejada).
  let maior = { v: -Infinity, k: 0, j: 0 }, menor = { v: Infinity, k: 0, j: 0 }
  series.forEach((s, j) => s.forEach((v, k) => {
    if (v > maior.v) maior = { v, k, j }
    if (v < menor.v) menor = { v, k, j }
  }))
  const escala = Math.max(Math.abs(max), Math.abs(min))
  const marcas: ReactNode[] = []
  for (const [p, cima] of [[maior, true], [menor, false]] as const) {
    if (!Number.isFinite(p.v) || Math.abs(p.v) < 1e-9 * escala) continue
    if (!cima && Math.abs(menor.v - maior.v) < 1e-9 * escala) continue
    const x = px(xs[p.k]!), y = py(p.v)
    const acima = inverter ? !cima : cima
    const corDaMarca = p.j ? def.cor2 ?? def.cor : def.cor
    marcas.push(
      <g key={cima ? "max" : "min"} data-testid={`${cima ? "maximo" : "minimo"}-${def.id}`}>
        <circle cx={x} cy={y} r={2.5} fill={corDaMarca} />
        <text x={Math.min(Math.max(x, 40), largura - 40)} y={acima ? Math.max(y - 5, TOPO - 4) : Math.min(y + 13, ALTURA - 1)} fontSize={10.5}
          textAnchor="middle" fill={corDaMarca} fontWeight={600}>{fmt(p.v)}</text>
      </g>,
    )
  }
  function mover(e: React.PointerEvent<SVGSVGElement>) {
    const caixa = svg.current!.getBoundingClientRect()
    const x = xDe(e.clientX - caixa.left)
    aoCursor(x >= 0 && x <= L ? x : null)
  }
  const leitura = cursorX != null ? valorNaSerie(xs, ys, cursorX) : null
  const leitura2 = cursorX != null && ys2 ? valorNaSerie(xs, ys2, cursorX) : null
  return (
    <div className="relative" data-testid={`grafico-${def.id}`}>
      <svg ref={svg} width={largura} height={ALTURA} onPointerMove={mover} onPointerLeave={() => aoCursor(null)}
        onClick={(e) => {
          const caixa = svg.current!.getBoundingClientRect()
          const x = xDe(e.clientX - caixa.left)
          if (x >= 0 && x <= L) aoFixar(x)
        }} className="cursor-crosshair">
        <line x1={px(0)} y1={zero} x2={px(L)} y2={zero} stroke="var(--color-muted)" strokeWidth={0.8} />
        <path d={area(principal)} fill={def.cor} opacity={0.14} />
        <path d={caminho(principal)} fill="none" stroke={def.cor} strokeWidth={1.8} />
        {ys2 && <path d={caminho(ys2)} fill="none" stroke={def.cor2} strokeWidth={1.4} strokeDasharray="5 3" />}
        {marcas}
        <text x={6} y={13} fontSize={11} fill="var(--color-text)" fontWeight={600}>
          {def.titulo} <tspan fill="var(--color-muted)" fontWeight={400}>({def.unidade})</tspan>
        </text>
        <text x={MARGEM_TEXTO} y={zero + 3.5} fontSize={9.5} fill="var(--color-muted)" textAnchor="end">0</text>
        {fixado != null && <line x1={px(fixado)} y1={TOPO - 4} x2={px(fixado)} y2={ALTURA - 2} stroke="var(--color-accent)" strokeWidth={1.4} />}
        {cursorX != null && leitura != null && (
          <g pointerEvents="none">
            <line x1={px(cursorX)} y1={TOPO - 4} x2={px(cursorX)} y2={ALTURA - 2} stroke="var(--color-accent)" strokeWidth={1} opacity={0.5} />
            <circle cx={px(cursorX)} cy={py(leitura)} r={3} fill="var(--color-accent)" />
            <rect x={leituraX(px(cursorX), largura) - 3} y={2} width={150} height={15} rx={3} fill="var(--color-panel)" opacity={0.92} />
            <text x={leituraX(px(cursorX), largura)} y={13} fontSize={10.5} fill="var(--color-text)">
              x {fmt(cursorX, 3)} m: {fmt(leitura)}{leitura2 != null ? ` / ${fmt(leitura2)}` : ""} {def.unidade}
            </text>
          </g>
        )}
      </svg>
    </div>
  )
}

const MARGEM_TEXTO = 58
const leituraX = (x: number, largura: number) => (x + 156 > largura ? x - 156 : x + 8)

/** Os botões que ligam e desligam cada diagrama. */
export function EscolhaDosDiagramas({ ligados, aoTrocar }: { ligados: string[]; aoTrocar: (id: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1 text-[11.5px]" data-testid="escolha-dos-diagramas">
      <span className="mr-1 text-muted">Diagramas:</span>
      {DIAGRAMAS.map((d) => (
        <button key={d.id} type="button" onClick={() => aoTrocar(d.id)} data-testid={`diagrama-${d.id}`}
          className={cx("rounded-full border px-2 py-0.5", ligados.includes(d.id) ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-text")}>
          {d.titulo.split(" (")[0]}
        </button>
      ))}
    </div>
  )
}
