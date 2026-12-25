/** O desenho de cada modelo pronto dos Montadores de fluidos, térmico e de processos, no traço do menu. */
import type { ReactNode } from "react"

import {
  ACO, AZUL, Barra, cada, Caixa, CARGA, Centro, Chao, Circ, COR, Corpo, CotaH, CotaV, Disco, FINO, fundo, PAPEL, poligono, Reta, serie, Seta, TRACEJADO, Traco, type Ponto,
} from "@/components/desenho/tracos"
import { Desenho, type NomeDoDesenho } from "@/modules/inicio/desenhos"

/** Tubo visto de lado: o traço grosso com o vão claro no meio. */
const Tubo = ({ d, cor = ACO, e = 8 }: { d: string; cor?: string; e?: number }) => <><Traco d={d} cor={cor} e={e} /><Traco d={d} cor={PAPEL} e={e * 0.45} /></>
/** Água parada: o fundo claro com a superfície ondulada. */
const Agua = ({ x, y, w, h, cor = COR }: { x: number; y: number; w: number; h: number; cor?: string }) => {
  const passo = w / 4, onda = `M${x},${y}` + serie(4).map((i) => `q${passo / 2},${i % 2 ? 3.5 : -3.5} ${passo},0`).join("")
  return <><path d={`${onda}V${y + h}H${x}Z`} fill={fundo(cor, 26)} /><Traco d={onda} cor={cor} /></>
}
const Reservatorio = ({ x, y, w, h, nivel }: { x: number; y: number; w: number; h: number; nivel: number }) =>
  <><Agua x={x + 1} y={y + nivel} w={w - 2} h={h - nivel - 1} /><Traco d={`M${x},${y}V${y + h}H${x + w}V${y}`} e={2.8} /></>
const Bomba = ({ c: [x, y], r = 13 }: { c: Ponto; r?: number }) =>
  <><Disco c={[x, y]} r={r} cor={COR} e={2} quanto={26} /><polygon points={`${x - r * 0.5},${y - r * 0.62} ${x - r * 0.5},${y + r * 0.62} ${x + r * 0.72},${y}`} fill={COR} /></>
const Valvula = ({ c: [x, y], k = 1, cor = COR }: { c: Ponto; k?: number; cor?: string }) =>
  <Corpo d={poligono([[x - 13 * k, y - 10 * k], [x + 13 * k, y + 10 * k], [x + 13 * k, y - 10 * k], [x - 13 * k, y + 10 * k]])} cor={cor} e={1.8} quanto={36} />
const Manometro = ({ c: [x, y], graus }: { c: Ponto; graus: number }) => <>
  <Reta de={[x, y + 9]} ate={[x, y + 20]} e={1.8} /><Circ c={[x, y]} r={10} e={1.8} cheio={PAPEL} />
  <Reta de={[x, y]} ate={[x + 7 * Math.cos((graus * Math.PI) / 180), y + 7 * Math.sin((graus * Math.PI) / 180)]} cor={CARGA} />
</>
/** Tubo grande cortado ao meio, com o fluido dentro. */
const EmCorte = ({ x = 14, w = 172, topo = 30, fim = 72 }: { x?: number; w?: number; topo?: number; fim?: number }) => <>
  <rect x={x} y={topo} width={w} height={fim - topo} fill={fundo(COR, 10)} />{cada([topo - 9, fim], (y) => <Caixa x={x} y={y} w={w} h={9} corte e={1.6} />)}
</>
const Chama = ({ x, y, k = 1 }: { x: number; y: number; k?: number }) => <g transform={`translate(${x} ${y}) scale(${k})`}>
  <path d="M0,0C-9,-5 -9,-13 -3,-18C-3,-13 1,-13 1,-22C8,-16 11,-6 0,0Z" fill={fundo(CARGA, 40)} stroke={CARGA} strokeWidth={1.6} /></g>
const Texto = ({ x, y, cor = "var(--muted)", tamanho = 11, children }: { x: number; y: number; cor?: string; tamanho?: number; children: string }) =>
  <text x={x} y={y} fill={cor} fontSize={tamanho} fontStyle="italic" fontWeight={600} textAnchor="middle" dominantBaseline="middle">{children}</text>
/** Os eixos de um gráfico pequeno. */
const Eixos = () => <Traco d="M32,6V96H186" e={1.8} />

const DESENHOS: Record<string, (() => ReactNode) | NomeDoDesenho> = {
  "Vazão num tubo por gravidade": () => <>
    <Tubo d="M58,40L142,80" /><Reservatorio x={14} y={4} w={46} h={44} nivel={12} /><Reservatorio x={140} y={46} w={46} h={44} nivel={14} />
    <Reta de={[62, 16]} ate={[176, 16]} cor={FINO} e={1.1} traco={TRACEJADO} /><CotaV x={163} y1={16} y2={60} /><Texto x={178} y={36}>H</Texto><Seta de={[80, 68]} ate={[106, 80]} cor={COR} />
  </>,
  "Diâmetro mínimo do tubo": () => <><Barra x={30} y={28} w={118} h={50} ponta /><CotaV x={24} y1={28} y2={78} de={30} /><Texto x={10} y={53}>D</Texto><Seta de={[62, 53]} ate={[122, 53]} cor={COR} e={3} t={7} /></>,
  "Velocidade no tubo": "tubo",
  "Peças pelo Crane: vazão por gravidade": () => <>
    <Tubo d="M10,18H52q8,0 8,8V46q0,8 8,8H122q8,0 8,8V80q0,8 8,8H192" e={10} />
    {cada([[60, 18, 1, 1], [60, 54, 1, -1], [130, 54, -1, 1], [130, 88, 1, -1]] as const, ([x, y, a, b]) => <Circ c={[x + (a - 1) * 0.2, y + b * 0.2]} r={9} cor={COR} e={1.8} cheio={fundo(COR, 22)} />)}
    <Valvula c={[95, 54]} k={0.95} /><Reta de={[95, 54]} ate={[95, 36]} cor={COR} /><Reta de={[87, 36]} ate={[103, 36]} cor={COR} e={3} /><Seta de={[14, 4]} ate={[40, 4]} cor={COR} /><Seta de={[158, 104]} ate={[184, 104]} cor={COR} />
  </>,
  "Gás natural: diâmetro do tubo": () => <>
    <Barra x={16} y={58} w={76} h={24} /><Barra x={108} y={58} w={76} h={24} />{cada([94, 102], (x) => <Traco d={`M${x},52q5,9 0,18t0,18`} e={1.8} />)}
    <Manometro c={[40, 36]} graus={-30} /><Manometro c={[160, 36]} graus={-140} /><Seta de={[30, 70]} ate={[70, 70]} cor={COR} e={2.6} /><Seta de={[122, 70]} ate={[162, 70]} cor={COR} e={2.6} /><CotaH x1={16} x2={184} y={100} de={82} />
  </>,
  "Lâmina num canal": () => <><Agua x={48} y={44} w={104} h={42} /><Corpo d="M34,14H48V86H152V14H166V100H34Z" corte /><CotaV x={120} y1={44} y2={86} /><Texto x={133} y={65}>y</Texto><CotaH x1={48} x2={152} y={22} /></>,
  "Golpe de aríete": () => <>
    <EmCorte topo={38} fim={74} w={134} /><path d="M92,38H148V74H92C104,62 104,50 92,38Z" fill={fundo(CARGA, 26)} />{cada([92, 104, 116], (x, i) => <Traco d={`M${x},40C${x + 12},50 ${x + 12},62 ${x},72`} cor={CARGA} e={2.4 - i * 0.6} />)}
    <Seta de={[84, 56]} ate={[52, 56]} cor={CARGA} /><Caixa x={146} y={22} w={12} h={68} cor={COR} quanto={36} brilho="em-pe" /><Reta de={[152, 22]} ate={[152, 6]} cor={COR} e={3} /><Reta de={[138, 5]} ate={[166, 5]} cor={COR} e={4} />
  </>,
  "Ponto de operação da bomba": "bomba",
  "Potência da bomba": () => <>
    <Chao x1={12} x2={188} y={92} /><Caixa x={20} y={42} w={64} h={42} raio={5} brilho="deitado" />{cada(serie(7), (i) => <Reta de={[30 + i * 7, 45]} ate={[30 + i * 7, 81]} cor={FINO} e={1.2} />)}<Caixa x={26} y={84} w={52} h={7} e={1.5} />
    <Barra x={84} y={58} w={30} h={10} /><Corpo d="M134,40H156V8H174V62A24,24 0 1 1 134,40Z" cor={COR} quanto={24} /><Circ c={[150, 63]} r={9} cor={COR} e={1.7} cheio={PAPEL} /><Caixa x={136} y={86} w={28} h={5} cor={COR} e={1.4} /><Seta de={[165, 30]} ate={[165, -2]} cor={COR} />
  </>,
  "Altura da bomba": () => <>
    <Tubo d="M46,86H90V24H140" /><Reservatorio x={12} y={62} w={40} h={34} nivel={10} /><Reservatorio x={138} y={6} w={44} h={34} nivel={10} /><Bomba c={[90, 84]} />
    <CotaV x={118} y1={16} y2={72} /><Texto x={130} y={52}>H</Texto><Reta de={[52, 72]} ate={[124, 72]} cor={FINO} e={1.1} traco={TRACEJADO} />
  </>,
  "Altura máxima de sucção": () => <>
    <Agua x={20} y={74} w={120} h={28} /><Traco d="M20,64V103H140V64" e={2.8} /><Tubo d="M76,94V24H112" /><Bomba c={[122, 24]} r={14} /><Tubo d="M137,24H184" /><CotaV x={48} y1={24} y2={74} /><Texto x={33} y={48}>z</Texto><Reta de={[42, 24]} ate={[72, 24]} cor={FINO} e={1.1} /><Seta de={[92, 84]} ate={[92, 48]} cor={COR} />
  </>,
  "Medidor de orifício": () => <>
    <EmCorte topo={14} fim={52} />{cada([[90, 5, 22], [90, 39, 22]] as const, ([x, y, h]) => <Caixa x={x} y={y} w={8} h={h} cor={COR} quanto={40} />)}<Seta de={[26, 33]} ate={[72, 33]} cor={COR} e={2.6} />
    <Traco d="M62,61V96q0,8 8,8H118q8,0 8,-8V61" e={7} /><Traco d="M62,61V96q0,8 8,8H118q8,0 8,-8V61" cor={PAPEL} e={3.6} /><Traco d="M62,92V96q0,8 8,8H118q8,0 8,-8V74" cor={AZUL} e={3.4} /><CotaV x={148} y1={74} y2={92} />
  </>,
  "Placa de orifício pela ISO 5167": () => <>
    <EmCorte topo={36} fim={74} />{cada([78, 104], (x) => cada([14, 74], (y) => <Caixa x={x} y={y} w={18} h={22} corte e={1.6} />))}{cada([[96, 10, 36], [96, 64, 36]] as const, ([x, y, h]) => <Caixa x={x} y={y} w={8} h={h} cor={COR} quanto={42} />)}
    {cada([87, 113], (x) => <><Reta de={[x, 36]} ate={[x, 4]} cor={AZUL} e={3} /><Circ c={[x, 2]} r={3.4} cor={AZUL} e={1.6} cheio={PAPEL} /></>)}<Seta de={[22, 55]} ate={[70, 55]} cor={COR} e={2.6} /><Traco d="M112,49C130,44 144,42 180,42M112,61C130,66 144,68 180,68" cor={COR} e={1.3} />
  </>,
  "Válvula de controle: K_v pedido": () => <>
    <Barra x={10} y={62} w={56} h={22} /><Barra x={134} y={62} w={56} h={22} />{cada([62, 130], (x) => <Caixa x={x} y={54} w={8} h={38} e={1.6} />)}<Valvula c={[100, 73]} k={2.2} /><Reta de={[100, 72]} ate={[100, 34]} cor={COR} e={3} />
    <Corpo d="M72,26C72,8 128,8 128,26Z" cor={COR} quanto={26} /><Caixa x={70} y={26} w={60} h={7} cor={COR} e={1.6} /><Seta de={[18, 100]} ate={[52, 100]} cor={COR} /><Seta de={[148, 100]} ate={[182, 100]} cor={COR} />
  </>,
  "Pressão numa profundidade": () => <><Reservatorio x={30} y={6} w={118} h={94} nivel={18} /><path d="M148,24L186,99H148Z" fill={fundo(CARGA, 12)} /><Reta de={[148, 24]} ate={[186, 99]} cor={CARGA} e={1.6} />{cada([44, 62, 80, 97], (y) => <Seta de={[148 + ((y - 24) / 75) * 38, y]} ate={[151, y]} cor={CARGA} e={1.6} t={4} />)}<CotaV x={78} y1={24} y2={80} /><Texto x={65} y={52}>h</Texto><Circ c={[78, 84]} r={3.6} cor={PAPEL} e={1.6} cheio={CARGA} /></>,
  "Força numa comporta": () => <><Agua x={14} y={26} w={92} h={72} /><Chao x1={10} x2={190} y={99} /><Caixa x={106} y={8} w={12} h={90} cor={COR} brilho="em-pe" quanto={34} /><path d="M106,26L70,98H106Z" fill={fundo(CARGA, 14)} />{cada([48, 66, 84], (y) => <Seta de={[106 - (y - 26) * 0.5, y]} ate={[104, y]} cor={CARGA} e={1.6} t={4} />)}<Seta de={[120, 74]} ate={[172, 74]} cor={CARGA} e={3.2} t={8} /><Texto x={146} y={60} cor={CARGA}>F</Texto></>,
  "Empuxo": () => <><Agua x={16} y={52} w={168} h={48} /><Traco d="M16,36V101H184V36" e={2.8} /><Caixa x={68} y={26} w={64} h={48} cor={COR} quanto={32} /><Seta de={[86, 2]} ate={[86, 24]} /><Seta de={[114, 98]} ate={[114, 77]} cor={AZUL} e={3} t={7} /><Reta de={[68, 52]} ate={[132, 52]} cor={COR} e={1.2} traco="4 4" /></>,
  "Arrasto numa peça": () => <>
    {cada([-1, 1], (s) => <><Traco d={`M14,${55 + s * 10}C50,${55 + s * 10} 58,${55 + s * 36} 92,${55 + s * 36}C124,${55 + s * 36} 134,${55 + s * 20} 186,${55 + s * 22}`} cor={AZUL} e={1.8} /><Traco d={`M14,${55 + s * 30}C56,${55 + s * 32} 60,${55 + s * 48} 92,${55 + s * 48}C130,${55 + s * 48} 140,${55 + s * 38} 186,${55 + s * 38}`} cor={AZUL} e={1.5} /></>)}
    <Disco c={[90, 55]} r={26} cor={COR} quanto={28} brilho="esfera" /><Seta de={[92, 55]} ate={[154, 55]} e={3.2} t={8} />
  </>,
  "Aquecer água: vazão pelo calor": () => <>
    <Tubo d="M8,40H56V24H76V56H96V24H116V56H136V40H192" cor={COR} e={9} />{cada([66, 96, 126], (x) => <Chama x={x} y={104} k={1.4} />)}<Seta de={[14, 20]} ate={[40, 20]} cor={AZUL} /><Seta de={[158, 20]} ate={[184, 20]} />
  </>,
  "Compressor de ar: pressão máxima": () => <>
    <Tubo d="M58,-2V24" /><Tubo d="M136,66V108" /><Corpo d="M44,8L150,34V76L44,102Z" cor={COR} quanto={24} e={2.4} />{cada([68, 90, 112, 132], (x) => <Reta de={[x, 8 + (x - 44) * 0.245 + 8]} ate={[x, 102 - (x - 44) * 0.245 - 8]} cor={COR} e={2} />)}<Centro de={[6, 55]} ate={[196, 55]} /><Barra x={150} y={50} w={34} h={10} ponta e={1.7} />
    <Seta de={[30, 0]} ate={[30, 24]} cor={AZUL} /><Seta de={[164, 82]} ate={[164, 106]} />
  </>,
  "Turbina a vapor: pressão de saída": () => <>
    <Tubo d="M64,-2V38" /><Tubo d="M142,88V110" e={13} /><Corpo d="M50,34L156,8V102L50,76Z" cor={COR} quanto={24} e={2.4} />{cada([68, 88, 110, 134], (x) => <Reta de={[x, 34 - (x - 50) * 0.245 + 8]} ate={[x, 76 + (x - 50) * 0.245 - 8]} cor={COR} e={2} />)}<Centro de={[6, 55]} ate={[196, 55]} /><Barra x={156} y={50} w={30} h={10} ponta e={1.7} />
    <Seta de={[40, 2]} ate={[40, 28]} /><Seta de={[168, 80]} ate={[168, 104]} cor={AZUL} />
  </>,
  "Misturar água quente e fria": () => <>
    <Traco d="M14,14H54L100,55M14,96H54L100,55" e={16} /><Traco d="M100,55H188" e={16} /><Traco d="M14,14H54L100,55" cor={fundo(CARGA, 65)} e={11} /><Traco d="M14,96H54L100,55" cor={fundo(AZUL, 65)} e={11} /><Traco d="M104,55H188" cor={fundo(COR, 65)} e={11} />
    <Disco c={[100, 55]} r={13} cor={COR} brilho="esfera" quanto={34} /><Seta de={[16, 34]} ate={[44, 34]} /><Seta de={[16, 76]} ate={[44, 76]} cor={AZUL} /><Seta de={[140, 78]} ate={[176, 78]} cor={COR} />
  </>,
  "Tubo de água quente: isolamento mínimo": () => <>
    <Disco c={[76, 54]} r={50} furo={28} cor={COR} corte quanto={26} /><Disco c={[76, 54]} r={28} furo={21} /><circle cx={76} cy={54} r={21} fill={fundo(CARGA, 26)} />{cada([-28, 0, 28], (a) => <Seta de={[76 + 54 * Math.cos((a * Math.PI) / 180), 54 + 54 * Math.sin((a * Math.PI) / 180)]} ate={[76 + 82 * Math.cos((a * Math.PI) / 180), 54 + 82 * Math.sin((a * Math.PI) / 180)]} e={1.8} t={5} />)}
    <CotaV x={76} y1={4} y2={26} /><Reta de={[178, 20]} ate={[178, 88]} cor={AZUL} e={1.6} traco="4 4" />
  </>,
  "Trocador: tamanho para resfriar óleo": "trocador",
  "Ciclo Rankine simples": () => <>
    <Eixos /><Traco d="M44,96C62,40 84,18 104,18C126,18 150,44 166,96" cor={FINO} e={1.8} /><path d="M58,82L58,74L78,38H128L150,14V82Z" fill={fundo(COR, 16)} /><Traco d="M58,82V74L78,38H128L150,14V82Z" cor={COR} e={2.6} />
    <Seta de={[92, 38]} ate={[110, 38]} t={5} /><Seta de={[150, 40]} ate={[150, 60]} cor={COR} t={5} /><Seta de={[116, 82]} ate={[92, 82]} cor={AZUL} t={5} />{cada([[58, 82], [150, 14], [150, 82]] as const, (c) => <Circ c={c} r={3.4} cor={COR} e={1.6} cheio={PAPEL} />)}
  </>,
  "Refrigeração por compressão (R134a)": "circuito",
  "Resfriar com água: vazão e diâmetro do tubo": () => <>
    <Caixa x={54} y={4} w={86} h={34} raio={4} cor={CARGA} quanto={24} />{cada([72, 97, 122], (x) => <Seta de={[x, 40]} ate={[x, 58]} t={5} />)}<Barra x={26} y={62} w={146} h={30} ponta /><Seta de={[34, 77]} ate={[84, 77]} cor={AZUL} e={2.8} /><Seta de={[100, 77]} ate={[150, 77]} e={2.8} /><CotaV x={12} y1={62} y2={92} de={26} />
  </>,
  "Bomba de água quente: altura de sucção": () => <>
    <Agua x={20} y={62} w={110} h={24} cor={CARGA} /><Traco d="M20,50V87H130V50" e={2.8} /><Tubo d="M76,80V22H112" /><Bomba c={[122, 22]} r={14} /><Tubo d="M137,22H184" /><CotaV x={46} y1={22} y2={62} /><Texto x={31} y={42}>z</Texto>{cada([44, 75, 106], (x) => <Chama x={x} y={110} k={0.95} />)}
  </>,
  "Da bomba à caldeira: pressão que a bomba precisa": () => <>
    <Tubo d="M6,82H36M50,82H90V40H112" /><Bomba c={[40, 82]} r={14} /><Caixa x={112} y={6} w={70} h={74} raio={8} e={2.4} brilho="em-pe" /><Agua x={114} y={42} w={66} h={32} />{cada([126, 146, 166], (x) => <Circ c={[x, 24]} r={3} cor={FINO} e={1.6} />)}{cada([130, 148, 166], (x) => <Chama x={x} y={108} k={1.05} />)}<Seta de={[78, 72]} ate={[78, 46]} cor={COR} /><Manometro c={[62, 42]} graus={-45} />
  </>,
  "Fórmula própria": () => <>
    <Traco d="M46,28H72L88,46M46,82H72L88,64M126,55H152" cor={COR} />{cada([28, 82], (y) => <Circ c={[34, y]} r={12} e={1.8} cheio={fundo(ACO, 14)} />)}<Texto x={34} y={29} tamanho={13}>a</Texto><Texto x={34} y={83} tamanho={13}>b</Texto>
    <Caixa x={84} y={34} w={44} h={42} raio={7} cor={COR} quanto={24} /><Texto x={106} y={56} cor={COR} tamanho={17}>ƒx</Texto><Circ c={[166, 55]} r={14} cor={COR} e={2} cheio={fundo(COR, 20)} /><Texto x={166} y={56} tamanho={14} cor="var(--text)">=</Texto>
  </>,
}

/** Só os nomes, para o teste conferir que nenhum modelo do motor ficou sem desenho. */
export const MODELOS_COM_DESENHO = Object.keys(DESENHOS)

export function DesenhoDoModelo({ nome, className }: { nome: string; className?: string }) {
  const desenho = DESENHOS[nome] ?? "blocos"
  if (typeof desenho === "string") return <Desenho nome={desenho} className={className} />
  return <svg viewBox="0 -4 200 116" className={className} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{desenho()}</svg>
}
