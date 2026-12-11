/**
 * As figuras de "O que é isto?": cada variante de peça (as chaves de `pecas_da_analise.py`) com o
 * desenho e o lugar de cada cota. Os campos ficam por cima do desenho, nos pontos de `cotas`
 * (coordenadas do viewBox 440 × 260). `"e"` põe o campo à esquerda do ponto, `"d"` à direita; sem
 * nada, centrado nele.
 */
import type { ReactNode } from "react"

export const LARGURA = 440
export const ALTURA = 260

export type Ancora = readonly [number, number] | readonly [number, number, "e" | "d"]
export interface Figura { desenho: ReactNode; cotas: Readonly<Record<string, Ancora>> }

type P = readonly [number, number]

const PECA = "fill-surface-2 stroke-text"
const PINO = "fill-accent-soft stroke-accent"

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

/** Apoio de pino (triângulo) com a base no chão. */
function ApoioPino({ x, y, rolete }: { x: number; y: number; rolete?: boolean }) {
  return <g>
    <polygon points={`${x},${y} ${x - 10},${y + 16} ${x + 10},${y + 16}`} className={PECA} strokeWidth={1.3} />
    {rolete && <><circle cx={x - 5} cy={y + 20} r={3} className={PECA} /><circle cx={x + 5} cy={y + 20} r={3} className={PECA} /></>}
    <Chao a={[x - 16, y + (rolete ? 24 : 16)]} b={[x + 16, y + (rolete ? 24 : 16)]} />
  </g>
}

/** A seção retangular de lado, com as cotas b e h. */
function SecaoRetangular() {
  return <g>
    <Texto x={380} y={32}>seção</Texto>
    <Ret x={360} y={40} w={40} h={60} />
    <Ext a={[360, 40]} b={[342, 40]} /><Ext a={[360, 100]} b={[342, 100]} />
    <Cota a={[346, 40]} b={[346, 100]} />
    <Ext a={[360, 100]} b={[360, 118]} /><Ext a={[400, 100]} b={[400, 118]} />
    <Cota a={[360, 114]} b={[400, 114]} />
  </g>
}
const COTAS_DA_SECAO = { h: [342, 70, "e"], b: [380, 130] } as const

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
      <Forca a={[300, 138]} b={[332, 138]} rotulo="F" onde={[324, 128]} />
      <Ext a={[160, 74]} b={[160, 50]} /><Ext a={[184, 74]} b={[184, 50]} />
      <Cota a={[160, 54]} b={[184, 54]} />
      <Ext a={[220, 96]} b={[236, 96]} /><Ext a={[220, 120]} b={[236, 120]} />
      <Cota a={[232, 96]} b={[232, 120]} />
      {!parafuso && <Ext a={[118, 123]} b={[94, 146]} />}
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

const PARAFUSO_TRACAO: Figura = {
  desenho: <g>
    <Chao a={[70, 60]} b={[370, 60]} lado={-1} />
    <Ret x={80} y={60} w={280} h={22} />
    <Ret x={120} y={88} w={200} h={20} />
    <Ret x={210} y={108} w={20} h={84} />
    <Parafuso x={150} y1={52} y2={124} d={14} />
    <Parafuso x={290} y1={52} y2={124} d={14} />
    <Forca a={[220, 192]} b={[220, 232]} rotulo="F" onde={[208, 238]} />
    <Ext a={[143, 42]} b={[143, 26]} /><Ext a={[157, 42]} b={[157, 26]} />
    <Cota a={[143, 30]} b={[157, 30]} />
    <Ext a={[150, 118]} b={[92, 150]} />
    <Texto x={300} y={160} ancora="start">os parafusos dividem a força</Texto>
  </g>,
  cotas: { F_lig: [232, 216, "d"], d_b: [150, 16], p_r: [70, 160] },
}

// ---------------------------------------------------------------------------------------------
// Chapas
// ---------------------------------------------------------------------------------------------

const CHAPA_FURO: Figura = {
  desenho: <g>
    <Ret x={40} y={70} w={290} h={100} />
    <circle cx={185} cy={120} r={14} className="fill-panel stroke-text" strokeWidth={1.3} />
    <Corte a={[185, 66]} b={[185, 174]} />
    <Forca a={[40, 120]} b={[8, 120]} rotulo="F" onde={[18, 110]} />
    <Forca a={[330, 120]} b={[362, 120]} rotulo="F" onde={[354, 140]} />
    <Cota a={[171, 120]} b={[199, 120]} />
    <Ext a={[185, 106]} b={[185, 58]} />
    <Ext a={[330, 70]} b={[354, 70]} /><Ext a={[330, 170]} b={[354, 170]} />
    <Cota a={[350, 70]} b={[350, 170]} />
    <Ret x={40} y={200} w={290} h={14} />
    <Ext a={[330, 200]} b={[348, 200]} /><Ext a={[330, 214]} b={[348, 214]} />
    <Cota a={[344, 200]} b={[344, 214]} />
    <Texto x={40} y={232} ancora="start">vista de lado</Texto>
    <Texto x={190} y={186}>seção com os furos</Texto>
  </g>,
  cotas: { F_lig: [372, 98, "d"], d_f: [185, 46], w_c: [356, 150, "d"], t_c: [352, 207, "d"] },
}

const CHAPA_OLHAL: Figura = {
  desenho: <g>
    <path d="M40,80 H260 A40,40 0 0 1 260,160 H40 Z" className={PECA} strokeWidth={1.4} />
    <circle cx={260} cy={120} r={14} className={PINO} strokeWidth={1.3} />
    <Forca a={[40, 120]} b={[8, 120]} rotulo="F" onde={[18, 110]} />
    <Forca a={[300, 120]} b={[340, 120]} rotulo="F" onde={[332, 110]} />
    <Ext a={[260, 106]} b={[260, 58]} />
    <Cota a={[150, 80]} b={[150, 160]} />
    <Ext a={[260, 134]} b={[260, 180]} /><Ext a={[300, 120]} b={[300, 180]} />
    <Cota a={[260, 176]} b={[300, 176]} />
    <Ret x={40} y={204} w={260} h={16} />
    <Ret x={246} y={192} w={28} h={40} classe={PINO} />
    <Ext a={[300, 204]} b={[320, 204]} /><Ext a={[300, 220]} b={[320, 220]} />
    <Cota a={[316, 204]} b={[316, 220]} />
    <Texto x={40} y={244} ancora="start">vista de lado, com o pino</Texto>
  </g>,
  cotas: { F_lig: [372, 98], d_p: [260, 44], w_c: [150, 120], e_c: [306, 176, "d"], t_a: [322, 212, "d"] },
}

// ---------------------------------------------------------------------------------------------
// Barras
// ---------------------------------------------------------------------------------------------

function barra(desenho: ReactNode, cotas: Record<string, Ancora>): Figura {
  return { desenho: <g><SecaoRetangular />{desenho}</g>, cotas: { ...COTAS_DA_SECAO, ...cotas } }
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
  <Forca a={[316, 150]} b={[316, 168]} />
  <Forca a={[24, 220]} b={[24, 202]} />
  <Momento c={[40, 185]} de={250} ate={110} />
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
  <Ret x={40} y={170} w={260} h={30} />
  <Forca a={[40, 185]} b={[8, 185]} rotulo="N" onde={[10, 178]} />
  <Forca a={[300, 185]} b={[332, 185]} />
  <Momento c={[40, 185]} de={110} ate={250} />
  <Texto x={18} y={158} cor="fill-err">M</Texto>
  <Momento c={[300, 185]} de={70} ate={-70} />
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
  <Cota a={[60, 236]} b={[300, 236]} />
  <Texto x={110} y={152}>no meio do vão</Texto>
</g>, { F: [192, 140, "d"], L: [180, 250] })

// ---------------------------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------------------------

function coluna(baixo: "pino" | "engaste", cima: "pino" | "engaste" | "livre", curva: string, k: string): Figura {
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
      <Cota a={[304, 110]} b={[356, 110]} />
      <Texto x={250} y={150} ancora="middle" cor="fill-accent">como ela flamba</Texto>
      <Texto x={330} y={238}>{k}</Texto>
    </g>,
    cotas: { N: [176, 24, "d"], L: [104, 135, "e"], d: [330, 160], K: [330, 212] },
  }
}

// ---------------------------------------------------------------------------------------------
// Eixos
// ---------------------------------------------------------------------------------------------

function Eixo({ x1 = 40, x2 = 340, y = 110, d = 30 }: { x1?: number; x2?: number; y?: number; d?: number }) {
  return <g>
    <Ret x={x1} y={y} w={x2 - x1} h={d} />
    <line x1={x1 - 6} y1={y + d / 2} x2={x2 + 6} y2={y + d / 2} className="stroke-muted" strokeWidth={0.7} strokeDasharray="10 3 2 3" />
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

const EIXO_FLEXAO_TORCAO: Figura = {
  desenho: <g>
    <Eixo x1={60} x2={300} />
    <Momento c={[60, 125]} r={28} de={110} ate={250} rotulo="M" />
    <Momento c={[300, 125]} r={28} de={70} ate={-70} />
    <Torque x={115} y={125} rotulo="T" />
    <Torque x={245} y={125} />
    <Ext a={[300, 110]} b={[364, 110]} /><Ext a={[300, 140]} b={[364, 140]} />
    <Cota a={[360, 110]} b={[360, 140]} />
  </g>,
  cotas: { M_x: [60, 74], T: [180, 74], d: [368, 125, "d"] },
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
    <Eixo />
    <Momento c={[40, 125]} r={28} de={110} ate={250} rotulo="M" />
    <Momento c={[340, 125]} r={28} de={70} ate={-70} />
    <Torque x={190} y={125} rotulo="gira" />
    <Texto x={190} y={196}>a fibra de baixo vira a de cima a cada volta:</Texto>
    <Texto x={190} y={210}>tração e compressão se alternam</Texto>
    <CotaDoDiametro x={356} y1={110} y2={140} />
  </g>,
  cotas: { M_a: [40, 74], T_m: [300, 74], d: [364, 125, "d"] },
}

const EIXO_ENGRENAGEM: Figura = {
  desenho: <g>
    <Eixo x1={30} x2={350} y={120} d={20} />
    <Mancal x={60} y={140} />
    <Mancal x={320} y={140} />
    <Ret x={122} y={70} w={16} h={120} classe={PINO} />
    <Ext a={[138, 70]} b={[154, 70]} /><Ext a={[138, 190]} b={[154, 190]} />
    <Cota a={[150, 70]} b={[150, 190]} />
    <Ext a={[60, 160]} b={[60, 218]} /><Ext a={[130, 190]} b={[130, 218]} />
    <Cota a={[60, 214]} b={[130, 214]} />
    <Ext a={[320, 160]} b={[320, 244]} /><Ext a={[60, 218]} b={[60, 244]} />
    <Cota a={[60, 240]} b={[320, 240]} />
    <CotaDoDiametro x={366} y1={120} y2={140} />
    <Texto x={130} y={62}>engrenagem</Texto>
  </g>,
  cotas: { d_g: [156, 98, "d"], a_m: [95, 228], L: [214, 252], P: [232, 40, "d"], n_rot: [232, 64, "d"], d: [372, 130, "d"] },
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

// ---------------------------------------------------------------------------------------------
// Solda
// ---------------------------------------------------------------------------------------------

const SOLDA = "fill-warn/70 stroke-warn"

const SOLDA_DIRETA: Figura = {
  desenho: <g>
    <Ret x={40} y={80} w={220} h={100} />
    <Ret x={170} y={100} w={230} h={60} />
    <Ret x={170} y={94} w={90} h={6} classe={SOLDA} />
    <Ret x={170} y={160} w={90} h={6} classe={SOLDA} />
    <Forca a={[40, 130]} b={[8, 130]} rotulo="F" onde={[18, 120]} />
    <Forca a={[400, 130]} b={[432, 130]} rotulo="F" onde={[424, 120]} />
    <Ext a={[170, 92]} b={[170, 56]} /><Ext a={[260, 80]} b={[260, 56]} />
    <Cota a={[170, 60]} b={[260, 60]} />
    <Texto x={300} y={186} ancora="start" cor="fill-warn">2 cordões</Texto>
    <Ret x={40} y={214} w={110} h={10} />
    <Ret x={60} y={200} w={90} h={14} />
    <polygon points="60,200 46,214 60,214" className={SOLDA} strokeWidth={1.2} />
    <Ext a={[60, 200]} b={[22, 200]} /><Ext a={[40, 214]} b={[22, 214]} />
    <Cota a={[26, 200]} b={[26, 214]} />
    <Texto x={95} y={244}>o filete, de lado</Texto>
  </g>,
  cotas: { L_s: [215, 46], h_s: [160, 207, "d"], F_lig: [400, 196] },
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
    <Ret x={290} y={100} w={60} h={10} classe="fill-text stroke-text" />
    <Ext a={[290, 98]} b={[290, 56]} /><Ext a={[350, 98]} b={[350, 56]} />
    <Cota a={[290, 60]} b={[350, 60]} />
    <Torque x={240} y={130} rotulo="T" r={20} />
  </g>,
  cotas: { d: [110, 134], L_ch: [320, 44], P: [270, 222, "d"], n_rot: [270, 246, "d"] },
}

const ENGRENAGENS: Figura = {
  desenho: <g>
    <circle cx={130} cy={130} r={50} className={PINO} strokeWidth={1.4} />
    <circle cx={275} cy={130} r={95} className={PECA} strokeWidth={1.4} />
    {Array.from({ length: 24 }, (_, i) => {
      const a = (i * 15 * Math.PI) / 180
      return <line key={`a${i}`} x1={130 + 46 * Math.cos(a)} y1={130 + 46 * Math.sin(a)} x2={130 + 54 * Math.cos(a)} y2={130 + 54 * Math.sin(a)} className="stroke-accent" strokeWidth={2} />
    })}
    {Array.from({ length: 48 }, (_, i) => {
      const a = (i * 7.5 * Math.PI) / 180
      return <line key={`b${i}`} x1={275 + 91 * Math.cos(a)} y1={130 + 91 * Math.sin(a)} x2={275 + 99 * Math.cos(a)} y2={130 + 99 * Math.sin(a)} className="stroke-text" strokeWidth={2} />
    })}
    <Ext a={[180, 130]} b={[200, 44]} />
    <Texto x={130} y={196}>pinhão</Texto>
    <Texto x={275} y={240}>coroa</Texto>
  </g>,
  cotas: { z_1: [130, 130], z_2: [275, 150], m_n: [214, 30, "d"], P: [50, 30], n_rot: [130, 214], b_g: [50, 240] },
}

const ROLAMENTO: Figura = {
  desenho: <g>
    <Eixo x1={30} x2={370} y={118} d={18} />
    <Mancal x={60} y={136} />
    <Mancal x={340} y={136} />
    <Forca a={[140, 60]} b={[140, 114]} rotulo="F" onde={[128, 64]} />
    <Ext a={[60, 160]} b={[60, 196]} /><Ext a={[140, 136]} b={[140, 196]} />
    <Cota a={[60, 192]} b={[140, 192]} />
    <Ext a={[340, 160]} b={[340, 232]} /><Ext a={[60, 196]} b={[60, 232]} />
    <Cota a={[60, 228]} b={[340, 228]} />
    <Texto x={60} y={112}>A</Texto>
    <Texto x={340} y={112}>B</Texto>
  </g>,
  cotas: { F: [152, 70, "d"], a_m: [100, 206], L: [200, 244], C_din: [36, 170], n_rot: [300, 80], L_h: [300, 104] },
}

const FUSO: Figura = {
  desenho: <g>
    <Ret x={150} y={30} w={120} h={10} />
    <Ret x={190} y={40} w={40} h={190} classe={PINO} />
    {Array.from({ length: 18 }, (_, i) => <line key={i} x1={190} y1={46 + i * 10} x2={230} y2={40 + i * 10} className="stroke-accent" strokeWidth={0.9} />)}
    <Ret x={170} y={150} w={80} h={30} />
    <Chao a={[150, 230]} b={[270, 230]} />
    <Forca a={[210, 0]} b={[210, 26]} />
    <Cota a={[190, 110]} b={[230, 110]} />
    <Ext a={[230, 72]} b={[296, 72]} />
    <Ext a={[270, 40]} b={[300, 40]} /><Ext a={[250, 150]} b={[300, 150]} />
    <Cota a={[296, 40]} b={[296, 150]} />
    <Texto x={260} y={196} ancora="start">porca</Texto>
  </g>,
  cotas: { F_fu: [222, 14, "d"], d_fu: [186, 110, "e"], p_fu: [302, 64, "d"], L_fu: [302, 112, "d"] },
}

const CUBO: Figura = {
  desenho: <g>
    <Eixo x1={40} x2={400} y={110} d={40} />
    <Ret x={160} y={70} w={120} h={40} />
    <Ret x={160} y={150} w={120} h={40} />
    <Ext a={[160, 190]} b={[160, 218]} /><Ext a={[280, 190]} b={[280, 218]} />
    <Cota a={[160, 214]} b={[280, 214]} />
    <Ext a={[280, 70]} b={[300, 70]} /><Ext a={[280, 190]} b={[300, 190]} />
    <Cota a={[296, 70]} b={[296, 190]} />
    <Cota a={[90, 110]} b={[90, 150]} />
    <Torque x={360} y={130} rotulo="T" />
    <Texto x={220} y={60}>cubo apertado no eixo</Texto>
  </g>,
  cotas: { L_aj: [220, 230], D_cubo: [302, 98, "d"], d: [90, 92], T: [360, 196] },
}

const TUBO: Figura = {
  desenho: <g>
    <circle cx={180} cy={130} r={80} className={PECA} strokeWidth={1.4} />
    <circle cx={180} cy={130} r={70} className="fill-panel stroke-text" strokeWidth={1.4} />
    {Array.from({ length: 8 }, (_, i) => {
      const a = ((i * 45 + 22.5) * Math.PI) / 180
      return <Forca key={i} a={[180 + 34 * Math.cos(a), 130 + 34 * Math.sin(a)]} b={[180 + 66 * Math.cos(a), 130 + 66 * Math.sin(a)]} />
    })}
    <Ext a={[100, 130]} b={[100, 232]} /><Ext a={[260, 130]} b={[260, 232]} />
    <Cota a={[100, 228]} b={[260, 228]} />
    <Ext a={[255, 100]} b={[310, 76]} />
  </g>,
  cotas: { p: [180, 130], d: [180, 244], t: [316, 70, "d"] },
}

export const FIGURAS: Readonly<Record<string, Figura>> = {
  "pino-simples": pinoSimples(false),
  "pino-duplo": pinoDuplo(false),
  "parafuso-simples": pinoSimples(true),
  "parafuso-duplo": pinoDuplo(true),
  "parafuso-tracao": PARAFUSO_TRACAO,
  "chapa-furo": CHAPA_FURO,
  "chapa-olhal": CHAPA_OLHAL,
  "barra-tracao": BARRA_TRACAO,
  "barra-flexao": BARRA_FLEXAO,
  "barra-flexao-cortante": BARRA_FLEXAO_CORTANTE,
  "barra-cortante": BARRA_CORTANTE,
  "barra-tracao-flexao": BARRA_TRACAO_FLEXAO,
  "barra-balanco": BARRA_BALANCO,
  "barra-biapoiada": BARRA_BIAPOIADA,
  "coluna-articulada": coluna("pino", "pino", "M160,60 Q205,135 160,210", "K = 1"),
  "coluna-balanco": coluna("engaste", "livre", "M160,210 Q160,110 205,60", "K = 2"),
  "coluna-engastada-articulada": coluna("engaste", "pino", "M160,210 C160,150 200,110 160,60", "K = 0,7"),
  "coluna-biengastada": coluna("engaste", "engaste", "M160,210 C160,170 196,160 196,135 C196,110 160,100 160,60", "K = 0,5"),
  "eixo-flexao-torcao": EIXO_FLEXAO_TORCAO,
  "eixo-potencia": EIXO_POTENCIA,
  "eixo-fadiga": EIXO_FADIGA,
  "eixo-engrenagem": EIXO_ENGRENAGEM,
  "eixo-polia": EIXO_POLIA,
  "solda-direta": SOLDA_DIRETA,
  "solda-braco": SOLDA_BRACO,
  chaveta: CHAVETA,
  engrenagens: ENGRENAGENS,
  rolamento: ROLAMENTO,
  fuso: FUSO,
  cubo: CUBO,
  "tubo-pressao": TUBO,
}

/** O desenho sozinho, sem campos: nos cartões de "O que é isto?". */
export function DesenhoDaPeca({ id, className }: { id: string; className?: string }) {
  const figura = FIGURAS[id]
  if (!figura) return null
  return <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} className={className} role="img" aria-hidden="true">{figura.desenho}</svg>
}
