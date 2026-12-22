/**
 * Os desenhos esquemáticos dos cartões, na linguagem dos desenhos do programa: aço em cinza, carga em
 * vermelho, deformada tracejada em azul e, no que importa, a cor da área (`--cor`, de quem usa).
 */
import type { ReactNode } from "react"

const ACO = "var(--traco)", FINO = "var(--traco-fino)", CARGA = "var(--carga)", AZUL = "var(--deformada)", COR = "var(--cor)"
const FUNDO_ACO = "color-mix(in srgb, var(--traco) 22%, transparent)", FUNDO_COR = "color-mix(in srgb, var(--cor) 16%, transparent)"
const TRACEJADO = "6 5", EIXO = "9 4 2 4"
type Ponto = readonly [number, number]
const n = (v: number) => Math.round(v * 10) / 10

const Reta = ({ de, ate, cor = ACO, e = 2, traco }: { de: Ponto; ate: Ponto; cor?: string; e?: number; traco?: string }) =>
  <line x1={n(de[0])} y1={n(de[1])} x2={n(ate[0])} y2={n(ate[1])} stroke={cor} strokeWidth={e} strokeDasharray={traco} />
const Traco = ({ d, cor = ACO, e = 2, traco, fundo = "none" }: { d: string; cor?: string; e?: number; traco?: string; fundo?: string }) =>
  <path d={d} fill={fundo} stroke={cor} strokeWidth={e} strokeDasharray={traco} />
const Ret = ({ x, y, w, h, cor = ACO, e = 2, fundo = "none", raio = 0 }:
  { x: number; y: number; w: number; h: number; cor?: string; e?: number; fundo?: string; raio?: number }) =>
  <rect x={n(x)} y={n(y)} width={n(w)} height={n(h)} rx={raio} fill={fundo} stroke={cor} strokeWidth={e} />
const Circ = ({ c, r, cor = ACO, e = 2, fundo = "none" }: { c: Ponto; r: number; cor?: string; e?: number; fundo?: string }) =>
  <circle cx={n(c[0])} cy={n(c[1])} r={n(r)} fill={fundo} stroke={cor} strokeWidth={e} />

function Seta({ de, ate, cor = CARGA, e = 1.8, t = 5 }: { de: Ponto; ate: Ponto; cor?: string; e?: number; t?: number }) {
  const a = Math.atan2(ate[1] - de[1], ate[0] - de[0])
  const aba = (d: number) => `${n(ate[0] - t * 1.5 * Math.cos(a + d))},${n(ate[1] - t * 1.5 * Math.sin(a + d))}`
  return <>
    <Reta de={de} ate={[ate[0] - t * Math.cos(a), ate[1] - t * Math.sin(a)]} cor={cor} e={e} />
    <polygon points={`${n(ate[0])},${n(ate[1])} ${aba(0.42)} ${aba(-0.42)}`} fill={cor} />
  </>
}

/** Repete um pedaço do desenho para cada valor. */
const cada = <T,>(itens: readonly T[], desenhar: (item: T, i: number) => ReactNode) => itens.map((item, i) => <g key={i}>{desenhar(item, i)}</g>)
const Fixo = ({ em: [x, y] }: { em: Ponto }) => <><Traco d={`M${x},${y} l-7,11 h14 z`} e={1.6} /><Reta de={[x - 11, y + 13]} ate={[x + 11, y + 13]} cor={FINO} e={1.6} /></>
const Movel = ({ em: [x, y] }: { em: Ponto }) => <>
  <Traco d={`M${x},${y} l-6,8 h12 z`} e={1.6} /><Circ c={[x, y + 11]} r={2.4} e={1.4} /><Reta de={[x - 11, y + 15]} ate={[x + 11, y + 15]} cor={FINO} e={1.6} />
</>
const Chao = ({ de: [x, y], largura }: { de: Ponto; largura: number }) => <>
  <Reta de={[x, y]} ate={[x + largura, y]} cor={FINO} e={1.6} />
  {cada(Array.from({ length: Math.floor(largura / 8) }, (_, i) => x + i * 8), (a) => <Reta de={[a + 5, y]} ate={[a, y + 5]} cor={FINO} e={1.1} />)}
</>

function dentes([cx, cy]: Ponto, raio: number, quantos: number, altura: number, giro = 0): string {
  const pontos = Array.from({ length: quantos }).flatMap((_, i) =>
    ([[-0.27, 0], [-0.15, 1], [0.15, 1], [0.27, 0]] as const).map(([f, k]) => {
      const a = giro + ((i + f) / quantos) * 2 * Math.PI, q = raio + k * altura
      return `${n(cx + q * Math.cos(a))},${n(cy + q * Math.sin(a))}`
    }))
  return `M${pontos.join("L")}Z`
}
const naVolta = (quantos: number, c: Ponto, raio: number, giro = 0): Ponto[] =>
  Array.from({ length: quantos }, (_, i) => [c[0] + raio * Math.cos((i / quantos) * 2 * Math.PI + giro), c[1] + raio * Math.sin((i / quantos) * 2 * Math.PI + giro)] as const)

const DESENHOS = {
  viga: () => <>
    <Reta de={[28, 55]} ate={[172, 55]} e={5} /><Reta de={[28, 24]} ate={[172, 24]} cor={CARGA} e={1.6} />
    {cada([28, 52, 76, 100, 124, 148, 172], (x) => <Seta de={[x, 24]} ate={[x, 51]} />)}
    <Traco d="M28,57 Q100,92 172,57" cor={AZUL} traco={TRACEJADO} /><Fixo em={[28, 58]} /><Movel em={[172, 58]} />
  </>,
  coluna: () => <>
    <Reta de={[100, 24]} ate={[100, 90]} e={5} /><Traco d="M100,24 Q134,57 100,90" cor={AZUL} traco={TRACEJADO} />
    <Seta de={[100, 4]} ate={[100, 21]} /><Chao de={[80, 93]} largura={40} />
  </>,
  ligacao: () => <>
    <Reta de={[64, 8]} ate={[64, 102]} e={3} /><Reta de={[88, 8]} ate={[88, 102]} e={3} />
    <Ret x={90} y={24} w={7} h={62} e={1.8} fundo={FUNDO_ACO} />
    <Reta de={[98, 34]} ate={[180, 34]} e={3} /><Reta de={[98, 76]} ate={[180, 76]} e={3} />
    <Reta de={[98, 55]} ate={[180, 55]} cor={FINO} e={1} traco={TRACEJADO} />
    {cada([30, 45, 65, 80], (y) => <>
      <Reta de={[83, y]} ate={[103, y]} cor={COR} e={2.6} />
      <Ret x={80} y={y - 3.5} w={4} h={7} cor={COR} e={1.4} fundo={COR} /><Ret x={101} y={y - 3.5} w={4} h={7} cor={COR} e={1.4} fundo={COR} />
    </>)}
    <Seta de={[164, 6]} ate={[164, 30]} />
  </>,
  base: () => <>
    <Reta de={[86, 6]} ate={[86, 62]} e={3} /><Reta de={[114, 6]} ate={[114, 62]} e={3} /><Reta de={[100, 6]} ate={[100, 62]} cor={FINO} e={1} traco={TRACEJADO} />
    <Ret x={62} y={62} w={76} h={7} e={1.8} fundo={FUNDO_ACO} /><Ret x={48} y={70} w={104} h={34} cor={FINO} e={1.4} />
    {cada([70, 130], (x) => <><Traco d={`M${x},55 V94 q0,6 ${x < 100 ? 7 : -7},6`} cor={COR} e={2.4} /><Ret x={x - 4} y={55} w={8} h={5} cor={COR} e={1.2} fundo={COR} /></>)}
    <Seta de={[100, 0]} ate={[100, 18]} />
  </>,
  vento: () => <>
    <Traco d="M72,94 V50 L122,24 L172,50 V94" e={3} /><Reta de={[72, 50]} ate={[172, 50]} cor={FINO} e={1} traco={TRACEJADO} />
    {cada([[38, 66], [56, 62], [74, 62]] as const, ([y, x]) => <Seta de={[14, y]} ate={[x, y]} cor={COR} e={2} />)}
    <Seta de={[104, 26]} ate={[96, 9]} cor={COR} /><Seta de={[140, 26]} ate={[148, 9]} cor={COR} /><Chao de={[62, 97]} largura={120} />
  </>,
  trelica: () => <>
    <Traco d="M24,80 L62,36 H138 L176,80 Z" e={3} />
    {cada([62, 100, 138], (x) => <><Reta de={[x, 36]} ate={[x, 80]} e={1.8} /><Seta de={[x, 10]} ate={[x, 32]} /></>)}
    <Reta de={[62, 36]} ate={[100, 80]} e={1.8} /><Reta de={[138, 36]} ate={[100, 80]} e={1.8} /><Fixo em={[24, 81]} /><Movel em={[176, 81]} />
  </>,
  contraventamento: () => <>
    <Traco d="M44,94 V22 H156 V94" e={3} /><Reta de={[44, 94]} ate={[156, 22]} cor={COR} e={2.4} /><Reta de={[44, 22]} ate={[156, 94]} cor={COR} e={2.4} />
    <Circ c={[100, 58]} r={5} cor={COR} fundo="var(--panel)" /><Seta de={[14, 22]} ate={[40, 22]} /><Chao de={[30, 97]} largura={140} />
  </>,
  lista: () => <>
    <Ret x={46} y={12} w={108} h={86} raio={4} cor={FINO} e={1.6} />
    {cada([30, 48, 66, 84], (y, i) => <>
      <Ret x={56} y={y - 5} w={9} h={9} cor={COR} e={1.6} raio={2} fundo={i < 3 ? COR : "none"} /><Reta de={[74, y]} ate={[[122, 112, 126, 106][i]!, y]} e={3} /><Reta de={[134, y]} ate={[145, y]} e={3} />
    </>)}
  </>,
  parafuso: () => <>
    <Ret x={52} y={34} w={96} h={16} cor={FINO} e={1.6} /><Ret x={52} y={52} w={96} h={16} cor={FINO} e={1.6} />
    <Ret x={84} y={20} w={32} h={13} cor={COR} /><Ret x={92} y={33} w={16} h={50} cor={COR} /><Ret x={84} y={69} w={32} h={12} cor={COR} />
    {cada([86, 90, 94], (y) => <Reta de={[92, y]} ate={[108, y - 2]} cor={COR} e={1.3} />)}
    <Reta de={[92, 83]} ate={[92, 97]} cor={COR} /><Reta de={[108, 83]} ate={[108, 97]} cor={COR} />
    <Seta de={[100, 18]} ate={[100, 2]} /><Seta de={[100, 98]} ate={[100, 109]} />
  </>,
  rosca: () => {
    const zigue = (a: number, b: number) => Array.from({ length: 7 }, (_, i) => `L${i % 2 ? a : b},${36 + i * 9}`).join("")
    return <>
      <Ret x={40} y={34} w={120} h={66} cor={FINO} e={1.4} /><Traco d={`M84,8 V30 ${zigue(84, 77)}`} cor={COR} e={2.2} />
      <Traco d={`M116,8 V30 ${zigue(116, 123)}`} cor={COR} e={2.2} /><Reta de={[77, 90]} ate={[123, 90]} cor={COR} e={2.2} /><Seta de={[100, 34]} ate={[100, 4]} />
    </>
  },
  diagrama: () => <>
    <Reta de={[28, 30]} ate={[172, 30]} e={4} /><Fixo em={[28, 32]} /><Movel em={[172, 32]} /><Seta de={[82, 4]} ate={[82, 27]} />
    <Reta de={[28, 66]} ate={[172, 66]} cor={FINO} e={1.4} /><Traco d="M28,66 L82,102 L172,66 Z" cor={COR} fundo={FUNDO_COR} />
  </>,
  perfil: () => <>
    <Traco d="M66,14 h68 v11 h-28 v60 h28 v11 h-68 v-11 h28 v-60 h-28 z" fundo={FUNDO_ACO} /><Reta de={[44, 55]} ate={[156, 55]} cor={FINO} e={1.2} traco={EIXO} />
    <Traco d="M154,34 A30,30 0 0 1 154,76" cor={COR} e={2.2} /><Seta de={[157, 72]} ate={[150, 80]} cor={COR} e={2} />
  </>,
  eixo: () => <>
    <Ret x={20} y={46} w={34} h={18} /><Ret x={54} y={40} w={34} h={30} /><Ret x={112} y={40} w={34} h={30} /><Ret x={146} y={46} w={34} h={18} />
    <Ret x={88} y={14} w={24} h={82} cor={COR} e={2.2} fundo={FUNDO_COR} />
    {cada([30, 156], (x) => cada([30, 66], (y) => <><Ret x={x} y={y} w={14} h={14} cor={FINO} e={1.5} /><Circ c={[x + 7, y + 7]} r={4} cor={FINO} e={1.3} /></>))}
    <Reta de={[10, 55]} ate={[190, 55]} cor={FINO} e={1} traco={EIXO} />
  </>,
  rolamento: () => <>
    <Circ c={[100, 55]} r={46} /><Circ c={[100, 55]} r={37} cor={FINO} e={1.4} /><Circ c={[100, 55]} r={24} cor={FINO} e={1.4} /><Circ c={[100, 55]} r={16} />
    {cada(naVolta(9, [100, 55], 30.5), (c) => <Circ c={c} r={6} cor={COR} e={1.8} fundo={FUNDO_COR} />)}
  </>,
  motor: () => <>
    <Ret x={22} y={32} w={62} h={46} raio={4} />{cada([34, 44, 54, 64, 74], (x) => <Reta de={[x, 38]} ate={[x, 72]} cor={FINO} e={1.4} />)}
    <Ret x={84} y={50} w={14} h={10} e={1.8} /><Ret x={98} y={20} w={52} h={66} cor={COR} e={2.2} raio={4} fundo={FUNDO_COR} />
    <Circ c={[114, 42]} r={10} cor={COR} e={1.6} /><Circ c={[130, 62]} r={15} cor={COR} e={1.6} /><Ret x={150} y={55} w={28} h={14} />
    <Reta de={[16, 88]} ate={[160, 88]} cor={FINO} e={1.6} /><Traco d="M181,49 A13,13 0 0 1 181,75" cor={CARGA} />
  </>,
  engrenagem: () => <>
    <Traco d={dentes([82, 60], 34, 16, 8)} cor={COR} e={2.2} /><Circ c={[82, 60]} r={9} cor={COR} />
    <Traco d={dentes([139, 38], 18, 10, 7, 0.24)} e={2} /><Circ c={[139, 38]} r={5} />
  </>,
  mola: () => <>
    <Ret x={62} y={14} w={76} h={7} cor={FINO} e={1.6} /><Ret x={62} y={90} w={76} h={7} cor={FINO} e={1.6} />
    <Traco d="M72,24 L128,32 L72,42 L128,50 L72,60 L128,68 L72,78 L128,87" cor={COR} e={3} /><Seta de={[100, -2]} ate={[100, 12]} />
  </>,
  icamento: () => <>
    <Traco d="M100,2 V24" /><Ret x={90} y={24} w={20} h={14} raio={3} />
    <Traco d="M100,38 v10 a16,16 0 1 1 -16,18" cor={COR} e={4} /><Reta de={[100, 82]} ate={[100, 84]} cor={COR} /><Seta de={[104, 84]} ate={[104, 108]} />
  </>,
  secao: () => <>
    <Traco d="M70,96 V26 H130 V40 H84 V96 Z" cor={COR} e={2.2} fundo={FUNDO_COR} /><Reta de={[48, 50]} ate={[150, 50]} cor={FINO} e={1.2} traco={EIXO} />
    <Reta de={[90, 12]} ate={[90, 106]} cor={FINO} e={1.2} traco={EIXO} /><Circ c={[90, 50]} r={3.4} fundo={ACO} />
  </>,
  rede: () => {
    const nos: Ponto[] = [[24, 55], [78, 22], [78, 88], [130, 55], [178, 55]]
    return <>
      {cada([[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [1, 2]] as const, ([a, b]) => <Reta de={nos[a]!} ate={nos[b]!} e={3.4} />)}
      {cada(nos, (c) => <Circ c={c} r={6.5} cor={COR} e={2.2} fundo="var(--panel)" />)}
      <Seta de={[38, 40]} ate={[58, 28]} cor={COR} /><Seta de={[144, 46]} ate={[166, 46]} cor={COR} />
    </>
  },
  tubo: () => <>
    <Reta de={[18, 28]} ate={[182, 28]} e={3} /><Reta de={[18, 82]} ate={[182, 82]} e={3} /><Reta de={[18, 55]} ate={[182, 55]} cor={FINO} e={1} traco={EIXO} />
    <Traco d="M70,28 Q128,55 70,82" cor={COR} />
    {cada([36, 45, 55, 65, 74], (y) => <Seta de={[70, y]} ate={[70 + 29 * (1 - ((y - 55) / 27) ** 2), y]} cor={COR} e={1.6} t={4} />)}
    <Reta de={[70, 28]} ate={[70, 82]} cor={FINO} e={1.2} />
  </>,
  bomba: () => <>
    <Traco d="M30,8 V94 H182" cor={FINO} e={1.8} /><Traco d="M30,22 Q110,26 168,84" cor={AZUL} e={2.4} /><Traco d="M30,80 Q110,72 168,20" cor={COR} e={2.4} />
    <Reta de={[121, 57]} ate={[121, 94]} cor={FINO} e={1.2} traco={TRACEJADO} /><Reta de={[116, 52]} ate={[30, 52]} cor={FINO} e={1.2} traco={TRACEJADO} />
    <Circ c={[121, 52]} r={5} cor="var(--text)" fundo="var(--text)" />
  </>,
  tanque: () => <>
    <Traco d="M36,14 V88 H104 V14" e={3} /><rect x="38" y="40" width="64" height="47" fill={FUNDO_COR} /><Reta de={[38, 40]} ate={[102, 40]} cor={COR} e={2.2} />
    <Traco d="M104,78 H176" e={3} /><Traco d="M130,70 l16,16 v-16 l-16,16 z" cor={COR} /><Seta de={[70, 4]} ate={[70, 32]} cor={COR} e={2} /><Seta de={[158, 92]} ate={[182, 92]} cor={COR} />
  </>,
  trocador: () => <>
    <Ret x={30} y={30} w={140} h={50} e={2.4} raio={24} />{cada([42, 50, 60, 68], (y) => <Reta de={[48, y]} ate={[152, y]} cor={FINO} e={1.6} />)}
    <Reta de={[48, 32]} ate={[48, 78]} cor={FINO} e={1.6} /><Reta de={[152, 32]} ate={[152, 78]} cor={FINO} e={1.6} />
    <Seta de={[68, 6]} ate={[68, 28]} e={2} /><Seta de={[132, 82]} ate={[132, 104]} e={2} /><Seta de={[4, 55]} ate={[28, 55]} cor={AZUL} e={2} /><Seta de={[172, 55]} ate={[196, 55]} cor={AZUL} e={2} />
  </>,
  circuito: () => {
    const zigue = (y: number) => `M78,${y} l5,-7 l8,14 l8,-14 l8,14 l8,-14 l7,7`
    return <>
      <Ret x={36} y={24} w={128} h={62} e={2.6} raio={8} /><Circ c={[36, 55]} r={13} cor={COR} e={2.2} fundo="var(--panel)" /><polygon points="31,61 31,49 43,55" fill={COR} />
      <rect x="78" y="15" width="44" height="18" fill="var(--panel)" /><Traco d={zigue(24)} cor={CARGA} /><rect x="78" y="77" width="44" height="18" fill="var(--panel)" /><Traco d={zigue(86)} cor={AZUL} />
      <Circ c={[164, 55]} r={7} e={1.8} fundo="var(--panel)" />
    </>
  },
  tempo: () => <>
    <Traco d="M30,8 V94 H182" cor={FINO} e={1.8} /><Reta de={[30, 24]} ate={[178, 24]} cor={FINO} e={1.2} traco={TRACEJADO} />
    <Traco d="M30,88 C62,34 96,27 178,25" cor={CARGA} e={2.6} /><Traco d="M30,30 C66,72 104,80 178,82" cor={AZUL} e={2.2} />
  </>,
  processo: () => <>
    <Ret x={18} y={36} w={44} h={38} raio={4} /><Ret x={82} y={36} w={36} h={38} cor={COR} e={2.2} raio={4} fundo={FUNDO_COR} /><Ret x={138} y={36} w={44} h={38} raio={4} />
    <Seta de={[62, 55]} ate={[80, 55]} cor={COR} e={2} /><Seta de={[118, 55]} ate={[136, 55]} cor={COR} e={2} /><Seta de={[100, 10]} ate={[100, 34]} e={2} /><Seta de={[100, 76]} ate={[100, 100]} cor={AZUL} e={2} />
  </>,
  juntas: () => <>
    <Circ c={[100, 55]} r={44} /><Circ c={[100, 55]} r={18} cor={FINO} e={1.6} />{cada(naVolta(8, [100, 55], 32, 0.39), (c) => <Circ c={c} r={4.6} cor={COR} />)}
  </>,
} satisfies Record<string, () => ReactNode>
export type NomeDoDesenho = keyof typeof DESENHOS

const Quadro = ({ caixa, className, children }: { caixa: string; className?: string; children: ReactNode }) =>
  <svg viewBox={caixa} className={className} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>

export const Desenho = ({ nome, className }: { nome: NomeDoDesenho; className?: string }) =>
  <Quadro caixa="0 0 200 110" className={className}>{DESENHOS[nome]()}</Quadro>

// ------------------------------------------------------------------ os grandes, da tela de entrada
function Galpao() {
  const frente: Ponto[] = [[24, 150], [24, 84], [104, 46], [184, 84], [184, 150]]
  const porticos = [0, 1, 2, 3].map((k) => frente.map(([x, y]): Ponto => [x + k * 34, y - k * 13]))
  const [primeiro, , terceiro, ultimo] = porticos as [Ponto[], Ponto[], Ponto[], Ponto[]]
  const linha = (p: Ponto[]) => `M${p.map((v) => v.join(",")).join("L")}`
  const meio = (p: Ponto[], a: number, b: number, t: number): Ponto => [p[a]![0] + (p[b]![0] - p[a]![0]) * t, p[a]![1] + (p[b]![1] - p[a]![1]) * t]
  return <>
    {cada([1, 2, 3], (k) => <Reta de={primeiro[k]!} ate={ultimo[k]!} cor={FINO} e={1.6} />)}
    {cada([0.33, 0.66], (t) => <><Reta de={meio(primeiro, 1, 2, t)} ate={meio(ultimo, 1, 2, t)} cor={FINO} e={1.1} /><Reta de={meio(primeiro, 2, 3, t)} ate={meio(ultimo, 2, 3, t)} cor={FINO} e={1.1} /></>)}
    <Reta de={terceiro[3]!} ate={ultimo[4]!} cor={FINO} e={1.3} /><Reta de={ultimo[3]!} ate={terceiro[4]!} cor={FINO} e={1.3} />
    {cada([3, 2, 1], (k) => <g opacity={1 - k * 0.17}><Traco d={linha(porticos[k]!)} e={2.9 - k * 0.2} /></g>)}
    <Traco d={linha(primeiro)} cor={COR} e={4} />{cada([24, 184], (x) => <Reta de={[x - 10, 150]} ate={[x + 10, 150]} cor={COR} e={4} />)}
  </>
}

const GRANDES = {
  estruturas_metalicas: Galpao,
  maquinas: () => <>
    <Traco d={dentes([112, 92], 50, 18, 11)} cor={COR} e={2.8} /><Circ c={[112, 92]} r={34} cor={FINO} e={1.4} /><Circ c={[112, 92]} r={13} cor={COR} e={2.4} /><Ret x={108.5} y={76} w={7} h={6} cor={COR} />
    <Traco d={dentes([197.5, 60], 27, 11, 10, Math.PI / 11 + 0.16)} e={2.4} /><Circ c={[197.5, 60]} r={8} /><Reta de={[214, 60]} ate={[288, 60]} cor={FINO} e={1.2} traco={EIXO} /><Ret x={236} y={50} w={34} h={20} />
    {cada([34, 71], (y) => <><Ret x={244} y={y} w={16} h={15} cor={FINO} e={1.6} /><Circ c={[252, y + 7.5]} r={4.6} cor={FINO} e={1.5} /></>)}
  </>,
  fluidos_termica: () => <>
    <Traco d="M22,40 V136 H96 V40" e={3} /><rect x="24" y="72" width="70" height="63" fill={FUNDO_COR} /><Reta de={[24, 72]} ate={[94, 72]} cor={COR} e={2.6} />
    <Traco d="M96,122 H128" e={3} /><Circ c={[144, 122]} r={16} cor={COR} e={2.8} /><polygon points="138,130 138,114 152,122" fill={COR} /><Traco d="M144,106 V60 H176" e={3} />
    <Ret x={176} y={36} w={96} h={48} e={2.6} raio={22} />{cada([48, 56, 64, 72], (y) => <Reta de={[192, y]} ate={[256, y]} cor={FINO} e={1.6} />)}
    <Seta de={[208, 10]} ate={[208, 34]} e={2.2} /><Seta de={[240, 86]} ate={[240, 112]} e={2.2} /><Seta de={[272, 60]} ate={[296, 60]} cor={COR} e={2.4} /><Traco d="M106,114 l14,16 v-16 l-14,16 z" cor={COR} />
  </>,
  calculos: () => <>
    <Ret x={18} y={22} w={264} h={126} cor={FINO} e={1.8} raio={5} /><path d="M18,27 a5,5 0 0 1 5,-5 h254 a5,5 0 0 1 5,5 v18 h-264 z" fill={FUNDO_COR} />
    <g opacity={0.65}>{cada([45, 71, 97, 123], (y) => <Reta de={[18, y]} ate={[282, y]} cor={FINO} e={1.2} />)}{cada([96, 158], (x) => <Reta de={[x, 22]} ate={[x, 148]} cor={FINO} e={1.2} />)}</g>
    {cada([[74, 118, 78], [62, 126, 104], [82, 112, 46], [54, 122, 64]] as const, ([a, b, w], i) => <>
      <Reta de={[28, 58 + i * 26]} ate={[a, 58 + i * 26]} e={4} /><Reta de={[b, 58 + i * 26]} ate={[148, 58 + i * 26]} e={4} />
      <rect x={168} y={52 + i * 26} width={w} height={12} rx={2} fill={COR} fillOpacity={i === 1 ? 1 : 0.6} />
    </>)}
    <Reta de={[28, 34]} ate={[66, 34]} cor={COR} e={4} /><Reta de={[118, 34]} ate={[148, 34]} cor={COR} e={4} /><Reta de={[168, 34]} ate={[212, 34]} cor={COR} e={4} />
  </>,
} satisfies Record<string, () => ReactNode>

export const DesenhoGrande = ({ area, className }: { area: keyof typeof GRANDES; className?: string }) =>
  <Quadro caixa="0 0 300 170" className={className}>{GRANDES[area]()}</Quadro>
