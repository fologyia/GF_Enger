/**
 * Prancheta do conjunto: desenha peças (clique no início e no fim), põe apoios, ligações e cargas
 * com um clique e mostra, no modo Forças, as reações, a deformada e o diagrama escolhido sobre as
 * peças. Coordenadas do mundo em mm com y para cima; a vista guarda o centro e a escala (px/mm).
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE, type WheelEvent } from "react"

import {
  adicionarApoio, adicionarCarga, adicionarPeca, garantirNo, kN, kNm, moverNo, naGrade, noPerto, noPorId, pecaPerto,
  pontoDaCarga, pontoNaPeca, remover, trocar, type Apoio, type No, type Distribuida, type Portico, type ResultadoDoCaso,
} from "./lib/portico"

export type Ferramenta =
  | "selecionar" | "peca" | "apoio:engaste" | "apoio:pino" | "apoio:rolete" | "apoio:mola"
  | "ligacao:pino" | "forca" | "momento" | "distribuida"
export type Diagrama = "M" | "V" | "N" | "flecha"

interface Props {
  portico: Portico
  aoMudar: (p: Portico) => void
  ferramenta: Ferramenta
  definirFerramenta: (f: Ferramenta) => void
  selecao: string | null
  selecionar: (id: string | null) => void
  caso?: ResultadoDoCaso
  diagrama?: Diagrama | null
  deformada?: boolean
  modoLivre?: Record<string, number[]> | null
  /** Só olhar (modo Forças): seleciona, mas não arrasta nem apaga. */
  travado?: boolean
}

const PX_DE_ENCAIXE = 12
const COR = { peca: "var(--color-text)", sel: "var(--color-accent)", carga: "#e5484d", reacao: "#30a46c", diag: "#3e63dd" }

export function Prancheta(props: Props) {
  const { portico, aoMudar, ferramenta, selecao, selecionar, caso, diagrama, deformada, modoLivre, travado } = props
  const caixa = useRef<HTMLDivElement>(null)
  const [tam, definirTam] = useState({ w: 800, h: 500 })
  const [vista, definirVista] = useState<{ cx: number; cy: number; k: number } | null>(null)
  const [cursor, definirCursor] = useState<{ x: number; y: number } | null>(null)
  const [inicio, definirInicio] = useState<{ x: number; y: number } | null>(null)
  const arraste = useRef<{ tipo: "no"; id: string } | { tipo: "pan"; x: number; y: number; cx: number; cy: number } | null>(null)
  const [fase, definirFase] = useState(0)
  const porticoInicial = useRef(portico)

  useEffect(() => {
    const el = caixa.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      if (!e) return
      const novo = { w: e.contentRect.width, h: e.contentRect.height }
      definirTam(novo)
      // A vista é fixada na primeira medida: desenhar não pode mexer no enquadramento.
      definirVista((atual) => atual ?? enquadrar(porticoInicial.current, novo))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Enquadra o desenho na primeira vez (ou centraliza a origem num conjunto vazio).
  const v = useMemo(() => vista ?? enquadrar(portico, tam), [vista, portico, tam])
  const tela = (x: number, y: number) => ({ x: tam.w / 2 + (x - v.cx) * v.k, y: tam.h / 2 - (y - v.cy) * v.k })
  const mundo = (sx: number, sy: number) => ({ x: v.cx + (sx - tam.w / 2) / v.k, y: v.cy - (sy - tam.h / 2) / v.k })
  const tol = PX_DE_ENCAIXE / v.k

  // Mecanismo: o modo livre balança.
  useEffect(() => {
    if (!modoLivre) return
    let id = 0
    const passo = (t: number) => { definirFase(Math.sin(t / 300)); id = requestAnimationFrame(passo) }
    id = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(id)
  }, [modoLivre])

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,select,textarea")) return
      if (e.key === "Escape") { definirInicio(null); props.definirFerramenta("selecionar") }
      if ((e.key === "Delete" || e.key === "Backspace") && selecao && !travado) { aoMudar(remover(portico, selecao)); selecionar(null) }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  })

  /** Encaixe: nó perto > ponto sobre peça > grade. */
  function encaixar(x: number, y: number) {
    const n = noPerto(portico, x, y, tol)
    if (n) return { x: n.x, y: n.y, no: n.id as string | undefined }
    const sobre = pecaPerto(portico, x, y, tol)
    if (sobre) {
      const grade = Math.max(10, naGrade(sobre.s, 10))
      const pt = pontoNaPeca(portico, sobre.peca, Math.min(grade, sobre.s + 1e9))
      return { x: Math.round(pt.x), y: Math.round(pt.y), no: undefined }
    }
    return { x: naGrade(x), y: naGrade(y), no: undefined }
  }

  function local(e: PE | WheelEvent) {
    const r = caixa.current!.getBoundingClientRect()
    return { sx: e.clientX - r.left, sy: e.clientY - r.top }
  }

  function clicar(e: PE<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const m = mundo(sx, sy)
    if (e.button === 1 || e.button === 2 || (ferramenta === "selecionar" && e.target === e.currentTarget)) {
      if (e.target === e.currentTarget && e.button === 0) selecionar(null)
      arraste.current = { tipo: "pan", x: sx, y: sy, cx: v.cx, cy: v.cy }
      return
    }
    if (ferramenta === "peca") {
      const p = encaixar(m.x, m.y)
      if (!inicio) { definirInicio(p); return }
      const [novo, id] = adicionarPeca(portico, inicio, p, tol)
      if (id) { aoMudar(novo); selecionar(id) }
      definirInicio(e.shiftKey ? null : p)  // continua desenhando a partir da ponta (Esc para)
      return
    }
    if (ferramenta.startsWith("apoio:") || ferramenta === "ligacao:pino") {
      const p = encaixar(m.x, m.y)
      if (!noPerto(portico, p.x, p.y, tol) && !pecaPerto(portico, p.x, p.y, tol)) return
      const [q, no] = garantirNo(portico, p.x, p.y, tol)
      if (ferramenta === "ligacao:pino") {
        const atual = noPorId(q, no)!
        aoMudar(trocar<No>(q, "nos", no, { ligacao: atual.ligacao === "pino" ? "rigida" : "pino" }))
        selecionar(no)
        return
      }
      const [r, id] = adicionarApoio(q, no, ferramenta.slice(6) as Apoio["tipo"])
      aoMudar(r)
      selecionar(id)
      return
    }
    if (ferramenta === "forca" || ferramenta === "momento" || ferramenta === "distribuida") {
      const n = noPerto(portico, m.x, m.y, tol)
      const sobre = pecaPerto(portico, m.x, m.y, tol)
      if (ferramenta === "distribuida") {
        if (!sobre) return
        const [q, id] = adicionarCarga(portico, { tipo: "distribuida", peca: sobre.peca.id, a: 0, b: null, wi: -5, wf: null, direcao: "global", caso: "C1" } as Omit<Distribuida, "id">)
        aoMudar(q); selecionar(id)
        return
      }
      const onde = n && !(sobre && sobre.s > 0) ? { no: n.id, peca: null, s: 0 } : sobre ? { no: null, peca: sobre.peca.id, s: Math.round(sobre.s) } : n ? { no: n.id, peca: null, s: 0 } : null
      if (!onde) return
      const [q, id] = ferramenta === "forca"
        ? adicionarCarga(portico, { tipo: "forca", ...onde, fx: 0, fy: -10000, caso: "C1" })
        : adicionarCarga(portico, { tipo: "momento", ...onde, mz: 1e6, caso: "C1" })
      aoMudar(q); selecionar(id)
      return
    }
    // selecionar: o alvo do clique já foi pego pelos elementos
  }

  function mover(e: PE<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const m = mundo(sx, sy)
    definirCursor(encaixar(m.x, m.y))
    const a = arraste.current
    if (!a) return
    if (a.tipo === "pan") {
      definirVista({ k: v.k, cx: a.cx - (sx - a.x) / v.k, cy: a.cy + (sy - a.y) / v.k })
    } else {
      const p = encaixar(m.x, m.y)
      const outro = noPerto(portico, p.x, p.y, tol)
      if (!outro || outro.id === a.id) aoMudar(moverNo(portico, a.id, p.x, p.y))
    }
  }

  function zoom(e: WheelEvent<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const antes = mundo(sx, sy)
    const k = Math.min(20, Math.max(0.005, v.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    definirVista({ k, cx: antes.x - (sx - tam.w / 2) / k, cy: antes.y + (sy - tam.h / 2) / k })
  }

  const nos = portico.nos ?? [], pecas = portico.pecas ?? []
  // Deslocamentos para a deformada (escala: o maior vira 8 % do tamanho do desenho)
  const desl = modoLivre ?? (deformada ? caso?.deslocamentos : null)
  const tamanho = Math.max(1, ...nos.map((n) => Math.abs(n.x)), ...nos.map((n) => Math.abs(n.y)))
  const maiorDesl = desl ? Math.max(1e-12, ...Object.values(desl).map(([a = 0, b = 0]) => Math.hypot(a, b))) : 1
  const escalaDesl = modoLivre ? (0.08 * tamanho / maiorDesl) * fase : (0.08 * tamanho) / maiorDesl
  const maiorDiag = diagrama && caso ? Math.max(1e-12, ...caso.pecas.flatMap((r) => r.pontos.map((p) => Math.abs(p[diagrama === "flecha" ? "flecha" : diagrama])))) : 1
  const maiorReacao = caso ? Math.max(1e-9, ...caso.reacoes.map((r) => Math.hypot(r.rx, r.ry))) : 1

  return (
    <div ref={caixa} className="relative h-full min-h-0 w-full overflow-hidden rounded border border-line bg-bg" data-testid="prancheta-do-conjunto">
      <svg width={tam.w} height={tam.h} className={ferramenta === "selecionar" ? "cursor-default" : "cursor-crosshair"}
        onPointerDown={clicar} onPointerMove={mover} onPointerUp={() => { arraste.current = null }}
        onWheel={zoom} onContextMenu={(e) => e.preventDefault()} role="application" aria-label="Prancheta do conjunto">
        <Grade v={v} tam={tam} tela={tela} />
        {/* diagrama sobre as peças */}
        {diagrama && caso?.pecas.map((r) => {
          const peca = pecas.find((x) => x.id === r.peca)
          if (!peca) return null
          const alt = 0.12 * Math.min(tam.w, tam.h)
          const chave = diagrama === "flecha" ? "flecha" : diagrama
          const pts = r.pontos.map((p) => {
            const base = pontoNaPeca(portico, peca, p.s)
            const t = tela(base.x, base.y)
            const d = (p[chave] / maiorDiag) * alt * (diagrama === "M" ? -1 : 1)  // M desenhado do lado tracionado
            return `${t.x - base.sn * d},${t.y - base.c * d}`
          })
          const a = tela(...xy(pontoNaPeca(portico, peca, 0))), b = tela(...xy(pontoNaPeca(portico, peca, r.comprimento)))
          return (
            <polygon key={`d-${r.peca}`} points={`${a.x},${a.y} ${pts.join(" ")} ${b.x},${b.y}`}
              fill={COR.diag} fillOpacity={0.15} stroke={COR.diag} strokeWidth={1.2} pointerEvents="none" />
          )
        })}
        {/* peças */}
        {pecas.map((peca) => {
          const a = noPorId(portico, peca.no_i), b = noPorId(portico, peca.no_j)
          if (!a || !b) return null
          const ta = tela(a.x, a.y), tb = tela(b.x, b.y)
          const sel = selecao === peca.id
          const meio = { x: (ta.x + tb.x) / 2, y: (ta.y + tb.y) / 2 }
          return (
            <g key={peca.id} data-testid={`peca-${peca.id}`}>
              <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke="transparent" strokeWidth={14}
                onPointerDown={(e) => { if (ferramenta === "selecionar") { e.stopPropagation(); selecionar(peca.id) } }} />
              <line x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={sel ? COR.sel : COR.peca} strokeWidth={peca.secao ? 5 : 3}
                strokeLinecap="round" opacity={desl ? 0.35 : 1} pointerEvents="none" />
              <text x={meio.x} y={meio.y - 8} fontSize={11} textAnchor="middle" fill="var(--color-muted)" pointerEvents="none">
                {peca.nome}{peca.secao ? ` · ${peca.secao.nome}` : ""}
              </text>
            </g>
          )
        })}
        {/* deformada */}
        {desl && pecas.map((peca) => {
          const pontos = caso && !modoLivre ? caso.pecas.find((r) => r.peca === peca.id)?.pontos : null
          if (pontos) {
            const d = pontos.map((p) => {
              const base = pontoNaPeca(portico, peca, p.s)
              const t = tela(base.x + p.ux * escalaDesl, base.y + p.uy * escalaDesl)
              return `${t.x},${t.y}`
            })
            return <polyline key={`def-${peca.id}`} points={d.join(" ")} fill="none" stroke={COR.sel} strokeWidth={2} strokeDasharray="5 3" pointerEvents="none" />
          }
          const a = noPorId(portico, peca.no_i)!, b = noPorId(portico, peca.no_j)!
          const [dax = 0, day = 0] = desl[a.id] ?? [], [dbx = 0, dby = 0] = desl[b.id] ?? []
          const ta = tela(a.x + dax * escalaDesl, a.y + day * escalaDesl), tb = tela(b.x + dbx * escalaDesl, b.y + dby * escalaDesl)
          return <line key={`def-${peca.id}`} x1={ta.x} y1={ta.y} x2={tb.x} y2={tb.y} stroke={COR.carga} strokeWidth={3} strokeDasharray="6 3" pointerEvents="none" />
        })}
        {/* apoios */}
        {(portico.apoios ?? []).map((ap) => {
          const n = noPorId(portico, ap.no)
          if (!n) return null
          const t = tela(n.x, n.y)
          return (
            <g key={ap.id} data-testid={`apoio-${ap.id}`} onPointerDown={(e) => { if (ferramenta === "selecionar") { e.stopPropagation(); selecionar(ap.id) } }}
              className="cursor-pointer">
              <SimboloDeApoio tipo={ap.tipo} x={t.x} y={t.y} angulo={ap.angulo_graus ?? 0} sel={selecao === ap.id} />
            </g>
          )
        })}
        {/* nós */}
        {nos.map((n) => {
          const t = tela(n.x, n.y)
          const sel = selecao === n.id
          return (
            <g key={n.id} data-testid={`no-${n.id}`}>
              {n.ligacao === "pino"
                ? <circle cx={t.x} cy={t.y} r={6} fill="var(--color-bg)" stroke={sel ? COR.sel : COR.peca} strokeWidth={2} />
                : <rect x={t.x - 3.5} y={t.y - 3.5} width={7} height={7} fill={sel ? COR.sel : COR.peca} />}
              <circle cx={t.x} cy={t.y} r={10} fill="transparent" className={ferramenta === "selecionar" ? "cursor-move" : ""}
                onPointerDown={(e) => {
                  if (ferramenta !== "selecionar") return
                  e.stopPropagation()
                  selecionar(n.id)
                  if (travado) return
                  arraste.current = { tipo: "no", id: n.id }
                  ;(e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId)
                }} />
            </g>
          )
        })}
        {/* cargas */}
        {(portico.cargas ?? []).map((c) => {
          const sel = selecao === c.id
          const pegar = (e: PE) => { if (ferramenta === "selecionar") { e.stopPropagation(); selecionar(c.id) } }
          if (c.tipo === "distribuida") {
            const peca = pecas.find((x) => x.id === c.peca)
            if (!peca) return null
            return <Distribuida key={c.id} carga={c} portico={portico} peca={peca} tela={tela} sel={sel} aoPegar={pegar} />
          }
          const p = pontoDaCarga(portico, c)
          if (!p) return null
          const t = tela(p.x, p.y)
          if (c.tipo === "momento") {
            const anti = (c.mz ?? 0) >= 0
            return (
              <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`}>
                <path d={`M ${t.x + 16} ${t.y} A 16 16 0 1 ${anti ? 0 : 1} ${t.x} ${t.y - 16}`} fill="none" stroke={sel ? COR.sel : COR.carga} strokeWidth={2} />
                <polygon points={anti ? `${t.x},${t.y - 16} ${t.x + 7},${t.y - 21} ${t.x + 7},${t.y - 11}` : `${t.x},${t.y - 16} ${t.x - 7},${t.y - 21} ${t.x - 7},${t.y - 11}`} fill={sel ? COR.sel : COR.carga} />
                <text x={t.x + 20} y={t.y - 14} fontSize={11} fill={COR.carga}>{kNm(c.mz ?? 0)} kN·m</text>
              </g>
            )
          }
          const f = Math.hypot(c.fx ?? 0, c.fy ?? 0) || 1
          return (
            <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`}>
              <Seta x={t.x} y={t.y} dx={(c.fx ?? 0) / f} dy={-(c.fy ?? 0) / f} comp={48} cor={sel ? COR.sel : COR.carga} chegando
                texto={`${kN(f)} kN`} />
            </g>
          )
        })}
        {/* reações */}
        {caso && !modoLivre && caso.reacoes.map((r) => {
          const n = noPorId(portico, r.no)
          if (!n) return null
          const t = tela(n.x, n.y)
          const f = Math.hypot(r.rx, r.ry)
          const comp = 24 + 40 * (f / maiorReacao)
          return (
            <g key={`r-${r.apoio}`} pointerEvents="none" data-testid={`reacao-${r.apoio}`}>
              {f > 1e-6 && <Seta x={t.x} y={t.y + 22} dx={r.rx / f} dy={-r.ry / f} comp={comp} cor={COR.reacao} chegando texto={`${kN(f)} kN`} />}
              {Math.abs(r.mz) > 1 && <text x={t.x + 12} y={t.y + 36} fontSize={11} fill={COR.reacao}>M {kNm(r.mz)} kN·m</text>}
            </g>
          )
        })}
        {/* peça sendo desenhada */}
        {ferramenta === "peca" && inicio && cursor && (() => {
          const a = tela(inicio.x, inicio.y), b = tela(cursor.x, cursor.y)
          const l = Math.hypot(cursor.x - inicio.x, cursor.y - inicio.y)
          return (
            <g pointerEvents="none">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR.sel} strokeWidth={3} strokeDasharray="6 4" />
              <text x={b.x + 10} y={b.y - 10} fontSize={11} fill={COR.sel}>{Math.round(l)} mm</text>
            </g>
          )
        })()}
        {ferramenta !== "selecionar" && cursor && (() => {
          const t = tela(cursor.x, cursor.y)
          return <circle cx={t.x} cy={t.y} r={4} fill="none" stroke={COR.sel} pointerEvents="none" />
        })()}
      </svg>
      <button type="button" className="absolute right-2 bottom-1 rounded border border-line bg-panel px-2 text-[11px] hover:bg-surface"
        onClick={() => definirVista(enquadrar(portico, tam))} data-testid="enquadrar">Enquadrar</button>
      <div className="pointer-events-none absolute bottom-1 left-2 text-[11px] text-muted">
        {cursor ? `x ${Math.round(cursor.x)} · y ${Math.round(cursor.y)} mm` : ""} · roda = zoom, arrastar o fundo = mover
      </div>
    </div>
  )
}

const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y]

function enquadrar(p: Portico, tam: { w: number; h: number }) {
  const nos = p.nos ?? []
  if (!nos.length) return { cx: 1000, cy: 400, k: Math.min(tam.w / 3000, tam.h / 1500) }
  const xs = nos.map((n) => n.x), ys = nos.map((n) => n.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const w = Math.max(x1 - x0, 500), h = Math.max(y1 - y0, 500)
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min((tam.w * 0.7) / w, (tam.h * 0.6) / h) }
}

function Grade({ v, tam, tela }: { v: { cx: number; cy: number; k: number }; tam: { w: number; h: number }; tela: (x: number, y: number) => { x: number; y: number } }) {
  // passo da grade em mm que dá ~40 px
  const bruto = 40 / v.k
  const passo = [10, 50, 100, 250, 500, 1000, 2500, 5000].find((s) => s >= bruto) ?? 10000
  const x0 = Math.floor((v.cx - tam.w / 2 / v.k) / passo) * passo, x1 = v.cx + tam.w / 2 / v.k
  const y0 = Math.floor((v.cy - tam.h / 2 / v.k) / passo) * passo, y1 = v.cy + tam.h / 2 / v.k
  const linhas = []
  for (let x = x0; x <= x1; x += passo) { const t = tela(x, 0); linhas.push(<line key={`x${x}`} x1={t.x} y1={0} x2={t.x} y2={tam.h} stroke="var(--color-line)" strokeWidth={x === 0 ? 1.2 : 0.5} />) }
  for (let y = y0; y <= y1; y += passo) { const t = tela(0, y); linhas.push(<line key={`y${y}`} x1={0} y1={t.y} x2={tam.w} y2={t.y} stroke="var(--color-line)" strokeWidth={y === 0 ? 1.2 : 0.5} />) }
  return <g pointerEvents="none" opacity={0.6}>{linhas}</g>
}

function Seta({ x, y, dx, dy, comp, cor, chegando, texto }: { x: number; y: number; dx: number; dy: number; comp: number; cor: string; chegando?: boolean; texto?: string }) {
  // dx, dy em tela (y para baixo), unitários. "chegando": a ponta encosta em (x, y).
  const px = chegando ? x : x + dx * comp, py = chegando ? y : y + dy * comp
  const qx = px - dx * comp, qy = py - dy * comp
  const ox = -dy * 5, oy = dx * 5
  return (
    <g>
      <line x1={qx} y1={qy} x2={px - dx * 6} y2={py - dy * 6} stroke={cor} strokeWidth={2.2} />
      <polygon points={`${px},${py} ${px - dx * 10 + ox},${py - dy * 10 + oy} ${px - dx * 10 - ox},${py - dy * 10 - oy}`} fill={cor} />
      {texto && <text x={qx + 4} y={qy - 4} fontSize={11} fill={cor}>{texto}</text>}
    </g>
  )
}

function SimboloDeApoio({ tipo, x, y, angulo, sel }: { tipo: Apoio["tipo"]; x: number; y: number; angulo: number; sel: boolean }) {
  const cor = sel ? COR.sel : "var(--color-muted)"
  return (
    <g transform={`rotate(${-angulo} ${x} ${y})`} stroke={cor} strokeWidth={1.6} fill="none">
      {tipo === "engaste" && (
        <>
          <line x1={x - 14} y1={y + 3} x2={x + 14} y2={y + 3} strokeWidth={3} />
          {[-12, -4, 4, 12].map((d) => <line key={d} x1={x + d} y1={y + 4} x2={x + d - 6} y2={y + 11} />)}
        </>
      )}
      {(tipo === "pino" || tipo === "rolete") && (
        <>
          <polygon points={`${x},${y + 3} ${x - 10},${y + 17} ${x + 10},${y + 17}`} fill="var(--color-bg)" />
          {tipo === "rolete" ? (
            <>
              <circle cx={x - 5} cy={y + 21} r={3} />
              <circle cx={x + 5} cy={y + 21} r={3} />
              <line x1={x - 13} y1={y + 25} x2={x + 13} y2={y + 25} />
            </>
          ) : <line x1={x - 13} y1={y + 18} x2={x + 13} y2={y + 18} />}
        </>
      )}
      {tipo === "mola" && (
        <>
          <polyline points={`${x},${y + 3} ${x - 6},${y + 7} ${x + 6},${y + 11} ${x - 6},${y + 15} ${x + 6},${y + 19} ${x},${y + 23}`} />
          <line x1={x - 12} y1={y + 24} x2={x + 12} y2={y + 24} />
        </>
      )}
      <circle cx={x} cy={y + 12} r={16} fill="transparent" stroke="none" />
    </g>
  )
}

function Distribuida({ carga, portico, peca, tela, sel, aoPegar }: {
  carga: Distribuida; portico: Portico; peca: NonNullable<Portico["pecas"]>[number]
  tela: (x: number, y: number) => { x: number; y: number }; sel: boolean; aoPegar: (e: PE) => void
}) {
  const a = noPorId(portico, peca.no_i)!, b = noPorId(portico, peca.no_j)!
  const l = Math.hypot(b.x - a.x, b.y - a.y)
  const s0 = carga.a ?? 0, s1 = carga.b ?? l
  const wi = carga.wi ?? 0, wf = carga.wf ?? wi
  const maior = Math.max(Math.abs(wi), Math.abs(wf), 1e-9)
  const cor = sel ? COR.sel : COR.carga
  const setas = []
  const n = 7
  const topo: string[] = []
  for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0) * k) / n
    const w = wi + ((wf - wi) * k) / n
    const base = pontoNaPeca(portico, peca, s)
    const t = tela(base.x, base.y)
    // direção da carga em tela
    const [dx, dy] = carga.direcao === "local" ? [-base.sn * Math.sign(w), -base.c * Math.sign(w)] : [0, -Math.sign(w)]
    const comp = 10 + 22 * (Math.abs(w) / maior)
    topo.push(`${t.x - dx * comp},${t.y - dy * comp}`)
    if (Math.abs(w) > 1e-9) setas.push(<Seta key={k} x={t.x} y={t.y} dx={dx} dy={dy} comp={comp} cor={cor} chegando />)
  }
  const meio = (topo[Math.floor(n / 2)] ?? "0,0").split(",").map(Number)
  return (
    <g onPointerDown={aoPegar} className="cursor-pointer" data-testid={`carga-${carga.id}`}>
      <polyline points={topo.join(" ")} fill="none" stroke={cor} strokeWidth={1.5} />
      {setas}
      <text x={(meio[0] ?? 0) + 4} y={(meio[1] ?? 0) - 4} fontSize={11} fill={cor}>{fmtW(wi)}{wf !== wi ? `→${fmtW(wf)}` : ""} kN/m</text>
    </g>
  )
}

const fmtW = (w: number) => Number(Math.abs(w).toPrecision(3)).toLocaleString("pt-BR")
