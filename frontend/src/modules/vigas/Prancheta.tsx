/**
 * A prancheta da barra reta: a barra de 0 a L, os apoios embaixo, as cargas em cima e as reações em
 * verde, com a cadeia de cotas. Clique para pôr (a distribuída pede o começo e o fim), arraste para
 * mover (as pontas da distribuída mudam o trecho; a ponta da barra muda L), duplo clique para o valor.
 * O x encaixa nos pontos que já existem e na grade; Alt deixa livre.
 */
import { useEffect, useRef, useState, type PointerEvent as EventoDePonteiro, type ReactNode } from "react"

import {
  DEFINICAO_DA_CARGA, encaixar, fmt, itemDe, limitar, moverItem, comComprimento, novoId, redondo, trocarCarga,
  type ApoioDaViga, type CargaDaViga, type ModeloDaViga, type ResultadoDaViga, type TipoDeApoio, type TipoDeCarga,
} from "./lib/viga"

export type FerramentaDaViga = "selecionar" | `apoio:${TipoDeApoio}` | "rotula" | TipoDeCarga

/** As margens da prancheta e dos diagramas: o mesmo x cai no mesmo pixel nos dois. */
export const MARGEM_ESQ = 64
export const MARGEM_DIR = 40

export function escalaX(largura: number, L: number) {
  const util = Math.max(largura - MARGEM_ESQ - MARGEM_DIR, 10)
  return {
    px: (x: number) => MARGEM_ESQ + (x / L) * util,
    xDe: (px: number) => ((px - MARGEM_ESQ) / util) * L,
    porMetro: util / L,
  }
}

const ALTURA = 250
const Y = 120
const COR = { barra: "var(--color-text)", sel: "var(--color-accent)", carga: "#e5484d", reacao: "#30a46c", erro: "#e5484d", fraco: "var(--color-muted)" }

interface Props {
  modelo: ModeloDaViga
  resultado: ResultadoDaViga | null
  largura: number
  ferramenta: FerramentaDaViga
  selecao: string | null
  cursorX: number | null
  aoSelecionar: (id: string | null) => void
  /** Uma mudança do desenho; ``juntar`` = parte de um arrasto (um passo só no desfazer). */
  aoMudar: (m: ModeloDaViga, juntar?: boolean) => void
  aoCursor: (x: number | null) => void
  aoTerminarArrasto: () => void
}

type Arrasto =
  | { tipo: "item"; id: string; dx: number }
  | { tipo: "ponta"; id: string; ponta: "x_m" | "x2_m" }
  | { tipo: "comprimento" }

interface Rapido { id: string }

export function PranchetaDaViga(props: Props) {
  const { modelo, resultado, largura, ferramenta, selecao, cursorX } = props
  const L = modelo.L_m ?? 6
  const { px, xDe, porMetro } = escalaX(largura, L)
  const svg = useRef<SVGSVGElement>(null)
  const [pendente, definirPendente] = useState<{ tipo: TipoDeCarga; x: number } | null>(null)
  const [arrasto, definirArrasto] = useState<Arrasto | null>(null)
  const [rapido, definirRapido] = useState<Rapido | null>(null)
  const [encaixe, definirEncaixe] = useState<{ x: number; ponto: boolean } | null>(null)
  const errado = resultado?.erro ? resultado.item ?? null : null

  useEffect(() => definirPendente(null), [ferramenta])
  useEffect(() => {
    const sair = (e: KeyboardEvent) => e.key === "Escape" && definirPendente(null)
    window.addEventListener("keydown", sair)
    return () => window.removeEventListener("keydown", sair)
  }, [])

  function xDoEvento(e: { clientX: number; altKey: boolean }, ignorar?: string | null) {
    const caixa = svg.current!.getBoundingClientRect()
    const bruto = xDe(e.clientX - caixa.left)
    return encaixar(bruto, modelo, 8 / porMetro, e.altKey, ignorar)
  }

  function mover(e: EventoDePonteiro<SVGSVGElement>) {
    const caixa = svg.current!.getBoundingClientRect()
    const bruto = xDe(e.clientX - caixa.left)
    props.aoCursor(bruto >= 0 && bruto <= L ? bruto : null)
    if (arrasto) {
      if (arrasto.tipo === "comprimento") {
        const novo = Math.max(redondo(xDoEvento(e).x), 0.01)
        const livre = e.altKey ? redondo(Math.max(xDe(e.clientX - caixa.left), 0.01)) : novo
        props.aoMudar(comComprimento(modelo, livre), true)
        return
      }
      // O item encaixa pela posição dele (não pela do mouse): a mão pode ter pegado no meio da seta.
      const alvo = encaixar(bruto - (arrasto.tipo === "item" ? arrasto.dx : 0), modelo, 8 / porMetro, e.altKey, arrasto.id)
      definirEncaixe(alvo)
      if (arrasto.tipo === "item") props.aoMudar(moverItem(modelo, arrasto.id, alvo.x), true)
      else props.aoMudar(trocarCarga(modelo, arrasto.id, { [arrasto.ponta]: alvo.x }), true)
      return
    }
    definirEncaixe(ferramenta === "selecionar" ? null : xDoEvento(e))
  }

  function soltar() {
    if (arrasto) props.aoTerminarArrasto()
    definirArrasto(null)
    definirEncaixe(null)
  }

  function clicarNoFundo(e: EventoDePonteiro<SVGSVGElement>) {
    if (e.button !== 0) return
    if (ferramenta === "selecionar") {
      props.aoSelecionar(null)
      return
    }
    const { x } = xDoEvento(e)
    if (ferramenta.startsWith("apoio:")) {
      const tipo = ferramenta.slice(6) as TipoDeApoio
      const existente = (modelo.apoios ?? []).find((a) => Math.abs(a.x_m - x) < 1e-9)
      if (existente) {
        props.aoMudar({ ...modelo, apoios: (modelo.apoios ?? []).map((a) => (a.id === existente.id ? { ...a, tipo } : a)) })
        props.aoSelecionar(existente.id)
        return
      }
      const novo: ApoioDaViga = { id: novoId(modelo, ""), tipo, x_m: x, ...(tipo === "mola" ? { kv_N_mm: 1000 } : {}) }
      props.aoMudar({ ...modelo, apoios: [...(modelo.apoios ?? []), novo] })
      props.aoSelecionar(novo.id)
      return
    }
    if (ferramenta === "rotula") {
      const id = novoId(modelo, "R")
      props.aoMudar({ ...modelo, rotulas: [...(modelo.rotulas ?? []), { id, x_m: x }] })
      props.aoSelecionar(id)
      return
    }
    const def = DEFINICAO_DA_CARGA[ferramenta as TipoDeCarga]
    if (def.trecho && !pendente) {
      definirPendente({ tipo: def.tipo, x })
      return
    }
    const id = novoId(modelo, def.prefixo)
    const carga: CargaDaViga = def.trecho
      ? { id, tipo: def.tipo, x_m: Math.min(pendente!.x, x), x2_m: Math.max(pendente!.x, x), valor: def.padrao, caso: "" }
      : { id, tipo: def.tipo, x_m: x, valor: def.padrao, caso: "" }
    if (def.trecho && Math.abs(pendente!.x - x) < 1e-9) return
    definirPendente(null)
    props.aoMudar({ ...modelo, cargas: [...(modelo.cargas ?? []), carga] })
    props.aoSelecionar(id)
    definirRapido({ id })
  }

  function pegar(e: EventoDePonteiro, id: string, x: number) {
    if (ferramenta !== "selecionar" || e.button !== 0) return
    e.stopPropagation()
    props.aoSelecionar(id)
    svg.current?.setPointerCapture(e.pointerId)
    const caixa = svg.current!.getBoundingClientRect()
    definirArrasto({ tipo: "item", id, dx: xDe(e.clientX - caixa.left) - x })
  }
  function pegarPonta(e: EventoDePonteiro, id: string, ponta: "x_m" | "x2_m") {
    if (ferramenta !== "selecionar" || e.button !== 0) return
    e.stopPropagation()
    props.aoSelecionar(id)
    svg.current?.setPointerCapture(e.pointerId)
    definirArrasto({ tipo: "ponta", id, ponta })
  }

  const cor = (id: string, base: string) => (id === errado ? COR.erro : id === selecao ? COR.sel : base)
  const alvoDoRapido = rapido ? itemDe(modelo, rapido.id) : null

  return (
    <div className="relative select-none" style={{ height: ALTURA }}>
      <svg ref={svg} width={largura} height={ALTURA} className={ferramenta === "selecionar" ? "cursor-default" : "cursor-crosshair"}
        onPointerMove={mover} onPointerUp={soltar} onPointerLeave={() => { if (!arrasto) { props.aoCursor(null); definirEncaixe(null) } }}
        onPointerDown={clicarNoFundo} data-testid="prancheta-da-viga" role="img" aria-label="Prancheta da viga">
        <Grade L={L} px={px} />
        <Cotas modelo={modelo} px={px} />
        {/* Barra */}
        <rect x={px(0)} y={Y - 4} width={Math.max(px(L) - px(0), 1)} height={8} rx={1.5}
          fill={errado === "barra" || errado === "secao" || errado === "material" ? COR.erro : "var(--color-text)"} opacity={0.88} />
        <rect x={px(L) - 5} y={Y - 12} width={10} height={24} fill="transparent" className={ferramenta === "selecionar" ? "cursor-ew-resize" : ""}
          onPointerDown={(e) => {
            if (ferramenta !== "selecionar" || e.button !== 0) return
            e.stopPropagation()
            svg.current?.setPointerCapture(e.pointerId)
            definirArrasto({ tipo: "comprimento" })
          }}
          data-testid="ponta-da-barra">
          <title>Arraste para mudar o comprimento da barra</title>
        </rect>
        {(modelo.cargas ?? []).filter((c) => c.x2_m != null).map((c) => (
          <Trecho key={c.id} carga={c} px={px} cor={cor(c.id, COR.carga)} escala={maiorTrecho(modelo, c.tipo)} selecionada={c.id === selecao}
            aoPegar={(e) => pegar(e, c.id, c.x_m)} aoPegarPonta={(e, p) => pegarPonta(e, c.id, p)} aoEditar={() => definirRapido({ id: c.id })} />
        ))}
        {(modelo.cargas ?? []).filter((c) => c.x2_m == null).map((c) => (
          <Pontual key={c.id} carga={c} px={px} cor={cor(c.id, COR.carga)} largura={largura}
            aoPegar={(e) => pegar(e, c.id, c.x_m)} aoEditar={() => definirRapido({ id: c.id })} />
        ))}
        {(modelo.apoios ?? []).map((a) => (
          <g key={a.id} onPointerDown={(e) => pegar(e, a.id, a.x_m)} data-testid={`item-${a.id}`} className={ferramenta === "selecionar" ? "cursor-grab" : ""}>
            <rect x={px(a.x_m) - 14} y={Y + 2} width={28} height={28} fill="transparent" />
            <SimboloDoApoio tipo={a.tipo ?? "pino"} x={px(a.x_m)} cor={cor(a.id, "var(--color-text)")} naPonta={a.x_m <= 1e-9 ? "esq" : a.x_m >= L - 1e-9 ? "dir" : null} />
            <text x={px(a.x_m)} y={Y + 44} fontSize={10.5} textAnchor="middle" fill={cor(a.id, COR.fraco)} pointerEvents="none">{a.id}</text>
          </g>
        ))}
        {(modelo.rotulas ?? []).map((r) => (
          <g key={r.id} onPointerDown={(e) => pegar(e, r.id, r.x_m)} data-testid={`item-${r.id}`}>
            <circle cx={px(r.x_m)} cy={Y} r={6} fill="var(--color-bg)" stroke={cor(r.id, "var(--color-text)")} strokeWidth={2} />
            <text x={px(r.x_m)} y={Y - 10} fontSize={10} textAnchor="middle" fill={cor(r.id, COR.fraco)} pointerEvents="none">{r.id}</text>
          </g>
        ))}
        {!resultado?.erro && (resultado?.reacoes ?? []).map((r) => <Reacao key={r.apoio} reacao={r} px={px} aDireita={r.x_m < L * 0.85} />)}
        {/* Prévia do que o clique põe */}
        {encaixe && ferramenta !== "selecionar" && (
          <g pointerEvents="none" opacity={0.55}>
            <line x1={px(encaixe.x)} y1={20} x2={px(encaixe.x)} y2={ALTURA - 20} stroke={encaixe.ponto ? COR.sel : COR.fraco} strokeDasharray="3 3" />
            {pendente && <rect x={Math.min(px(pendente.x), px(encaixe.x))} y={Y - 40} width={Math.abs(px(encaixe.x) - px(pendente.x))} height={34}
              fill={COR.carga} opacity={0.25} />}
            <text x={px(encaixe.x) + 6} y={40} fontSize={11} fill="var(--color-text)">
              x = {fmt(encaixe.x)} m{pendente ? ` · trecho de ${fmt(Math.abs(encaixe.x - pendente.x))} m` : ""}
            </text>
          </g>
        )}
        {arrasto && encaixe && (
          <text x={px(encaixe.x) + 6} y={40} fontSize={11} fill="var(--color-text)" pointerEvents="none">x = {fmt(encaixe.x)} m</text>
        )}
        {cursorX != null && !encaixe && (
          <line x1={px(cursorX)} y1={10} x2={px(cursorX)} y2={ALTURA - 8} stroke="var(--color-accent)" strokeWidth={1} opacity={0.45} pointerEvents="none" />
        )}
      </svg>
      <div className="pointer-events-none absolute top-1 left-2 text-[11px] text-muted" data-testid="dica-da-viga">
        {dica(ferramenta, pendente)}
      </div>
      {alvoDoRapido?.tipo === "carga" && (
        <ValorRapido key={alvoDoRapido.item.id} carga={alvoDoRapido.item} esquerda={limitar(px(alvoDoRapido.item.x_m) - 20, 4, largura - 300)}
          aoGravar={(valor) => { props.aoMudar(trocarCarga(modelo, alvoDoRapido.item.id, { valor, valor2: null })); definirRapido(null) }}
          aoFechar={() => definirRapido(null)} />
      )}
    </div>
  )
}

function dica(ferramenta: FerramentaDaViga, pendente: { x: number } | null): string {
  if (pendente) return `Clique no fim do trecho (começa em ${fmt(pendente.x)} m) · Esc desiste`
  if (ferramenta === "selecionar") return "Arraste para mover · duplo clique numa carga para o valor · Delete apaga · Alt solta da grade"
  if (ferramenta.startsWith("apoio:")) return "Clique na barra para pôr o apoio (sobre outro apoio, troca o tipo)"
  if (ferramenta === "rotula") return "Clique onde a barra articula (momento zero ali)"
  return DEFINICAO_DA_CARGA[ferramenta as TipoDeCarga].dica
}

function maiorTrecho(m: ModeloDaViga, tipo: TipoDeCarga): number {
  let maior = 1e-9
  for (const c of m.cargas ?? []) if (c.tipo === tipo && c.x2_m != null) maior = Math.max(maior, Math.abs(c.valor), Math.abs(c.valor2 ?? c.valor))
  return maior
}

function Grade({ L, px }: { L: number; px: (x: number) => number }) {
  const passo = (() => {
    const alvo = L / 12
    const base = 10 ** Math.floor(Math.log10(alvo))
    return [1, 2, 5, 10].map((k) => k * base).find((p) => p >= alvo) ?? base * 10
  })()
  const linhas: ReactNode[] = []
  for (let k = 0; k * passo <= L + 1e-9; k++) {
    const x = px(k * passo)
    linhas.push(<line key={k} x1={x} y1={14} x2={x} y2={ALTURA - 40} stroke="var(--color-line)" strokeWidth={0.5} />)
  }
  return <g pointerEvents="none">{linhas}</g>
}

/** Cadeia de cotas nos pontos do modelo e o comprimento total embaixo. */
function Cotas({ modelo, px }: { modelo: ModeloDaViga; px: (x: number) => number }) {
  const L = modelo.L_m ?? 6
  const pontos = [...new Set([0, L, ...(modelo.apoios ?? []).map((a) => a.x_m), ...(modelo.rotulas ?? []).map((r) => r.x_m),
    ...(modelo.cargas ?? []).flatMap((c) => (c.x2_m != null ? [c.x_m, c.x2_m] : [c.x_m]))]
    .filter((x) => x >= -1e-9 && x <= L + 1e-9).map((x) => redondo(x)))].sort((a, b) => a - b)
  const y = Y + 100
  return (
    <g pointerEvents="none" fontSize={10} fill="var(--color-muted)">
      <line x1={px(0)} y1={y} x2={px(L)} y2={y} stroke="var(--color-muted)" strokeWidth={0.8} />
      {pontos.map((x) => <line key={x} x1={px(x)} y1={y - 4} x2={px(x)} y2={y + 4} stroke="var(--color-muted)" strokeWidth={0.8} />)}
      {pontos.length > 2 && pontos.slice(1).map((x, k) => {
        const a = pontos[k]!
        return px(x) - px(a) > 26 ? <text key={x} x={(px(a) + px(x)) / 2} y={y - 4} textAnchor="middle">{fmt(x - a, 3)}</text> : null
      })}
      <text x={(px(0) + px(L)) / 2} y={y + 16} textAnchor="middle" fill="var(--color-text)" data-testid="comprimento-na-prancheta">L = {fmt(L)} m</text>
    </g>
  )
}

function SimboloDoApoio({ tipo, x, cor, naPonta }: { tipo: TipoDeApoio; x: number; cor: string; naPonta: "esq" | "dir" | null }) {
  const topo = Y + 4
  const hachura = (y: number, largura = 26) => (
    <g>
      <line x1={x - largura / 2} y1={y} x2={x + largura / 2} y2={y} stroke={cor} strokeWidth={1.4} />
      {Array.from({ length: 6 }, (_, k) => {
        const xi = x - largura / 2 + (k * largura) / 5
        return <line key={k} x1={xi} y1={y} x2={xi - 5} y2={y + 6} stroke={cor} strokeWidth={0.9} />
      })}
    </g>
  )
  const parede = (lado: "esq" | "dir", deslizante = false) => {
    const s = lado === "esq" ? -1 : 1
    const xp = x + s * (deslizante ? 9 : 0)
    return (
      <g>
        <line x1={xp} y1={Y - 16} x2={xp} y2={Y + 16} stroke={cor} strokeWidth={2} />
        {Array.from({ length: 6 }, (_, k) => <line key={k} x1={xp} y1={Y - 16 + k * 6.4} x2={xp + s * 6} y2={Y - 12 + k * 6.4} stroke={cor} strokeWidth={0.9} />)}
        {deslizante && [-8, 8].map((dy) => <circle key={dy} cx={x + s * 4.5} cy={Y + dy} r={3} fill="var(--color-bg)" stroke={cor} strokeWidth={1.2} />)}
      </g>
    )
  }
  if (tipo === "pino") return (
    <g><polygon points={`${x},${topo} ${x - 10},${topo + 16} ${x + 10},${topo + 16}`} fill="var(--color-bg)" stroke={cor} strokeWidth={1.6} />{hachura(topo + 17)}</g>
  )
  if (tipo === "rolete") return (
    <g>
      <polygon points={`${x},${topo} ${x - 10},${topo + 14} ${x + 10},${topo + 14}`} fill="var(--color-bg)" stroke={cor} strokeWidth={1.6} />
      <circle cx={x - 5} cy={topo + 17.5} r={3} fill="var(--color-bg)" stroke={cor} strokeWidth={1.2} />
      <circle cx={x + 5} cy={topo + 17.5} r={3} fill="var(--color-bg)" stroke={cor} strokeWidth={1.2} />
      {hachura(topo + 21)}
    </g>
  )
  if (tipo === "engaste") return naPonta ? parede(naPonta) : (
    <g><rect x={x - 9} y={Y - 14} width={18} height={28} fill="none" stroke={cor} strokeWidth={1.8} />{hachura(Y + 15)}</g>
  )
  if (tipo === "deslizante") return parede(naPonta ?? "esq", true)
  if (tipo === "trava_axial") return (
    <g>
      <line x1={x - 13} y1={topo + 8} x2={x + 13} y2={topo + 8} stroke={cor} strokeWidth={1.6} />
      <line x1={x} y1={topo} x2={x} y2={topo + 8} stroke={cor} strokeWidth={1.6} />
      <text x={x} y={topo + 20} fontSize={9} textAnchor="middle" fill={cor}>↔</text>
    </g>
  )
  // Mola: zigue-zague até o chão.
  const pts = [`${x},${topo}`]
  for (let k = 1; k <= 6; k++) pts.push(`${x + (k % 2 ? 6 : -6)},${topo + k * 3}`)
  pts.push(`${x},${topo + 21}`)
  return <g><polyline points={pts.join(" ")} fill="none" stroke={cor} strokeWidth={1.5} />{hachura(topo + 22)}</g>
}

function Seta({ x1, y1, x2, y2, cor, largura = 1.8 }: { x1: number; y1: number; x2: number; y2: number; cor: string; largura?: number }) {
  const ang = Math.atan2(y2 - y1, x2 - x1)
  const a = 7, b = 0.42
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2 - Math.cos(ang) * 4} y2={y2 - Math.sin(ang) * 4} stroke={cor} strokeWidth={largura} />
      <polygon fill={cor} points={`${x2},${y2} ${x2 - a * Math.cos(ang - b)},${y2 - a * Math.sin(ang - b)} ${x2 - a * Math.cos(ang + b)},${y2 - a * Math.sin(ang + b)}`} />
    </g>
  )
}

function Arco({ x, y, r, anti, cor }: { x: number; y: number; r: number; anti: boolean; cor: string }) {
  // Três quartos de volta por cima, com a ponta no sentido do momento.
  const a0 = anti ? Math.PI * 0.05 : Math.PI * 0.95, a1 = anti ? Math.PI * 0.95 : Math.PI * 0.05
  const p = (a: number) => [x + r * Math.cos(a), y - r * Math.sin(a)] as const
  const [sx, sy] = p(a0), [ex, ey] = p(a1)
  const tang = anti ? a1 + Math.PI / 2 : a1 - Math.PI / 2
  return (
    <g>
      <path d={`M ${sx} ${sy} A ${r} ${r} 0 0 ${anti ? 0 : 1} ${ex} ${ey}`} fill="none" stroke={cor} strokeWidth={1.8} />
      <polygon fill={cor} points={`${ex + 6 * Math.cos(tang)},${ey - 6 * Math.sin(tang)} ${ex + 4 * Math.cos(tang + 2.3)},${ey - 4 * Math.sin(tang + 2.3)} ${ex + 4 * Math.cos(tang - 2.3)},${ey - 4 * Math.sin(tang - 2.3)}`} />
    </g>
  )
}

/** Onde cabe o rótulo: perto da ponta direita ele encosta pelo fim; perto da esquerda, pelo começo. */
function lugarDoRotulo(texto: string, x: number, ancora: "middle" | "start", largura: number) {
  const largo = texto.length * 5.8
  const inicio = ancora === "middle" ? x - largo / 2 : x
  if (inicio + largo > largura - 2) return { x: largura - 2, ancora: "end" as const }
  if (inicio < 2) return { x: 2, ancora: "start" as const }
  return { x, ancora }
}

function Pontual({ carga, px, cor, largura, aoPegar, aoEditar }: {
  carga: CargaDaViga; px: (x: number) => number; cor: string; largura: number; aoPegar: (e: EventoDePonteiro) => void; aoEditar: () => void
}) {
  const x = px(carga.x_m)
  const def = DEFINICAO_DA_CARGA[carga.tipo]
  const rotulo = `${carga.id} ${fmt(Math.abs(carga.valor), 3)} ${def.unidade}`
  const s = carga.valor >= 0 ? 1 : -1
  let desenho: ReactNode
  let alvo: { x: number; y: number; w: number; h: number }
  let lugar: { x: number; y: number; ancora: "middle" | "start" }
  if (carga.tipo === "forca") {
    desenho = carga.valor <= 0
      ? <Seta x1={x} y1={Y - 58} x2={x} y2={Y - 6} cor={cor} />
      : <Seta x1={x} y1={Y - 6} x2={x} y2={Y - 58} cor={cor} />
    alvo = { x: x - 12, y: Y - 66, w: 24, h: 60 }
    lugar = { x, y: Y - 64, ancora: "middle" }
  } else if (carga.tipo === "momento") {
    desenho = <Arco x={x} y={Y} r={20} anti={carga.valor >= 0} cor={cor} />
    alvo = { x: x - 24, y: Y - 26, w: 48, h: 22 }
    lugar = { x, y: Y - 26, ancora: "middle" }
  } else if (carga.tipo === "axial") {
    desenho = s > 0 ? <Seta x1={x} y1={Y - 16} x2={x + 38} y2={Y - 16} cor={cor} /> : <Seta x1={x + 38} y1={Y - 16} x2={x} y2={Y - 16} cor={cor} />
    alvo = { x: x - 4, y: Y - 26, w: 46, h: 20 }
    lugar = { x, y: Y - 22, ancora: "start" }
  } else {
    // Torque: o vetor de seta dupla ao longo do eixo (regra da mão direita).
    desenho = (
      <g>
        <Seta x1={x - s * 18} y1={Y - 16} x2={x + s * 18} y2={Y - 16} cor={cor} />
        <polygon fill={cor} points={`${x + s * 9},${Y - 16} ${x + s * 2},${Y - 20} ${x + s * 2},${Y - 12}`} />
      </g>
    )
    alvo = { x: x - 20, y: Y - 26, w: 40, h: 20 }
    lugar = { x: x + 22, y: Y - 20, ancora: "start" }
  }
  const pos = lugarDoRotulo(rotulo, lugar.x, lugar.ancora, largura)
  return (
    <g onPointerDown={aoPegar} onDoubleClick={aoEditar} data-testid={`item-${carga.id}`} className="cursor-pointer">
      <rect x={alvo.x} y={alvo.y} width={alvo.w} height={alvo.h} fill="transparent" />
      {desenho}
      <text x={pos.x} y={lugar.y} fontSize={10.5} textAnchor={pos.ancora} fill={cor} pointerEvents="none">{rotulo}</text>
    </g>
  )
}

function Trecho({ carga, px, cor, escala, selecionada, aoPegar, aoPegarPonta, aoEditar }: {
  carga: CargaDaViga; px: (x: number) => number; cor: string; escala: number; selecionada: boolean
  aoPegar: (e: EventoDePonteiro) => void; aoPegarPonta: (e: EventoDePonteiro, p: "x_m" | "x2_m") => void; aoEditar: () => void
}) {
  const x1 = px(Math.min(carga.x_m, carga.x2_m!)), x2 = px(Math.max(carga.x_m, carga.x2_m!))
  const def = DEFINICAO_DA_CARGA[carga.tipo]
  const w1 = carga.x_m <= carga.x2_m! ? carga.valor : carga.valor2 ?? carga.valor
  const w2 = carga.x_m <= carga.x2_m! ? carga.valor2 ?? carga.valor : carga.valor
  const altura = (w: number) => (Math.abs(w) < 1e-12 ? 0 : 10 + (34 * Math.abs(w)) / escala)
  const h1 = altura(w1), h2 = altura(w2)
  const base = Y - 7
  const rotulo = `${carga.id} ${fmt(Math.abs(w1), 3)}${w2 !== w1 ? `→${fmt(Math.abs(w2), 3)}` : ""} ${def.unidade}`
  if (carga.tipo === "axial_distribuida") {
    const n = Math.max(2, Math.floor((x2 - x1) / 22))
    const s = w1 >= 0 ? 1 : -1
    return (
      <g onPointerDown={aoPegar} onDoubleClick={aoEditar} data-testid={`item-${carga.id}`} className="cursor-pointer">
        <rect x={x1} y={Y - 24} width={x2 - x1} height={16} fill="transparent" />
        {Array.from({ length: n }, (_, k) => {
          const x = x1 + ((k + 0.5) * (x2 - x1)) / n
          return <Seta key={k} x1={x - s * 7} y1={Y - 14} x2={x + s * 7} y2={Y - 14} cor={cor} largura={1.2} />
        })}
        <text x={(x1 + x2) / 2} y={Y - 26} fontSize={10.5} textAnchor="middle" fill={cor} pointerEvents="none">{rotulo}</text>
        {selecionada && <Pontas x1={x1} x2={x2} y={Y - 14} aoPegarPonta={aoPegarPonta} carga={carga} />}
      </g>
    )
  }
  const n = Math.max(2, Math.round((x2 - x1) / 18))
  const para = w1 + w2 <= 0 ? "baixo" : "cima"
  return (
    <g onPointerDown={aoPegar} onDoubleClick={aoEditar} data-testid={`item-${carga.id}`} className="cursor-pointer">
      <polygon points={`${x1},${base} ${x1},${base - h1} ${x2},${base - h2} ${x2},${base}`} fill={cor} opacity={0.1} />
      <line x1={x1} y1={base - h1} x2={x2} y2={base - h2} stroke={cor} strokeWidth={1.4} />
      {Array.from({ length: n + 1 }, (_, k) => {
        const t = k / n, x = x1 + t * (x2 - x1), h = h1 + t * (h2 - h1)
        if (h < 4) return null
        return para === "baixo"
          ? <Seta key={k} x1={x} y1={base - h} x2={x} y2={base} cor={cor} largura={1.1} />
          : <Seta key={k} x1={x} y1={base} x2={x} y2={base - h} cor={cor} largura={1.1} />
      })}
      <text x={(x1 + x2) / 2} y={base - Math.max(h1, h2) - 5} fontSize={10.5} textAnchor="middle" fill={cor} pointerEvents="none">{rotulo}</text>
      {selecionada && <Pontas x1={x1} x2={x2} y={base - 4} aoPegarPonta={aoPegarPonta} carga={carga} />}
    </g>
  )
}

function Pontas({ x1, x2, y, carga, aoPegarPonta }: {
  x1: number; x2: number; y: number; carga: CargaDaViga; aoPegarPonta: (e: EventoDePonteiro, p: "x_m" | "x2_m") => void
}) {
  const esquerda: "x_m" | "x2_m" = carga.x_m <= carga.x2_m! ? "x_m" : "x2_m"
  const direita = esquerda === "x_m" ? "x2_m" : "x_m"
  return (
    <g>
      {[[x1, esquerda], [x2, direita]].map(([x, ponta]) => (
        <rect key={ponta as string} x={(x as number) - 4} y={y - 4} width={8} height={8} rx={1} fill="var(--color-bg)" stroke="var(--color-accent)"
          strokeWidth={1.5} className="cursor-ew-resize" onPointerDown={(e) => aoPegarPonta(e, ponta as "x_m" | "x2_m")}
          data-testid={`ponta-${carga.id}-${ponta === "x_m" ? "inicio" : "fim"}`} />
      ))}
    </g>
  )
}

function Reacao({ reacao, px, aDireita }: {
  reacao: NonNullable<ResultadoDaViga["reacoes"]>[number]; px: (x: number) => number; aDireita: boolean
}) {
  const x = px(reacao.x_m)
  const partes: ReactNode[] = []
  if (reacao.fy_kN !== 0) {
    partes.push(reacao.fy_kN > 0
      ? <Seta key="fy" x1={x} y1={Y + 86} x2={x} y2={Y + 50} cor={COR.reacao} />
      : <Seta key="fy" x1={x} y1={Y + 50} x2={x} y2={Y + 86} cor={COR.reacao} />)
  }
  if (reacao.fx_kN !== 0) {
    partes.push(reacao.fx_kN > 0
      ? <Seta key="fx" x1={x - 34} y1={Y + 62} x2={x - 6} y2={Y + 62} cor={COR.reacao} />
      : <Seta key="fx" x1={x - 6} y1={Y + 62} x2={x - 34} y2={Y + 62} cor={COR.reacao} />)
  }
  if (reacao.mz_kNm !== 0) partes.push(<Arco key="mz" x={x} y={Y} r={30} anti={reacao.mz_kNm > 0} cor={COR.reacao} />)
  const textos = [
    reacao.fy_kN !== 0 ? `${fmt(Math.abs(reacao.fy_kN))} kN ${reacao.fy_kN > 0 ? "↑" : "↓"}` : null,
    reacao.fx_kN !== 0 ? `${fmt(Math.abs(reacao.fx_kN))} kN ${reacao.fx_kN > 0 ? "→" : "←"}` : null,
    reacao.mz_kNm !== 0 ? `${fmt(Math.abs(reacao.mz_kNm))} kN·m ${reacao.mz_kNm > 0 ? "↺" : "↻"}` : null,
  ].filter(Boolean)
  return (
    <g pointerEvents="none" data-testid={`reacao-${reacao.apoio}`}>
      {partes}
      {textos.map((t, k) => (
        <text key={k} x={aDireita ? x + 6 : x - 6} y={Y + 58 + k * 12} fontSize={10.5} fill={COR.reacao} fontWeight={600}
          textAnchor={aDireita ? "start" : "end"}>{t}</text>
      ))}
    </g>
  )
}

/** O valor logo ali: a intensidade e o sentido em dois toques (Enter grava, Esc deixa como está). */
function ValorRapido({ carga, esquerda, aoGravar, aoFechar }: {
  carga: CargaDaViga; esquerda: number; aoGravar: (valor: number) => void; aoFechar: () => void
}) {
  const def = DEFINICAO_DA_CARGA[carga.tipo]
  const [sentido, definirSentido] = useState(carga.valor >= 0 ? 1 : -1)
  const [texto, definirTexto] = useState(String(Number(Math.abs(carga.valor).toPrecision(6))).replace(".", ","))
  const campo = useRef<HTMLInputElement>(null)
  // Depois do clique que pôs a carga: o mousedown na prancheta tiraria o foco se fosse já.
  useEffect(() => {
    const id = window.setTimeout(() => { campo.current?.focus(); campo.current?.select() }, 0)
    return () => window.clearTimeout(id)
  }, [])
  function gravar() {
    const numero = Number(texto.replace(/\s/g, "").replace(",", "."))
    if (!Number.isFinite(numero)) return
    aoGravar(numero < 0 ? -sentido * Math.abs(numero) : sentido * numero)
  }
  return (
    <form className="absolute top-1 z-20 flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-1 text-[11.5px] shadow-lg"
      style={{ left: esquerda }} onSubmit={(e) => { e.preventDefault(); gravar() }} onPointerDown={(e) => e.stopPropagation()}
      data-testid="valor-rapido">
      <span className="text-muted">{carga.id}</span>
      <input ref={campo} value={texto} onChange={(e) => definirTexto(e.target.value)} inputMode="decimal"
        className="h-6 w-16 rounded border border-line bg-surface px-1 text-right font-mono text-[12px]" data-testid="valor-rapido-campo"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); aoFechar() } }} />
      <span className="text-muted">{def.unidade}</span>
      {([1, -1] as const).map((s) => (
        <button key={s} type="button" onClick={() => definirSentido(s)} data-testid={`sentido-${s > 0 ? "mais" : "menos"}`}
          className={`rounded border px-1.5 py-0.5 ${sentido === s ? "border-accent bg-accent-soft text-accent" : "border-line"}`}>
          {def.sentidos[s > 0 ? 0 : 1]}
        </button>
      ))}
      <button type="submit" className="rounded border border-line px-1.5 py-0.5 hover:bg-surface">OK</button>
    </form>
  )
}
