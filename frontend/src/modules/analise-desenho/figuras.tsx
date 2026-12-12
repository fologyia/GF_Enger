/**
 * As figuras de "O que é isto?": cada variante de peça (as chaves de `pecas_da_analise.py`) com o
 * desenho e o lugar de cada cota. Os campos ficam por cima do desenho, nos pontos de `cotas`
 * (coordenadas do viewBox 440 × 260). `"e"` põe o campo à esquerda do ponto, `"d"` à direita; sem
 * nada, centrado nele.
 *
 * Muitas figuras seguem os valores da marca (na base: mm, N, N·mm): a seção na proporção b × h, os
 * dentes e os tamanhos das engrenagens, a parede do tubo, a carga na posição a_m/L, os furos e os
 * parafusos contados, as espiras e o arame da mola, o degrau do eixo. Cada uma tem limites, para o
 * desenho continuar legível quando o número foge do comum. Sem valores, sai a figura padrão.
 */
import type { ReactNode } from "react"

export const LARGURA = 440
export const ALTURA = 260

export type Ancora = readonly [number, number] | readonly [number, number, "e" | "d"]
export interface Figura { desenho: ReactNode; cotas: Readonly<Record<string, Ancora>> }
/** Os valores da marca, na base. Letra vazia ou fora do comum: a figura usa o padrão dela. */
export type Valores = Readonly<Record<string, number | null | undefined>>
type Fabrica = (v: Valores) => Figura

type P = readonly [number, number]

const PECA = "fill-surface-2 stroke-text"
const PINO = "fill-accent-soft stroke-accent"
const SOLDA = "fill-warn/70 stroke-warn"

function num(v: Valores, chave: string, padrao: number): number {
  const x = v[chave]
  return typeof x === "number" && Number.isFinite(x) && x > 0 ? x : padrao
}

function entre(x: number, minimo: number, maximo: number): number {
  return Math.min(maximo, Math.max(minimo, x))
}

function ponta(a: P, b: P, t = 7): string {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
  const p1 = [b[0] - t * Math.cos(ang - 0.42), b[1] - t * Math.sin(ang - 0.42)]
  const p2 = [b[0] - t * Math.cos(ang + 0.42), b[1] - t * Math.sin(ang + 0.42)]
  return `${b[0]},${b[1]} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}`
}

/** Linha de cota com as duas pontas. */
function Cota({ a, b }: { a: P; b: P }) {
  return <g className="fill-muted stroke-muted">
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={0.9} />
    <polygon points={ponta(b, a, 5)} strokeWidth={0} />
    <polygon points={ponta(a, b, 5)} strokeWidth={0} />
  </g>
}

/** Linha de chamada (da peça à cota, ou ao campo). */
function Ext({ a, b }: { a: P; b: P }) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-muted" strokeWidth={0.6} strokeDasharray="2 2" />
}

function Forca({ a, b, rotulo, onde }: { a: P; b: P; rotulo?: string; onde?: P }) {
  const t = onde ?? [b[0] + (b[0] - a[0]) * 0.25, b[1] + (b[1] - a[1]) * 0.25 - 4]
  return <g className="fill-err stroke-err">
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={2.4} />
    <polygon points={ponta(a, b, 10)} strokeWidth={0} />
    {rotulo && <text x={t[0]} y={t[1]} fontSize={11} fontWeight={600} textAnchor="middle" strokeWidth={0}>{rotulo}</text>}
  </g>
}

/** Momento como vetor: seta de ponta dupla, e o giro é em volta dela (regra da mão direita). */
function SetaDupla({ a, b, tracejada }: { a: P; b: P; tracejada?: boolean }) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
  const antes: P = [b[0] - 9 * Math.cos(ang), b[1] - 9 * Math.sin(ang)]
  return <g className={tracejada ? "fill-accent stroke-accent" : "fill-err stroke-err"}>
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={2.2} strokeDasharray={tracejada ? "6 3" : undefined} />
    <polygon points={ponta(a, b, 10)} strokeWidth={0} />
    <polygon points={ponta(a, antes, 10)} strokeWidth={0} />
  </g>
}

/** Momento: arco em volta de `c`, de `de` a `ate` graus (sentido do SVG), com a ponta no fim. */
function Momento({ c, r = 22, de, ate, rotulo }: { c: P; r?: number; de: number; ate: number; rotulo?: string }) {
  const rad = (g: number) => (g * Math.PI) / 180
  const p = (g: number): P => [c[0] + r * Math.cos(rad(g)), c[1] + r * Math.sin(rad(g))]
  const [x1, y1] = p(de)
  const [x2, y2] = p(ate)
  const varre = ate > de ? 1 : 0
  const grande = Math.abs(ate - de) > 180 ? 1 : 0
  const antes = p(ate - (ate > de ? 12 : -12))
  const m = p((de + ate) / 2)
  return <g className="fill-err stroke-err">
    <path d={`M${x1},${y1} A${r},${r} 0 ${grande} ${varre} ${x2},${y2}`} fill="none" strokeWidth={2} />
    <polygon points={ponta(antes, [x2, y2], 9)} strokeWidth={0} />
    {rotulo && <text x={m[0] + (m[0] - c[0]) * 0.45} y={m[1] + (m[1] - c[1]) * 0.45 + 4} fontSize={11} fontWeight={600} textAnchor="middle" strokeWidth={0}>{rotulo}</text>}
  </g>
}

/** Torque em volta do eixo (uma elipse em perspectiva com a ponta). */
function Torque({ x, y, r = 24, rotulo }: { x: number; y: number; r?: number; rotulo?: string }) {
  return <g className="fill-err stroke-err">
    <path d={`M${x - 3},${y - r} A9,${r} 0 1 0 ${x + 6},${y + r - 4}`} fill="none" strokeWidth={2} />
    <polygon points={ponta([x + 1, y + r + 2], [x + 8, y + r - 6], 9)} strokeWidth={0} />
    {rotulo && <text x={x} y={y - r - 6} fontSize={11} fontWeight={600} textAnchor="middle" strokeWidth={0}>{rotulo}</text>}
  </g>
}

/** Carga distribuída: setas iguais de `x1` a `x2`, com a ponta em `y`. */
function CargaDistribuida({ x1, x2, y, alto = 26 }: { x1: number; x2: number; y: number; alto?: number }) {
  const n = Math.max(3, Math.round((x2 - x1) / 22))
  return <g className="fill-err stroke-err">
    <line x1={x1} y1={y - alto} x2={x2} y2={y - alto} strokeWidth={1.6} />
    {Array.from({ length: n + 1 }, (_, i) => {
      const x = x1 + ((x2 - x1) * i) / n
      return <g key={i}>
        <line x1={x} y1={y - alto} x2={x} y2={y - 4} strokeWidth={1.3} />
        <polygon points={ponta([x, y - alto], [x, y], 7)} strokeWidth={0} />
      </g>
    })}
  </g>
}

/** Chão, parede ou teto com hachura do lado `lado` (+1 embaixo/direita da linha, −1 em cima/esquerda). */
function Chao({ a, b, lado = 1 }: { a: P; b: P; lado?: 1 | -1 }) {
  const n = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9))
  const dx = (b[0] - a[0]) / n
  const dy = (b[1] - a[1]) / n
  const horizontal = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])
  return <g className="stroke-muted">
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1.6} className="stroke-text" />
    {Array.from({ length: n }, (_, i) => {
      const x = a[0] + dx * (i + 0.5)
      const y = a[1] + dy * (i + 0.5)
      return horizontal
        ? <line key={i} x1={x} y1={y} x2={x - 6} y2={y + 8 * lado} strokeWidth={0.9} />
        : <line key={i} x1={x} y1={y} x2={x + 8 * lado} y2={y + 6} strokeWidth={0.9} />
    })}
  </g>
}

function Texto({ x, y, children, ancora = "middle", cor = "fill-muted" }: { x: number; y: number; children: ReactNode; ancora?: "start" | "middle" | "end"; cor?: string }) {
  return <text x={x} y={y} fontSize={10} textAnchor={ancora} className={cor}>{children}</text>
}

function Corte({ a, b }: { a: P; b: P }) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-err" strokeWidth={1.4} strokeDasharray="5 3" />
}

function Ret({ x, y, w, h, classe = PECA }: { x: number; y: number; w: number; h: number; classe?: string }) {
  return <rect x={x} y={y} width={w} height={h} className={classe} strokeWidth={1.4} />
}

function LinhaDeCentro({ a, b }: { a: P; b: P }) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-muted" strokeWidth={0.7} strokeDasharray="10 3 2 3" />
}

/** Apoio de pino (triângulo) com a base no chão. */
function ApoioPino({ x, y, rolete }: { x: number; y: number; rolete?: boolean }) {
  return <g>
    <polygon points={`${x},${y} ${x - 10},${y + 16} ${x + 10},${y + 16}`} className={PECA} strokeWidth={1.3} />
    {rolete && <><circle cx={x - 5} cy={y + 20} r={3} className={PECA} /><circle cx={x + 5} cy={y + 20} r={3} className={PECA} /></>}
    <Chao a={[x - 16, y + (rolete ? 24 : 16)]} b={[x + 16, y + (rolete ? 24 : 16)]} />
  </g>
}

/** A seção retangular de lado, com as cotas b e h, na proporção dos valores. */
function secaoRetangular(v: Valores): Figura {
  const b = num(v, "b", 30)
  const h = num(v, "h", 60)
  const esc = Math.min(48 / b, 66 / h)
  const w = entre(b * esc, 8, 48)
  const a = entre(h * esc, 8, 66)
  const cx = 380
  const x = cx - w / 2
  const y = 72 - a / 2
  return {
    desenho: <g>
      <Texto x={cx} y={y - 7}>seção</Texto>
      <Ret x={x} y={y} w={w} h={a} />
      <Ext a={[x, y]} b={[x - 18, y]} /><Ext a={[x, y + a]} b={[x - 18, y + a]} />
      <Cota a={[x - 14, y]} b={[x - 14, y + a]} />
      <Ext a={[x, y + a]} b={[x, y + a + 18]} /><Ext a={[x + w, y + a]} b={[x + w, y + a + 18]} />
      <Cota a={[x, y + a + 14]} b={[x + w, y + a + 14]} />
    </g>,
    cotas: { h: [x - 18, 72, "e"], b: [cx, y + a + 28] },
  }
}

/** A seção grande, no meio da figura, na proporção b × h. */
function secaoGrande(v: Valores, cx: number, cy: number, maxW: number, maxH: number) {
  const b = num(v, "b", 50)
  const h = num(v, "h", 60)
  const esc = Math.min(maxW / b, maxH / h)
  const w = entre(b * esc, 14, maxW)
  const a = entre(h * esc, 14, maxH)
  const x = cx - w / 2
  const y = cy - a / 2
  return {
    x, y, w, a,
    cotas: <g>
      <Ext a={[x, y]} b={[x - 22, y]} /><Ext a={[x, y + a]} b={[x - 22, y + a]} />
      <Cota a={[x - 18, y]} b={[x - 18, y + a]} />
      <Ext a={[x, y + a]} b={[x, y + a + 22]} /><Ext a={[x + w, y + a]} b={[x + w, y + a + 22]} />
      <Cota a={[x, y + a + 18]} b={[x + w, y + a + 18]} />
    </g>,
  }
}

/** A vista de cima da chapa com o furo: largura e distância à borda. */
function ChapaDeCima({ largura = true }: { largura?: boolean }) {
  return <g>
    <path d="M300,186 H400 V246 H300 l6,-10 -6,-10 6,-10 -6,-10 6,-10 -6,-10 z" className={PECA} strokeWidth={1.3} />
    <circle cx={370} cy={216} r={11} className="fill-panel stroke-text" strokeWidth={1.3} />
    <Ext a={[370, 205]} b={[370, 172]} /><Ext a={[400, 186]} b={[400, 172]} />
    <Cota a={[370, 176]} b={[400, 176]} />
    {largura && <><Ext a={[300, 186]} b={[286, 186]} /><Ext a={[300, 246]} b={[286, 246]} /><Cota a={[290, 186]} b={[290, 246]} /></>}
    <Texto x={350} y={258}>a chapa vista de cima</Texto>
  </g>
}
const COTAS_DE_CIMA = { e_c: [385, 160], w_c: [284, 216, "e"] } as const

function Parafuso({ x, y1, y2, d = 22 }: { x: number; y1: number; y2: number; d?: number }) {
  const r = d / 2
  return <g>
    <Ret x={x - r} y={y1} w={d} h={y2 - y1} classe={PINO} />
    <Ret x={x - r - 8} y={y1 - 9} w={d + 16} h={9} classe={PINO} />
    <Ret x={x - r - 8} y={y2 - 14} w={d + 16} h={10} classe={PINO} />
    {[0, 1, 2].map((i) => <line key={i} x1={x - r} y1={y2 - 2 - i * 3} x2={x + r} y2={y2 - 4 - i * 3} className="stroke-accent" strokeWidth={0.8} />)}
  </g>
}

/** O parafuso deitado, para as vistas de lado: cabeça à esquerda, porca à direita. */
function ParafusoDeitado({ y, x1, x2, d = 10 }: { y: number; x1: number; x2: number; d?: number }) {
  const r = d / 2
  return <g>
    <Ret x={x1} y={y - r} w={x2 - x1} h={d} classe={PINO} />
    <Ret x={x1 - 8} y={y - r - 6} w={8} h={d + 12} classe={PINO} />
    <Ret x={x2 - 13} y={y - r - 6} w={9} h={d + 12} classe={PINO} />
    {[0, 1, 2].map((i) => <line key={i} x1={x2 - 2 - i * 3} y1={y - r} x2={x2 - 4 - i * 3} y2={y + r} className="stroke-accent" strokeWidth={0.8} />)}
  </g>
}

// ---------------------------------------------------------------------------------------------
// Pinos e parafusos
// ---------------------------------------------------------------------------------------------

function pinoSimples(parafuso: boolean): Figura {
  return {
    desenho: <g>
      <Ret x={40} y={96} w={180} h={24} />
      <Ret x={110} y={126} w={190} h={24} />
      {parafuso
        ? <Parafuso x={172} y1={84} y2={170} d={24} />
        : <><Ret x={160} y={82} w={24} h={82} classe={PINO} /><Ret x={152} y={76} w={40} h={8} classe={PINO} /></>}
      <Corte a={[146, 123]} b={[198, 123]} />
      <Ext a={[148, 123]} b={[92, 190]} />
      <Texto x={40} y={202} ancora="start" cor="fill-err">1 seção de corte</Texto>
      <Forca a={[40, 108]} b={[8, 108]} rotulo="F" onde={[16, 98]} />
      <Forca a={[300, 138]} b={[332, 138]} rotulo="F" onde={[318, 164]} />
      <Ext a={[160, 74]} b={[160, 50]} /><Ext a={[184, 74]} b={[184, 50]} />
      <Cota a={[160, 54]} b={[184, 54]} />
      <Ext a={[220, 96]} b={[236, 96]} /><Ext a={[220, 120]} b={[236, 120]} />
      <Cota a={[232, 96]} b={[232, 120]} />
      {!parafuso && <>
        <Ext a={[118, 123]} b={[94, 146]} />
        {/* A chapa de baixo tem a mesma espessura t_a: a cota sem campo. */}
        <Ext a={[300, 126]} b={[352, 126]} /><Ext a={[300, 150]} b={[352, 150]} />
        <Cota a={[348, 126]} b={[348, 150]} />
        <Texto x={355} y={142} ancora="start">t_a</Texto>
      </>}
      {parafuso && <Ext a={[184, 160]} b={[232, 196]} />}
      <ChapaDeCima largura={!parafuso} />
    </g>,
    cotas: parafuso
      ? { F_lig: [60, 74], d_b: [172, 38], t_m: [240, 108, "d"], p_r: [236, 200, "d"], e_c: COTAS_DE_CIMA.e_c }
      : { F_lig: [60, 74], d_p: [172, 38], t_a: [240, 108, "d"], c_f: [60, 150], ...COTAS_DE_CIMA },
  }
}

function pinoDuplo(parafuso: boolean): Figura {
  return {
    desenho: <g>
      <Ret x={40} y={84} w={180} h={20} />
      <Ret x={110} y={110} w={190} h={28} />
      <Ret x={40} y={144} w={180} h={20} />
      {parafuso
        ? <Parafuso x={172} y1={72} y2={182} d={24} />
        : <><Ret x={160} y={70} w={24} h={106} classe={PINO} /><Ret x={152} y={64} w={40} h={8} classe={PINO} /></>}
      <Corte a={[146, 107]} b={[198, 107]} />
      <Corte a={[146, 141]} b={[198, 141]} />
      <Ext a={[148, 107]} b={[60, 216]} /><Ext a={[148, 141]} b={[60, 216]} />
      <Texto x={10} y={228} ancora="start" cor="fill-err">2 seções de corte</Texto>
      <Forca a={[40, 94]} b={[10, 94]} rotulo="F/2" onde={[22, 84]} />
      <Forca a={[40, 154]} b={[10, 154]} rotulo="F/2" onde={[22, 176]} />
      <Forca a={[300, 124]} b={[332, 124]} rotulo="F" onde={[326, 142]} />
      <Ext a={[160, 62]} b={[160, 48]} /><Ext a={[184, 62]} b={[184, 48]} />
      <Cota a={[160, 52]} b={[184, 52]} />
      {parafuso
        ? <><Ext a={[110, 110]} b={[100, 110]} /><Ext a={[110, 138]} b={[100, 138]} /><Cota a={[104, 110]} b={[104, 138]} /></>
        : <>
          <Ext a={[220, 84]} b={[236, 84]} /><Ext a={[220, 104]} b={[236, 104]} /><Cota a={[232, 84]} b={[232, 104]} />
          <Ext a={[110, 110]} b={[100, 110]} /><Ext a={[110, 138]} b={[100, 138]} /><Cota a={[104, 110]} b={[104, 138]} />
          <Ext a={[205, 141]} b={[240, 174]} />
        </>}
      {parafuso && <Ext a={[184, 172]} b={[232, 196]} />}
      <ChapaDeCima largura={!parafuso} />
    </g>,
    cotas: parafuso
      ? { F_lig: [350, 100], d_b: [172, 36], t_m: [100, 124, "e"], p_r: [236, 200, "d"], e_c: COTAS_DE_CIMA.e_c }
      : { F_lig: [350, 100], d_p: [172, 36], t_a: [240, 90, "d"], t_b: [100, 124, "e"], c_f: [250, 182], ...COTAS_DE_CIMA },
  }
}

/** Tampa ou suporte pendurado: a estrutura entre duas paredes, os parafusos contados por n_pi. */
const PARAFUSO_TRACAO: Fabrica = (v) => {
  const n = Math.round(entre(num(v, "n_pi", 4), 2, 6))
  const vao = n <= 3 ? 140 : n === 4 ? 170 : 196
  const xs = Array.from({ length: n }, (_, i) => 220 - vao / 2 + (vao * i) / (n - 1))
  const x0 = xs[0]!
  return {
    desenho: <g>
      <Chao a={[60, 26]} b={[60, 96]} lado={-1} />
      <Chao a={[380, 26]} b={[380, 96]} />
      <Ret x={60} y={50} w={320} h={22} />
      <Ret x={220 - vao / 2 - 28} y={72} w={vao + 56} h={18} />
      {xs.map((x) => <Parafuso key={x} x={x} y1={50} y2={104} d={14} />)}
      {/* A haste fica na frente: com número ímpar, esconde a porca do parafuso do meio. */}
      <Ret x={212} y={90} w={16} h={100} />
      <Forca a={[220, 190]} b={[220, 230]} rotulo="F" onde={[208, 238]} />
      <Ext a={[x0 - 7, 38]} b={[x0 - 7, 22]} /><Ext a={[x0 + 7, 38]} b={[x0 + 7, 22]} />
      <Cota a={[x0 - 7, 26]} b={[x0 + 7, 26]} />
      <Ext a={[x0, 100]} b={[96, 150]} />
      <Texto x={296} y={164} ancora="end">parafusos</Texto>
      <Texto x={300} y={184} ancora="start">dividem a força</Texto>
    </g>,
    cotas: { F_lig: [232, 216, "d"], d_b: [x0, 14], p_r: [72, 160], n_pi: [300, 160, "d"] },
  }
}

/**
 * Parafusos numa linha, presos numa coluna, com a força a um braço dela: os parafusos contados por
 * n_b, a distância entre eles e o braço na mesma escala.
 */
const PARAFUSO_EXCENTRICO: Fabrica = (v) => {
  const n = Math.round(entre(num(v, "n_b", 3), 2, 8))
  const s = num(v, "s_b", 60)
  const sPx = Math.min(56, 108 / (n - 1))
  const esc = sPx / s
  const xb = 72
  const xf = xb + entre(num(v, "e_b", 150) * esc, 56, 196)
  const r = entre((num(v, "d_b", 12) * esc) / 2, 3, 9)
  const y0 = 114 - (sPx * (n - 1)) / 2
  const ys = Array.from({ length: n }, (_, i) => y0 + i * sPx)
  const yUltimo = ys[n - 1]!
  const fundo = yUltimo + 24
  return {
    desenho: <g>
      <Chao a={[40, 30]} b={[40, 236]} lado={-1} />
      <path d={`M40,46 H${xf + 18} V92 L${xb + 40},${fundo} H40 Z`} className={PECA} strokeWidth={1.4} />
      {ys.map((y, i) => <g key={i}>
        <circle cx={xb} cy={y} r={r} className={i === 0 || i === n - 1 ? "fill-accent-soft stroke-err" : PINO} strokeWidth={1.4} />
        <line x1={xb - r - 3} y1={y} x2={xb + r + 3} y2={y} className="stroke-accent" strokeWidth={0.6} />
        <line x1={xb} y1={y - r - 3} x2={xb} y2={y + r + 3} className="stroke-accent" strokeWidth={0.6} />
      </g>)}
      <Forca a={[xf, 8]} b={[xf, 44]} />
      <Ext a={[xb, ys[0]! - r]} b={[xb, 30]} />
      <Ext a={[xb + r + 2, ys[0]!]} b={[xb + 24, ys[0]!]} /><Ext a={[xb + r + 2, ys[1]!]} b={[xb + 24, ys[1]!]} />
      <Cota a={[xb + 20, ys[0]!]} b={[xb + 20, ys[1]!]} />
      <Ext a={[xb, yUltimo + r]} b={[xb, 230]} /><Ext a={[xf, 92]} b={[xf, 230]} />
      <Cota a={[xb, 226]} b={[xf, 226]} />
      <Texto x={436} y={56} ancora="end" cor="fill-err">em vermelho:</Texto>
      <Texto x={436} y={68} ancora="end" cor="fill-err">os mais carregados</Texto>
      {/* De lado: a chapa na aba da coluna, com um parafuso. */}
      <Ret x={368} y={110} w={12} h={90} />
      <Ret x={380} y={110} w={14} h={90} />
      <ParafusoDeitado y={155} x1={368} x2={406} d={10} />
      <Ext a={[368, 110]} b={[368, 92]} /><Ext a={[380, 110]} b={[380, 92]} />
      <Cota a={[368, 96]} b={[380, 96]} />
      <Ext a={[400, 160]} b={[404, 212]} />
      <Texto x={381} y={244}>de lado</Texto>
    </g>,
    cotas: {
      F_lig: [xf + 10, 22, "d"], d_b: [xb, 22], s_b: [xb + 26, (ys[0]! + ys[1]!) / 2, "d"], n_b: [xb + 26, yUltimo, "d"],
      e_b: [(xb + xf) / 2, 240], t_m: [374, 82], p_r: [404, 222],
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Chapas
// ---------------------------------------------------------------------------------------------

/** A chapa tracionada com os furos da mesma seção: quantos (n_f) e de que tamanho (d_f/w_c). */
const CHAPA_FURO: Fabrica = (v) => {
  const n = Math.round(entre(num(v, "n_f", 1), 1, 6))
  const faixa = 100 / n
  const r = entre((100 * num(v, "d_f", 22)) / num(v, "w_c", 80) / 2, 3, faixa * 0.42)
  const ys = Array.from({ length: n }, (_, i) => 70 + faixa * (i + 0.5))
  const y0 = ys[0]!
  return {
    desenho: <g>
      <Ret x={40} y={70} w={290} h={100} />
      {ys.map((y) => <circle key={y} cx={185} cy={y} r={r} className="fill-panel stroke-text" strokeWidth={1.3} />)}
      <Corte a={[185, 66]} b={[185, 174]} />
      <Forca a={[40, 120]} b={[8, 120]} rotulo="F" onde={[18, 110]} />
      <Forca a={[330, 120]} b={[368, 120]} rotulo="F" onde={[350, 112]} />
      <Cota a={[185 - r, y0]} b={[185 + r, y0]} />
      <Ext a={[185, y0 - r]} b={[185, 58]} />
      <Cota a={[100, 70]} b={[100, 170]} />
      <Ret x={40} y={200} w={290} h={14} />
      <Ext a={[330, 200]} b={[348, 200]} /><Ext a={[330, 214]} b={[348, 214]} />
      <Cota a={[344, 200]} b={[344, 214]} />
      <Texto x={40} y={232} ancora="start">vista de lado</Texto>
      <Texto x={196} y={189} ancora="end">furos na mesma seção</Texto>
    </g>,
    cotas: { F_lig: [372, 120, "d"], d_f: [185, 46], w_c: [100, 120], t_c: [352, 207, "d"], n_f: [200, 186, "d"] },
  }
}

/** O olhal com a força chegando pelo pino: um garfo, na vista de cima, puxa o pino. */
const CHAPA_OLHAL: Figura = {
  desenho: <g>
    <path d="M40,80 H260 A40,40 0 0 1 260,160 H40 Z" className={PECA} strokeWidth={1.4} />
    <line x1={274} y1={120} x2={334} y2={120} className="stroke-accent" strokeWidth={7} strokeLinecap="round" />
    <circle cx={260} cy={120} r={14} className={PINO} strokeWidth={1.3} />
    <Forca a={[40, 120]} b={[8, 120]} rotulo="F" onde={[18, 110]} />
    <Forca a={[334, 120]} b={[372, 120]} />
    <Texto x={340} y={146}>garfo no pino</Texto>
    <Ext a={[260, 106]} b={[260, 58]} />
    <Cota a={[150, 80]} b={[150, 160]} />
    <Ext a={[260, 134]} b={[260, 180]} /><Ext a={[300, 126]} b={[300, 180]} />
    <Cota a={[260, 176]} b={[300, 176]} />
    <Ret x={40} y={204} w={260} h={16} />
    <Ret x={246} y={192} w={28} h={40} classe={PINO} />
    <Ext a={[300, 204]} b={[320, 204]} /><Ext a={[300, 220]} b={[320, 220]} />
    <Cota a={[316, 204]} b={[316, 220]} />
    <Texto x={40} y={244} ancora="start">vista de lado, com o pino</Texto>
  </g>,
  cotas: { F_lig: [356, 100], d_p: [260, 44], w_c: [150, 120], e_c: [306, 176, "d"], t_a: [322, 212, "d"] },
}

// ---------------------------------------------------------------------------------------------
// Barras
// ---------------------------------------------------------------------------------------------

function barra(desenho: ReactNode, cotas: Record<string, Ancora>): Fabrica {
  return (v) => {
    const secao = secaoRetangular(v)
    return { desenho: <g>{secao.desenho}{desenho}</g>, cotas: { ...secao.cotas, ...cotas } }
  }
}

const BARRA_TRACAO = barra(<g>
  <Ret x={40} y={170} w={260} h={30} />
  <Forca a={[40, 185]} b={[8, 185]} rotulo="N" onde={[18, 175]} />
  <Forca a={[300, 185]} b={[332, 185]} rotulo="N" onde={[322, 175]} />
  <Texto x={170} y={222}>a barra inteira puxada, sem momento</Texto>
</g>, { N: [352, 214] })

const BARRA_FLEXAO = barra(<g>
  <Ret x={40} y={170} w={260} h={30} />
  <Momento c={[40, 185]} de={110} ate={250} rotulo="M" />
  <Momento c={[300, 185]} de={70} ate={-70} rotulo="M" />
  <Texto x={170} y={162}>encurta em cima</Texto>
  <Texto x={170} y={218}>alonga embaixo</Texto>
</g>, { M_x: [352, 214] })

const BARRA_FLEXAO_CORTANTE = barra(<g>
  <Ret x={40} y={170} w={260} h={30} />
  <Momento c={[300, 185]} de={70} ate={-70} rotulo="M" />
  <Momento c={[40, 185]} de={250} ate={110} />
  <Forca a={[282, 136]} b={[282, 168]} rotulo="V" onde={[270, 146]} />
  <Forca a={[58, 236]} b={[58, 202]} rotulo="V" onde={[72, 232]} />
  <Texto x={170} y={222}>momento e cortante na mesma seção</Texto>
</g>, { M_x: [352, 156], V_y: [352, 222] })

const BARRA_CORTANTE = barra(<g>
  <Ret x={60} y={170} w={220} h={30} />
  <Forca a={[150, 130]} b={[150, 168]} rotulo="V" onde={[138, 140]} />
  <Forca a={[190, 240]} b={[190, 202]} rotulo="V" onde={[204, 248]} />
  <Corte a={[170, 162]} b={[170, 208]} />
  <Texto x={235} y={150}>forças perto, sem braço</Texto>
</g>, { V_y: [96, 148] })

const BARRA_TRACAO_FLEXAO = barra(<g>
  <Ret x={60} y={170} w={220} h={30} />
  <Forca a={[60, 185]} b={[14, 185]} />
  <Forca a={[280, 185]} b={[326, 185]} />
  <Momento c={[60, 185]} r={30} de={110} ate={250} />
  <Momento c={[280, 185]} r={30} de={70} ate={-70} />
  <Texto x={20} y={177} cor="fill-err">N</Texto>
  <Texto x={320} y={177} cor="fill-err">N</Texto>
  <Texto x={68} y={153} cor="fill-err">M</Texto>
  <Texto x={272} y={153} cor="fill-err">M</Texto>
  <Texto x={170} y={222}>a fibra mais puxada soma os dois</Texto>
</g>, { M_x: [352, 156], N: [352, 222] })

const BARRA_BALANCO = barra(<g>
  <Chao a={[40, 140]} b={[40, 230]} lado={-1} />
  <Ret x={40} y={170} w={240} h={30} />
  <Forca a={[280, 130]} b={[280, 168]} rotulo="F" onde={[292, 132]} />
  <Ext a={[40, 200]} b={[40, 232]} /><Ext a={[280, 200]} b={[280, 232]} />
  <Cota a={[40, 226]} b={[280, 226]} />
</g>, { F_xx: [232, 140, "e"], d_xx: [160, 244] })

const BARRA_BIAPOIADA = barra(<g>
  <Ret x={40} y={170} w={280} h={20} />
  <ApoioPino x={60} y={190} />
  <ApoioPino x={300} y={190} rolete />
  <Forca a={[180, 130]} b={[180, 168]} rotulo="F" onde={[168, 132]} />
  <Ext a={[60, 214]} b={[60, 240]} /><Ext a={[300, 222]} b={[300, 240]} />
  <Cota a={[60, 236]} b={[300, 236]} />
  <Texto x={110} y={152}>no meio do vão</Texto>
</g>, { F: [192, 140, "d"], L: [180, 250] })

const BARRA_DISTRIBUIDA = barra(<g>
  <Ret x={40} y={170} w={280} h={20} />
  <ApoioPino x={60} y={190} />
  <ApoioPino x={300} y={190} rolete />
  <CargaDistribuida x1={60} x2={300} y={168} />
  <Ext a={[60, 214]} b={[60, 240]} /><Ext a={[300, 222]} b={[300, 240]} />
  <Cota a={[60, 236]} b={[300, 236]} />
</g>, { q: [180, 130], L: [180, 250] })

const BARRA_BALANCO_DISTRIBUIDA = barra(<g>
  <Chao a={[40, 140]} b={[40, 230]} lado={-1} />
  <Ret x={40} y={170} w={240} h={24} />
  <CargaDistribuida x1={46} x2={280} y={168} />
  <path d="M40,182 Q190,182 280,214" fill="none" className="stroke-accent" strokeWidth={1.4} strokeDasharray="5 3" />
  <Texto x={290} y={222} ancora="start" cor="fill-accent">δ na ponta</Texto>
  <Ext a={[40, 230]} b={[40, 240]} /><Ext a={[280, 194]} b={[280, 240]} />
  <Cota a={[40, 236]} b={[280, 236]} />
</g>, { q: [160, 130], L: [160, 250] })

/** Flexão nos dois planos: a seção grande com os dois momentos, do tamanho de cada um. */
const BARRA_DOIS_PLANOS: Fabrica = (v) => {
  const cx = 150
  const cy = 140
  const s = secaoGrande(v, cx, cy, 90, 110)
  const mx = num(v, "M_x", 5e6)
  const my = num(v, "M_y", 1e6)
  const maior = Math.max(mx, my)
  const lx = 26 + 50 * (mx / maior)
  const ly = Math.min(26 + 50 * (my / maior), s.y - 26)
  const xd = s.x + s.w
  const canto: P = [xd, s.y]
  return {
    desenho: <g>
      <Ret x={s.x} y={s.y} w={s.w} h={s.a} />
      <LinhaDeCentro a={[s.x - 14, cy]} b={[xd + lx + 16, cy]} />
      <LinhaDeCentro a={[cx, s.y + s.a + 12]} b={[cx, s.y - ly - 12]} />
      <Texto x={xd + lx + 22} y={cy + 14}>X</Texto>
      <Texto x={cx - 10} y={s.y - ly - 4}>Y</Texto>
      <SetaDupla a={[xd + 4, cy]} b={[xd + 4 + lx, cy]} />
      <SetaDupla a={[cx, s.y - 4]} b={[cx, s.y - 4 - ly]} />
      <circle cx={canto[0]} cy={canto[1]} r={4.5} className="fill-err stroke-err" />
      <Ext a={canto} b={[canto[0] + 26, canto[1] - 22]} />
      <Texto x={canto[0] + 28} y={canto[1] - 24} ancora="start" cor="fill-err">aqui as duas somam</Texto>
      {s.cotas}
      <Texto x={340} y={226}>seta dupla: o momento</Texto>
      <Texto x={340} y={238}>gira em volta dela</Texto>
    </g>,
    cotas: {
      h: [s.x - 24, cy, "e"], b: [cx, s.y + s.a + 32],
      M_x: [xd + lx + 10, cy - 16, "d"], M_y: [cx + 10, s.y - ly - 2, "d"],
    },
  }
}

/** Cortante com torção: a seção grande, a força no centro e o torque em volta. */
const BARRA_CORTANTE_TORCAO: Fabrica = (v) => {
  const cx = 160
  const cy = 136
  const s = secaoGrande(v, cx, cy, 130, 100)
  const r = entre(Math.min(s.w, s.a) / 2 - 7, 9, 24)
  return {
    desenho: <g>
      <Ret x={s.x} y={s.y} w={s.w} h={s.a} />
      <Forca a={[cx, s.y - 48]} b={[cx, s.y - 3]} />
      <Momento c={[cx, cy]} r={r} de={-60} ate={230} />
      <Ext a={[cx + r + 2, cy]} b={[s.x + s.w + 10, cy]} />
      {s.cotas}
      <Texto x={220} y={250}>a força fora do centro vira a cortante V no centro e o torque T</Texto>
    </g>,
    cotas: { h: [s.x - 24, cy, "e"], b: [cx, s.y + s.a + 32], V_y: [cx + 10, s.y - 32, "d"], T: [s.x + s.w + 12, cy, "d"] },
  }
}

// ---------------------------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------------------------

function coluna(baixo: "pino" | "engaste", cima: "pino" | "engaste" | "livre", curva: string, k: string, tubo = false): Fabrica {
  return (v): Figura => {
    const parede = tubo ? entre((52 * num(v, "t", 3)) / num(v, "d", 44), 2.5, 20) : 0
    const cotas: Record<string, Ancora> = { N: [176, 24, "d"], L: [104, 135, "e"], d: [330, 160], K: [330, 212] }
    if (tubo) cotas.t = [370, 82, "d"]
    return {
      desenho: <g>
        <Ret x={150} y={60} w={20} h={150} />
        <path d={curva} fill="none" className="stroke-accent" strokeWidth={1.4} strokeDasharray="5 3" />
        {baixo === "pino" ? <ApoioPino x={160} y={210} /> : <Chao a={[120, 210]} b={[200, 210]} />}
        {cima === "pino" && <g>
          <circle cx={160} cy={60} r={4} className={PECA} />
          <Chao a={[176, 44]} b={[176, 76]} />
          <Chao a={[144, 76]} b={[144, 44]} />
        </g>}
        {cima === "engaste" && <Chao a={[120, 60]} b={[200, 60]} lado={-1} />}
        <Forca a={[160, 14]} b={[160, cima === "livre" ? 56 : 40]} rotulo="N" onde={[146, 24]} />
        <Ext a={[150, 60]} b={[104, 60]} /><Ext a={[150, 210]} b={[104, 210]} />
        <Cota a={[110, 60]} b={[110, 210]} />
        <Texto x={330} y={70}>seção</Texto>
        <circle cx={330} cy={110} r={26} className={PECA} strokeWidth={1.4} />
        {tubo && <>
          <circle cx={330} cy={110} r={26 - parede} className="fill-panel stroke-text" strokeWidth={1.2} />
          <Ext a={[330 + (26 - parede / 2) * 0.77, 110 - (26 - parede / 2) * 0.64]} b={[368, 84]} />
        </>}
        <Cota a={[304, 110]} b={[356, 110]} />
        <Texto x={250} y={150} ancora="middle" cor="fill-accent">como ela flamba</Texto>
        {tubo
          ? <><Texto x={330} y={236}>K = 1 com pinos, 2 em balanço,</Texto><Texto x={330} y={248}>0,7 engaste e pino, 0,5 engastada</Texto></>
          : <Texto x={330} y={238}>{`teórico: K = ${k}`}</Texto>}
      </g>,
      cotas,
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Eixos
// ---------------------------------------------------------------------------------------------

function Eixo({ x1 = 40, x2 = 340, y = 110, d = 30 }: { x1?: number; x2?: number; y?: number; d?: number }) {
  return <g>
    <Ret x={x1} y={y} w={x2 - x1} h={d} />
    <LinhaDeCentro a={[x1 - 6, y + d / 2]} b={[x2 + 6, y + d / 2]} />
  </g>
}

function Mancal({ x, y }: { x: number; y: number }) {
  return <g>
    <Ret x={x - 11} y={y} w={22} h={18} />
    <circle cx={x} cy={y + 9} r={5} className="fill-panel stroke-text" />
    <Chao a={[x - 16, y + 18]} b={[x + 16, y + 18]} />
  </g>
}

function CotaDoDiametro({ x, y1, y2 }: { x: number; y1: number; y2: number }) {
  return <g>
    <Ext a={[x - 16, y1]} b={[x + 4, y1]} /><Ext a={[x - 16, y2]} b={[x + 4, y2]} />
    <Cota a={[x, y1]} b={[x, y2]} />
  </g>
}

/** Onde fica a carga entre os mancais, pela razão a_m/L (a_m é do mancal mais perto). */
function posicaoDaCarga(v: Valores, xa: number, xb: number, minimo: number): number {
  return xa + (xb - xa) * entre(num(v, "a_m", 100) / num(v, "L", 300), minimo, 0.5)
}

/** A altura da engrenagem na figura, na proporção d_g/d do eixo desenhado com `eixo` px. */
function alturaDaEngrenagem(v: Valores, eixo: number, minimo: number, maximo: number): number {
  return entre((eixo * num(v, "d_g", 80)) / num(v, "d", 34), minimo, maximo)
}

function seno(x1: number, x2: number, y: number, amplitude: number, ciclos: number): string {
  const n = 48
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = x1 + ((x2 - x1) * i) / n
    const yy = y - amplitude * Math.sin((2 * Math.PI * ciclos * i) / n)
    return `${i ? "L" : "M"}${x.toFixed(1)},${yy.toFixed(1)}`
  }).join(" ")
}

const EIXO_FLEXAO_TORCAO: Figura = {
  desenho: <g>
    <Eixo x1={60} x2={300} />
    <Momento c={[60, 125]} r={28} de={110} ate={250} rotulo="M" />
    <Momento c={[300, 125]} r={28} de={70} ate={-70} />
    <Torque x={115} y={125} rotulo="T" />
    <Torque x={245} y={125} />
    <Cota a={[180, 110]} b={[180, 140]} />
    <Ext a={[180, 140]} b={[180, 170]} />
  </g>,
  cotas: { M_x: [60, 74], T: [180, 74], d: [180, 182] },
}

const EIXO_POTENCIA: Figura = {
  desenho: <g>
    <Ret x={8} y={92} w={52} h={66} />
    <Texto x={34} y={129}>motor</Texto>
    <Eixo x1={60} />
    <Ret x={300} y={80} w={18} h={90} classe={PINO} />
    <Torque x={180} y={125} rotulo="T" />
    <Ext a={[60, 140]} b={[60, 176]} /><Ext a={[300, 170]} b={[300, 176]} />
    <Cota a={[60, 172]} b={[300, 172]} />
    <CotaDoDiametro x={356} y1={110} y2={140} />
  </g>,
  cotas: { P: [34, 196], n_rot: [34, 222], L: [180, 188], d: [364, 125, "d"] },
}

const EIXO_FADIGA: Figura = {
  desenho: <g>
    <Eixo x1={70} x2={290} />
    <Momento c={[70, 125]} r={26} de={110} ate={250} rotulo="M" />
    <Momento c={[290, 125]} r={26} de={70} ate={-70} />
    <Torque x={180} y={125} rotulo="gira" />
    <CotaDoDiametro x={336} y1={110} y2={140} />
    {/* Numa volta, a fibra de baixo vira a de cima: σ alterna; o torque fica. */}
    <line x1={70} y1={216} x2={300} y2={216} className="stroke-muted" strokeWidth={0.8} />
    <polygon points={ponta([290, 216], [306, 216], 6)} className="fill-muted" />
    <Texto x={312} y={220} ancora="start">tempo</Texto>
    <path d={seno(70, 290, 216, 13, 2)} fill="none" className="stroke-err" strokeWidth={1.6} />
    <line x1={70} y1={190} x2={290} y2={190} className="stroke-accent" strokeWidth={1.6} />
    <Texto x={64} y={194} ancora="end" cor="fill-accent">τ</Texto>
    <Texto x={64} y={220} ancora="end" cor="fill-err">σ</Texto>
    <Texto x={180} y={250}>σ da flexão alterna a cada volta; τ do torque fica constante</Texto>
  </g>,
  cotas: { M_a: [70, 76], T_m: [290, 76], d: [344, 125, "d"] },
}

/** O eixo entre mancais, com a engrenagem no a_m/L e do tamanho d_g/d. */
const EIXO_ENGRENAGEM: Fabrica = (v) => {
  const xg = posicaoDaCarga(v, 60, 320, 0.12)
  const ag = alturaDaEngrenagem(v, 20, 40, 140)
  const y1 = 130 - ag / 2
  const y2 = 130 + ag / 2
  return {
    desenho: <g>
      <Eixo x1={30} x2={350} y={120} d={20} />
      <Mancal x={60} y={140} />
      <Mancal x={320} y={140} />
      <Ret x={xg - 8} y={y1} w={16} h={ag} classe={PINO} />
      <Ext a={[xg + 8, y1]} b={[xg + 24, y1]} /><Ext a={[xg + 8, y2]} b={[xg + 24, y2]} />
      <Cota a={[xg + 20, y1]} b={[xg + 20, y2]} />
      <Ext a={[60, 160]} b={[60, 218]} /><Ext a={[xg, y2]} b={[xg, 218]} />
      <Cota a={[60, 214]} b={[xg, 214]} />
      <Ext a={[320, 160]} b={[320, 244]} /><Ext a={[60, 218]} b={[60, 244]} />
      <Cota a={[60, 240]} b={[320, 240]} />
      <CotaDoDiametro x={366} y1={120} y2={140} />
      <Texto x={xg} y={Math.min(y1 - 8, 88)}>engrenagem</Texto>
    </g>,
    cotas: {
      d_g: [xg + 26, Math.min(y1 + 10, 104), "d"], a_m: [(60 + xg) / 2, 228], L: [190, 252],
      P: [290, 36, "d"], n_rot: [290, 60, "d"], d: [372, 130, "d"],
    },
  }
}

const EIXO_POLIA: Figura = {
  desenho: <g>
    <Eixo x1={40} x2={350} y={120} d={20} />
    <Mancal x={80} y={140} />
    <Mancal x={260} y={140} />
    <Ret x={320} y={60} w={20} h={140} classe={PINO} />
    <line x1={340} y1={60} x2={430} y2={44} className="stroke-text" strokeWidth={1.2} />
    <line x1={340} y1={200} x2={430} y2={216} className="stroke-text" strokeWidth={1.2} />
    <Ext a={[340, 60]} b={[356, 60]} /><Ext a={[340, 200]} b={[356, 200]} />
    <Cota a={[352, 60]} b={[352, 200]} />
    <Ext a={[260, 160]} b={[260, 232]} /><Ext a={[330, 200]} b={[330, 232]} />
    <Cota a={[260, 228]} b={[330, 228]} />
    <Cota a={[170, 120]} b={[170, 140]} />
    <Texto x={330} y={52}>polia</Texto>
  </g>,
  cotas: { d_pol: [358, 92, "d"], c_b: [295, 244], d: [170, 100], P: [70, 44], n_rot: [70, 70] },
}

/** O degrau do eixo: o diâmetro maior e o raio de concordância na proporção de d. */
const EIXO_RESSALTO: Fabrica = (v) => {
  const d = num(v, "d", 33.6)
  const dp = 34
  const Dp = entre((dp * num(v, "D_r", 60)) / d, dp + 6, 96)
  const rp = entre((dp * num(v, "r_e", 3)) / d, 2, Math.min(16, (Dp - dp) / 2))
  const cy = 120
  const xs = 200
  const ys = cy - dp / 2
  const yi = cy + dp / 2
  const Ys = cy - Dp / 2
  const Yi = cy + Dp / 2
  const contorno = `M50,${ys} H${xs - rp} A${rp},${rp} 0 0 0 ${xs},${ys - rp} V${Ys} H330 V${Yi} H${xs} V${yi + rp} A${rp},${rp} 0 0 0 ${xs - rp},${yi} H50 Z`
  return {
    desenho: <g>
      <path d={contorno} className={PECA} strokeWidth={1.4} />
      <LinhaDeCentro a={[44, cy]} b={[336, cy]} />
      <Momento c={[50, cy]} r={24} de={110} ate={250} rotulo="M" />
      <Torque x={270} y={cy} r={Dp / 2 - 2} />
      <circle cx={xs - rp * 0.3} cy={ys - rp * 0.3} r={rp + 4} fill="none" className="stroke-err" strokeWidth={1.2} />
      <Ext a={[xs - rp - 2, ys - rp - 2]} b={[xs - 34, 58]} />
      <Cota a={[120, ys]} b={[120, yi]} />
      <Ext a={[120, yi]} b={[120, 176]} />
      <Ext a={[330, Ys]} b={[352, Ys]} /><Ext a={[330, Yi]} b={[352, Yi]} />
      <Cota a={[348, Ys]} b={[348, Yi]} />
      <Texto x={190} y={236}>o degrau concentra a tensão: o K_f sai de r_e e de D_r/d</Texto>
    </g>,
    cotas: { M_x: [52, 70], T: [270, Ys - 28], r_e: [xs - 36, 52, "e"], d: [120, 188], D_r: [354, cy, "d"] },
  }
}

/** Momentos nos dois planos: a seção com M_x e M_y do tamanho de cada um, e o M que conta. */
const EIXO_DOIS_PLANOS: Fabrica = (v) => {
  const mx = num(v, "M_x", 5e5)
  const my = num(v, "M_y", 3e5)
  const maior = Math.max(mx, my)
  const cx = 140
  const cy = 132
  const r = 36
  const ux = Math.max(16, (82 * mx) / maior)
  const uy = Math.max(16, (82 * my) / maior)
  const ang = Math.atan2(uy, ux)
  const ponto: P = [cx + ux, cy - uy]
  return {
    desenho: <g>
      <circle cx={cx} cy={cy} r={r} className={PECA} strokeWidth={1.4} />
      <LinhaDeCentro a={[cx - r - 10, cy]} b={[cx + ux + 18, cy]} />
      <LinhaDeCentro a={[cx, cy + r + 10]} b={[cx, cy - uy - 18]} />
      <Texto x={cx + ux + 22} y={cy + 4} ancora="start">X</Texto>
      <Texto x={cx - 8} y={cy - uy - 12} ancora="end">Y</Texto>
      <Ext a={[cx + ux, cy]} b={ponto} /><Ext a={[cx, cy - uy]} b={ponto} />
      <SetaDupla a={[cx, cy]} b={[cx + ux, cy]} />
      <SetaDupla a={[cx, cy]} b={[cx, cy - uy]} />
      <SetaDupla a={[cx, cy]} b={ponto} tracejada />
      <text x={ponto[0] + 10 * Math.cos(ang)} y={ponto[1] - 10 * Math.sin(ang)} fontSize={11} fontWeight={600} className="fill-accent">M</text>
      <Momento c={[cx, cy]} r={r + 12} de={100} ate={200} rotulo="T" />
      <Ext a={[cx - r, cy + 4]} b={[cx - r, cy + r + 26]} /><Ext a={[cx + r, cy + 4]} b={[cx + r, cy + r + 26]} />
      <Cota a={[cx - r, cy + r + 22]} b={[cx + r, cy + r + 22]} />
      {/* O eixo de lado: a força da engrenagem é vertical, a da polia entra na folha. */}
      <Ret x={262} y={66} w={168} h={10} />
      <ApoioPino x={274} y={76} />
      <ApoioPino x={418} y={76} />
      <Ret x={312} y={44} w={8} h={54} classe={PINO} />
      <Forca a={[316, 12]} b={[316, 42]} />
      <Ret x={366} y={48} w={12} h={46} classe={PINO} />
      <g className="stroke-err" strokeWidth={1.6} fill="none">
        <circle cx={372} cy={30} r={7} />
        <line x1={367} y1={25} x2={377} y2={35} /><line x1={377} y1={25} x2={367} y2={35} />
      </g>
      <Texto x={296} y={114} ancora="start">força vertical: M_x</Texto>
      <Texto x={296} y={126} ancora="start">força de lado (⊗): M_y</Texto>
      <Texto x={352} y={214}>seta dupla: o momento</Texto>
      <Texto x={352} y={226}>gira em volta dela</Texto>
      <Texto x={352} y={244} cor="fill-accent">M = √(M_x² + M_y²)</Texto>
    </g>,
    cotas: { M_x: [cx + ux, cy + 17], M_y: [cx - 8, cy - uy + 6, "e"], T: [72, 178, "e"], d: [cx, cy + r + 36] },
  }
}

/** Rigidez: o eixo com a engrenagem no a_m/L e a linha elástica, exagerada, com a inclinação. */
const EIXO_RIGIDEZ: Fabrica = (v) => {
  const xg = posicaoDaCarga(v, 60, 320, 0.12)
  const ag = alturaDaEngrenagem(v, 16, 30, 90)
  const y1 = 92 - ag / 2
  const y2 = 92 + ag / 2
  const giro = Math.atan2(36, xg - 60)
  const arco = (raio: number, g: number): P => [60 + raio * Math.cos(g), 214 + raio * Math.sin(g)]
  const fim = arco(28, giro)
  return {
    desenho: <g>
      <Eixo x1={30} x2={350} y={84} d={16} />
      <Mancal x={60} y={100} />
      <Mancal x={320} y={100} />
      <Ret x={xg - 7} y={y1} w={14} h={ag} classe={PINO} />
      <Ext a={[xg + 7, y1]} b={[xg + 22, y1]} /><Ext a={[xg + 7, y2]} b={[xg + 22, y2]} />
      <Cota a={[xg + 18, y1]} b={[xg + 18, y2]} />
      <Ext a={[60, 126]} b={[60, 154]} /><Ext a={[xg, y2]} b={[xg, 154]} />
      <Cota a={[60, 150]} b={[xg, 150]} />
      <Ext a={[60, 154]} b={[60, 178]} /><Ext a={[320, 126]} b={[320, 178]} />
      <Cota a={[60, 174]} b={[320, 174]} />
      <CotaDoDiametro x={366} y1={84} y2={100} />
      {/* A linha elástica, exagerada: a inclinação θ no mancal e a flecha na engrenagem. */}
      <line x1={60} y1={214} x2={320} y2={214} className="stroke-muted" strokeWidth={0.8} />
      <path d={`M60,214 Q${xg},250 320,214`} fill="none" className="stroke-accent" strokeWidth={1.6} strokeDasharray="5 3" />
      <line x1={60} y1={214} x2={60 + 44 * Math.cos(giro)} y2={214 + 44 * Math.sin(giro)} className="stroke-err" strokeWidth={1} />
      <path d={`M88,214 A28,28 0 0 1 ${fim[0]},${fim[1]}`} fill="none" className="stroke-err" strokeWidth={1.2} />
      <Texto x={98} y={226} ancora="start" cor="fill-err">θ</Texto>
      <Texto x={190} y={256}>a linha elástica, exagerada</Texto>
    </g>,
    cotas: {
      d_g: [xg + 24, Math.min(y1 + 8, 70), "d"], m_p: [xg, 30], a_m: [(60 + xg) / 2, 162], L: [190, 186],
      P: [290, 24, "d"], n_rot: [290, 48, "d"], d: [372, 92, "d"],
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Solda
// ---------------------------------------------------------------------------------------------

const SOLDA_DIRETA: Fabrica = (v) => {
  const n = Math.round(num(v, "n_s", 2))
  return {
    desenho: <g>
      <Ret x={40} y={80} w={220} h={100} />
      <Ret x={170} y={100} w={230} h={60} />
      <Ret x={170} y={94} w={90} h={6} classe={SOLDA} />
      {n >= 2 && <Ret x={170} y={160} w={90} h={6} classe={SOLDA} />}
      <Forca a={[40, 130]} b={[8, 130]} rotulo="F" onde={[18, 120]} />
      <Forca a={[400, 130]} b={[432, 130]} rotulo="F" onde={[424, 120]} />
      <Ext a={[170, 92]} b={[170, 56]} /><Ext a={[260, 80]} b={[260, 56]} />
      <Cota a={[170, 60]} b={[260, 60]} />
      <Texto x={300} y={186} ancora="start" cor="fill-warn">{n === 1 ? "1 cordão" : `${n} cordões`}</Texto>
      <Ret x={40} y={214} w={110} h={10} />
      <Ret x={60} y={200} w={90} h={14} />
      <polygon points="60,200 46,214 60,214" className={SOLDA} strokeWidth={1.2} />
      <Ext a={[60, 200]} b={[22, 200]} /><Ext a={[40, 214]} b={[22, 214]} />
      <Cota a={[26, 200]} b={[26, 214]} />
      <Texto x={95} y={244}>o filete, de lado</Texto>
    </g>,
    cotas: { L_s: [215, 46], h_s: [160, 207, "d"], F_lig: [400, 196] },
  }
}

const SOLDA_BRACO: Figura = {
  desenho: <g>
    <Chao a={[60, 60]} b={[60, 210]} lado={-1} />
    <Ret x={60} y={100} w={220} h={60} />
    <polygon points="60,92 60,100 68,100" className={SOLDA} />
    <polygon points="60,160 60,168 68,160" className={SOLDA} />
    <Forca a={[270, 50]} b={[270, 96]} rotulo="F" onde={[282, 56]} />
    <Ext a={[60, 92]} b={[60, 32]} /><Ext a={[270, 46]} b={[270, 32]} />
    <Cota a={[60, 36]} b={[270, 36]} />
    <Ext a={[280, 100]} b={[296, 100]} /><Ext a={[280, 160]} b={[296, 160]} />
    <Cota a={[292, 100]} b={[292, 160]} />
    <Ext a={[64, 95]} b={[92, 78]} />
    <Texto x={392} y={86}>a solda, de frente</Texto>
    <Ret x={372} y={100} w={40} h={60} />
    <Ret x={372} y={95} w={40} h={5} classe={SOLDA} />
    <Ret x={372} y={160} w={40} h={5} classe={SOLDA} />
    <Ext a={[372, 165]} b={[372, 184]} /><Ext a={[412, 165]} b={[412, 184]} />
    <Cota a={[372, 180]} b={[412, 180]} />
  </g>,
  cotas: { e_s: [165, 22], d_s: [298, 130, "d"], h_s: [118, 72], F_lig: [258, 70, "e"], L_s: [392, 196] },
}

/** Tubo soldado em volta numa chapa: de lado com os esforços, e de frente o cordão na proporção h_s/D_s. */
const SOLDA_CIRCULAR: Fabrica = (v) => {
  const R = 28
  const perna = entre((2 * R * num(v, "h_s", 4.6)) / num(v, "D_s", 60), 2.5, 14)
  return {
    desenho: <g>
      <Ret x={60} y={36} w={14} h={188} />
      <Chao a={[60, 36]} b={[60, 224]} lado={-1} />
      <Ret x={74} y={100} w={170} h={50} />
      <LinhaDeCentro a={[66, 125]} b={[252, 125]} />
      <polygon points={`74,100 74,${100 - perna} ${74 + perna},100`} className={SOLDA} strokeWidth={1.2} />
      <polygon points={`74,150 74,${150 + perna} ${74 + perna},150`} className={SOLDA} strokeWidth={1.2} />
      <Forca a={[236, 50]} b={[236, 98]} />
      <Momento c={[244, 125]} r={30} de={-60} ate={60} />
      <Torque x={170} y={125} />
      <circle cx={380} cy={125} r={R + perna} className={SOLDA} strokeWidth={1.2} />
      <circle cx={380} cy={125} r={R} className={PECA} strokeWidth={1.4} />
      <circle cx={380} cy={125} r={R - 5} className="fill-panel stroke-text" strokeWidth={1.2} />
      <Ext a={[352, 125]} b={[352, 176]} /><Ext a={[408, 125]} b={[408, 176]} />
      <Cota a={[352, 172]} b={[408, 172]} />
      <Ext a={[380, 125 - R - perna / 2]} b={[380, 82]} />
      <Texto x={380} y={212}>o cordão, de frente</Texto>
    </g>,
    cotas: { T: [170, 84], V_y: [244, 56, "d"], M_x: [280, 125, "d"], D_s: [380, 186], h_s: [380, 74] },
  }
}

const SOLDA_TOPO: Figura = {
  desenho: <g>
    <Ret x={50} y={70} w={130} h={90} />
    <Ret x={190} y={70} w={130} h={90} />
    <Ret x={180} y={70} w={10} h={90} classe={SOLDA} />
    {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M180,${78 + i * 14} q5,6 10,0`} fill="none" className="stroke-warn" strokeWidth={0.8} />)}
    <Forca a={[50, 115]} b={[16, 115]} rotulo="F" onde={[26, 106]} />
    <Forca a={[320, 115]} b={[356, 115]} />
    <Cota a={[166, 70]} b={[166, 160]} />
    <Ret x={50} y={206} w={128} h={14} />
    <Ret x={192} y={206} w={128} h={14} />
    <polygon points="176,203 194,203 188,220 182,220" className={SOLDA} strokeWidth={1.2} />
    <Ext a={[320, 206]} b={[338, 206]} /><Ext a={[320, 220]} b={[338, 220]} />
    <Cota a={[334, 206]} b={[334, 220]} />
    <Texto x={50} y={244} ancora="start">de lado: penetração total, chanfro em V</Texto>
  </g>,
  cotas: { F_lig: [360, 115, "d"], L_s: [162, 115, "e"], t_c: [340, 213, "d"] },
}

// ---------------------------------------------------------------------------------------------
// Mola
// ---------------------------------------------------------------------------------------------

/** A mola de lado, com as espiras contadas e o arame na proporção d_w/D_m, e vista de cima. */
const MOLA: Fabrica = (v) => {
  const ativas = Math.round(entre(num(v, "N_a", 8), 2, 20))
  const total = ativas + 2
  const topo = 58
  const base = 206
  // O arame na proporção d_w/D_m, mas fino o bastante para as espiras não se encostarem: quando o
  // passo não deixa, a mola fica mais estreita, na mesma proporção.
  const razao = num(v, "D_m", 30) / num(v, "d_w", 4.8)
  const arame = entre(Math.min(84 / razao, (0.5 * (base - topo)) / total), 2, 16)
  const largura = entre(arame * razao, 40, 84)
  const cx = 150
  const xe = cx - largura / 2
  const xd = cx + largura / 2
  const y0 = topo + arame / 2
  const passo = (base - topo - arame) / total
  const frente = Array.from({ length: total }, (_, i) => `M${xe},${y0 + i * passo} L${xd},${y0 + (i + 0.5) * passo}`).join(" ")
  const atras = Array.from({ length: total }, (_, i) => `M${xd},${y0 + (i + 0.5) * passo} L${xe},${y0 + (i + 1) * passo}`).join(" ")
  return {
    desenho: <g>
      <Ret x={90} y={48} w={120} h={10} />
      <rect x={90} y={74} width={120} height={10} fill="none" className="stroke-muted" strokeWidth={1} strokeDasharray="4 3" />
      <path d={atras} fill="none" className="stroke-accent/40" strokeWidth={arame} strokeLinecap="round" />
      <path d={frente} fill="none" className="stroke-accent" strokeWidth={arame} strokeLinecap="round" />
      <Ret x={90} y={206} w={120} h={10} />
      <Chao a={[84, 216]} b={[216, 216]} />
      <Forca a={[cx, 8]} b={[cx, 46]} />
      <Ext a={[90, 58]} b={[72, 58]} /><Ext a={[90, 84]} b={[72, 84]} />
      <Cota a={[76, 58]} b={[76, 84]} />
      <Ext a={[xd + arame / 2 + 2, 150]} b={[214, 150]} />
      <circle cx={330} cy={104} r={largura / 2} fill="none" className="stroke-accent" strokeWidth={arame} />
      <Ext a={[330 - largura / 2, 104]} b={[330 - largura / 2, 168]} /><Ext a={[330 + largura / 2, 104]} b={[330 + largura / 2, 168]} />
      <Cota a={[330 - largura / 2, 164]} b={[330 + largura / 2, 164]} />
      <Ext a={[330, 104 - largura / 2 - arame / 2]} b={[352, 42]} />
      <Texto x={330} y={202}>vista de cima</Texto>
    </g>,
    cotas: { F_m: [162, 24, "d"], y_m: [70, 71, "e"], N_a: [216, 150, "d"], D_m: [330, 178], d_w: [356, 36, "d"] },
  }
}

// ---------------------------------------------------------------------------------------------
// Transmissão e vasos
// ---------------------------------------------------------------------------------------------

const CHAVETA: Figura = {
  desenho: <g>
    <circle cx={110} cy={130} r={70} className={PECA} strokeWidth={1.4} />
    <circle cx={110} cy={130} r={40} className={PINO} strokeWidth={1.4} />
    <Ret x={100} y={82} w={20} h={16} classe="fill-text stroke-text" />
    <Cota a={[70, 152]} b={[150, 152]} />
    <Texto x={110} y={218}>corte: eixo, chaveta e cubo</Texto>
    <Ret x={270} y={70} w={100} h={120} />
    <Ret x={220} y={110} w={200} h={40} classe={PINO} />
    {/* Metade no rasgo do eixo, metade no do cubo: atravessa a linha do eixo. */}
    <Ret x={290} y={103} w={60} h={14} classe="fill-text stroke-text" />
    <Ext a={[290, 101]} b={[290, 56]} /><Ext a={[350, 101]} b={[350, 56]} />
    <Cota a={[290, 60]} b={[350, 60]} />
    <Torque x={240} y={130} rotulo="T" r={20} />
  </g>,
  cotas: { d: [110, 134], L_ch: [320, 44], P: [270, 222, "d"], n_rot: [270, 246, "d"] },
}

/** O contorno de uma engrenagem: z dentes trapezoidais em volta do raio primitivo r, módulo m. */
function contornoDeEngrenagem(cx: number, cy: number, r: number, z: number, m: number, fase: number): string {
  const passo = (2 * Math.PI) / z
  const topo = r + m
  const pe = r - 1.25 * m
  const p = (raio: number, ang: number) => `${(cx + raio * Math.cos(ang)).toFixed(1)},${(cy + raio * Math.sin(ang)).toFixed(1)}`
  const pontos: string[] = []
  for (let i = 0; i < z; i++) {
    const t = fase + i * passo
    pontos.push(p(pe, t - 0.5 * passo), p(pe, t - 0.27 * passo), p(topo, t - 0.13 * passo), p(topo, t + 0.13 * passo), p(pe, t + 0.27 * passo))
  }
  return `M${pontos.join(" L")} Z`
}

/** O par de engrenagens com z_1 e z_2 dentes, e os tamanhos na razão deles: o módulo é um só. */
const ENGRENAGENS: Fabrica = (v) => {
  const z1 = Math.round(entre(num(v, "z_1", 25), 6, 160))
  const z2 = Math.round(entre(num(v, "z_2", 76), 6, 160))
  const k = Math.min(196 / (z1 + z2), 104 / Math.max(z1, z2))
  const r1 = k * z1
  const r2 = k * z2
  const m = Math.max(1.2, 2 * k)
  const cy = 128
  const x1 = (LARGURA - 2 * (r1 + r2)) / 2 + r1
  const x2 = x1 + r1 + r2
  const engrena = x1 + r1
  return {
    desenho: <g>
      <path d={contornoDeEngrenagem(x1, cy, r1, z1, m, 0)} className={PINO} strokeWidth={1.1} />
      <path d={contornoDeEngrenagem(x2, cy, r2, z2, m, Math.PI - Math.PI / z2)} className={PECA} strokeWidth={1.1} />
      <circle cx={x1} cy={cy} r={r1} fill="none" className="stroke-muted" strokeWidth={0.6} strokeDasharray="4 3" />
      <circle cx={x2} cy={cy} r={r2} fill="none" className="stroke-muted" strokeWidth={0.6} strokeDasharray="4 3" />
      <Ext a={[engrena, cy - 3]} b={[engrena - 12, 42]} />
      <Texto x={x1} y={Math.min(cy + r1 + 15, 232)}>pinhão</Texto>
      <Texto x={x2} y={Math.min(cy + r2 + 14, 252)}>coroa</Texto>
    </g>,
    cotas: {
      z_1: [x1, cy], z_2: [x2, cy], m_n: [engrena - 12, 36, "e"], P: [50, 216],
      n_rot: [x1, Math.min(cy + r1 + 31, 248)], b_g: [50, 240],
    },
  }
}

/** O eixo com a força no a_m/L: o mancal A, o mais perto, é o mais carregado e o conferido. */
const ROLAMENTO: Fabrica = (v) => {
  const xf = posicaoDaCarga(v, 60, 340, 0.2)
  return {
    desenho: <g>
      <Eixo x1={30} x2={370} y={118} d={18} />
      <rect x={42} y={131} width={36} height={36} rx={5} fill="none" className="stroke-accent" strokeWidth={1.4} strokeDasharray="4 3" />
      <Mancal x={60} y={136} />
      <Mancal x={340} y={136} />
      <Forca a={[xf, 60]} b={[xf, 114]} rotulo="F" onde={[xf, 54]} />
      <Ext a={[60, 167]} b={[60, 196]} /><Ext a={[xf, 136]} b={[xf, 196]} />
      <Cota a={[60, 192]} b={[xf, 192]} />
      <Ext a={[340, 162]} b={[340, 232]} /><Ext a={[60, 196]} b={[60, 232]} />
      <Cota a={[60, 228]} b={[340, 228]} />
      <Texto x={60} y={112} cor="fill-accent">A</Texto>
      <Texto x={340} y={112}>B</Texto>
      <Texto x={60} y={74} cor="fill-accent">o mais carregado</Texto>
    </g>,
    cotas: { F: [xf + 12, 76, "d"], a_m: [(60 + xf) / 2, 206], L: [200, 244], C_din: [60, 92], n_rot: [300, 80], L_h: [300, 104] },
  }
}

const FUSO: Figura = {
  desenho: <g>
    <Ret x={150} y={30} w={120} h={10} />
    <Ret x={190} y={40} w={40} h={190} classe={PINO} />
    {Array.from({ length: 13 }, (_, i) => <line key={i} x1={190} y1={50 + i * 14} x2={230} y2={43 + i * 14} className="stroke-accent" strokeWidth={0.9} />)}
    <Ret x={170} y={150} w={80} h={30} />
    <Chao a={[150, 230]} b={[270, 230]} />
    <Forca a={[210, 0]} b={[210, 26]} />
    <Cota a={[190, 116]} b={[230, 116]} />
    {/* O passo: de um filete ao vizinho. */}
    <Ext a={[190, 64]} b={[172, 64]} /><Ext a={[190, 78]} b={[172, 78]} />
    <Cota a={[176, 64]} b={[176, 78]} />
    <Ext a={[270, 40]} b={[300, 40]} /><Ext a={[250, 150]} b={[300, 150]} />
    <Cota a={[296, 40]} b={[296, 150]} />
    <Texto x={260} y={196} ancora="start">porca</Texto>
  </g>,
  cotas: { F_fu: [222, 14, "d"], d_fu: [186, 116, "e"], p_fu: [170, 71, "e"], L_fu: [302, 95, "d"] },
}

/** O cubo apertado no eixo, com o diâmetro de fora na proporção D_cubo/d. */
const CUBO: Fabrica = (v) => {
  const Dp = entre((40 * num(v, "D_cubo", 110)) / num(v, "d", 60), 52, 150)
  const ys = 130 - Dp / 2
  const yi = 130 + Dp / 2
  return {
    desenho: <g>
      <Eixo x1={40} x2={400} y={110} d={40} />
      <Ret x={160} y={ys} w={120} h={110 - ys} />
      <Ret x={160} y={150} w={120} h={yi - 150} />
      <Ext a={[160, yi]} b={[160, yi + 28]} /><Ext a={[280, yi]} b={[280, yi + 28]} />
      <Cota a={[160, yi + 24]} b={[280, yi + 24]} />
      <Ext a={[280, ys]} b={[300, ys]} /><Ext a={[280, yi]} b={[300, yi]} />
      <Cota a={[296, ys]} b={[296, yi]} />
      <Cota a={[90, 110]} b={[90, 150]} />
      <Torque x={380} y={130} rotulo="T" />
      <Texto x={220} y={ys - 10}>cubo apertado no eixo</Texto>
    </g>,
    cotas: { L_aj: [220, Math.min(yi + 36, 248)], D_cubo: [302, Math.min(ys - 4, 92), "d"], d: [90, 92], T: [380, 196] },
  }
}

/** Tubo com pressão: a parede na proporção t/d, sem passar dos limites do desenho. */
const TUBO: Fabrica = (v) => {
  const R = 80
  const parede = entre((2 * R * num(v, "t", 2)) / num(v, "d", 100), 2.5, 40)
  const meio = R - parede / 2
  return {
    desenho: <g>
      <circle cx={180} cy={130} r={R} className={PECA} strokeWidth={1.4} />
      <circle cx={180} cy={130} r={R - parede} className="fill-panel stroke-text" strokeWidth={1.4} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = ((i * 45 + 22.5) * Math.PI) / 180
        const fim = Math.max(36, R - parede - 4)
        return <Forca key={i} a={[180 + Math.min(30, fim - 12) * Math.cos(a), 130 + Math.min(30, fim - 12) * Math.sin(a)]} b={[180 + fim * Math.cos(a), 130 + fim * Math.sin(a)]} />
      })}
      <Ext a={[100, 130]} b={[100, 232]} /><Ext a={[260, 130]} b={[260, 232]} />
      <Cota a={[100, 228]} b={[260, 228]} />
      <Ext a={[180 + meio * 0.87, 130 - meio * 0.5]} b={[310, 76]} />
    </g>,
    cotas: { p: [180, 130], d: [180, 244], t: [316, 70, "d"] },
  }
}

function fixa(figura: Figura): Fabrica {
  return () => figura
}

const FABRICAS: Readonly<Record<string, Fabrica>> = {
  "pino-simples": fixa(pinoSimples(false)),
  "pino-duplo": fixa(pinoDuplo(false)),
  "parafuso-simples": fixa(pinoSimples(true)),
  "parafuso-duplo": fixa(pinoDuplo(true)),
  "parafuso-tracao": PARAFUSO_TRACAO,
  "parafuso-excentrico": PARAFUSO_EXCENTRICO,
  "chapa-furo": CHAPA_FURO,
  "chapa-olhal": fixa(CHAPA_OLHAL),
  "barra-tracao": BARRA_TRACAO,
  "barra-flexao": BARRA_FLEXAO,
  "barra-flexao-cortante": BARRA_FLEXAO_CORTANTE,
  "barra-cortante": BARRA_CORTANTE,
  "barra-tracao-flexao": BARRA_TRACAO_FLEXAO,
  "barra-balanco": BARRA_BALANCO,
  "barra-biapoiada": BARRA_BIAPOIADA,
  "barra-distribuida": BARRA_DISTRIBUIDA,
  "barra-balanco-distribuida": BARRA_BALANCO_DISTRIBUIDA,
  "barra-dois-planos": BARRA_DOIS_PLANOS,
  "barra-cortante-torcao": BARRA_CORTANTE_TORCAO,
  "coluna-articulada": coluna("pino", "pino", "M160,60 Q205,135 160,210", "1"),
  "coluna-balanco": coluna("engaste", "livre", "M160,210 Q160,110 205,60", "2"),
  "coluna-engastada-articulada": coluna("engaste", "pino", "M160,210 C160,150 200,110 160,60", "0,7"),
  "coluna-biengastada": coluna("engaste", "engaste", "M160,210 C160,170 196,160 196,135 C196,110 160,100 160,60", "0,5"),
  "coluna-tubo": coluna("pino", "pino", "M160,60 Q205,135 160,210", "1", true),
  "eixo-flexao-torcao": fixa(EIXO_FLEXAO_TORCAO),
  "eixo-potencia": fixa(EIXO_POTENCIA),
  "eixo-fadiga": fixa(EIXO_FADIGA),
  "eixo-engrenagem": EIXO_ENGRENAGEM,
  "eixo-polia": fixa(EIXO_POLIA),
  "eixo-ressalto": EIXO_RESSALTO,
  "eixo-dois-planos": EIXO_DOIS_PLANOS,
  "eixo-rigidez": EIXO_RIGIDEZ,
  "solda-direta": SOLDA_DIRETA,
  "solda-braco": fixa(SOLDA_BRACO),
  "solda-circular": SOLDA_CIRCULAR,
  "solda-topo": fixa(SOLDA_TOPO),
  "mola-compressao": MOLA,
  chaveta: fixa(CHAVETA),
  engrenagens: ENGRENAGENS,
  rolamento: ROLAMENTO,
  fuso: fixa(FUSO),
  cubo: CUBO,
  "tubo-pressao": TUBO,
}

/** As variantes que têm figura. */
export const VARIANTES_COM_FIGURA: readonly string[] = Object.keys(FABRICAS)

/** A figura da variante com os valores da marca; sem valores, a figura padrão. */
export function figuraDaPeca(id: string, valores: Valores = {}): Figura | undefined {
  return FABRICAS[id]?.(valores)
}

/** O desenho que representa a família no cartão, quando a primeira variante não é a mais clara. */
export const DESENHO_DA_FAMILIA: Readonly<Record<string, string>> = { barra: "barra-biapoiada" }

/** O desenho sozinho, sem campos: nos cartões de "O que é isto?" e no painel da marca. */
export function DesenhoDaPeca({ id, valores, className }: { id: string; valores?: Valores; className?: string }) {
  const figura = figuraDaPeca(id, valores)
  if (!figura) return null
  return <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} className={className} role="img" aria-hidden="true">{figura.desenho}</svg>
}
