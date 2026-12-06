/**
 * Esquema 2D do conjunto: instâncias como caixas arrastáveis, interfaces como linhas (apoio com o
 * solo desenhado embaixo), forças como setas. Nos Resultados, o valor de cada reação e o caminho
 * de carga em destaque. Arrastar só muda `esquema` — não entra na assinatura, não pede conta.
 */
import { useRef, useState } from "react"

import { cx } from "@/components/ui"

import { CAIXA, geometria, type Conjunto } from "./lib/conjunto"

interface Props {
  conjunto: Conjunto
  selecionada: string | null
  aoSelecionar: (id: string) => void
  aoMover: (id: string, esquema: [number, number]) => void
  rotulos?: Record<string, string>
  caminho?: Set<string>
}

export function Esquema({ conjunto, selecionada, aoSelecionar, aoMover, rotulos = {}, caminho }: Props) {
  const g = geometria(conjunto)
  const svg = useRef<SVGSVGElement>(null)
  type Arraste = { id: string; x0: number; y0: number; dx: number; dy: number }
  const [arraste, definirArraste] = useState<Arraste | null>(null)
  // O soltar lê o último deslocamento daqui: o estado pode estar um quadro atrás.
  const atual = useRef<Arraste | null>(null)
  const soltar = useRef<() => void>(() => {})
  soltar.current = () => {
    const a = atual.current
    atual.current = null
    definirArraste(null)
    if (!a || (!a.dx && !a.dy)) return
    const k = conjunto.instancias.findIndex((i) => i.id === a.id)
    const antes = conjunto.instancias[k]?.esquema ?? [k * 160, 0]
    aoMover(a.id, [antes[0] + a.dx / g.escala[0], antes[1] - a.dy / g.escala[1]])
  }

  /** Da tela para o viewBox (leva em conta o enquadramento com sobra dos lados). */
  function ponto(clientX: number, clientY: number) {
    const m = svg.current?.getScreenCTM()
    if (!m) return { x: clientX, y: clientY }
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }

  /** Ouve o mouse na janela desde o próprio clique: nenhum movimento escapa antes do render. */
  function comecar(inicio: Arraste) {
    atual.current = inicio
    definirArraste(inicio)
    const mover = (e: PointerEvent) => {
      const a = atual.current
      if (!a) return
      const p = ponto(e.clientX, e.clientY)
      atual.current = { ...a, dx: p.x - a.x0, dy: p.y - a.y0 }
      definirArraste(atual.current)
    }
    const fim = () => {
      window.removeEventListener("pointermove", mover)
      window.removeEventListener("pointerup", fim)
      soltar.current()
    }
    window.addEventListener("pointermove", mover)
    window.addEventListener("pointerup", fim)
  }

  const desloc = (id: string) => (arraste?.id === id ? { dx: arraste.dx, dy: arraste.dy } : { dx: 0, dy: 0 })
  const centro = new Map(g.caixas.map((c) => [c.id, { x: c.x + desloc(c.id).dx, y: c.y + desloc(c.id).dy }]))

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${g.largura} ${g.altura}`}
      className="h-full max-h-full w-full touch-none select-none"
      role="img"
      aria-label="Esquema do conjunto"
      data-testid="esquema-do-conjunto"
    >
      <defs>
        <marker id="ponta-da-forca" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" className="fill-warn" />
        </marker>
      </defs>
      {g.ligacoes.map((l) => {
        const a = centro.get(conjunto.interfaces.find((i) => i.id === l.id)!.a.instancia)!
        const itf = conjunto.interfaces.find((i) => i.id === l.id)!
        const b = itf.b ? centro.get(itf.b.instancia)! : { x: a.x, y: a.y + CAIXA.altura / 2 + 36 }
        const ativo = caminho?.has(l.id)
        return (
          <g key={l.id} data-testid={`interface-${l.id}`} data-caminho={ativo ? "sim" : "nao"}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={ativo ? 3.5 : 1.5}
              className={ativo ? "stroke-accent" : "stroke-muted"} />
            {l.solo && (
              <g className="stroke-text" strokeWidth={1.2}>
                <line x1={b.x - 18} y1={b.y} x2={b.x + 18} y2={b.y} />
                {[-14, -5, 4, 13].map((d) => <line key={d} x1={b.x + d} y1={b.y} x2={b.x + d - 6} y2={b.y + 7} />)}
              </g>
            )}
            <text x={(a.x + b.x) / 2 + 6} y={(a.y + b.y) / 2} className="fill-muted text-[10px]">{l.id}</text>
            {rotulos[l.id] && (
              <text x={(a.x + b.x) / 2 + 6} y={(a.y + b.y) / 2 + 12} className="fill-accent text-[10.5px] font-semibold">
                {rotulos[l.id]}
              </text>
            )}
          </g>
        )
      })}
      {g.caixas.map((c) => {
        const p = centro.get(c.id)!
        return (
          <g
            key={c.id}
            data-testid={`caixa-${c.id}`}
            transform={`translate(${p.x - CAIXA.largura / 2},${p.y - CAIXA.altura / 2})`}
            className="cursor-grab"
            onPointerDown={(e) => {
              e.preventDefault()
              const q = ponto(e.clientX, e.clientY)
              aoSelecionar(c.id)
              comecar({ id: c.id, x0: q.x, y0: q.y, dx: 0, dy: 0 })
            }}
          >
            <rect width={CAIXA.largura} height={CAIXA.altura} rx={5}
              className={cx("fill-panel", selecionada === c.id ? "stroke-accent" : "stroke-line")} strokeWidth={1.5} />
            <text x={CAIXA.largura / 2} y={17} textAnchor="middle" className="fill-text text-[11.5px] font-semibold">{c.nome}</text>
            <text x={CAIXA.largura / 2} y={31} textAnchor="middle" className="fill-muted text-[10px]">{c.id}</text>
          </g>
        )
      })}
      {g.setas.map((s) => {
        // A ponta encosta na borda da caixa; a seta vem de fora no sentido da força.
        const p = centro.get(s.instancia)!
        const borda = Math.abs(s.uy) * CAIXA.altura / 2 + Math.abs(s.ux) * CAIXA.largura / 2 + 2
        // O deslocamento corre ao longo da borda (perpendicular à força).
        const x2 = p.x - s.ux * borda + s.uy * s.desloc
        const y2 = p.y - s.uy * borda - s.ux * s.desloc
        return (
          <g key={s.id} data-testid={`seta-${s.id}`}>
            <line x1={x2 - s.ux * 32} y1={y2 - s.uy * 32} x2={x2} y2={y2} strokeWidth={2} className="stroke-warn" markerEnd="url(#ponta-da-forca)" />
            <text x={x2 - s.ux * 32 + 5} y={y2 - s.uy * 32} className="fill-warn text-[10.5px]">{s.id}</text>
          </g>
        )
      })}
    </svg>
  )
}
