/**
 * O traço dos desenhos do programa: aço em cinza, a peça que importa na cor da área (`--cor`), carga em
 * vermelho e deformada em azul. O menu e os croquis usam as mesmas peças, nas cores do tema.
 */
import type { ReactNode } from "react"

export type Ponto = readonly [x: number, y: number]
export const ACO = "var(--traco)", FINO = "var(--traco-fino)", CARGA = "var(--carga)", AZUL = "var(--deformada)", COR = "var(--cor)"
export const TRACEJADO = "6 5", EIXO = "11 4 2 4"
/** A cor de trás do desenho; quem põe o desenho num fundo próprio a diz em `--papel`. */
export const PAPEL = "var(--papel, var(--panel))"
export const fundo = (cor: string, quanto = 16) => `color-mix(in srgb, ${cor} ${quanto}%, transparent)`
const n = (v: number) => Math.round(v * 10) / 10
const rad = (graus: number) => (graus * Math.PI) / 180
/** O ponto a `r` do centro, no ângulo em graus (0 é à direita, 90 é para baixo). */
export const polar = ([x, y]: Ponto, r: number, graus: number): Ponto => [x + r * Math.cos(rad(graus)), y + r * Math.sin(rad(graus))]
/** Repete um pedaço do desenho para cada valor. */
export const cada = <T,>(itens: readonly T[], desenhar: (item: T, i: number) => ReactNode) => itens.map((item, i) => <g key={i}>{desenhar(item, i)}</g>)
export const serie = (quantos: number) => Array.from({ length: Math.max(0, Math.round(quantos)) }, (_, i) => i)

type Brilho = "luz" | "deitado" | "em-pe" | "esfera"
/**
 * Os brilhos e a hachura, uma vez só na página: cada desenho os chama pelo nome. O brilho é branco e
 * preto por cima da cor da peça, e serve nos dois temas.
 */
export const DefinicoesDoDesenho = () => {
  const tubo = [[0, "#000", 0.16], [0.26, "#fff", 0.3], [0.52, "#fff", 0.04], [1, "#000", 0.26]] as const
  const paradas = (lista: readonly (readonly [number, string, number])[]) => lista.map(([em, cor, forca]) => <stop key={em} offset={em} stopColor={cor} stopOpacity={forca} />)
  return <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute" }}><defs>
    <linearGradient id="d-luz" x1="0" y1="0" x2="0.3" y2="1">{paradas([[0, "#fff", 0.17], [0.55, "#fff", 0.02], [1, "#000", 0.14]])}</linearGradient>
    <linearGradient id="d-deitado" x1="0" y1="0" x2="0" y2="1">{paradas(tubo)}</linearGradient>
    <linearGradient id="d-em-pe" x1="0" y1="0" x2="1" y2="0">{paradas(tubo)}</linearGradient>
    <radialGradient id="d-esfera" cx="0.36" cy="0.3" r="0.8">{paradas([[0, "#fff", 0.6], [0.45, "#fff", 0.06], [1, "#000", 0.3]])}</radialGradient>
    <pattern id="d-corte" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="9" stroke="var(--traco-fino)" strokeWidth="1.5" opacity="0.75" />
    </pattern>
  </defs></svg>
}

// ------------------------------------------------------------------------------------------- linhas
export const Reta = ({ de, ate, cor = ACO, e = 2, traco }: { de: Ponto; ate: Ponto; cor?: string; e?: number; traco?: string }) =>
  <line x1={n(de[0])} y1={n(de[1])} x2={n(ate[0])} y2={n(ate[1])} stroke={cor} strokeWidth={e} strokeDasharray={traco} />
export const Traco = ({ d, cor = ACO, e = 2, traco, cheio = "none" }: { d: string; cor?: string; e?: number; traco?: string; cheio?: string }) =>
  <path d={d} fill={cheio} stroke={cor} strokeWidth={e} strokeDasharray={traco} />
export const Ret = ({ x, y, w, h, cor = ACO, e = 2, cheio = "none", raio = 0 }:
  { x: number; y: number; w: number; h: number; cor?: string; e?: number; cheio?: string; raio?: number }) =>
  <rect x={n(x)} y={n(y)} width={n(w)} height={n(h)} rx={raio} fill={cheio} stroke={cor} strokeWidth={e} />
export const Circ = ({ c, r, cor = ACO, e = 2, cheio = "none", traco }: { c: Ponto; r: number; cor?: string; e?: number; cheio?: string; traco?: string }) =>
  <circle cx={n(c[0])} cy={n(c[1])} r={n(r)} fill={cheio} stroke={cor} strokeWidth={e} strokeDasharray={traco} />
/** Linha de centro de eixo, furo ou seção. */
export const Centro = ({ de, ate }: { de: Ponto; ate: Ponto }) => <Reta de={de} ate={ate} cor={FINO} e={1.2} traco={EIXO} />

// ------------------------------------------------------------------------------------------- corpos
export const caixa = (x: number, y: number, w: number, h: number, raio = 0) => {
  const r = Math.min(raio, Math.abs(w) / 2, Math.abs(h) / 2)
  return r <= 0 ? `M${n(x)},${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`
    : `M${n(x + r)},${n(y)}h${n(w - 2 * r)}a${n(r)},${n(r)} 0 0 1 ${n(r)},${n(r)}v${n(h - 2 * r)}a${n(r)},${n(r)} 0 0 1 ${n(-r)},${n(r)}h${n(2 * r - w)}a${n(r)},${n(r)} 0 0 1 ${n(-r)},${n(-r)}v${n(2 * r - h)}a${n(r)},${n(r)} 0 0 1 ${n(r)},${n(-r)}z`
}
export const circulo = ([x, y]: Ponto, r: number) => `M${n(x - r)},${n(y)}a${n(r)},${n(r)} 0 1 0 ${n(2 * r)},0a${n(r)},${n(r)} 0 1 0 ${n(-2 * r)},0z`
export const poligono = (pontos: readonly Ponto[]) => `M${pontos.map(([x, y]) => `${n(x)},${n(y)}`).join("L")}Z`

interface Aparencia { cor?: string; e?: number; brilho?: Brilho | null; corte?: boolean; quanto?: number }
/** Uma peça: cobre a de trás, com fundo leve, brilho e contorno. `corte` põe a hachura de peça cortada. */
export const Corpo = ({ d, cor = ACO, e = 2.2, brilho = "luz", corte, quanto = 17 }: Aparencia & { d: string }) => <>
  <path d={d} fill={PAPEL} fillRule="evenodd" /><path d={d} fill={fundo(cor, quanto)} fillRule="evenodd" />
  {corte && <path d={d} fill="url(#d-corte)" fillRule="evenodd" />}
  {brilho && <path d={d} fill={`url(#d-${brilho})`} fillRule="evenodd" />}
  <path d={d} fill="none" stroke={cor} strokeWidth={e} />
</>
export const Caixa = ({ x, y, w, h, raio = 0, ...resto }: Aparencia & { x: number; y: number; w: number; h: number; raio?: number }) =>
  <Corpo d={caixa(x, y, w, h, raio)} {...resto} />
export const Disco = ({ c, r, furo = 0, ...resto }: Aparencia & { c: Ponto; r: number; furo?: number }) =>
  <Corpo d={circulo(c, r) + (furo ? circulo(c, furo) : "")} {...resto} />

/** Uma barra redonda de lado, com a ponta à mostra quando `ponta`. */
export const Barra = ({ x, y, w, h, cor = ACO, e = 2.2, ponta }: { x: number; y: number; w: number; h: number; cor?: string; e?: number; ponta?: boolean }) => {
  const f = Math.min(h * 0.26, 16)
  if (!ponta) return <Caixa x={x} y={y} w={w} h={h} cor={cor} e={e} brilho="deitado" />
  return <>
    <Corpo d={`M${n(x)},${n(y)}H${n(x + w)}A${n(f)},${n(h / 2)} 0 0 1 ${n(x + w)},${n(y + h)}H${n(x)}A${n(f)},${n(h / 2)} 0 0 1 ${n(x)},${n(y)}Z`} cor={cor} e={e} brilho="deitado" />
    <ellipse cx={n(x + w)} cy={n(y + h / 2)} rx={n(f)} ry={n(h / 2)} fill={PAPEL} /><ellipse cx={n(x + w)} cy={n(y + h / 2)} rx={n(f)} ry={n(h / 2)} fill={fundo(cor, 30)} stroke={cor} strokeWidth={e} />
  </>
}

// ------------------------------------------------------------------------------------------- cargas
export function Seta({ de, ate, cor = CARGA, e = 2.2, t = 6 }: { de: Ponto; ate: Ponto; cor?: string; e?: number; t?: number }) {
  const a = Math.atan2(ate[1] - de[1], ate[0] - de[0])
  const aba = (d: number) => `${n(ate[0] - t * 1.7 * Math.cos(a + d))},${n(ate[1] - t * 1.7 * Math.sin(a + d))}`
  return <>
    <Reta de={de} ate={[ate[0] - t * 1.3 * Math.cos(a), ate[1] - t * 1.3 * Math.sin(a)]} cor={cor} e={e} />
    <polygon points={`${n(ate[0])},${n(ate[1])} ${aba(0.38)} ${aba(-0.38)}`} fill={cor} />
  </>
}
/** Momento ou torque: um arco com ponta, no sentido do relógio quando `ate` passa de `de` (em graus). */
export function Momento({ c, r, de = -160, ate = 50, cor = CARGA, e = 2.4, t = 6 }: { c: Ponto; r: number; de?: number; ate?: number; cor?: string; e?: number; t?: number }) {
  const s = Math.sign(ate - de), folga = (t * 1.2 * 180) / Math.PI / r
  const inicio = polar(c, r, de), fim = polar(c, r, ate - s * folga), a = rad(ate) + (s * Math.PI) / 2 - (s * t * 0.85) / r
  const ponta = polar(c, r, ate)
  const aba = (d: number) => `${n(ponta[0] - t * 1.7 * Math.cos(a + d))},${n(ponta[1] - t * 1.7 * Math.sin(a + d))}`
  return <>
    <Traco d={`M${n(inicio[0])},${n(inicio[1])}A${n(r)},${n(r)} 0 ${Math.abs(ate - de) - folga > 180 ? 1 : 0} ${s > 0 ? 1 : 0} ${n(fim[0])},${n(fim[1])}`} cor={cor} e={e} />
    <polygon points={`${n(ponta[0])},${n(ponta[1])} ${aba(0.38)} ${aba(-0.38)}`} fill={cor} />
  </>
}
/** Torque visto de lado: a volta em torno da barra, com a parte de trás apagada. */
export function Volta({ x, y, r, cor = CARGA, sentido = 1, e = 2.4, t = 6 }: { x: number; y: number; r: number; cor?: string; sentido?: 1 | -1; e?: number; t?: number }) {
  const rx = r * 0.3, fim = y + sentido * r * 0.86, ponta: Ponto = [x + rx * 0.5, fim], a = Math.atan2(sentido * r * 0.5, -rx * 0.9)
  const aba = (d: number) => `${n(ponta[0] - t * 1.7 * Math.cos(a + d))},${n(ponta[1] - t * 1.7 * Math.sin(a + d))}`
  return <>
    <path d={`M${n(x)},${n(y - r)}A${n(rx)},${n(r)} 0 0 0 ${n(x)},${n(y + r)}`} fill="none" stroke={cor} strokeWidth={e * 0.7} strokeDasharray="4 5" opacity={0.6} />
    <path d={`M${n(x)},${n(y - sentido * r)}A${n(rx)},${n(r)} 0 0 ${sentido > 0 ? 1 : 0} ${n(ponta[0] + rx * 0.16)},${n(fim - sentido * t)}`} fill="none" stroke={cor} strokeWidth={e} />
    <polygon points={`${n(ponta[0])},${n(ponta[1])} ${aba(0.38)} ${aba(-0.38)}`} fill={cor} />
  </>
}
/** Carga distribuída de `x1` a `x2`, chegando em `y`. Com `h2`, a altura muda até a ponta. */
export function Distribuida({ x1, x2, y, h = 36, h2 = h, cor = CARGA }: { x1: number; x2: number; y: number; h?: number; h2?: number; cor?: string }) {
  const quantas = Math.max(2, Math.round(Math.abs(x2 - x1) / 34)), em = (k: number) => [x1 + (x2 - x1) * k, h + (h2 - h) * k] as const
  return <>
    <path d={`M${n(x1)},${n(y)}V${n(y - h)}L${n(x2)},${n(y - h2)}V${n(y)}Z`} fill={fundo(cor, 9)} />
    <Reta de={[x1, y - h]} ate={[x2, y - h2]} cor={cor} e={1.8} />
    {cada(serie(quantas + 1), (i) => { const [x, a] = em(i / quantas); return Math.abs(a) > 9 ? <Seta de={[x, y - a]} ate={[x, y - 2]} cor={cor} e={1.7} t={4.6} /> : null })}
  </>
}
/** Força saindo do papel (ponto) ou entrando nele (cruz). */
export const NoPapel = ({ c, r = 9, entra, cor = CARGA }: { c: Ponto; r?: number; entra?: boolean; cor?: string }) => <>
  <Circ c={c} r={r} cor={cor} e={2} cheio={PAPEL} />
  {entra ? cada([45, 135], (a) => <Reta de={polar(c, r * 0.95, a)} ate={polar(c, r * 0.95, a + 180)} cor={cor} e={1.8} />) : <circle cx={c[0]} cy={c[1]} r={r * 0.32} fill={cor} />}
</>
/** Onde a tensão é avaliada. */
export const Avaliado = ({ c }: { c: Ponto }) => <><Circ c={c} r={9} cor={CARGA} e={1.3} traco="3 3" /><circle cx={c[0]} cy={c[1]} r={4} fill={CARGA} /></>

// --------------------------------------------------------------------------------------------- cotas
const Ponta = ({ em: [x, y], graus }: { em: Ponto; graus: number }) => {
  const [a, b] = [polar([x, y], 8, graus + 180 - 17), polar([x, y], 8, graus + 180 + 17)]
  return <polygon points={`${n(x)},${n(y)} ${n(a[0])},${n(a[1])} ${n(b[0])},${n(b[1])}`} fill="var(--muted)" />
}
/** Linha de cota de um ponto a outro. Vão pequeno demais para as pontas: elas vêm por fora. */
export function Cota({ de, ate }: { de: Ponto; ate: Ponto }) {
  const vao = Math.hypot(ate[0] - de[0], ate[1] - de[1]), graus = (Math.atan2(ate[1] - de[1], ate[0] - de[0]) * 180) / Math.PI
  if (vao < 24) {
    const [a, b] = [polar(de, 15, graus + 180), polar(ate, 15, graus)]
    return <><Reta de={a} ate={b} cor="var(--muted)" e={1.1} /><Ponta em={de} graus={graus} /><Ponta em={ate} graus={graus + 180} /></>
  }
  return <><Reta de={de} ate={ate} cor="var(--muted)" e={1.1} /><Ponta em={de} graus={graus + 180} /><Ponta em={ate} graus={graus} /></>
}
/** Cota deitada em `y`, com as linhas de chamada saindo de `de` (uma altura, ou uma para cada lado). */
export function CotaH({ x1, x2, y, de }: { x1: number; x2: number; y: number; de?: number | Ponto }) {
  const [a, b] = typeof de === "number" ? [de, de] : de ?? [y, y], passa = (h: number) => y + Math.sign(y - h) * 5
  return <>
    {de !== undefined && <><Reta de={[x1, a + Math.sign(y - a) * 4]} ate={[x1, passa(a)]} cor={FINO} e={1} /><Reta de={[x2, b + Math.sign(y - b) * 4]} ate={[x2, passa(b)]} cor={FINO} e={1} /></>}
    <Cota de={[x1, y]} ate={[x2, y]} />
  </>
}
/** Cota em pé em `x`, com as linhas de chamada saindo de `de`. */
export function CotaV({ y1, y2, x, de }: { y1: number; y2: number; x: number; de?: number | Ponto }) {
  const [a, b] = typeof de === "number" ? [de, de] : de ?? [x, x], passa = (h: number) => x + Math.sign(x - h) * 5
  return <>
    {de !== undefined && <><Reta de={[a + Math.sign(x - a) * 4, y1]} ate={[passa(a), y1]} cor={FINO} e={1} /><Reta de={[b + Math.sign(x - b) * 4, y2]} ate={[passa(b), y2]} cor={FINO} e={1} /></>}
    <Cota de={[x, y1]} ate={[x, y2]} />
  </>
}
/** A linha que liga um texto ao pedaço do desenho de que ele fala. */
export const Chamada = ({ de, ate }: { de: Ponto; ate: Ponto }) => {
  const graus = (Math.atan2(ate[1] - de[1], ate[0] - de[0]) * 180) / Math.PI
  return <><Reta de={de} ate={ate} cor="var(--muted)" e={1.1} /><Ponta em={ate} graus={graus} /></>
}

// -------------------------------------------------------------------------------------------- apoios
export const Chao = ({ x1, x2, y }: { x1: number; x2: number; y: number }) => <>
  <Reta de={[x1, y]} ate={[x2, y]} e={2} />
  {cada(serie((x2 - x1) / 10), (i) => <Reta de={[x1 + i * 10 + 8, y + 1]} ate={[x1 + i * 10 + 1, y + 8]} cor={FINO} e={1.2} />)}
</>
/** Parede de engaste: `lado` −1 tem a hachura à esquerda. */
export const Engaste = ({ x, y1, y2, lado = -1 }: { x: number; y1: number; y2: number; lado?: 1 | -1 }) => <>
  <Reta de={[x, y1]} ate={[x, y2]} e={3} />
  {cada(serie((y2 - y1) / 10), (i) => <Reta de={[x, y1 + i * 10 + 2]} ate={[x + lado * 9, y1 + i * 10 + 10]} cor={FINO} e={1.2} />)}
</>
export const ApoioFixo = ({ em: [x, y], k = 1 }: { em: Ponto; k?: number }) => <>
  <Corpo d={poligono([[x, y], [x - 12 * k, y + 19 * k], [x + 12 * k, y + 19 * k]])} e={1.8} /><Chao x1={x - 20 * k} x2={x + 20 * k} y={y + 20 * k} />
</>
export const ApoioMovel = ({ em: [x, y], k = 1 }: { em: Ponto; k?: number }) => <>
  <Corpo d={poligono([[x, y], [x - 11 * k, y + 14 * k], [x + 11 * k, y + 14 * k]])} e={1.8} />
  {cada([-6, 6], (d) => <Circ c={[x + d * k, y + 18 * k]} r={3 * k} e={1.5} />)}<Chao x1={x - 20 * k} x2={x + 20 * k} y={y + 22 * k} />
</>

// --------------------------------------------------------------------------------- peças que se repetem
/** O contorno de uma engrenagem com o número real de dentes. */
export function dentes([cx, cy]: Ponto, raio: number, quantos: number, altura: number, giro = 0): string {
  const pontos = serie(quantos).flatMap((i) =>
    ([[-0.29, -0.55], [-0.2, 0], [-0.12, 0.45], [0.12, 0.45], [0.2, 0], [0.29, -0.55]] as const).map(([f, k]) => {
      const a = giro + ((i + f) / quantos) * 2 * Math.PI, q = raio + k * altura
      return `${n(cx + q * Math.cos(a))},${n(cy + q * Math.sin(a))}`
    }))
  return `M${pontos.join("L")}Z`
}
export const naVolta = (quantos: number, c: Ponto, raio: number, giro = 0): Ponto[] => serie(quantos).map((i) => polar(c, raio, (i / quantos) * 360 + giro))

/** Rosca em pé, de `y1` a `y2`, com o eixo em `x` e raio externo `r`. */
export function Rosca({ x, y1, y2, r, passo = 9, cor = COR, e = 1.9 }: { x: number; y1: number; y2: number; r: number; passo?: number; cor?: string; e?: number }) {
  const voltas = Math.max(1, Math.round((y2 - y1) / passo)), p = (y2 - y1) / voltas, f = r - Math.min(p * 0.5, r * 0.24)
  const lado = (s: 1 | -1, meia: number) => serie(voltas).map((i) => `L${n(x + s * f)},${n(y1 + (i + meia) * p)}L${n(x + s * r)},${n(y1 + Math.min(i + meia + 0.5, voltas) * p)}`)
  const contorno = `M${n(x - f)},${n(y1)}${lado(-1, 0).join("")}L${n(x - f)},${n(y2)}L${n(x + f)},${n(y2)}${lado(1, 0).map((_, i) => `L${n(x + r)},${n(y2 - (i + 0.5) * p)}L${n(x + f)},${n(y2 - (i + 1) * p)}`).join("")}Z`
  return <>
    <Corpo d={contorno} cor={cor} e={e} brilho="em-pe" />
    {cada(serie(voltas), (i) => <Reta de={[x - r, y1 + (i + 0.5) * p]} ate={[x + r, y1 + (i + 0.5) * p]} cor={cor} e={1} />)}
  </>
}
/** Cabeça ou porca sextavada vista de lado, centrada em `x`. */
export const Sextavada = ({ x, y, w, h, cor = COR, e = 2.2 }: { x: number; y: number; w: number; h: number; cor?: string; e?: number }) => <>
  <Caixa x={x - w / 2} y={y} w={w} h={h} raio={3} cor={cor} e={e} brilho="em-pe" quanto={24} />
  {cada([-0.25, 0.25], (k) => <Reta de={[x + k * w, y + 1]} ate={[x + k * w, y + h - 1]} cor={cor} e={1.3} />)}
</>
/** Mola helicoidal em pé: as meias-voltas de trás finas e apagadas, as da frente grossas, com brilho. */
export function Mola({ x, y1, y2, r, voltas, fio, cor = COR }: { x: number; y1: number; y2: number; r: number; voltas: number; fio: number; cor?: string }) {
  const p = (y2 - y1) / voltas, meia = serie(Math.ceil(voltas))
  return <>
    {cada(meia, (i) => i + 0.5 < voltas && <Reta de={[x + r, y1 + (i + 0.5) * p]} ate={[x - r, y1 + Math.min(i + 1, voltas) * p]} cor={fundo(cor, 45)} e={fio * 0.8} />)}
    {cada(meia, (i) => <>
      <Reta de={[x - r, y1 + i * p]} ate={[x + r, y1 + Math.min(i + 0.5, voltas) * p]} cor={cor} e={fio} />
      <Reta de={[x - r * 0.8, y1 + i * p + p * 0.05 - fio * 0.18]} ate={[x + r * 0.7, y1 + Math.min(i + 0.5, voltas) * p - p * 0.075 - fio * 0.18]} cor="rgba(255,255,255,.4)" e={fio * 0.22} />
    </>)}
  </>
}
/** Rolamento em corte: os dois anéis e a esfera (ou o rolo), acima e abaixo do eixo. */
export function MancalEmCorte({ x, y, raio, w = 26, h = 30, rolo, cor = ACO }: { x: number; y: number; raio: number; w?: number; h?: number; rolo?: boolean; cor?: string }) {
  return cada([-1, 1], (s) => {
    const meio = y + s * (raio + h / 2)
    return <>
      {cada([-1, 1], (k) => <Caixa x={x - w / 2} y={meio + k * (h / 2 - h * 0.13) - h * 0.13} w={w} h={h * 0.26} cor={cor} e={1.7} corte />)}
      {rolo ? <Caixa x={x - w * 0.3} y={meio - h * 0.23} w={w * 0.6} h={h * 0.46} cor={cor} e={1.7} raio={2} brilho="deitado" /> : <Disco c={[x, meio]} r={h * 0.26} cor={cor} e={1.7} brilho="esfera" />}
    </>
  })
}
