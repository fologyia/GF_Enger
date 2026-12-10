/**
 * Prancheta do conjunto: desenha peças (clique no início e no fim), põe apoios e ligações com um
 * clique e cargas com dois (força: ponto e direção; momento: ponto e sentido; distribuída: início e
 * fim na peça), abrindo o valor logo ali. No modo Forças mostra as reações, a deformada e o
 * diagrama escolhido. Coordenadas do mundo em mm com y para cima; a vista guarda centro e escala.
 *
 * Ponto sobre a peça fica exatamente na linha dela (sem arredondar x e y), senão a peça inclinada
 * não se liga: é o que faz uma peça nascer no meio de outra e ficar presa a ela (ligação em T).
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE, type WheelEvent } from "react"

import type { components } from "@/types/api"

import {
  adicionarApoio, adicionarCarga, adicionarPeca, comprimento, garantirNo, kN, kNm, moverNo, naGrade, noPerto, noPorId, nosEmT,
  fmt, pecaPerto, pontoDaCarga, pontoNaPeca, projetar, remover, trocar, type Apoio, type Carga, type No, type Distribuida, type Peca,
  type Portico, type ResultadoDoCaso,
} from "./lib/portico"
import { NOME, extremos, leitura as lerNaPeca, texto, valorEm as interpola, type Grandeza } from "./lib/diagramas"

export type Ferramenta =
  | "selecionar" | "peca" | "apoio:engaste" | "apoio:pino" | "apoio:rolete" | "apoio:mola" | "apoio:deslizante"
  | "ligacao:pino" | "forca" | "momento" | "distribuida" | "torque"
export type Diagrama = Grandeza
type Envoltoria = components["schemas"]["EnvoltoriaDaPeca"]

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
  /** O caso em que as cargas novas entram; as dos outros casos ficam apagadas. */
  casoAtivo?: string
  /** O item que impede a conta (pendência grave), marcado no desenho. */
  destaque?: string | null
  /** Multiplica o tamanho do diagrama e da deformada no desenho. */
  escala?: number
  /** Envoltória das combinações: o diagrama sai com a curva do maior e a do menor. */
  envoltoria?: Envoltoria[] | null
}

type Onde = { no: string | null; peca: string | null; s: number }
type Encaixe = { x: number; y: number; no?: string; peca?: Peca; s?: number }
/** Carga a meio caminho: o primeiro clique já foi. */
type Pendente =
  | { tipo: "forca"; x: number; y: number; onde: Onde }
  | { tipo: "momento"; x: number; y: number; onde: Onde; ultimo: number | null; giro: number }
  | { tipo: "distribuida"; x: number; y: number; pecas: string[] }
/** O valor da carga recém-posta, num campo ao lado dela. */
type Valor = { id: string; sx: number; sy: number; rotulo: string; unidade: string; inicial: number }

const PASSO_NA_PECA = 10 // mm
const GRAUS_DE_ENCAIXE = 15

const PX_DE_ENCAIXE = 12
const COR = { peca: "var(--color-text)", sel: "var(--color-accent)", carga: "#e5484d", reacao: "#30a46c", diag: "#3e63dd", erro: "#f5a524" }

export function Prancheta(props: Props) {
  const { portico, aoMudar, ferramenta, selecao, selecionar, caso, diagrama, deformada, modoLivre, travado, destaque, envoltoria } = props
  const escala = props.escala ?? 1
  const [lendo, definirLendo] = useState<{ peca: string; s: number; sx: number; sy: number } | null>(null)
  const casoAtivo = props.casoAtivo ?? "C1"
  const caixa = useRef<HTMLDivElement>(null)
  const [tam, definirTam] = useState({ w: 800, h: 500 })
  const [vista, definirVista] = useState<{ cx: number; cy: number; k: number } | null>(null)
  const [cursor, definirCursor] = useState<Encaixe | null>(null)
  const [inicio, definirInicio] = useState<{ x: number; y: number } | null>(null)
  const [bruto, definirBruto] = useState<{ x: number; y: number; shift: boolean } | null>(null)
  const [pendente, definirPendente] = useState<Pendente | null>(null)
  const [valor, definirValor] = useState<Valor | null>(null)
  useEffect(() => { definirPendente(null); definirInicio(null) }, [ferramenta])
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
      if (e.key === "Escape") {
        // Esc desfaz o passo do meio; um segundo Esc volta para Selecionar.
        if (pendente || inicio) { definirPendente(null); definirInicio(null) } else props.definirFerramenta("selecionar")
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selecao && !travado) { aoMudar(remover(portico, selecao)); selecionar(null) }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  })

  /** Encaixe: nó perto > ponto sobre peça (de 10 em 10 mm ao longo dela, na linha exata) > grade. */
  function encaixar(x: number, y: number): Encaixe {
    const n = noPerto(portico, x, y, tol)
    if (n) return { x: n.x, y: n.y, no: n.id }
    const sobre = pecaPerto(portico, x, y, tol)
    if (sobre) {
      const l = comprimento(portico, sobre.peca)
      const s = Math.min(l, Math.max(0, naGrade(sobre.s, PASSO_NA_PECA)))
      const pt = pontoNaPeca(portico, sobre.peca, s)
      return { x: pt.x, y: pt.y, peca: sobre.peca, s }
    }
    return { x: naGrade(x), y: naGrade(y) }
  }

  /** Onde uma carga concentrada fica: no nó, ou na peça a s do início. */
  function ondeDaCarga(p: Encaixe): Onde | null {
    if (p.no) return { no: p.no, peca: null, s: 0 }
    if (p.peca) return { no: null, peca: p.peca.id, s: p.s ?? 0 }
    return null
  }

  /** As peças que passam pelo ponto (para a distribuída: o segundo clique escolhe a mesma). */
  function pecasNoPonto(x: number, y: number): string[] {
    return (portico.pecas ?? []).filter((pc) => projetar(portico, pc, x, y).fora <= tol).map((pc) => pc.id)
  }

  /** A posição s na peça, presa às pontas e de 10 em 10 mm. */
  function sNaPeca(peca: Peca, x: number, y: number) {
    const l = comprimento(portico, peca)
    const { s } = projetar(portico, peca, x, y)
    if (s < tol) return 0
    if (l - s < tol) return l
    return Math.min(l, Math.max(0, naGrade(s, PASSO_NA_PECA)))
  }

  /** Direção do segundo clique da força: do ponto para o cursor, de 15 em 15° (Shift solta). */
  function direcaoDaForca(pend: { x: number; y: number }, cursorBruto: { x: number; y: number; shift: boolean } | null): [number, number] {
    if (!cursorBruto) return [0, -1]
    const dx = cursorBruto.x - pend.x, dy = cursorBruto.y - pend.y
    if (Math.hypot(dx, dy) * v.k < PX_DE_ENCAIXE) return [0, -1]
    let ang = Math.atan2(dy, dx)
    if (!cursorBruto.shift) { const passo = (GRAUS_DE_ENCAIXE * Math.PI) / 180; ang = Math.round(ang / passo) * passo }
    return [Math.cos(ang), Math.sin(ang)]
  }

  function abrirValor(id: string, x: number, y: number, rotulo: string, unidade: string, inicial: number) {
    const t = tela(x, y)
    definirValor({ id, sx: t.x, sy: t.y, rotulo, unidade, inicial })
  }

  function gravarValor(texto: string) {
    if (!valor) return
    const numero = Number(texto.replace(",", "."))
    definirValor(null)
    if (!Number.isFinite(numero) || numero === valor.inicial) return
    const c = (portico.cargas ?? []).find((x) => x.id === valor.id)
    if (!c) return
    const mod = Math.abs(numero)
    let parcial: Partial<Carga>
    if (c.tipo === "forca") {
      const f = Math.hypot(c.fx ?? 0, c.fy ?? 0) || 1
      const sinal = numero < 0 ? -1 : 1
      parcial = { fx: ((c.fx ?? 0) / f) * mod * 1000 * sinal, fy: ((c.fy ?? 0) / f) * mod * 1000 * sinal }
    } else if (c.tipo === "momento") {
      parcial = { mz: Math.sign(c.mz || 1) * Math.sign(numero || 1) * mod * 1e6 }
    } else if (c.tipo === "distribuida") {
      const sinal = Math.sign(c.wi || -1) * Math.sign(numero || 1)
      parcial = { wi: sinal * mod, wf: c.wf == null ? null : sinal * mod }
    } else {
      parcial = { t: Math.sign(c.t || 1) * Math.sign(numero || 1) * mod * 1e6 }
    }
    aoMudar(trocar<Carga>(portico, "cargas", c.id, parcial))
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
    if (ferramenta === "forca" || ferramenta === "momento") {
      if (!pendente) {
        const p = encaixar(m.x, m.y)
        const onde = ondeDaCarga(p)
        if (!onde) return
        definirPendente(ferramenta === "forca"
          ? { tipo: "forca", x: p.x, y: p.y, onde }
          : { tipo: "momento", x: p.x, y: p.y, onde, ultimo: null, giro: 0 })
        return
      }
      if (pendente.tipo === "forca") {
        const [ux, uy] = direcaoDaForca(pendente, { x: m.x, y: m.y, shift: e.shiftKey })
        const limpo = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n)
        const [q, id] = adicionarCarga(portico, { tipo: "forca", ...pendente.onde, fx: limpo(ux * 10000), fy: limpo(uy * 10000), direcao: "global", caso: casoAtivo })
        aoMudar(q); selecionar(id)
        abrirValor(id, pendente.x, pendente.y, "Força", "kN", 10)
      } else if (pendente.tipo === "momento") {
        const sinal = pendente.giro < 0 ? -1 : 1
        const [q, id] = adicionarCarga(portico, { tipo: "momento", ...pendente.onde, mz: sinal * 1e6, caso: casoAtivo })
        aoMudar(q); selecionar(id)
        abrirValor(id, pendente.x, pendente.y, sinal > 0 ? "Momento (anti-horário)" : "Momento (horário)", "kN·m", 1)
      }
      definirPendente(null)
      return
    }
    if (ferramenta === "torque") {
      // Torque no eixo de uma peça (eixo, barra reta): um clique sobre ela e o valor ao lado.
      const p = encaixar(m.x, m.y)
      const onde = ondeDaCarga(p)
      const peca = onde?.peca ?? (onde?.no ? (portico.pecas ?? []).find((pc) => pc.no_i === onde.no || pc.no_j === onde.no)?.id : null)
      if (!peca) return
      const pc = (portico.pecas ?? []).find((x) => x.id === peca)!
      const s = onde?.peca ? onde.s : pc.no_i === onde?.no ? 0 : comprimento(portico, pc)
      const [q, id] = adicionarCarga(portico, { tipo: "torque", peca, s, t: 1e6, caso: casoAtivo })
      aoMudar(q); selecionar(id)
      abrirValor(id, p.x, p.y, "Torque (no eixo)", "kN·m", 1)
      return
    }
    if (ferramenta === "distribuida") {
      if (!pendente || pendente.tipo !== "distribuida") {
        const p = encaixar(m.x, m.y)
        const pecas = pecasNoPonto(p.x, p.y)
        if (pecas.length) definirPendente({ tipo: "distribuida", x: p.x, y: p.y, pecas })
        return
      }
      const fim = encaixar(m.x, m.y)
      const peca = trechoDaDistribuida(pendente, fim)
      if (!peca) return  // o fim precisa estar na mesma peça
      const [q, id] = adicionarCarga(portico, { tipo: "distribuida", peca: peca.peca.id, a: peca.a, b: peca.b, wi: -5, wf: null, direcao: "global", caso: casoAtivo } as Omit<Distribuida, "id">)
      aoMudar(q); selecionar(id)
      const meio = pontoNaPeca(portico, peca.peca, (peca.a + (peca.b ?? comprimento(portico, peca.peca))) / 2)
      abrirValor(id, meio.x, meio.y, "Distribuída (para baixo)", "kN/m", 5)
      definirPendente(null)
      return
    }
    // selecionar: o alvo do clique já foi pego pelos elementos
  }

  /** O trecho da distribuída entre o primeiro clique e o ponto: a, b (null = até o fim) e a peça. */
  function trechoDaDistribuida(pend: { x: number; y: number; pecas: string[] }, fim: { x: number; y: number }) {
    const candidatas = (portico.pecas ?? []).filter((pc) => pend.pecas.includes(pc.id) && projetar(portico, pc, fim.x, fim.y).fora <= tol)
    const peca = candidatas[0]
    if (!peca) return null
    const l = comprimento(portico, peca)
    let a = sNaPeca(peca, pend.x, pend.y), b = sNaPeca(peca, fim.x, fim.y)
    if (Math.abs(b - a) < PASSO_NA_PECA / 2) { a = 0; b = l }  // dois cliques no mesmo ponto: a peça inteira
    if (b < a) [a, b] = [b, a]
    return { peca, a, b: l - b < 1e-6 ? null : b }
  }

  function mover(e: PE<SVGSVGElement>) {
    const { sx, sy } = local(e)
    const m = mundo(sx, sy)
    definirCursor(encaixar(m.x, m.y))
    definirBruto({ x: m.x, y: m.y, shift: e.shiftKey })
    // Olhando (Forças): o valor dos esforços no ponto da peça sob o mouse.
    if (travado && (caso || envoltoria)) {
      const perto = pecaPerto(portico, m.x, m.y, tol * 1.5)
      definirLendo(perto ? { peca: perto.peca.id, s: perto.s, sx, sy } : null)
    }
    if (pendente?.tipo === "momento") {
      // O sentido é o giro que o mouse faz em volta do ponto.
      const dx = m.x - pendente.x, dy = m.y - pendente.y
      if (Math.hypot(dx, dy) * v.k > PX_DE_ENCAIXE) {
        const ang = Math.atan2(dy, dx)
        if (pendente.ultimo !== null) {
          let d = ang - pendente.ultimo
          if (d > Math.PI) d -= 2 * Math.PI
          if (d < -Math.PI) d += 2 * Math.PI
          definirPendente({ ...pendente, ultimo: ang, giro: Math.max(-2 * Math.PI, Math.min(2 * Math.PI, pendente.giro + d)) })
        } else definirPendente({ ...pendente, ultimo: ang })
      }
    }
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
  const emT = useMemo(() => nosEmT(portico), [portico])
  // Deslocamentos para a deformada (escala: o maior vira 8 % do tamanho do desenho)
  const desl = modoLivre ?? (deformada ? caso?.deslocamentos : null)
  const tamanho = Math.max(1, ...nos.map((n) => Math.abs(n.x)), ...nos.map((n) => Math.abs(n.y)))
  // O maior deslocamento ao longo das peças (no meio do vão pode ser bem maior que nos nós).
  const maiorDesl = desl ? Math.max(1e-12, ...Object.values(desl).map(([a = 0, b = 0]) => Math.hypot(a, b)),
    ...(!modoLivre && caso ? caso.pecas.flatMap((r) => r.pontos.map((q) => Math.hypot(q.ux, q.uy))) : [])) : 1
  const escalaDesl = modoLivre ? (0.08 * tamanho / maiorDesl) * fase : (0.08 * tamanho * escala) / maiorDesl
  // As curvas de cada peça: do caso (uma) ou da envoltória (o maior e o menor em cada ponto).
  const curvas = useMemo(() => {
    if (!diagrama) return []
    if (envoltoria) {
      const ch = (k: "max" | "min") => `${diagrama}_${k}` as const
      return envoltoria.flatMap((e) => [
        { peca: e.peca, s: e.s, v: e[ch("max")], tipo: "max" as const },
        { peca: e.peca, s: e.s, v: e[ch("min")], tipo: "min" as const },
      ])
    }
    return (caso?.pecas ?? []).map((r) => ({ peca: r.peca, s: r.pontos.map((p) => p.s), v: r.pontos.map((p) => p[diagrama]), tipo: "caso" as const }))
  }, [diagrama, envoltoria, caso])
  const maiorDiag = Math.max(1e-12, ...curvas.flatMap((c) => c.v.map(Math.abs)))
  const maiorReacao = caso ? Math.max(1e-9, ...caso.reacoes.map((r) => Math.hypot(r.rx, r.ry))) : 1

  return (
    <div ref={caixa} className="relative h-full min-h-0 w-full overflow-hidden rounded border border-line bg-bg" data-testid="prancheta-do-conjunto">
      <svg width={tam.w} height={tam.h} className={ferramenta === "selecionar" ? "cursor-default" : "cursor-crosshair"}
        onPointerDown={clicar} onPointerMove={mover} onPointerUp={() => { arraste.current = null }} onPointerLeave={() => definirLendo(null)}
        onWheel={zoom} onContextMenu={(e) => e.preventDefault()} role="application" aria-label="Prancheta do conjunto">
        <Grade v={v} tam={tam} tela={tela} />
        {/* diagrama sobre as peças, com o valor nos extremos (M do lado tracionado) */}
        {curvas.map((curva) => {
          const peca = pecas.find((x) => x.id === curva.peca)
          if (!peca || curva.s.length < 2) return null
          const alt = 0.12 * Math.min(tam.w, tam.h) * escala
          const sinal = diagrama === "M" ? -1 : 1
          const fora = (s: number, valor: number, mais = 0) => {
            const base = pontoNaPeca(portico, peca, s)
            const t = tela(base.x, base.y)
            const d = (valor / maiorDiag) * alt * sinal
            const extra = d === 0 ? 0 : Math.sign(d) * mais
            return { x: t.x - base.sn * (d + extra), y: t.y - base.c * (d + extra) }
          }
          const pts = curva.s.map((s, i) => fora(s, curva.v[i] ?? 0))
          const a = tela(...xy(pontoNaPeca(portico, peca, curva.s[0]!))), b = tela(...xy(pontoNaPeca(portico, peca, curva.s[curva.s.length - 1]!)))
          const cor = curva.tipo === "min" ? COR.carga : COR.diag
          const rotulos = extremos(curva.s, curva.v, maiorDiag).filter((e) => curva.tipo === "caso" || (curva.tipo === "max" ? e.v > 0 : e.v < 0))
          return (
            <g key={`d-${curva.peca}-${curva.tipo}`} pointerEvents="none" data-testid={`diagrama-${curva.peca}${curva.tipo === "caso" ? "" : `-${curva.tipo}`}`}>
              <polygon points={`${a.x},${a.y} ${pts.map((q) => `${q.x},${q.y}`).join(" ")} ${b.x},${b.y}`}
                fill={cor} fillOpacity={curva.tipo === "caso" ? 0.15 : 0.08} stroke={cor} strokeWidth={1.2} />
              {rotulos.map((e) => {
                const q = fora(e.s, e.v, 12)
                return (
                  <text key={e.v > 0 ? "mais" : "menos"} x={q.x} y={q.y + 4} fontSize={11} textAnchor="middle" fill={cor}
                    stroke="var(--color-bg)" strokeWidth={3} paintOrder="stroke" data-testid={`rotulo-${curva.peca}-${e.v > 0 ? "mais" : "menos"}${curva.tipo === "min" ? "-env" : ""}`}>
                    {texto(diagrama!, e.v)}
                  </text>
                )
              })}
            </g>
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
              {/* ponta articulada: um anel na própria peça, logo antes do nó */}
              {([[peca.articulada_i, ta, tb], [peca.articulada_j, tb, ta]] as const).map(([solta, de, para], k) => {
                if (!solta) return null
                const d = Math.hypot(para.x - de.x, para.y - de.y) || 1
                const cx = de.x + ((para.x - de.x) / d) * 11, cy = de.y + ((para.y - de.y) / d) * 11
                return <circle key={k} cx={cx} cy={cy} r={4} fill="var(--color-bg)" stroke={sel ? COR.sel : COR.peca} strokeWidth={1.6}
                  pointerEvents="none" data-testid={`ponta-articulada-${peca.id}-${k ? "j" : "i"}`} />
              })}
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
              {emT.has(n.id) && (
                <circle cx={t.x} cy={t.y} r={9} fill="none" stroke={COR.sel} strokeWidth={1.5} strokeDasharray="3 2" pointerEvents="none"
                  data-testid={`ligacao-em-t-${n.id}`}><title>Ligada no meio de outra peça</title></circle>
              )}
              {n.capacidade && (
                <text x={t.x + 9} y={t.y + 15} fontSize={10} fill="var(--color-muted)" pointerEvents="none">⛨</text>
              )}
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
          const outroCaso = (c.caso ?? "C1") !== casoAtivo
          if (outroCaso && caso) return null  // no modo Forças, só as cargas do caso mostrado
          const sel = selecao === c.id
          const pegar = (e: PE) => { if (ferramenta === "selecionar") { e.stopPropagation(); selecionar(c.id) } }
          if (c.tipo === "distribuida") {
            const peca = pecas.find((x) => x.id === c.peca)
            if (!peca) return null
            return <g key={c.id} opacity={outroCaso ? 0.25 : 1}><Distribuida carga={c} portico={portico} peca={peca} tela={tela} sel={sel} aoPegar={pegar} /></g>
          }
          if (c.tipo === "torque") {
            const peca = pecas.find((x) => x.id === c.peca)
            if (!peca) return null
            const base = pontoNaPeca(portico, peca, c.s ?? 0)
            const t = tela(base.x, base.y)
            // seta dupla ao longo do eixo da peça (regra da mão direita), um pouco acima dela
            const dx = base.c * Math.sign(c.t || 1), dy = -base.sn * Math.sign(c.t || 1)
            const ox = t.x - base.sn * 16, oy = t.y - base.c * 16
            return (
              <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`} opacity={outroCaso ? 0.25 : 1}>
                <Seta x={ox + dx * 18} y={oy + dy * 18} dx={dx} dy={dy} comp={36} cor={sel ? COR.sel : COR.carga} chegando />
                <Seta x={ox + dx * 26} y={oy + dy * 26} dx={dx} dy={dy} comp={10} cor={sel ? COR.sel : COR.carga} chegando />
                <text x={ox + 22} y={oy - 8} fontSize={11} fill={COR.carga}>T {kNm(Math.abs(c.t ?? 0))} kN·m</text>
              </g>
            )
          }
          const p = pontoDaCarga(portico, c)
          if (!p) return null
          const t = tela(p.x, p.y)
          if (c.tipo === "momento") {
            const anti = (c.mz ?? 0) >= 0
            return (
              <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`} opacity={outroCaso ? 0.25 : 1}>
                <path d={`M ${t.x + 16} ${t.y} A 16 16 0 1 ${anti ? 0 : 1} ${t.x} ${t.y - 16}`} fill="none" stroke={sel ? COR.sel : COR.carga} strokeWidth={2} />
                <polygon points={anti ? `${t.x},${t.y - 16} ${t.x + 7},${t.y - 21} ${t.x + 7},${t.y - 11}` : `${t.x},${t.y - 16} ${t.x - 7},${t.y - 21} ${t.x - 7},${t.y - 11}`} fill={sel ? COR.sel : COR.carga} />
                <text x={t.x + 20} y={t.y - 14} fontSize={11} fill={COR.carga}>{kNm(c.mz ?? 0)} kN·m</text>
              </g>
            )
          }
          // Força ao longo da peça e perpendicular a ela (local): em componentes globais para a seta.
          const [gx, gy] = componentesGlobais(portico, c)
          const f = Math.hypot(gx, gy) || 1
          return (
            <g key={c.id} onPointerDown={pegar} className="cursor-pointer" data-testid={`carga-${c.id}`} opacity={outroCaso ? 0.25 : 1}>
              <Seta x={t.x} y={t.y} dx={gx / f} dy={-gy / f} comp={48} cor={sel ? COR.sel : COR.carga} chegando
                texto={`${kN(f)} kN${c.excentricidade_mm ? ` · e ${Math.round(c.excentricidade_mm)} mm` : ""}`} />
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
        {/* o que impede a conta */}
        {destaque && (() => {
          const alvo = posicaoDoItem(portico, destaque)
          if (!alvo) return null
          if (alvo.tipo === "peca") {
            const a = tela(alvo.a.x, alvo.a.y), b = tela(alvo.b.x, alvo.b.y)
            return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR.erro} strokeWidth={11} strokeOpacity={0.35} strokeLinecap="round"
              pointerEvents="none" data-testid={`destaque-${destaque}`} />
          }
          const q = tela(alvo.x, alvo.y)
          return <circle cx={q.x} cy={q.y} r={22} fill={COR.erro} fillOpacity={0.15} stroke={COR.erro} strokeWidth={2} strokeDasharray="4 3"
            pointerEvents="none" data-testid={`destaque-${destaque}`} />
        })()}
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
        {pendente && <Previa pendente={pendente} cursor={cursor} bruto={bruto} portico={portico} tela={tela}
          direcao={pendente.tipo === "forca" ? direcaoDaForca(pendente, bruto) : null}
          trecho={pendente.tipo === "distribuida" && cursor ? trechoDaDistribuida(pendente, cursor) : null} />}
        {ferramenta !== "selecionar" && cursor && (() => {
          const t = tela(cursor.x, cursor.y)
          const dica = dicaDoCursor(ferramenta, pendente, cursor, !!inicio)
          return (
            <g pointerEvents="none">
              <circle cx={t.x} cy={t.y} r={cursor.peca && !cursor.no ? 5 : 4} fill={cursor.peca && !cursor.no ? COR.sel : "none"} fillOpacity={0.25} stroke={COR.sel} />
              {dica && (
                <g data-testid="dica-do-cursor">
                  <rect x={t.x + 10} y={t.y + 8} width={dica.length * 6.2 + 10} height={17} rx={3} fill="var(--color-panel)" stroke="var(--color-line)" opacity={0.95} />
                  <text x={t.x + 15} y={t.y + 20} fontSize={11} fill="var(--color-text)">{dica}</text>
                </g>
              )}
            </g>
          )
        })()}
        {lendo && (() => {
          const peca = pecas.find((x) => x.id === lendo.peca)
          if (!peca) return null
          const base = pontoNaPeca(portico, peca, lendo.s), q = tela(base.x, base.y)
          const nx = base.sn, ny = base.c  // perpendicular à peça, na tela
          return <line x1={q.x - nx * 40} y1={q.y - ny * 40} x2={q.x + nx * 40} y2={q.y + ny * 40} stroke={COR.sel} strokeWidth={1} strokeDasharray="3 2" pointerEvents="none" />
        })()}
      </svg>
      {lendo && (() => {
        const peca = pecas.find((x) => x.id === lendo.peca)
        if (!peca) return null
        const env = envoltoria?.find((e) => e.peca === peca.id)
        const pontos = caso?.pecas.find((r) => r.peca === peca.id)?.pontos
        const linhas: [string, string][] = []
        if (env && diagrama) {
          const ler = (k: "max" | "min") => {
            const vs = env[`${diagrama}_${k}`], pts = env.s.map((s) => ({ s }))
            return texto(diagrama, interpola(pts, vs, lendo.s))
          }
          linhas.push([`${NOME[diagrama]} maior`, ler("max")], [`${NOME[diagrama]} menor`, ler("min")])
        } else if (pontos) {
          const v = lerNaPeca(pontos, lendo.s)
          for (const g of ["N", "V", "M", "flecha"] as const) linhas.push([NOME[g], texto(g, v[g])])
        }
        if (!linhas.length) return null
        return (
          <div className="pointer-events-none absolute z-20 rounded border border-line bg-panel px-2 py-1 font-mono text-[11px] shadow-lg"
            style={{ left: Math.min(lendo.sx + 14, tam.w - 170), top: Math.min(lendo.sy + 14, tam.h - 110) }} data-testid="leitura-da-peca">
            <div className="font-sans text-muted">{peca.nome || peca.id} · s = {fmt(lendo.s / 1000)} m</div>
            {linhas.map(([r, v]) => <div key={r}>{r} = {v}</div>)}
          </div>
        )
      })()}
      {deformada && desl && !modoLivre && (
        <div className="pointer-events-none absolute top-1 left-2 text-[11px] text-muted" data-testid="fator-da-deformada">
          deformada ampliada {fmt(escalaDesl, 2)}×
        </div>
      )}
      {valor && (
        <form className="absolute z-20 flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-1 text-[11.5px] shadow-lg"
          style={{ left: Math.min(Math.max(4, valor.sx + 14), tam.w - 220), top: Math.min(Math.max(4, valor.sy - 40), tam.h - 36) }}
          onSubmit={(e) => { e.preventDefault(); gravarValor(new FormData(e.currentTarget).get("valor") as string) }}
          data-testid="valor-da-carga">
          <span className="text-muted">{valor.rotulo}</span>
          <CampoDoValor inicial={valor.inicial} aoGravar={gravarValor} aoDesistir={() => definirValor(null)} />
          <span className="text-muted">{valor.unidade}</span>
        </form>
      )}
      <button type="button" className="absolute right-2 bottom-1 rounded border border-line bg-panel px-2 text-[11px] hover:bg-surface"
        onClick={() => definirVista(enquadrar(portico, tam))} data-testid="enquadrar">Enquadrar</button>
      <div className="pointer-events-none absolute bottom-1 left-2 text-[11px] text-muted">
        {cursor ? `x ${Math.round(cursor.x)} · y ${Math.round(cursor.y)} mm` : ""} · roda = zoom, arrastar o fundo = mover{pendente ? " · Esc desiste" : ""}
      </div>
    </div>
  )
}

const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y]

/** A força em componentes globais (a local vai ao longo e perpendicular à peça). */
function componentesGlobais(p: Portico, c: Extract<Carga, { tipo: "forca" }>): [number, number] {
  const fx = c.fx ?? 0, fy = c.fy ?? 0
  if (c.direcao !== "local" || !c.peca) return [fx, fy]
  const peca = (p.pecas ?? []).find((x) => x.id === c.peca)
  if (!peca) return [fx, fy]
  const b = pontoNaPeca(p, peca, 0)
  return [fx * b.c - fy * b.sn, fx * b.sn + fy * b.c]
}

/** Onde fica um item do desenho, para marcá-lo: a peça inteira ou um ponto. */
function posicaoDoItem(p: Portico, id: string): { tipo: "peca"; a: { x: number; y: number }; b: { x: number; y: number } } | { tipo: "ponto"; x: number; y: number } | null {
  const peca = (p.pecas ?? []).find((x) => x.id === id)
  if (peca) {
    const a = noPorId(p, peca.no_i), b = noPorId(p, peca.no_j)
    return a && b ? { tipo: "peca", a, b } : null
  }
  const no = noPorId(p, id) ?? noPorId(p, (p.apoios ?? []).find((a) => a.id === id)?.no ?? "")
  if (no) return { tipo: "ponto", x: no.x, y: no.y }
  const carga = (p.cargas ?? []).find((c) => c.id === id)
  if (!carga) return null
  if (carga.tipo === "distribuida" || carga.tipo === "torque") {
    const pc = (p.pecas ?? []).find((x) => x.id === carga.peca)
    if (!pc) return null
    const pt = pontoNaPeca(p, pc, carga.tipo === "torque" ? (carga.s ?? 0) : ((carga.a ?? 0) + (carga.b ?? comprimento(p, pc))) / 2)
    return { tipo: "ponto", x: pt.x, y: pt.y }
  }
  const pt = pontoDaCarga(p, carga)
  return pt ? { tipo: "ponto", ...pt } : null
}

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
      {tipo === "deslizante" && (
        // engaste sobre roletes: trava o giro e a direção perpendicular ao trilho, corre ao longo dele
        <>
          <line x1={x - 14} y1={y + 3} x2={x + 14} y2={y + 3} strokeWidth={3} />
          <circle cx={x - 7} cy={y + 9} r={3} />
          <circle cx={x + 7} cy={y + 9} r={3} />
          <line x1={x - 15} y1={y + 13} x2={x + 15} y2={y + 13} />
          {[-12, -4, 4, 12].map((d) => <line key={d} x1={x + d} y1={y + 14} x2={x + d - 5} y2={y + 19} />)}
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
    const [dx, dy] = carga.direcao === "local" ? [-base.sn * Math.sign(w), -base.c * Math.sign(w)]
      : carga.direcao === "axial" ? [base.c * Math.sign(w), -base.sn * Math.sign(w)] : [0, -Math.sign(w)]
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

/**
 * O campo do valor da carga recém-posta. O foco vem no tique seguinte: o clique que pôs a carga
 * ainda vai tirar o foco de qualquer campo (o mousedown vem depois do pointerdown).
 */
function CampoDoValor({ inicial, aoGravar, aoDesistir }: { inicial: number; aoGravar: (texto: string) => void; aoDesistir: () => void }) {
  const campo = useRef<HTMLInputElement>(null)
  const pronto = useRef(false)
  useEffect(() => {
    const id = window.setTimeout(() => { campo.current?.focus(); campo.current?.select(); pronto.current = true }, 0)
    return () => window.clearTimeout(id)
  }, [])
  return (
    <input ref={campo} name="valor" defaultValue={String(inicial).replace(".", ",")}
      className="h-6 w-16 rounded border border-line bg-surface px-1 text-right font-mono text-[12px]" data-testid="valor-da-carga-campo"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); aoDesistir() } }}
      onBlur={(e) => { if (pronto.current) aoGravar(e.currentTarget.value) }} />
  )
}

/** O texto ao lado do cursor: em que ele vai encaixar e qual é o próximo clique. */
function dicaDoCursor(ferramenta: Ferramenta, pendente: Pendente | null, c: Encaixe, desenhando: boolean): string | null {
  const alvo = c.no ? `nó ${c.no}` : c.peca ? `${c.peca.nome || c.peca.id} · ${Math.round(c.s ?? 0)} mm` : null
  if (pendente?.tipo === "forca") return "2º clique: para onde a força aponta (Shift: ângulo livre)"
  if (pendente?.tipo === "momento") return `2º clique: gire o mouse em volta para o sentido (${pendente.giro < 0 ? "horário" : "anti-horário"})`
  if (pendente?.tipo === "distribuida") return c.peca || c.no ? `fim da distribuída: ${alvo ?? ""}` : "fim da distribuída: na mesma peça"
  if (ferramenta === "peca") {
    if (c.peca && !c.no) return `${desenhando ? "termina" : "começa"} no meio de ${c.peca.nome || c.peca.id}: liga a ela`
    if (c.no) return `${desenhando ? "termina" : "começa"} no nó ${c.no}: liga às peças dele`
    return null
  }
  if (ferramenta.startsWith("apoio:") || ferramenta === "ligacao:pino") return alvo ? `em ${alvo}` : "clique num nó ou sobre uma peça"
  if (ferramenta === "forca" || ferramenta === "momento") return alvo ? `1º clique: ${alvo}` : "clique num nó ou sobre uma peça"
  if (ferramenta === "distribuida") return alvo ? `início da distribuída: ${alvo}` : "clique no início, sobre uma peça"
  if (ferramenta === "torque") return alvo ? `torque em ${alvo}` : "clique sobre a peça (eixo)"
  return null
}

function Previa({ pendente, cursor, bruto, portico, tela, direcao, trecho }: {
  pendente: Pendente; cursor: Encaixe | null; bruto: { x: number; y: number } | null; portico: Portico
  tela: (x: number, y: number) => { x: number; y: number }; direcao: [number, number] | null
  trecho: { peca: Peca; a: number; b: number | null } | null
}) {
  const t = tela(pendente.x, pendente.y)
  if (pendente.tipo === "forca" && direcao) {
    return <g pointerEvents="none" opacity={0.7}><Seta x={t.x} y={t.y} dx={direcao[0]} dy={-direcao[1]} comp={48} cor={COR.sel} chegando texto="10 kN" /></g>
  }
  if (pendente.tipo === "momento") {
    const anti = pendente.giro >= 0
    return (
      <g pointerEvents="none" opacity={0.75}>
        <path d={`M ${t.x + 18} ${t.y} A 18 18 0 1 ${anti ? 0 : 1} ${t.x} ${t.y - 18}`} fill="none" stroke={COR.sel} strokeWidth={2} />
        <polygon points={anti ? `${t.x},${t.y - 18} ${t.x + 7},${t.y - 23} ${t.x + 7},${t.y - 13}` : `${t.x},${t.y - 18} ${t.x - 7},${t.y - 23} ${t.x - 7},${t.y - 13}`} fill={COR.sel} />
        {bruto && (() => { const b = tela(bruto.x, bruto.y); return <line x1={t.x} y1={t.y} x2={b.x} y2={b.y} stroke={COR.sel} strokeDasharray="3 3" /> })()}
      </g>
    )
  }
  if (pendente.tipo === "distribuida") {
    if (trecho) {
      const carga: Distribuida = { id: "previa", tipo: "distribuida", peca: trecho.peca.id, a: trecho.a, b: trecho.b, wi: -5, wf: null, direcao: "global", caso: "" }
      return <g pointerEvents="none" opacity={0.6}><Distribuida carga={carga} portico={portico} peca={trecho.peca} tela={tela} sel aoPegar={() => {}} /></g>
    }
    const c = cursor ? tela(cursor.x, cursor.y) : t
    return <g pointerEvents="none"><circle cx={t.x} cy={t.y} r={4} fill={COR.sel} /><line x1={t.x} y1={t.y} x2={c.x} y2={c.y} stroke={COR.sel} strokeDasharray="4 3" /></g>
  }
  return null
}
