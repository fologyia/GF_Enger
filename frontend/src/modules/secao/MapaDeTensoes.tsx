/**
 * Mapa de tensões da seção em alta resolução: cada pixel da tela (na densidade do monitor) tem o seu
 * valor, interpolado nos nós da malha do núcleo, e a borda é a da geometria exata (não a escada das
 * células). Roda do mouse aproxima, arrastar move, duplo clique enquadra; parado sobre a seção, o
 * mapa diz σ, τ e von Mises naquele ponto. Os textos ficam fora da imagem (acentos sempre certos).
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE, type WheelEvent } from "react"

import { bilinear, celula, cor, lerCampo, tensaoEm, valorDoTipo, type CampoDeTensoes, type CampoLido, type TensaoNoPonto, type TipoDeMapa } from "./lib/campo"

type Vista = { cx: number; cy: number; k: number }
const MARGEM = 0.12
const ALTURA_MAXIMA = 520

const n = (v: number, casas = 1) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })

function enquadrar(c: CampoDeTensoes, w: number, h: number): Vista {
  const [x0 = 0, y0 = 0, x1 = 1, y1 = 1] = c.caixa
  const k = Math.min((w * (1 - 2 * MARGEM)) / Math.max(x1 - x0, 1e-9), (h * (1 - 2 * MARGEM)) / Math.max(y1 - y0, 1e-9))
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k }
}

function caminhoDaParte(ctx: CanvasRenderingContext2D, parte: CampoDeTensoes["partes"][number], tela: (x: number, y: number) => [number, number], k: number) {
  ctx.beginPath()
  if (parte.tipo === "circulo") {
    const [sx, sy] = tela(parte.x, parte.y)
    ctx.arc(sx, sy, parte.r * k, 0, 2 * Math.PI)
  } else {
    parte.pontos.forEach(([x = 0, y = 0], i) => {
      const [sx, sy] = tela(x, y)
      if (i === 0) ctx.moveTo(sx, sy)
      else ctx.lineTo(sx, sy)
    })
    ctx.closePath()
  }
}

export function MapaDeTensoes({ campo, tipo, pontos = [] }: {
  campo: CampoDeTensoes; tipo: TipoDeMapa; pontos?: { nome: string; x: number; y: number }[]
}) {
  const lido = useMemo<CampoLido>(() => lerCampo(campo), [campo])
  const caixa = useRef<HTMLDivElement>(null)
  const tela = useRef<HTMLCanvasElement>(null)
  const mascara = useRef<Uint8ClampedArray | null>(null)
  const [tam, definirTam] = useState({ w: 600, h: 420 })
  const [vista, definirVista] = useState<Vista | null>(null)
  const [cursor, definirCursor] = useState<{ sx: number; sy: number; x: number; y: number; t: TensaoNoPonto } | null>(null)
  const arraste = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null)
  const [setas, definirSetas] = useState(true)

  useEffect(() => {
    const el = caixa.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      if (!e) return
      const w = Math.max(200, Math.floor(e.contentRect.width))
      const [x0 = 0, y0 = 0, x1 = 1, y1 = 1] = campo.caixa
      const proporcao = (y1 - y0) / Math.max(x1 - x0, 1e-9)
      const h = Math.round(Math.min(ALTURA_MAXIMA, Math.max(260, w * Math.min(proporcao, 1.2))))
      definirTam((a) => (a.w === w && a.h === h ? a : { w, h }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [campo.caixa])

  // Seção nova (outra caixa): enquadra de novo. Outros esforços na mesma seção mantêm o zoom.
  const chaveDaCaixa = campo.caixa.join(",")
  useEffect(() => { definirVista(null) }, [chaveDaCaixa])
  const v = vista ?? enquadrar(campo, tam.w, tam.h)
  const paraMundo = (sx: number, sy: number) => ({ x: v.cx + (sx - tam.w / 2) / v.k, y: v.cy - (sy - tam.h / 2) / v.k })

  useEffect(() => {
    const canvas = tela.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const W = Math.round(tam.w * dpr), H = Math.round(tam.h * dpr)
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const k = v.k * dpr
    const t = (x: number, y: number): [number, number] => [W / 2 + (x - v.cx) * k, H / 2 - (y - v.cy) * k]

    // 1. Máscara da geometria exata, com borda suavizada.
    const fora = document.createElement("canvas")
    fora.width = W
    fora.height = H
    const m = fora.getContext("2d")!
    m.fillStyle = "#000"
    for (const p of campo.partes.filter((x) => !x.furo)) { caminhoDaParte(m, p, t, k); m.fill() }
    m.globalCompositeOperation = "destination-out"
    for (const p of campo.partes.filter((x) => x.furo)) { caminhoDaParte(m, p, t, k); m.fill() }
    const alfa = m.getImageData(0, 0, W, H).data
    mascara.current = alfa

    // 2. Cor de cada pixel: as células de cada coluna e de cada linha saem uma vez só.
    const imagem = ctx.createImageData(W, H)
    const px = imagem.data
    const colunas = new Int32Array(W), xs = new Float64Array(W)
    for (let i = 0; i < W; i++) { xs[i] = v.cx + (i + 0.5 - W / 2) / k; colunas[i] = celula(lido.xs, xs[i]!) }
    for (let j = 0; j < H; j++) {
      const y = v.cy - (j + 0.5 - H / 2) / k
      const linha = celula(lido.ys, y)
      for (let i = 0; i < W; i++) {
        const o = (j * W + i) * 4
        const a = alfa[o + 3]! / 255
        let r = 255, g = 255, b = 255
        if (a > 0 && linha >= 0 && colunas[i]! >= 0) {
          const valor = tensaoEm(lido, xs[i]!, y, colunas[i], linha)
          if (valor) [r, g, b] = cor(tipo, valorDoTipo(valor, tipo), campo)
        }
        // fundo branco fora da seção; na borda, mistura pela cobertura do pixel
        px[o] = 255 + (r - 255) * a
        px[o + 1] = 255 + (g - 255) * a
        px[o + 2] = 255 + (b - 255) * a
        px[o + 3] = 255
      }
    }
    ctx.putImageData(imagem, 0, 0)

    // 3. Contorno, linha neutra, setas do cisalhamento, máximo e pontos de análise.
    ctx.lineJoin = "round"
    ctx.strokeStyle = "#334155"
    ctx.lineWidth = 1.2 * dpr
    for (const p of campo.partes) { caminhoDaParte(ctx, p, t, k); ctx.stroke() }
    if (tipo === "sigma" && campo.linha_neutra) {
      const [[ax = 0, ay = 0] = [], [bx = 0, by = 0] = []] = campo.linha_neutra
      const [sa0, sa1] = t(ax, ay), [sb0, sb1] = t(bx, by)
      ctx.setLineDash([6 * dpr, 4 * dpr])
      ctx.beginPath(); ctx.moveTo(sa0, sa1); ctx.lineTo(sb0, sb1); ctx.stroke()
      ctx.setLineDash([])
    }
    if (tipo === "tau" && setas && campo.tau_max > 0) {
      const passo = 26 * dpr
      ctx.strokeStyle = ctx.fillStyle = "#172033"
      ctx.lineWidth = 1 * dpr
      for (let sy = passo / 2; sy < H; sy += passo) {
        for (let sx = passo / 2; sx < W; sx += passo) {
          if ((alfa[(Math.floor(sy) * W + Math.floor(sx)) * 4 + 3] ?? 0) < 200) continue
          const x = v.cx + (sx - W / 2) / k, y = v.cy - (sy - H / 2) / k
          const i = celula(lido.xs, x), j = celula(lido.ys, y)
          if (i < 0 || j < 0) continue
          const tx = bilinear(lido, lido.tauX, i, j, x, y), ty = bilinear(lido, lido.tauY, i, j, x, y)
          if (tx === null || ty === null) continue
          const mod = Math.hypot(tx, ty)
          if (!Number.isFinite(mod) || mod < 0.05 * campo.tau_max) continue
          const tamanho = (6 + 12 * Math.min(mod / campo.tau_max, 1)) * dpr
          const ux = tx / mod, uy = -ty / mod
          const a0 = sx - ux * tamanho / 2, a1 = sy - uy * tamanho / 2, b0 = sx + ux * tamanho / 2, b1 = sy + uy * tamanho / 2
          ctx.beginPath(); ctx.moveTo(a0, a1); ctx.lineTo(b0, b1); ctx.stroke()
          const ox = -uy * 2.6 * dpr, oy = ux * 2.6 * dpr
          ctx.beginPath(); ctx.moveTo(b0, b1); ctx.lineTo(b0 - ux * 5 * dpr + ox, b1 - uy * 5 * dpr + oy); ctx.lineTo(b0 - ux * 5 * dpr - ox, b1 - uy * 5 * dpr - oy); ctx.closePath(); ctx.fill()
        }
      }
    }
    const maximo = tipo === "tau" ? campo.ponto_tau : tipo === "mises" ? campo.ponto_mises : null
    if (maximo) {
      const [sx, sy] = t(maximo[0] ?? 0, maximo[1] ?? 0)
      ctx.strokeStyle = "#172033"
      ctx.lineWidth = 1.6 * dpr
      ctx.beginPath(); ctx.arc(sx, sy, 8 * dpr, 0, 2 * Math.PI); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(sx - 12 * dpr, sy); ctx.lineTo(sx + 12 * dpr, sy); ctx.moveTo(sx, sy - 12 * dpr); ctx.lineTo(sx, sy + 12 * dpr); ctx.stroke()
    }
    ctx.fillStyle = "#172033"
    ctx.font = `${11 * dpr}px system-ui, sans-serif`
    for (const p of pontos) {
      const [sx, sy] = t(p.x, p.y)
      ctx.beginPath(); ctx.arc(sx, sy, 3 * dpr, 0, 2 * Math.PI); ctx.fill()
      ctx.fillText(p.nome, sx + 5 * dpr, sy - 5 * dpr)
    }
  }, [lido, campo, tipo, v.cx, v.cy, v.k, tam.w, tam.h, setas, pontos])

  function local(e: PE | WheelEvent) {
    const r = tela.current!.getBoundingClientRect()
    return { sx: e.clientX - r.left, sy: e.clientY - r.top }
  }
  function mover(e: PE<HTMLCanvasElement>) {
    const { sx, sy } = local(e)
    const a = arraste.current
    if (a) {
      definirVista({ k: v.k, cx: a.cx - (sx - a.x) / v.k, cy: a.cy + (sy - a.y) / v.k })
      return
    }
    const w = paraMundo(sx, sy)
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const W = Math.round(tam.w * dpr)
    const dentro = (mascara.current?.[(Math.floor(sy * dpr) * W + Math.floor(sx * dpr)) * 4 + 3] ?? 0) > 127
    const t = dentro ? tensaoEm(lido, w.x, w.y) : null
    definirCursor(t ? { sx, sy, x: w.x, y: w.y, t } : null)
  }
  function zoom(e: WheelEvent<HTMLCanvasElement>) {
    const { sx, sy } = local(e)
    const antes = paraMundo(sx, sy)
    const base = enquadrar(campo, tam.w, tam.h).k
    const k = Math.min(base * 40, Math.max(base * 0.5, v.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2)))
    definirVista({ k, cx: antes.x - (sx - tam.w / 2) / k, cy: antes.y + (sy - tam.h / 2) / k })
  }

  const unidade = "MPa"
  const barra = tipo === "sigma"
    ? { esquerda: `${n(campo.sigma_min)} ${unidade}`, meio: "0", direita: `+${n(campo.sigma_max)} ${unidade}`, fundo: "linear-gradient(90deg, rgb(11,110,153), #fff 50%, rgb(194,65,93))" }
    : tipo === "tau"
      ? { esquerda: "0", meio: "", direita: `${n(campo.tau_max)} ${unidade}`, fundo: "linear-gradient(90deg, #fff, rgb(11,110,153))" }
      : { esquerda: "0", meio: "", direita: `${n(campo.mises_max)} ${unidade}`, fundo: "linear-gradient(90deg, #fff, rgb(194,65,93))" }
  const rodape = tipo === "sigma"
    ? `tração máx. ${n(campo.sigma_max)} MPa · compressão máx. ${n(campo.sigma_min)} MPa`
    : tipo === "tau" ? `τ máx. ${n(campo.tau_max)} MPa` : `von Mises máx. ${n(campo.mises_max)} MPa`
  const nulo = tipo === "sigma" ? Math.max(Math.abs(campo.sigma_max), Math.abs(campo.sigma_min)) < 1e-9
    : (tipo === "tau" ? campo.tau_max : campo.mises_max) < 1e-9

  return (
    <div ref={caixa} className="w-full" data-testid="mapa-de-tensoes" data-tipo={tipo}>
      <div className="relative overflow-hidden rounded border border-line bg-white" style={{ height: tam.h }}>
        <canvas ref={tela} style={{ width: tam.w, height: tam.h }} className="block cursor-crosshair touch-none"
          aria-label={`Mapa de ${tipo === "sigma" ? "σ normal" : tipo === "tau" ? "τ cisalhamento" : "von Mises"}`} role="img"
          onPointerDown={(e) => { const { sx, sy } = local(e); arraste.current = { x: sx, y: sy, cx: v.cx, cy: v.cy }; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={mover} onPointerUp={() => { arraste.current = null }} onPointerLeave={() => definirCursor(null)}
          onWheel={zoom} onDoubleClick={() => definirVista(null)} />
        {cursor && (
          <div className="pointer-events-none absolute z-10 rounded border border-line bg-panel/95 px-2 py-1 font-mono text-[11px] text-text shadow"
            style={{ left: Math.min(cursor.sx + 14, tam.w - 170), top: Math.max(cursor.sy - 64, 4) }} data-testid="leitura-do-mapa">
            <div className="text-muted">x {n(cursor.x)} · y {n(cursor.y)} mm</div>
            <div>σ {n(cursor.t.sigma, 2)} MPa</div>
            <div>τ {n(cursor.t.tau, 2)} MPa</div>
            <div>VM {n(cursor.t.mises, 2)} MPa</div>
          </div>
        )}
        {nulo && <div className="pointer-events-none absolute inset-x-0 top-2 text-center text-[12px] text-slate-500">Sem tensão deste tipo com estes esforços.</div>}
        <div className="absolute right-1.5 bottom-1.5 flex gap-1">
          {tipo === "tau" && (
            <button type="button" className="rounded border border-slate-300 bg-white/90 px-1.5 text-[11px] text-slate-700 hover:bg-white"
              onClick={() => definirSetas((s) => !s)}>{setas ? "Esconder setas" : "Mostrar setas"}</button>
          )}
          <button type="button" className="rounded border border-slate-300 bg-white/90 px-1.5 text-[11px] text-slate-700 hover:bg-white"
            onClick={() => definirVista(null)} data-testid="enquadrar-mapa">Enquadrar</button>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
        <span className="w-24 text-right font-mono">{barra.esquerda}</span>
        <div className="relative h-2.5 flex-1 rounded border border-line" style={{ background: barra.fundo }}>
          {barra.meio && <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 font-mono">{barra.meio}</span>}
        </div>
        <span className="w-24 font-mono">{barra.direita}</span>
      </div>
      <p className="mt-3 text-center text-[13px] font-medium" data-testid="rodape-do-mapa">{rodape}</p>
    </div>
  )
}
