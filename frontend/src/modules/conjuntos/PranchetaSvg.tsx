/**
 * O que a prancheta desenha além das peças: cotas, a marca do encaixe (com as guias de alinhamento) e as
 * medidas. Tudo em SVG, em coordenadas de tela; `tela` converte do mundo (mm, y para cima).
 */
import { createContext, useContext } from "react"

import type { Cota } from "./lib/cotas"
import { textoDoComprimento } from "./lib/cotas"
import { NOME_DO_ENCAIXE, type Encaixe, type TipoDeEncaixe } from "./lib/encaixe"

export type Tela = (x: number, y: number) => { x: number; y: number }

/** Multiplicador do tamanho dos textos do desenho (o usuário escolhe na barra da prancheta). */
export const EscalaDoTexto = createContext(1)
export const useEscalaDoTexto = () => useContext(EscalaDoTexto)

export const COR_DO_ENCAIXE: Record<TipoDeEncaixe, string> = {
  no: "#30a46c", meio: "#e5a50a", peca: "#3e63dd", alinhado: "#8e4ec6", polar: "#0090ff", grade: "#8b8d98", livre: "#8b8d98",
}
const COR_DA_MEDIDA = "#e5a50a"

const HALO = { stroke: "var(--color-bg)", strokeWidth: 3.5, paintOrder: "stroke" } as const

/** O ângulo do texto que o deixa de pé, lendo de baixo para cima nas verticais. */
function anguloLegivel(graus: number): number {
  let a = graus
  if (a >= 90) a -= 180
  if (a < -90) a += 180
  return a
}

/** O quanto o usuário arrastou a cota: n afasta a linha (px, ao longo do normal) e t desliza o texto ao longo dela. */
export interface AjusteDaCota { n: number; t: number }
/** A geometria na tela no começo do arraste, para quem recebe o evento projetar o movimento do mouse. */
export interface EixosDaCota { nx: number; ny: number; ux: number; uy: number }

function UmaCota({ cota, tela, ajuste, aoPegar, aoRestaurar }: {
  cota: Cota; tela: Tela; ajuste: AjusteDaCota
  aoPegar?: (id: string, eixos: EixosDaCota, e: React.PointerEvent) => void; aoRestaurar?: (id: string) => void
}) {
  const tx = useEscalaDoTexto()
  const A = tela(cota.a.x, cota.a.y), B = tela(cota.b.x, cota.b.y)
  const OA = tela(cota.origemA.x, cota.origemA.y), OB = tela(cota.origemB.x, cota.origemB.y)
  const nx = cota.normal.x, ny = -cota.normal.y  // o normal é do mundo (y para cima); na tela o y desce
  const afastamento = (cota.tipo === "peca" ? 26 : 46) + 24 * cota.nivel + ajuste.n
  const a = { x: A.x + nx * afastamento, y: A.y + ny * afastamento }
  const b = { x: B.x + nx * afastamento, y: B.y + ny * afastamento }
  const comp = Math.hypot(b.x - a.x, b.y - a.y)
  if (comp < 6) return null
  const ux = (b.x - a.x) / comp, uy = (b.y - a.y) / comp
  const tique = (p: { x: number; y: number }) => {
    const dx = (ux - uy) * 4.5, dy = (ux + uy) * 4.5
    return <line x1={p.x - dx} y1={p.y - dy} x2={p.x + dx} y2={p.y + dy} stroke="var(--color-muted)" strokeWidth={1.4} />
  }
  const chamada = (o: { x: number; y: number }, p: { x: number; y: number }) => (
    <line x1={o.x + nx * 6} y1={o.y + ny * 6} x2={p.x + nx * 5} y2={p.y + ny * 5} stroke="var(--color-muted)" strokeWidth={0.8} opacity={0.7} />
  )
  const m = { x: (a.x + b.x) / 2 + ux * ajuste.t, y: (a.y + b.y) / 2 + uy * ajuste.t }
  const ang = anguloLegivel((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI)
  const cabe = comp > cota.texto.length * 6.4 * tx * 0.6
  return (
    <g data-testid={`cota-${cota.id}`} className="opacity-60 transition-opacity hover:opacity-100">
      {chamada(OA, a)}{chamada(OB, b)}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--color-muted)" strokeWidth={1} />
      {tique(a)}{tique(b)}
      {cabe && (
        <text x={m.x} y={m.y - 4} transform={`rotate(${ang} ${m.x} ${m.y})`} textAnchor="middle" fontSize={12 * tx} fill="var(--color-text)" {...HALO}>
          {cota.texto}
        </text>
      )}
      {aoPegar && (
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={16} pointerEvents="stroke" className="cursor-move"
          data-testid={`pegar-cota-${cota.id}`}
          onPointerDown={(e) => { e.stopPropagation(); aoPegar(cota.id, { nx, ny, ux, uy }, e) }}
          onDoubleClick={() => aoRestaurar?.(cota.id)}><title>Arraste para afastar ou deslizar a cota; duplo clique volta ao lugar</title></line>
      )}
    </g>
  )
}

const SEM_AJUSTE: AjusteDaCota = { n: 0, t: 0 }

export function Cotas({ cotas, tela, ajustes, aoPegar, aoRestaurar }: {
  cotas: Cota[]; tela: Tela; ajustes: Record<string, AjusteDaCota>
  aoPegar?: (id: string, eixos: EixosDaCota, e: React.PointerEvent) => void; aoRestaurar?: (id: string) => void
}) {
  return (
    <g pointerEvents="none" data-testid="cotas">
      {cotas.map((c) => <UmaCota key={c.id} cota={c} tela={tela} ajuste={ajustes[c.id] ?? SEM_AJUSTE} aoPegar={aoPegar} aoRestaurar={aoRestaurar} />)}
    </g>
  )
}

/** O que o cursor pegou: o marcador do tipo, as guias de alinhamento e a etiqueta do tipo. */
export function MarcaDoEncaixe({ encaixe, tela, dica }: { encaixe: Encaixe; tela: Tela; dica: string | null }) {
  const tx = useEscalaDoTexto()
  const t = tela(encaixe.x, encaixe.y)
  const cor = COR_DO_ENCAIXE[encaixe.tipo]
  const nome = NOME_DO_ENCAIXE[encaixe.tipo].toUpperCase()
  const larguraDaEtiqueta = nome.length * 6.4 * tx + 10
  const larguraDaDica = dica ? dica.length * 6.2 * tx + 10 : 0
  return (
    <g pointerEvents="none" data-testid="marca-do-encaixe" data-tipo={encaixe.tipo}>
      {encaixe.guias.map((g, i) => {
        const de = tela(g.de.x, g.de.y)
        return <line key={i} x1={de.x} y1={de.y} x2={t.x} y2={t.y} stroke={cor} strokeWidth={1} strokeDasharray="5 4" opacity={0.85} />
      })}
      {encaixe.tipo === "no" && <rect x={t.x - 7} y={t.y - 7} width={14} height={14} fill={cor} fillOpacity={0.2} stroke={cor} strokeWidth={2} />}
      {encaixe.tipo === "meio" && <polygon points={`${t.x},${t.y - 8} ${t.x + 8},${t.y + 6} ${t.x - 8},${t.y + 6}`} fill={cor} fillOpacity={0.25} stroke={cor} strokeWidth={2} />}
      {encaixe.tipo === "peca" && <polygon points={`${t.x},${t.y - 7} ${t.x + 7},${t.y} ${t.x},${t.y + 7} ${t.x - 7},${t.y}`} fill={cor} fillOpacity={0.25} stroke={cor} strokeWidth={2} />}
      {encaixe.tipo === "alinhado" && (
        <>
          <circle cx={t.x} cy={t.y} r={5} fill="none" stroke={cor} strokeWidth={2} />
          <line x1={t.x - 9} y1={t.y} x2={t.x + 9} y2={t.y} stroke={cor} strokeWidth={1.4} />
          <line x1={t.x} y1={t.y - 9} x2={t.x} y2={t.y + 9} stroke={cor} strokeWidth={1.4} />
        </>
      )}
      {(encaixe.tipo === "grade" || encaixe.tipo === "livre") && (
        <>
          <line x1={t.x - 6} y1={t.y} x2={t.x + 6} y2={t.y} stroke={cor} strokeWidth={1.6} />
          <line x1={t.x} y1={t.y - 6} x2={t.x} y2={t.y + 6} stroke={cor} strokeWidth={1.6} />
        </>
      )}
      <g transform={`translate(${t.x + 12} ${t.y - 22 * tx})`}>
        <rect width={larguraDaEtiqueta} height={16 * tx} rx={3} fill={cor} />
        <text x={5} y={12 * tx} fontSize={10.5 * tx} fontWeight={700} fill="#fff" letterSpacing={0.4}>{nome}</text>
      </g>
      {dica && (
        <g data-testid="dica-do-cursor">
          <rect x={t.x + 12} y={t.y + 8} width={larguraDaDica} height={19 * tx} rx={3} fill="var(--color-panel)" stroke="var(--color-line)" opacity={0.96} />
          <text x={t.x + 17} y={t.y + 8 + 13.5 * tx} fontSize={12 * tx} fill="var(--color-text)">{dica}</text>
        </g>
      )}
    </g>
  )
}

export interface Medida { a: { x: number; y: number }; b: { x: number; y: number } }

export function dadosDaMedida(m: Medida) {
  const dx = m.b.x - m.a.x, dy = m.b.y - m.a.y
  const l = Math.hypot(dx, dy)
  const ang = l < 1e-9 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI
  const num = (v: number) => Number(v.toFixed(2)).toLocaleString("pt-BR")
  return {
    l, dx, dy, ang,
    linhas: [`L = ${textoDoComprimento(l)}`, `Δx = ${num(dx)} · Δy = ${num(dy)} mm`, `ângulo ${num(ang)}°`],
  }
}

function UmaMedida({ medida, tela, provisoria }: { medida: Medida; tela: Tela; provisoria?: boolean }) {
  const tx = useEscalaDoTexto()
  const a = tela(medida.a.x, medida.a.y), b = tela(medida.b.x, medida.b.y)
  const d = dadosDaMedida(medida)
  const largura = Math.max(...d.linhas.map((l) => l.length)) * 6.6 * tx + 14
  const altura = d.linhas.length * 16 * tx + 8
  const px = Math.min(Math.max((a.x + b.x) / 2 + 10, 4), 10000), py = (a.y + b.y) / 2 - altura - 6
  return (
    <g data-testid={provisoria ? "medida-em-curso" : "medida"} opacity={provisoria ? 0.85 : 1}>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR_DA_MEDIDA} strokeWidth={1.8} strokeDasharray={provisoria ? "5 4" : undefined} />
      <circle cx={a.x} cy={a.y} r={4} fill={COR_DA_MEDIDA} />
      <circle cx={b.x} cy={b.y} r={4} fill={COR_DA_MEDIDA} />
      <g transform={`translate(${px} ${py})`}>
        <rect width={largura} height={altura} rx={4} fill="var(--color-panel)" stroke={COR_DA_MEDIDA} opacity={0.97} />
        {d.linhas.map((l, i) => (
          <text key={i} x={7} y={(i + 1) * 16 * tx} fontSize={12.5 * tx} fontWeight={i === 0 ? 700 : 400} fill="var(--color-text)" className="font-mono">{l}</text>
        ))}
      </g>
    </g>
  )
}

export function Medidas({ medidas, curso, tela }: { medidas: Medida[]; curso: Medida | null; tela: Tela }) {
  return (
    <g pointerEvents="none">
      {medidas.map((m, i) => <UmaMedida key={i} medida={m} tela={tela} />)}
      {curso && <UmaMedida medida={curso} tela={tela} provisoria />}
    </g>
  )
}

/** A janela de seleção: cheia e azul (pega o que está inteiro dentro) ou tracejada e verde (pega o que toca). */
export function JanelaDeSelecao({ a, b }: { a: { x: number; y: number }; b: { x: number; y: number } }) {
  const cruzando = b.x < a.x
  const cor = cruzando ? "#30a46c" : "#3e63dd"
  return (
    <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)}
      fill={cor} fillOpacity={0.1} stroke={cor} strokeWidth={1.3} strokeDasharray={cruzando ? "6 4" : undefined} pointerEvents="none" data-testid="janela-de-selecao" />
  )
}
