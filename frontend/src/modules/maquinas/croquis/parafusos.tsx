/** Parafusos, pinos, chapa com furo e solda. */
import {
  ACO, cada, Caixa, Centro, Chamada, Circ, COR, Corpo, CotaH, CotaV, Disco, FINO, Momento, naVolta, NoPapel, poligono, Reta, Rosca, serie,
  PAPEL, Seta, Sextavada, type Ponto,
} from "@/components/desenho/tracos"

import { caber, carga, comeca, escolha, limitar, linhasDe, medida, num, sai, type Croqui, type Dados } from "./tipos"

const parafusoAxial: Croqui = {
  desenho: ({ v }) => <>
    <Caixa x={190} y={112} w={260} h={48} corte /><Caixa x={190} y={160} w={260} h={48} corte />
    <Caixa x={302} y={108} w={36} h={104} cor={COR} brilho="em-pe" quanto={26} />
    <Caixa x={270} y={101} w={100} h={11} cor={COR} e={1.8} /><Caixa x={270} y={208} w={100} h={11} cor={COR} e={1.8} />
    <Rosca x={320} y1={246} y2={272} r={18} /><Sextavada x={320} y={67} w={80} h={34} /><Sextavada x={320} y={219} w={80} h={30} />
    <Centro de={[320, 56]} ate={[320, 284]} />
    <Seta de={[320, 60]} ate={[320, 14]} /><Seta de={[320, 278]} ate={[320, 314]} />
    {!comeca(v, "aperto", "Sem") && cada([222, 418], (x) => <><Seta de={[x, 82]} ate={[x, 108]} cor={ACO} e={1.8} t={5} /><Seta de={[x, 238]} ate={[x, 212]} cor={ACO} e={1.8} t={5} /></>)}
    <CotaV x={498} y1={112} y2={208} de={450} />
  </>,
  letras: ({ v }) => [carga("P", "forca_kN", 336, 26), medida("machines.word.grip", "aperto_mm", 498, 160), medida("n", "n", 520, 60),
    ...(comeca(v, "aperto", "Sem") ? [] : [sai("F_i", 222, 70, "m", "medida")])],
}

const roscaArrancamento: Croqui = {
  desenho: ({ v }) => comeca(v, "sentido", "Compress") ? <>
    <Caixa x={170} y={92} w={300} h={66} corte /><Caixa x={170} y={262} w={300} h={38} corte />
    <Rosca x={320} y1={62} y2={236} r={24} passo={11} /><Caixa x={309} y={236} w={22} h={26} cor={COR} brilho="em-pe" />
    <Sextavada x={320} y={32} w={104} h={30} /><Centro de={[320, 24]} ate={[320, 304]} /><Seta de={[320, 0]} ate={[320, 30]} />
    <CotaV x={512} y1={92} y2={158} de={470} /><CotaV x={512} y1={158} y2={262} de={[470, 470]} /><Chamada de={[396, 249]} ate={[334, 249]} />
  </> : <>
    <Caixa x={170} y={126} w={300} h={170} corte />
    <path d="M298,126V258L320,272L342,258V126Z" fill={PAPEL} stroke={ACO} strokeWidth={1.8} />
    <Caixa x={296} y={82} w={48} h={20} cor={COR} brilho="em-pe" /><Rosca x={320} y1={100} y2={232} r={24} passo={11} />
    <Sextavada x={320} y={48} w={104} h={34} /><Centro de={[320, 40]} ate={[320, 304]} /><Seta de={[320, 44]} ate={[320, 4]} />
    <CotaV x={512} y1={126} y2={232} de={470} />
  </>,
  letras: ({ v }) => comeca(v, "sentido", "Compress")
    ? [carga("F", "forca_kN", 338, 14), medida("L_e", "le_mm", 512, 125), medida("L_l", "livre_mm", 512, 210), medida("d_p", "dp_mm", 400, 249, "e"), medida("S_ut", "sut_MPa", 184, 125, "e")]
    : [carga("F", "forca_kN", 338, 18), medida("L_e", "le_mm", 512, 179), medida("S_ut", "sut_MPa", 186, 272, "e")],
}

const torqueAperto: Croqui = {
  desenho: () => <>
    <g transform="rotate(-13 214 176)">
      <Corpo d="M150.7,134H265V218H150.7A76,76 0 0 0 288.3,192H524a16,16 0 0 0 0,-32H288.3A76,76 0 0 0 150.7,134Z" />
      <Reta de={[312, 176]} ate={[508, 176]} cor={FINO} e={1.4} />
      <Corpo d={poligono(naVolta(6, [214, 176], 48))} cor={COR} quanto={26} />
    </g>
    <Disco c={[214, 176]} r={26} cor={COR} brilho="esfera" /><Circ c={[214, 176]} r={21} cor={COR} e={1.2} traco="3 3" />
    <Momento c={[214, 176]} r={116} de={-104} ate={-42} /><NoPapel c={[214, 176]} r={8} cor={ACO} />
    <Seta de={[520, 40]} ate={[506, 92]} />
  </>,
  letras: () => [carga("T", "torque_Nm", 246, 44), sai("F_i", 214, 274, "m", "medida")],
}

/** A cada carga, o símbolo dela; na coluna da direita dos grupos de parafusos e de solda. */
export const simbolos = {
  N: ([x, y]: Ponto) => <NoPapel c={[x, y]} />, V: ([x, y]: Ponto) => <Seta de={[x, y - 13]} ate={[x, y + 13]} />, sobe: ([x, y]: Ponto) => <Seta de={[x, y + 13]} ate={[x, y - 13]} />,
  H: ([x, y]: Ponto) => <Seta de={[x - 14, y]} ate={[x + 14, y]} />, T: ([x, y]: Ponto) => <Momento c={[x, y]} r={10} de={-200} ate={60} e={2} t={5} />,
  Mx: ([x, y]: Ponto) => <><Reta de={[x - 15, y]} ate={[x + 15, y]} cor={FINO} e={1.2} /><Momento c={[x, y]} r={10} de={100} ate={-100} e={2} t={5} /></>,
  My: ([x, y]: Ponto) => <><Reta de={[x, y - 13]} ate={[x, y + 13]} cor={FINO} e={1.2} /><Momento c={[x, y]} r={10} de={190} ate={-10} e={2} t={5} /></>,
}

const grupo = ({ v, g }: Dados) => {
  const pontos: Ponto[] = g?.furos.length ? g.furos.map((p): Ponto => [p[0]!, p[1]!]) : naVolta(8, [0, 0], 150)
  const xs = pontos.map((p) => p[0]), ys = pontos.map((p) => p[1]), redondo = !comeca(v, "arranjo", "Filas", "Coord")
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const largo = redondo ? Math.max(x2 - x1, y2 - y1) : x2 - x1, alto = redondo ? largo : y2 - y1
  const k = Math.min(236 / Math.max(largo, 1e-6), 186 / Math.max(alto, 1e-6)), meio: Ponto = redondo ? [0, 0] : [(x1 + x2) / 2, (y1 + y2) / 2]
  const em = ([x, y]: Ponto): Ponto => [216 + (x - meio[0]) * k, 146 - (y - meio[1]) * k]
  return { pontos: pontos.map(em), redondo, meia: [(largo * k) / 2, (alto * k) / 2] as const, k }
}
const grupoParafusos: Croqui = {
  desenho: (d) => {
    const { pontos, redondo, meia: [mx, my], k } = grupo(d)
    const perto = pontos.length > 1 ? Math.min(...pontos.slice(1).map((p) => Math.hypot(p[0] - pontos[0]![0], p[1] - pontos[0]![1]))) : 60
    const r = limitar(perto * 0.3, 3.5, 13), sx = num(d.v, "sx_mm", 100) * k, sy = num(d.v, "sy_mm", 150) * k, grade = comeca(d.v, "arranjo", "Filas")
    return <>
      {redondo ? <><Disco c={[216, 146]} r={mx + 26} /><Circ c={[216, 146]} r={mx} cor={FINO} e={1.2} traco="11 4 2 4" /></>
        : <Caixa x={216 - mx - 26} y={146 - my - 26} w={2 * mx + 52} h={2 * my + 52} raio={5} />}
      <Reta de={[216 - mx - 40, 146]} ate={[216 + mx + 34, 146]} cor={FINO} e={1.2} traco="11 4 2 4" /><Reta de={[216, 146 + my + 36]} ate={[216, 146 - my - 36]} cor={FINO} e={1.2} traco="11 4 2 4" />
      {cada(pontos, ([x, y], i) => <><Disco c={[x, y]} r={r} cor={COR} brilho="esfera" e={1.9} />
        {r > 8 && <text x={x} y={y + 3.6} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--text)">{i + 1}</text>}</>)}
      {redondo ? <CotaH x1={216 - mx} x2={216 + mx} y={146 + my + 48} de={146 + my + 8} /> : grade && <>
        {num(d.v, "colunas", 3) > 1 && <CotaH x1={216 - mx} x2={216 - mx + sx} y={146 + my + 48} de={146 + my + 26} />}
        {num(d.v, "filas", 2) > 1 && <CotaV y1={146 + my - sy} y2={146 + my} x={216 - mx - 48} de={216 - mx - 26} />}
      </>}
      {cada([simbolos.N, simbolos.Mx, simbolos.My, simbolos.H, simbolos.sobe, simbolos.T], (s, i) => s([450, 40 + i * 44]))}
    </>
  },
  letras: (d) => {
    const { redondo, meia: [mx, my], k } = grupo(d), sx = num(d.v, "sx_mm", 100) * k, sy = num(d.v, "sy_mm", 150) * k
    const grade = comeca(d.v, "arranjo", "Filas")
    return [carga("N", "n_kN", 474, 40), carga("M_x", "mx_kNm", 474, 84), carga("M_y", "my_kNm", 474, 128), carga("V_x", "vx_kN", 474, 172), carga("V_y", "vy_kN", 474, 216), carga("T", "t_kNm", 474, 260),
      sai("x", 216 + mx + 42, 146, "e", "medida"), sai("y", 216, 146 - my - 42, "m", "medida"),
      ...(redondo ? [medida("d_c", "dc_mm", 216, 146 + my + 48), medida("n", "n_circulo", 216, 146)] : []),
      ...(grade ? [medida("s_x", "sx_mm", 216 - mx + sx / 2, 146 + my + 48), medida("s_y", "sy_mm", 216 - mx - 48, 146 + my - sy / 2),
        medida("n_x", "colunas", 216 + 40, 146 - my - 42, "e"), medida("n_y", "filas", 216 - 40, 146 - my - 42, "d")] : [])]
  },
}

/** As chapas, na proporção de a, b e c, e o centro de cada uma. */
const chapasDoPino = ({ v }: Dados) => {
  const planos = limitar(Math.round(num(v, "planos", 2)), 1, 8), a = Math.max(num(v, "a_mm", 8), 0.1), b = Math.max(num(v, "b_mm", 12), 0.1), folga = Math.max(num(v, "c_mm", 1), 0)
  const larguras = serie(planos + 1).map((i) => (planos === 1 || i === 0 || i === planos ? a : b))
  const total = larguras.reduce((s, x) => s + x, 0) + folga * planos, k = 330 / total, vao = Math.max(folga * k, 5)
  let x = 312 - (total * k) / 2
  const chapas = larguras.map((l) => { const c = { x, w: Math.max(l * k - (vao - folga * k), 8) }; x += c.w + vao; return c })
  return { chapas, vao, r: limitar(num(v, "d_mm", 16) * k * 0.5, 11, 30), parafuso: comeca(v, "elemento", "Parafuso"), vazado: comeca(v, "elemento", "Pino vazado") }
}
const pinoCisalhamento: Croqui = {
  desenho: (d) => {
    const { chapas, vao, r, parafuso, vazado } = chapasDoPino(d), ini = chapas[0]!.x - 30, fim = chapas.at(-1)!.x + chapas.at(-1)!.w + 30
    return <>
      {cada(chapas, ({ x, w }, i) => i % 2
        ? <><Caixa x={x} y={118} w={w} h={158} corte cor={FINO} /><Seta de={[x + w / 2, 278]} ate={[x + w / 2, 310]} /></>
        : <><Caixa x={x} y={46} w={w} h={156} corte /><Seta de={[x + w / 2, 44]} ate={[x + w / 2, 12]} /></>)}
      <Caixa x={ini} y={160 - r} w={fim - ini} h={2 * r} raio={parafuso ? 0 : 4} cor={COR} brilho="deitado" quanto={26} />
      {vazado && cada([-0.45, 0.45], (k) => <Reta de={[ini + 3, 160 + k * r]} ate={[fim - 3, 160 + k * r]} cor={COR} e={1.3} traco="6 4" />)}
      {parafuso && <><Caixa x={ini - 20} y={160 - r * 1.8} w={20} h={r * 3.6} raio={3} cor={COR} /><Caixa x={fim - 22} y={160 - r * 1.8} w={18} h={r * 3.6} raio={3} cor={COR} /></>}
      {cada(chapas.slice(1), ({ x }) => <Reta de={[x - vao / 2, 160 - r - 14]} ate={[x - vao / 2, 160 + r + 14]} cor="var(--carga)" e={1.6} traco="5 4" />)}
      <CotaH x1={chapas[0]!.x} x2={chapas[0]!.x + chapas[0]!.w} y={222} de={202} />
      {chapas.length > 2 && <CotaH x1={chapas[1]!.x} x2={chapas[1]!.x + chapas[1]!.w} y={98} de={118} />}
      <Chamada de={[chapas[0]!.x + chapas[0]!.w + vao / 2 - 44, 284]} ate={[chapas[0]!.x + chapas[0]!.w + vao / 2, 206]} />
      <CotaV x={fim + 24} y1={160 - r} y2={160 + r} de={fim} />
    </>
  },
  letras: (d) => {
    const { chapas, vao } = chapasDoPino(d), p = chapas[0]!, fim = chapas.at(-1)!.x + chapas.at(-1)!.w + 30
    return [carga("F", "forca_kN", p.x + p.w / 2 + 14, 24), medida("a", "a_mm", p.x + p.w / 2, 244), medida("c", "c_mm", p.x + p.w + vao / 2 - 46, 294, "d"), medida("d", "d_mm", fim + 38, 160, "e"),
      medida("n_c", "planos", 600, 34, "d"), ...(chapas.length > 2 ? [medida("b", "b_mm", chapas[1]!.x + chapas[1]!.w / 2, 80)] : [])]
  },
}

const articulacao = ({ v }: Dados) => {
  const a = num(v, "t_garfo_mm", 20), b = num(v, "t_olhal_mm", 40), folga = num(v, "folga_mm", 2), k = 210 / Math.max(2 * a + 2 * folga + b, 1e-6)
  const [ga, gb, gc] = [limitar(a * k, 14, 88), limitar(b * k, 24, 170), limitar(folga * k, 5, 40)]
  return { ga, gb, gc, r: limitar(num(v, "d_mm", 40) * k * 0.5, 13, 36), esq: 320 - gb / 2 - gc - ga, dir: 320 + gb / 2 + gc + ga }
}
const pinoArticulacao: Croqui = {
  desenho: (d) => {
    const { ga, gb, gc, r, esq, dir } = articulacao(d)
    return <>
      <Corpo d={`M${esq},84h${ga}V236h${gb + 2 * gc}V84h${ga}V276H${esq}Z`} corte /><Caixa x={320 - gb / 2} y={36} w={gb} h={184} corte />
      <Caixa x={esq - 24} y={160 - r} w={dir - esq + 48} h={2 * r} cor={COR} brilho="deitado" quanto={26} /><Caixa x={esq - 40} y={160 - r - 9} w={17} h={2 * r + 18} raio={4} cor={COR} />
      <Reta de={[dir + 14, 160 - r - 9]} ate={[dir + 14, 160 + r + 9]} cor={COR} e={3} />
      <Centro de={[320, 20]} ate={[320, 300]} /><Seta de={[320, 34]} ate={[320, 4]} /><Seta de={[320, 280]} ate={[320, 314]} />
      <CotaH x1={esq} x2={esq + ga} y={62} de={84} /><CotaH x1={320 - gb / 2} x2={320 + gb / 2} y={60} /><Chamada de={[dir + 40, 62]} ate={[320 + gb / 2 + gc / 2, 100]} />
      <CotaV x={dir + 52} y1={160 - r} y2={160 + r} de={dir + 24} />
    </>
  },
  letras: (d) => {
    const { ga, esq, dir } = articulacao(d)
    return [carga("F", "forca_kN", 336, 16), medida("a", "t_garfo_mm", esq + ga / 2 - 8, 42), medida("b", "t_olhal_mm", 320, 82), medida("c", "folga_mm", dir + 44, 54, "e"), medida("d", "d_mm", dir + 66, 160, "e")]
  },
}

const balanco = ({ v }: Dados) => {
  const a = num(v, "braco_mm", 15), l = num(v, "engaste_mm", 40), t = num(v, "t_chapa_mm", 12), k = 300 / Math.max(a + l + t, 1e-6)
  return { chapa: 360 - limitar(a * k, 36, 190), fim: 360 + limitar(l * k, 50, 210), t: limitar(t * k, 12, 70), r: limitar(num(v, "d_mm", 25) * k * 0.5, 14, 40) }
}
const pinoBalanco: Croqui = {
  desenho: (d) => {
    const { chapa, fim, t, r } = balanco(d), ini = chapa - t / 2 - 26
    return <>
      <Caixa x={360} y={50} w={fim - 360 + 44} h={196} corte /><Caixa x={chapa - t / 2} y={62} w={t} h={156} corte cor={FINO} />
      <Caixa x={ini} y={148 - r} w={fim - ini} h={2 * r} cor={COR} brilho="deitado" quanto={26} raio={3} /><Seta de={[chapa, 60]} ate={[chapa, 14]} />
      <CotaH x1={chapa} x2={360} y={268} de={[218, 246]} /><CotaH x1={360} x2={fim} y={268} de={246} />
      <CotaH x1={chapa - t / 2} x2={chapa + t / 2} y={234} /><CotaV x={ini - 24} y1={148 - r} y2={148 + r} de={ini} />
    </>
  },
  letras: (d) => {
    const { chapa, fim, t, r } = balanco(d), ini = chapa - t / 2 - 26
    return [carga("F", "forca_kN", chapa + 14, 28), medida("a", "braco_mm", (chapa + 360) / 2, 290), medida("L", "engaste_mm", (360 + fim) / 2, 290), medida("t", "t_chapa_mm", chapa - t / 2 - 20, 234, "d"), medida("d", "d_mm", ini - 38, 148 - r * 0, "d")]
  },
}

const cubo = ({ v }: Dados) => {
  const D = num(v, "d_eixo_mm", 40), Dc = Math.max(num(v, "d_cubo_mm", 70), D * 1.05)
  return { R: 116, r: limitar((116 * D) / Dc, 34, 100), p: limitar((116 * num(v, "d_mm", 10)) / Dc, 7, 30) }
}
const pinoTransversal: Croqui = {
  desenho: (d) => {
    const { R, r, p } = cubo(d), c: Ponto = [286, 160]
    return <>
      <Disco c={c} r={R} furo={r} corte /><Disco c={c} r={r} brilho="luz" quanto={26} />
      <Caixa x={c[0] - R - 14} y={160 - p} w={2 * R + 28} h={2 * p} raio={3} cor={COR} brilho="deitado" quanto={30} />
      <Centro de={[286, 28]} ate={[286, 292]} /><Momento c={c} r={r * 0.62} de={-150} ate={-20} />
      <CotaV x={286 - R - 48} y1={160 - r} y2={160 + r} de={[286 - r * 0.2, 286 - r * 0.2]} /><CotaV x={286 + R + 100} y1={160 - R} y2={160 + R} de={[286 + 8, 286 + 8]} />
      <CotaV x={286 + R + 38} y1={160 - p} y2={160 + p} de={286 + R + 14} />
    </>
  },
  letras: (d) => {
    const { R, r } = cubo(d)
    return [carga("T", "torque_Nm", 286, 160 - r * 0.62 - 6, "m"), medida("D", "d_eixo_mm", 286 - R - 48, 160), medida("D_c", "d_cubo_mm", 286 + R + 100, 90), medida("d", "d_mm", 286 + R + 52, 160, "e")]
  },
}

const chapaFuro: Croqui = {
  desenho: ({ v }) => {
    const n = limitar(Math.round(num(v, "n", 1)), 1, 8), b = num(v, "b_mm", 100), r = limitar((160 * num(v, "d_mm", 18)) / b / 2, 6, (160 / n) * 0.42), primeiro = 80 + 160 / (n + 1)
    return <>
      <Corpo d={`M130,80H410V240H130Z${serie(n).map((i) => { const y = 80 + (160 * (i + 1)) / (n + 1); return `M${270 - r},${y}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0z` }).join("")}`} />
      {cada(serie(n), (i) => <Circ c={[270, 80 + (160 * (i + 1)) / (n + 1)]} r={r} cor={COR} e={2.4} />)}
      <Reta de={[270, 58]} ate={[270, 262]} cor="var(--carga)" e={1.4} traco="5 4" /><Seta de={[126, 160]} ate={[70, 160]} /><Seta de={[414, 160]} ate={[466, 160]} />
      <CotaV x={516} y1={80} y2={240} de={410} /><Chamada de={[344, 50]} ate={[270 + r * 0.72, primeiro - r * 0.72]} />
      <Caixa x={584} y={80} w={20} h={160} corte /><CotaH x1={584} x2={604} y={258} de={240} />
    </>
  },
  letras: () => [carga("F", "f_kN", 446, 134, "m"), medida("b", "b_mm", 516, 194), medida("d", "d_mm", 348, 42, "e"), medida("t", "t_mm", 594, 282), medida("n", "n", 196, 58)],
}

// ------------------------------------------------------------------------------------------- solda
const Cordao = ({ de, ate }: { de: Ponto; ate: Ponto }) => <>
  <Reta de={de} ate={ate} cor={COR} e={9} /><line x1={de[0]} y1={de[1]} x2={ate[0]} y2={ate[1]} stroke="rgba(0,0,0,.4)" strokeWidth={9} strokeDasharray="1.6 5" strokeLinecap="butt" />
</>
type Lado4 = "e" | "d" | "c" | "b"
const CORDOES: [string, Lado4[]][] = [["Um cordão", ["e"]], ["Dois cordões v", ["e", "d"]], ["Dois cordões h", ["c", "b"]], ["Em L", ["e", "b"]], ["Contorno", ["e", "d", "c", "b"]]]
const solda = ({ v }: Dados) => {
  const padrao = escolha(v, "padrao"), [w, h] = caber(num(v, "b_mm", 75), num(v, "d_mm", 150), 190, 190, 0.3)
  return { padrao, anel: padrao.startsWith("Anel"), livre: padrao.startsWith("Cord"), lados: CORDOES.find(([inicio]) => padrao.startsWith(inicio))?.[1] ?? (["e", "c", "b"] as Lado4[]), x: 236 - w / 2, y: 142 - h / 2, w, h }
}
const soldaFilete: Croqui = {
  desenho: (d) => {
    const { anel, livre, lados, x, y, w, h } = solda(d)
    const cantos: Record<Lado4, [Ponto, Ponto]> = { e: [[x, y], [x, y + h]], d: [[x + w, y], [x + w, y + h]], c: [[x, y], [x + w, y]], b: [[x, y + h], [x + w, y + h]] }
    const trechos = livre ? linhasDe(d.v, "cordoes").map((l): [Ponto, Ponto] => [[num(l, "x1_mm", 0), num(l, "y1_mm", 0)], [num(l, "x2_mm", 0), num(l, "y2_mm", 0)]]) : []
    const xs = trechos.flat().map((p) => p[0]), ys = trechos.flat().map((p) => p[1])
    const largo = Math.max(...xs, 1) - Math.min(...xs, 0), alto = Math.max(...ys, 1) - Math.min(...ys, 0), k = Math.min(190 / Math.max(largo, 1), 190 / Math.max(alto, 1))
    const em = ([a, b]: Ponto): Ponto => [236 + (a - Math.min(...xs, 0) - largo / 2) * k, 142 - (b - Math.min(...ys, 0) - alto / 2) * k]
    return <>
      {anel ? <><Disco c={[236, 142]} r={92} /><circle cx={236} cy={142} r={92} fill="none" stroke={COR} strokeWidth={9} /><circle cx={236} cy={142} r={92} fill="none" stroke="rgba(0,0,0,.4)" strokeWidth={9} strokeDasharray="1.6 5" strokeLinecap="butt" /><CotaH x1={144} x2={328} y={266} de={240} /></>
        : livre ? <><Caixa x={118} y={32} w={236} h={222} />{cada(trechos, ([a, b]) => <Cordao de={em(a)} ate={em(b)} />)}</>
          : <><Caixa x={x} y={y} w={w} h={h} />{cada(lados, (l) => <Cordao de={cantos[l][0]} ate={cantos[l][1]} />)}
            {lados.length > 1 && <CotaH x1={x} x2={x + w} y={y + h + 28} de={y + h} />}<CotaV x={x - 32} y1={y} y2={y + h} de={x} /></>}
      {cada([simbolos.V, simbolos.T, simbolos.N, simbolos.Mx], (s, i) => s([440, 34 + i * 38]))}
      <Caixa x={490} y={266} w={122} h={18} corte /><Caixa x={542} y={204} w={18} h={62} corte />
      <Corpo d="M560,266V240L586,266Z" cor={COR} quanto={45} e={1.8} /><Corpo d="M542,266V240L516,266Z" cor={COR} quanto={45} e={1.8} /><CotaH x1={560} x2={586} y={298} de={284} /><CotaH x1={542} x2={560} y={192} de={204} />
    </>
  },
  letras: (d) => {
    const { anel, livre, lados, x, y, w, h } = solda(d)
    return [carga("V", "vy_kN", 462, 34), carga("T", "t_kNm", 462, 72), carga("N", "n_kN", 462, 110), carga("M", "mx_kNm", 462, 148), medida("machines.word.leg", "perna_mm", 545, 298, "d"), medida("t", "t_mm", 574, 192, "e"),
      ...(anel ? [medida("D", "d_anel_mm", 236, 266)] : livre ? [] : [medida("d", "d_mm", x - 32, 142), ...(lados.length > 1 ? [medida("b", "b_mm", x + w / 2, y + h + 28)] : [])])]
  },
}

export const PARAFUSOS: Record<string, Croqui> = {
  parafuso_axial: parafusoAxial,
  rosca_arrancamento: roscaArrancamento,
  torque_aperto: torqueAperto,
  grupo_parafusos: grupoParafusos,
  "Pinos ou parafusos sob cisalhamento": pinoCisalhamento,
  pino_articulacao: pinoArticulacao,
  pino_balanco: pinoBalanco,
  pino_transversal: pinoTransversal,
  chapa_furo: chapaFuro,
  solda_filete: soldaFilete,
}
