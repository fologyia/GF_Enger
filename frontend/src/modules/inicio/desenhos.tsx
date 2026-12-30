/**
 * Os desenhos do menu, no mesmo traço dos croquis (`components/desenho/tracos`): a peça que importa na cor
 * da área (`--cor`, de quem usa), o resto em aço, a carga em vermelho e a deformada tracejada em azul.
 */
import type { ReactNode } from "react"

import {
  ACO, ApoioFixo, ApoioMovel, AZUL, Barra, cada, Caixa, CARGA, Centro, Chao, Circ, circulo, COR, Corpo, dentes, Disco, Distribuida, EIXO, Engaste, FINO, fundo, MancalEmCorte, Mola, Momento, naVolta, PAPEL,
  poligono, Reta, Ret, Rosca, serie, Seta, Sextavada, TRACEJADO, Traco, type Ponto,
} from "@/components/desenho/tracos"

/** Barra de treliça ou tubo de rede: duas linhas com o vão claro no meio. */
const Dupla = ({ de, ate, cor = ACO, e = 5 }: { de: Ponto; ate: Ponto; cor?: string; e?: number }) => <><Reta de={de} ate={ate} cor={cor} e={e} /><Reta de={de} ate={ate} cor={PAPEL} e={e * 0.42} /></>
const Caminho = ({ d, cor = ACO, e = 6 }: { d: string; cor?: string; e?: number }) => <><Traco d={d} cor={cor} e={e} /><Traco d={d} cor={PAPEL} e={e * 0.42} /></>
const Parafuso = ({ x, y, w = 24 }: { x: number; y: number; w?: number }) => <><Reta de={[x - w / 2, y]} ate={[x + w / 2, y]} cor={COR} e={3} />{cada([-1, 1], (s) => <Caixa x={x + s * (w / 2) - 2.4} y={y - 4} w={4.8} h={8} cor={COR} e={1.2} quanto={45} raio={1} />)}</>
const GANCHO = "M192,88H236C240,100 250,106 262,114C296,134 312,160 312,190C312,240 268,282 212,282C158,282 118,246 112,204C110,188 118,176 130,174C142,172 150,180 153,194C160,220 184,236 212,236C242,236 264,216 264,190C264,166 248,152 226,146C202,140 190,118 192,88Z"

const DESENHOS = {
  viga: () => <>
    <Distribuida x1={28} x2={172} y={48} h={28} /><Traco d="M30,62Q100,98 170,62" cor={AZUL} traco={TRACEJADO} />
    <Caixa x={20} y={48} w={160} h={13} brilho="deitado" e={1.9} />{cada([51, 58], (y) => <Reta de={[21, y]} ate={[179, y]} cor={FINO} e={1} />)}<ApoioFixo em={[30, 61]} k={0.82} /><ApoioMovel em={[170, 61]} k={0.82} />
  </>,
  coluna: () => <>
    <Traco d="M100,20Q142,56 100,92" cor={AZUL} traco={TRACEJADO} /><Caixa x={91} y={20} w={18} h={72} brilho="em-pe" e={1.9} />{cada([96, 104], (x) => <Reta de={[x, 21]} ate={[x, 91]} cor={FINO} e={1} />)}
    <Caixa x={82} y={14} w={36} h={6} e={1.6} /><Seta de={[100, -8]} ate={[100, 13]} /><Chao x1={66} x2={134} y={93} />
  </>,
  ligacao: () => <>
    <rect x={62} y={4} width={22} height={102} fill={fundo(ACO, 9)} />{cada([54, 84], (x) => <Caixa x={x} y={4} w={8} h={102} brilho="em-pe" e={1.6} />)}<Caixa x={93} y={22} w={8} h={66} cor={COR} e={1.7} quanto={28} />
    <rect x={101} y={36} width={80} height={38} fill={fundo(ACO, 9)} />{cada([28, 74], (y) => <Caixa x={101} y={y} w={82} h={8} brilho="deitado" e={1.6} />)}{cada([42, 68], (y) => <Parafuso x={92.5} y={y} />)}{cada([25, 85], (y) => <Parafuso x={92.5} y={y} />)}<Seta de={[164, -2]} ate={[164, 26]} />
  </>,
  base: () => <>
    <Caixa x={42} y={72} w={116} h={34} corte cor={FINO} e={1.6} />{cada([66, 134], (x) => <Traco d={`M${x},58V92q0,7 ${x < 100 ? 8 : -8},7`} cor={COR} e={3} />)}
    <rect x={88} y={4} width={24} height={58} fill={fundo(ACO, 9)} />{cada([82, 111], (x) => <Caixa x={x} y={4} w={7} h={58} brilho="em-pe" e={1.6} />)}<Caixa x={54} y={62} w={92} h={9} e={1.7} />{cada([66, 134], (x) => <Sextavada x={x} y={53} w={13} h={9} e={1.4} />)}<Seta de={[100, -8]} ate={[100, 20]} />
  </>,
  vento: () => <>
    <path d="M20,92V58C26,40 40,30 58,28V92Z" fill={fundo(COR, 14)} /><Traco d="M20,58C26,40 40,30 58,28" cor={COR} e={1.8} />{cada([[80, 20], [64, 20], [48, 29]] as const, ([y, x]) => <Seta de={[x, y]} ate={[70, y]} cor={COR} />)}
    <Corpo d="M74,94V50L124,24L174,50V94Z" quanto={9} e={3} /><Reta de={[74, 50]} ate={[174, 50]} cor={FINO} e={1.1} traco={TRACEJADO} /><Seta de={[104, 28]} ate={[95, 8]} cor={COR} /><Seta de={[144, 28]} ate={[153, 8]} cor={COR} /><Chao x1={60} x2={188} y={95} />
  </>,
  trelica: () => <>
    {cada([[[24, 78], [176, 78]], [[62, 34], [138, 34]], [[24, 78], [62, 34]], [[138, 34], [176, 78]], [[62, 34], [62, 78]], [[138, 34], [138, 78]], [[100, 34], [100, 78]], [[62, 34], [100, 78]], [[138, 34], [100, 78]]] as const, ([a, b]) => <Dupla de={a} ate={b} />)}
    {cada([[24, 78], [62, 78], [100, 78], [138, 78], [176, 78], [62, 34], [100, 34], [138, 34]] as const, (c) => <Disco c={c} r={3.8} cor={COR} e={1.6} brilho="esfera" quanto={45} />)}{cada([62, 100, 138], (x) => <Seta de={[x, 4]} ate={[x, 28]} />)}<ApoioFixo em={[24, 82]} k={0.7} /><ApoioMovel em={[176, 82]} k={0.7} />
  </>,
  contraventamento: () => <>
    <Dupla de={[46, 92]} ate={[154, 24]} cor={COR} e={4.6} /><Dupla de={[46, 24]} ate={[154, 92]} cor={COR} e={4.6} />{cada([38, 153], (x) => <Caixa x={x} y={14} w={9} h={80} brilho="em-pe" e={1.7} />)}<Caixa x={38} y={12} w={124} h={9} brilho="deitado" e={1.7} />
    <Disco c={[100, 58]} r={6.5} cor={COR} e={1.8} quanto={36} />{cada([[47, 21, 1, 1], [153, 21, -1, 1], [47, 94, 1, -1], [153, 94, -1, -1]] as const, ([x, y, a, b]) => <Corpo d={poligono([[x, y], [x + a * 18, y], [x, y + b * 14]])} e={1.3} quanto={30} />)}<Seta de={[6, 17]} ate={[34, 17]} /><Chao x1={26} x2={174} y={95} />
  </>,
  lista: () => <>
    <Corpo d="M46,8H138L156,26V102H46Z" e={1.7} /><Traco d="M138,8V26H156" e={1.5} />{cada([32, 50, 68, 86], (y, i) => <><Ret x={56} y={y - 5} w={10} h={10} cor={COR} e={1.6} raio={2.4} cheio={i < 3 ? fundo(COR, 80) : "none"} />{i < 3 && <Traco d={`M58.4,${y}l2,2.4l3.6,-4.6`} cor={PAPEL} e={1.6} />}
      <Reta de={[75, y]} ate={[[120, 110, 124, 106][i]!, y]} e={2.8} /><Reta de={[133, y]} ate={[146, y]} cor={FINO} e={2.8} /></>)}
  </>,
  parafuso: () => <g transform="translate(0 6)">
    {cada([36, 54], (y) => <Caixa x={46} y={y} w={108} h={18} corte e={1.7} />)}<Caixa x={91} y={34} w={18} h={40} cor={COR} brilho="em-pe" quanto={30} e={1.8} /><Rosca x={100} y1={86} y2={101} r={9} passo={5} e={1.5} />
    <Sextavada x={100} y={17} w={38} h={14} e={1.8} /><Caixa x={77} y={31} w={46} h={5} cor={COR} e={1.4} /><Caixa x={77} y={72} w={46} h={5} cor={COR} e={1.4} /><Sextavada x={100} y={77} w={38} h={12} e={1.8} /><Seta de={[100, 15]} ate={[100, -8]} />
  </g>,
  rosca: () => <g transform="translate(0 9)">
    <Caixa x={38} y={38} w={124} h={60} corte e={1.7} /><path d="M86,38V86L100,93L114,86V38Z" fill={PAPEL} stroke={ACO} strokeWidth={1.5} /><Rosca x={100} y1={26} y2={80} r={16} passo={8} e={1.7} /><Sextavada x={100} y={11} w={52} h={15} e={1.8} /><Seta de={[100, 10]} ate={[100, -11]} />
  </g>,
  diagrama: () => <>
    <Caixa x={24} y={25} w={152} h={9} brilho="deitado" e={1.7} /><ApoioFixo em={[32, 34]} k={0.68} /><ApoioMovel em={[168, 34]} k={0.68} /><Seta de={[84, -2]} ate={[84, 23]} />
    <path d="M28,68L84,104L172,68Z" fill={fundo(COR, 22)} stroke={COR} strokeWidth={2.2} />{cada([44, 60, 76, 100, 124, 148], (x) => <Reta de={[x, 68]} ate={[x, x < 84 ? 68 + ((x - 28) / 56) * 36 : 104 - ((x - 84) / 88) * 36]} cor={COR} e={0.9} />)}<Reta de={[24, 68]} ate={[176, 68]} e={1.7} />
  </>,
  perfil: () => {
    const [dx, dy] = [62, -24], face = (a: Ponto, b: Ponto, quanto: number) => <Corpo d={poligono([a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]])} e={1.5} quanto={quanto} brilho={null} />
    return <>{face([78, 90], [104, 90], 16)}{face([78, 42], [78, 90], 10)}{face([104, 90], [104, 100], 26)}{face([44, 32], [104, 32], 26)}{face([104, 32], [104, 42], 16)}
      <Corpo d="M44,32H104V42H79V90H104V100H44V90H69V42H44Z" cor={COR} corte quanto={26} e={2} /><Momento c={[74, 66]} r={46} de={140} ate={222} t={5} e={2} /></>
  },
  eixo: () => <>
    <Barra x={14} y={47} w={40} h={16} e={1.7} /><Barra x={146} y={47} w={40} h={16} e={1.7} /><Barra x={48} y={41} w={104} h={28} e={1.7} />{cada([32, 168], (x) => <MancalEmCorte x={x} y={55} raio={8} w={17} h={20} />)}
    <Corpo d="M86,14H114V96H86Z" cor={COR} brilho="em-pe" quanto={26} e={2} />{cada(serie(9), (i) => <Reta de={[87, 19 + i * 9]} ate={[113, 19 + i * 9]} cor={COR} e={1.1} />)}<Centro de={[4, 55]} ate={[196, 55]} />
  </>,
  rolamento: () => <>
    <Disco c={[100, 55]} r={49} furo={39} quanto={26} e={1.9} /><Disco c={[100, 55]} r={27} furo={18} quanto={26} e={1.9} /><circle cx={100} cy={55} r={33} fill="none" stroke={fundo(COR, 45)} strokeWidth={3} />{cada(naVolta(9, [100, 55], 33, -90), (c) => <Disco c={c} r={6.6} cor={COR} brilho="esfera" quanto={48} e={1.5} />)}
  </>,
  motor: () => <>
    <Chao x1={8} x2={192} y={92} /><Barra x={82} y={49} w={18} h={9} e={1.5} /><Caixa x={18} y={28} w={66} h={50} raio={5} brilho="deitado" e={1.8} />{cada(serie(7), (i) => <Reta de={[29 + i * 7, 31]} ate={[29 + i * 7, 75]} cor={FINO} e={1.2} />)}<Caixa x={36} y={20} w={24} h={9} raio={2} e={1.5} /><Corpo d={poligono([[28, 78], [74, 78], [80, 91], [22, 91]])} e={1.5} />
    <Caixa x={96} y={18} w={62} h={73} raio={6} cor={COR} e={1.9} /><Corpo d={dentes([113, 53], 10, 10, 5)} cor={COR} e={1.3} quanto={30} /><Corpo d={dentes([137, 53], 14, 14, 5, Math.PI + Math.PI / 14)} cor={COR} e={1.3} quanto={30} /><Barra x={158} y={46} w={32} h={14} ponta e={1.6} />
  </>,
  engrenagem: () => <>
    <Corpo d={dentes([82, 60], 38, 18, 9.4) + circulo([82, 60], 7) + naVolta(5, [82, 60], 21, -90).map((p) => circulo(p, 5.6)).join("")} cor={COR} e={1.9} quanto={24} /><Circ c={[82, 60]} r={13} cor={COR} e={1.3} />
    <Corpo d={dentes([140.6, 37], 25, 12, 9.2, Math.PI / 12 + 0.21) + circulo([140.6, 37], 6)} e={1.8} quanto={24} /><Circ c={[140.6, 37]} r={11} e={1.2} />
  </>,
  mola: () => <>
    <Mola x={100} y1={26} y2={86} r={26} voltas={5} fio={6.6} /><Caixa x={58} y={16} w={84} h={8} raio={2} e={1.7} /><Caixa x={58} y={88} w={84} h={8} raio={2} e={1.7} /><Seta de={[100, -10]} ate={[100, 14]} /><Chao x1={48} x2={152} y={97} />
  </>,
  icamento: () => <>
    {cada([93, 107], (x) => <Reta de={[x, -4]} ate={[x, 16]} e={2} />)}<Caixa x={82} y={10} w={36} h={20} raio={5} e={1.8} /><Disco c={[100, 20]} r={6} brilho="esfera" e={1.4} /><g transform="translate(23.4 1.5) scale(.358)"><Corpo d={GANCHO} cor={COR} e={5.4} quanto={30} /></g><Seta de={[99, 92]} ate={[99, 114]} />
  </>,
  secao: () => <>
    <Centro de={[40, 56]} ate={[164, 56]} /><Centro de={[88, 6]} ate={[88, 108]} /><Corpo d="M62,98V22H138V40H82V98Z" cor={COR} corte e={2.1} quanto={26} />{cada([[62, 98], [62, 22], [138, 22], [138, 40], [82, 40], [82, 98]] as const, ([x, y]) => <rect x={x - 3} y={y - 3} width={6} height={6} fill={PAPEL} stroke={COR} strokeWidth={1.6} />)}<Circ c={[88, 56]} r={4.4} cor="var(--text)" e={1.6} cheio={PAPEL} />
  </>,
  rede: () => {
    const nos: Ponto[] = [[22, 55], [76, 22], [76, 88], [130, 55], [180, 55]]
    return <>
      {cada([[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [1, 2]] as const, ([a, b]) => <Dupla de={nos[a]!} ate={nos[b]!} e={6.4} />)}{cada(nos, (c) => <Disco c={c} r={8} cor={COR} e={1.9} brilho="esfera" quanto={42} />)}
      <Seta de={[34, 36]} ate={[56, 22]} cor={COR} t={5} /><Seta de={[34, 74]} ate={[56, 88]} cor={COR} t={5} /><Seta de={[144, 43]} ate={[168, 43]} cor={COR} t={5} />
    </>
  },
  tubo: () => <>
    {cada([18, 82], (y) => <Caixa x={14} y={y} w={172} h={10} corte e={1.6} />)}<rect x={14} y={28} width={172} height={54} fill={fundo(COR, 9)} /><Centro de={[6, 55]} ate={[194, 55]} />
    <path d="M66,28Q138,55 66,82Z" fill={fundo(COR, 18)} stroke={COR} strokeWidth={2} />{cada([35, 45, 55, 65, 75], (y) => <Seta de={[67, y]} ate={[66 + 35 * (1 - ((y - 55) / 27) ** 2), y]} cor={COR} e={1.7} t={4.4} />)}
  </>,
  bomba: () => <>
    <path d="M30,22Q110,26 168,84L168,94H30Z" fill={fundo(AZUL, 10)} />{cada([46, 70], (y) => <Reta de={[30, y]} ate={[182, y]} cor={FINO} e={0.8} />)}{cada([68, 106, 144], (x) => <Reta de={[x, 12]} ate={[x, 94]} cor={FINO} e={0.8} />)}<Traco d="M30,6V94H186" cor={ACO} e={1.8} />
    <Traco d="M30,22Q110,26 168,84" cor={AZUL} e={2.6} /><Traco d="M30,80Q110,72 168,20" cor={COR} e={2.6} /><Reta de={[121, 57]} ate={[121, 94]} cor="var(--muted)" e={1.2} traco="4 4" /><Reta de={[116, 52]} ate={[30, 52]} cor="var(--muted)" e={1.2} traco="4 4" /><Circ c={[121, 52]} r={5.4} cor={PAPEL} e={2} cheio="var(--text)" />
  </>,
  tanque: () => <>
    <path d="M40,42q8,-5 16,0t16,0t16,0t14,0V88H40Z" fill={fundo(COR, 30)} /><path d="M40,42q8,-5 16,0t16,0t16,0t14,0" fill="none" stroke={COR} strokeWidth={2.2} /><Traco d="M38,12V90H104V12" e={3.4} /><Caminho d="M105,79H180" e={9} />
    <Corpo d="M128,68L152,90V68L128,90Z" cor={COR} e={1.8} quanto={40} /><Reta de={[140, 79]} ate={[140, 60]} cor={COR} e={2} /><Reta de={[131, 60]} ate={[149, 60]} cor={COR} e={3} /><Seta de={[71, -4]} ate={[71, 32]} cor={COR} e={2.4} /><Seta de={[164, 98]} ate={[190, 98]} cor={COR} />
  </>,
  trocador: () => <>
    <Caixa x={28} y={30} w={144} h={50} raio={25} e={2} brilho="deitado" />{cada([40, 49, 58, 67], (y) => <Reta de={[50, y]} ate={[150, y]} cor={COR} e={2.4} />)}{cada([50, 150], (x) => <Reta de={[x, 32]} ate={[x, 78]} e={2} />)}{cada([76, 100, 124], (x, i) => <Reta de={[x, i % 2 ? 46 : 32]} ate={[x, i % 2 ? 78 : 64]} cor={FINO} e={1.6} />)}
    {cada([62, 130], (x) => <Caixa x={x} y={x < 100 ? 20 : 80} w={12} h={10} e={1.5} />)}<Seta de={[68, -4]} ate={[68, 19]} e={2.4} /><Seta de={[136, 91]} ate={[136, 112]} e={2.4} /><Seta de={[2, 55]} ate={[27, 55]} cor={AZUL} e={2.4} /><Seta de={[173, 55]} ate={[198, 55]} cor={AZUL} e={2.4} />
  </>,
  circuito: () => {
    const zigue = (y: number) => `M76,${y}l5,-8l9,16l9,-16l9,16l9,-16l7,8`
    return <>
      <Caminho d="M36,24H164V86H36Z" e={7} /><rect x={74} y={12} width={52} height={24} fill={PAPEL} /><Traco d={zigue(24)} cor={CARGA} e={2.8} /><rect x={74} y={74} width={52} height={24} fill={PAPEL} /><Traco d={zigue(86)} cor={AZUL} e={2.8} />
      <Disco c={[36, 55]} r={14} cor={COR} e={2} quanto={24} /><polygon points="30,62 30,48 44,55" fill={COR} /><Disco c={[164, 55]} r={9} e={1.8} brilho="esfera" /><Seta de={[138, 12]} ate={[156, 12]} cor={CARGA} t={5} /><Seta de={[62, 98]} ate={[44, 98]} cor={AZUL} t={5} />
    </>
  },
  tempo: () => <>
    {cada([46, 70], (y) => <Reta de={[30, y]} ate={[182, y]} cor={FINO} e={0.8} />)}{cada([68, 106, 144], (x) => <Reta de={[x, 12]} ate={[x, 94]} cor={FINO} e={0.8} />)}<path d="M30,88C62,34 96,27 178,25V94H30Z" fill={fundo(CARGA, 12)} /><Traco d="M30,6V94H186" e={1.8} /><Reta de={[30, 23]} ate={[180, 23]} cor="var(--muted)" e={1.2} traco="5 4" />
    <Traco d="M30,88C62,34 96,27 178,25" cor={CARGA} e={2.8} /><Traco d="M30,30C66,72 104,80 178,82" cor={AZUL} e={2.4} /><Circ c={[92, 34.7]} r={4.6} cor={PAPEL} e={2} cheio="var(--text)" />
  </>,
  processo: () => <>
    {cada([18, 138], (x) => <Caixa x={x} y={34} w={44} h={42} raio={6} e={1.8} />)}<Caixa x={80} y={34} w={40} h={42} raio={6} cor={COR} e={2} quanto={26} /><Caminho d="M62,55H80" e={7} /><Caminho d="M120,55H138" e={7} />
    <Circ c={[40, 55]} r={11} e={1.6} /><polygon points="35,61 35,49 47,55" fill={ACO} /><Traco d="M90,55l3,-7l5,14l5,-14l5,14l3,-7" cor={COR} e={2} /><Traco d="M148,62h24M148,55h24M148,48h24" e={1.6} /><Seta de={[100, 6]} ate={[100, 32]} e={2.4} /><Seta de={[100, 78]} ate={[100, 104]} cor={AZUL} e={2.4} />
  </>,
  juntas: () => <>
    <Disco c={[100, 55]} r={48} furo={17} e={1.9} /><Circ c={[100, 55]} r={33} cor={FINO} e={1.1} traco={EIXO} /><Circ c={[100, 55]} r={22} cor={FINO} e={1.2} />{cada(naVolta(8, [100, 55], 33, 22.5), (c) => <><Corpo d={poligono(naVolta(6, c, 7.4))} cor={COR} e={1.5} quanto={34} /><Circ c={c} r={3.6} cor={COR} e={1.1} /></>)}
  </>,
  /** Tensão por deformação: o trecho reto, o escoamento e a ruptura. */
  material: () => <>
    <path d="M36,96L58,40C64,36 72,41 82,38C112,16 142,18 168,34V96Z" fill={fundo(COR, 14)} /><Traco d="M36,8V96H186" e={1.8} /><Reta de={[36, 40]} ate={[58, 40]} cor="var(--muted)" e={1.2} traco="5 4" />
    <Traco d="M36,96L58,40C64,36 72,41 82,38C112,16 142,18 168,34" cor={COR} e={2.8} /><Circ c={[58, 40]} r={4.4} cor={PAPEL} e={2} cheio="var(--text)" /><Traco d="M163,29l10,10M173,29l-10,10" cor={CARGA} e={2.2} />
  </>,
  blocos: () => <>
    <Traco d="M66,30H84V55H100" cor={COR} e={2} /><Traco d="M66,82H84V55" cor={COR} e={2} /><Traco d="M144,55H160" cor={COR} e={2} />{cada([30, 82], (y) => <Caixa x={18} y={y - 15} w={48} h={30} raio={5} e={1.7} />)}<Caixa x={98} y={36} w={46} h={38} raio={5} cor={COR} e={2} quanto={26} />
    {cada([30, 82], (y) => <><Reta de={[27, y]} ate={[52, y]} cor={FINO} e={2.8} /><Circ c={[66, y]} r={3.6} cor={COR} e={1.6} cheio={PAPEL} /></>)}<Circ c={[98, 55]} r={3.6} cor={COR} e={1.6} cheio={PAPEL} /><Circ c={[144, 55]} r={3.6} cor={COR} e={1.6} cheio={PAPEL} /><Circ c={[171, 55]} r={11} e={1.8} /><Traco d="M166,55l4,4l7,-8" cor={COR} e={2.2} />
  </>,
  norma: () => <>
    <Corpo d="M62,14H132V104H62Z" e={1.5} quanto={10} /><Corpo d="M54,6H124V96H54Z" e={1.8} />{cada([20, 28], (y, i) => <Reta de={[66, y]} ate={[[112, 96][i]!, y]} cor={COR} e={3.4} />)}{cada([44, 54, 64, 74, 84], (y, i) => <Reta de={[66, y]} ate={[[112, 106, 112, 100, 90][i]!, y]} cor={FINO} e={2.4} />)}
    <Circ c={[138, 78]} r={17} cor={COR} e={2.2} cheio={PAPEL} /><Traco d="M130,78l6,6l11,-13" cor={COR} e={2.8} />
  </>,
  guia: () => <>
    <Corpo d="M100,20C82,8 54,8 30,14V94C54,88 82,88 100,100Z" e={1.8} /><Corpo d="M100,20C118,8 146,8 170,14V94C146,88 118,88 100,100Z" e={1.8} />{cada([32, 44, 56, 68], (y) => <Traco d={`M44,${y - 4}C58,${y - 6} 74,${y - 4} 88,${y + 2}`} cor={FINO} e={2.4} />)}
    <Traco d="M114,72L128,40L142,56L158,26" cor={COR} e={2.6} />{cada([[114, 72], [128, 40], [142, 56], [158, 26]] as Ponto[], (c) => <Circ c={c} r={3.4} cor={COR} e={1.6} cheio={PAPEL} />)}
  </>,
  unidades: () => <>
    <Caixa x={18} y={18} w={164} h={28} raio={3} e={1.8} /><Caixa x={18} y={64} w={164} h={28} raio={3} cor={COR} e={1.8} quanto={22} />{cada(serie(16), (i) => <Reta de={[25 + i * 10, 46]} ate={[25 + i * 10, i % 5 ? 39 : 32]} cor={FINO} e={1.4} />)}{cada(serie(7), (i) => <Reta de={[25 + i * 25.4, 64]} ate={[25 + i * 25.4, i % 2 ? 72 : 78]} cor={COR} e={1.5} />)}
    <Reta de={[125, 8]} ate={[125, 102]} cor={CARGA} e={1.6} traco="5 4" />
  </>,
  /** A chapa do lote, com a etiqueta do certificado. */
  lote: () => <>
    {cada([0, 9, 18], (d) => <Corpo d={`M22,${74 - d}L76,${46 - d}H168L114,${74 - d}Z`} e={1.6} quanto={14} />)}<Traco d="M128,42C140,30 142,26 146,22" e={1.6} /><Corpo d="M136,10L146,2H184V36H146L136,28Z" cor={COR} e={1.9} quanto={24} /><Circ c={[145, 19]} r={3} cor={COR} e={1.5} cheio={PAPEL} />{cada([12, 20, 28], (y) => <Reta de={[154, y]} ate={[y === 28 ? 168 : 176, y]} cor={COR} e={2} />)}
    <Seta de={[68, 104]} ate={[68, 78]} cor={AZUL} e={2} />
  </>,
} satisfies Record<string, () => ReactNode>
export type NomeDoDesenho = keyof typeof DESENHOS

const Quadro = ({ caixa, className, children }: { caixa: string; className?: string; children: ReactNode }) =>
  <svg viewBox={caixa} className={className} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>

export const Desenho = ({ nome, className }: { nome: NomeDoDesenho; className?: string }) =>
  <Quadro caixa="0 -4 200 116" className={className}>{DESENHOS[nome]()}</Quadro>

// ------------------------------------------------------------------ os grandes, da tela de entrada
function Galpao() {
  const frente: Ponto[] = [[22, 150], [22, 84], [104, 45], [186, 84], [186, 150]], passo: Ponto = [32, -12.5]
  const porticos = serie(4).map((k) => frente.map(([x, y]): Ponto => [x + k * passo[0], y + k * passo[1]])) as [Ponto[], Ponto[], Ponto[], Ponto[]]
  const [p0, p1, , p3] = porticos, linha = (p: Ponto[]) => `M${p.map((v) => v.join(",")).join("L")}`
  const meio = (p: Ponto[], a: number, b: number, t: number): Ponto => [p[a]![0] + (p[b]![0] - p[a]![0]) * t, p[a]![1] + (p[b]![1] - p[a]![1]) * t]
  return <>
    <path d={poligono([p0[0]!, p0[4]!, p3[4]!, p3[0]!])} fill={fundo(ACO, 7)} />{cada([p0, p1, p3], (p) => <Reta de={p[0]!} ate={p[4]!} cor={FINO} e={0.9} traco="4 4" />)}
    <path d={poligono([p0[2]!, p0[3]!, p3[3]!, p3[2]!])} fill={fundo(ACO, 13)} /><path d={poligono([p0[1]!, p0[2]!, p3[2]!, p3[1]!])} fill={fundo(ACO, 7)} />
    {cada([0, 0.25, 0.5, 0.75, 1], (t) => <><Reta de={meio(p0, 1, 2, t)} ate={meio(p3, 1, 2, t)} cor={FINO} e={t % 1 ? 1.1 : 1.8} /><Reta de={meio(p0, 2, 3, t)} ate={meio(p3, 2, 3, t)} cor={FINO} e={t % 1 ? 1.1 : 1.8} /></>)}
    {cada([[p0[3]!, p1[4]!], [p1[3]!, p0[4]!], [p0[2]!, p1[3]!], [p1[2]!, p0[3]!]] as const, ([a, b]) => <Reta de={a} ate={b} cor={ACO} e={1.1} />)}
    {cada([3, 2, 1], (k) => <g opacity={1 - k * 0.16}><Traco d={linha(porticos[k]!)} e={5 - k * 0.5} /><Traco d={linha(porticos[k]!)} cor="rgba(255,255,255,.28)" e={1.3} /></g>)}
    <Traco d={linha(p0)} cor={COR} e={7} /><Traco d={linha(p0)} cor="rgba(255,255,255,.45)" e={1.7} />{cada([22, 186], (x) => <><Caixa x={x - 12} y={150} w={24} h={5} cor={COR} e={1.6} quanto={40} /><Caixa x={x - 17} y={155} w={34} h={11} cor={FINO} corte e={1.2} /></>)}
    {cada([[22, 84], [186, 84], [104, 45]] as const, ([x, y], i) => <Disco c={[x, y]} r={i === 2 ? 4 : 4.6} cor={COR} e={1.6} quanto={40} />)}
  </>
}

const GRANDES = {
  estruturas_metalicas: Galpao,
  maquinas: () => <>
    <Corpo d={dentes([108, 94], 53, 20, 12) + circulo([108, 94], 11) + naVolta(6, [108, 94], 33, 0).map((p) => circulo(p, 7.6)).join("")} cor={COR} e={2.4} quanto={26} /><Circ c={[108, 94]} r={20} cor={COR} e={1.7} /><Circ c={[108, 94]} r={46} cor={COR} e={1.1} /><Caixa x={104.6} y={80} w={6.8} h={6} cor={COR} e={1.3} quanto={60} />
    <Barra x={198} y={48} w={88} h={20} e={2} ponta /><MancalEmCorte x={252} y={58} raio={10} w={25} h={29} /><Centro de={[176, 58]} ate={[298, 58]} />
    <Corpo d={dentes([191.5, 58], 34.4, 13, 12, Math.PI / 13 + 0.19)} e={2.2} quanto={26} /><Circ c={[191.5, 58]} r={15} e={1.5} /><Disco c={[191.5, 58]} r={8} e={1.7} brilho="esfera" /><Momento c={[108, 94]} r={66} de={108} ate={158} cor={FINO} e={2} />
  </>,
  fluidos_termica: () => <>
    <path d="M24,70q9,-6 18,0t18,0t18,0t16,0V136H24Z" fill={fundo(COR, 28)} /><path d="M24,70q9,-6 18,0t18,0t18,0t16,0" fill="none" stroke={COR} strokeWidth={2.6} /><Traco d="M22,38V138H96V38" e={3.6} />{cada([58, 88, 112], (y) => <Reta de={[24, y]} ate={[32, y]} cor={FINO} e={1.4} />)}
    <Caminho d="M98,122H130" e={9} /><Caminho d="M146,106V60H178" e={9} /><Corpo d="M104,112L124,132V112L104,132Z" cor={COR} e={1.8} quanto={40} />
    <Disco c={[146, 122]} r={19} cor={COR} e={2.4} quanto={28} /><polygon points="139,132 139,112 156,122" fill={COR} /><Caixa x={132} y={141} w={28} h={7} e={1.6} />
    <Caixa x={178} y={34} w={96} h={52} raio={24} e={2.3} brilho="deitado" />{cada([45, 55, 65, 75], (y) => <Reta de={[196, y]} ate={[256, y]} cor={COR} e={2.6} />)}{cada([196, 256], (x) => <Reta de={[x, 36]} ate={[x, 84]} e={2} />)}{cada([212, 240], (x) => <Caixa x={x - 6} y={x < 220 ? 25 : 86} w={12} h={9} e={1.6} />)}
    <Seta de={[212, 0]} ate={[212, 24]} e={2.6} /><Seta de={[240, 97]} ate={[240, 122]} e={2.6} /><Seta de={[275, 60]} ate={[299, 60]} cor={COR} e={2.8} />
  </>,
  /** A cantoneira carregada na ponta, com a tensão crescendo até o canto de dentro, e a escala de cores. */
  pecas: () => {
    const peca = "M58,14H86V92Q86,114 108,114H226V142H58Z", forca = [14, 26, 42, 62, 88]
    return <>
      <clipPath id="d-peca-carregada"><path d={peca} /></clipPath><Engaste x={58} y1={8} y2={150} />
      <Corpo d={peca} cor={COR} e={0} quanto={10} brilho={null} /><g clipPath="url(#d-peca-carregada)">{cada(forca, (k, i) => <circle cx={91} cy={109} r={78 - i * 15.5} fill={fundo(COR, k)} />)}
        {cada(serie(9), (i) => <><Reta de={[58 + i * 21, 114]} ate={[58 + i * 21, 142]} cor={FINO} e={0.8} /><Reta de={[58 + i * 21, 142]} ate={[79 + i * 21, 114]} cor={FINO} e={0.8} /></>)}
        {cada(serie(5), (i) => <><Reta de={[58, 14 + i * 20]} ate={[86, 14 + i * 20]} cor={FINO} e={0.8} /><Reta de={[58, 34 + i * 20]} ate={[86, 14 + i * 20]} cor={FINO} e={0.8} /></>)}</g>
      <path d={peca} fill="url(#d-luz)" /><Traco d={peca} cor={COR} e={2.6} /><Traco d="M108,142C150,143 196,149 228,161" cor={AZUL} e={1.8} traco={TRACEJADO} /><Seta de={[212, 58]} ate={[212, 111]} e={3} t={7} />
      <Circ c={[92, 108]} r={5} cor={PAPEL} e={2} cheio="var(--text)" /><Reta de={[97, 102]} ate={[126, 68]} cor="var(--muted)" e={1.1} traco="4 4" />
      {cada([...forca].reverse(), (k, i) => <Caixa x={262} y={22 + i * 24} w={14} h={24} cor={COR} e={1} quanto={k} brilho={null} />)}{cada(serie(6), (i) => <Reta de={[280, 22 + i * 24]} ate={[290, 22 + i * 24]} cor={FINO} e={i ? 1.4 : 2.6} />)}
    </>
  },
  /** O esboço cotado, à esquerda, e o sólido com o furo que sai dele. */
  gbcad: () => {
    const [topo, frente, lado] = ["M150,58L206,30L282,56L226,86Z", "M150,58L226,86V140L150,110Z", "M226,86L282,56V108L226,140Z"]
    return <>
      <Traco d="M22,64H104V128H22Z" cor={AZUL} e={2.2} /><Circ c={[63, 96]} r={15} cor={AZUL} e={2.2} />{cada([[22, 64], [104, 64], [104, 128], [22, 128]] as const, (c) => <Circ c={c} r={2.6} cor={AZUL} e={1.6} cheio={PAPEL} />)}
      <Reta de={[63, 74]} ate={[63, 118]} cor={EIXO} e={1} traco="8 3 2 3" /><Reta de={[41, 96]} ate={[85, 96]} cor={EIXO} e={1} traco="8 3 2 3" />
      {cada([22, 104], (x) => <Reta de={[x, 58]} ate={[x, 38]} cor={FINO} e={1} />)}<Reta de={[24, 44]} ate={[102, 44]} cor={FINO} e={1.2} />{cada([[22, 1], [104, -1]] as const, ([x, s]) => <polygon points={`${x},44 ${x + 7 * s},41.4 ${x + 7 * s},46.6`} fill={FINO} />)}
      <Seta de={[114, 96]} ate={[140, 96]} cor={COR} e={3} t={7} />
      <Corpo d={frente} cor={COR} e={0} quanto={34} brilho={null} /><Corpo d={lado} cor={COR} e={0} quanto={56} brilho={null} /><Corpo d={topo} cor={COR} e={0} quanto={16} brilho={null} />
      <ellipse cx={216} cy={58} rx={23} ry={10.5} fill={fundo(COR, 72)} stroke={COR} strokeWidth={2} /><path d="M195,62C198,52 208,49.5 216,49.5S234,52 237,62C230,56 202,56 195,62Z" fill={fundo(COR, 40)} />
      {cada([topo, frente, lado], (d) => <Traco d={d} cor={COR} e={2.6} />)}
      <Reta de={[290, 58]} ate={[290, 108]} cor={FINO} e={1.2} />{cada([[56, 1], [108, -1]] as const, ([y, s]) => <polygon points={`290,${y} 287.4,${y + 7 * s} 292.6,${y + 7 * s}`} fill={FINO} />)}
    </>
  },
  /** Atrás da fórmula: a curva que ela dá. */
  formulas: () => <>
    {cada([40, 70, 100], (y) => <Reta de={[30, y]} ate={[280, y]} cor={FINO} e={0.8} />)}{cada([80, 130, 180, 230], (x) => <Reta de={[x, 16]} ate={[x, 140]} cor={FINO} e={0.8} />)}<path d="M30,136C120,132 196,104 272,22V140H30Z" fill={fundo(COR, 14)} /><Traco d="M30,12V140H286" cor={FINO} e={1.8} /><Traco d="M30,136C120,132 196,104 272,22" cor={COR} e={3} />
  </>,
  /** A matriz de um estudo, com a melhor combinação marcada, e a curva dela. */
  calculos: () => {
    const calor = [[10, 18, 30, 44, 60], [16, 27, 42, 60, 78], [24, 40, 58, 78, 92], [36, 54, 74, 90, 98]]
    return <>
      {cada(calor, (linha, i) => cada(linha, (v, j) => <rect x={42 + j * 27} y={34 + i * 27} width={24} height={24} rx={3} fill={fundo(COR, v * 0.72 + 6)} />))}{cada(serie(5), (j) => <Reta de={[47 + j * 27, 24]} ate={[61 + j * 27, 24]} cor={ACO} e={3} />)}{cada(serie(4), (i) => <Reta de={[20, 46 + i * 27]} ate={[32, 46 + i * 27]} cor={ACO} e={3} />)}
      <rect x={42 + 2 * 27 - 1.6} y={34 + 2 * 27 - 1.6} width={27.2} height={27.2} rx={4} fill="none" stroke="var(--text)" strokeWidth={2} /><Traco d="M198,30V142H290" cor={FINO} e={1.8} /><path d="M198,128C222,124 238,96 252,76S276,46 288,42V142H198Z" fill={fundo(COR, 16)} /><Traco d="M198,128C222,124 238,96 252,76S276,46 288,42" cor={COR} e={2.8} /><Circ c={[252, 76]} r={5} cor={PAPEL} e={2} cheio="var(--text)" />
      <Reta de={[122, 101]} ate={[245, 78]} cor="var(--muted)" e={1.1} traco="4 4" />
    </>
  },
} satisfies Record<string, () => ReactNode>

export const DesenhoGrande = ({ area, className }: { area: keyof typeof GRANDES; className?: string }) =>
  <Quadro caixa="0 -4 300 176" className={className}>{GRANDES[area]()}</Quadro>
