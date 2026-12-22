/** Transmissão, freios, fuso e máquina em cima da base. */
import {
  ACO, ApoioFixo, ApoioMovel, AZUL, Barra, cada, Caixa, caixa, Centro, Chao, Circ, circulo, COR, Corpo, CotaH, CotaV, dentes, Disco, Engaste, FINO, fundo, Mola, Momento, naVolta, NoPapel,
  poligono, polar, Reta, Rosca, serie, Seta, Sextavada, TRACEJADO, Traco, Volta, type Ponto,
} from "@/components/desenho/tracos"

import { carga, comeca, limitar, medida, num, sai, type Croqui, type Dados } from "./tipos"

const acionamento: Croqui = {
  desenho: () => <>
    <Chao x1={24} x2={616} y={256} /><Barra x={184} y={147} w={38} h={20} />
    <Caixa x={40} y={102} w={148} h={110} raio={9} brilho="deitado" />{cada(serie(9), (i) => <Reta de={[62 + i * 12, 108]} ate={[62 + i * 12, 206]} cor={FINO} e={1.5} />)}
    <Caixa x={82} y={86} w={50} h={18} raio={3} /><Corpo d={poligono([[56, 212], [172, 212], [186, 255], [42, 255]])} e={1.8} />
    <Caixa x={214} y={133} w={13} h={48} cor={COR} raio={2} /><Caixa x={230} y={133} w={13} h={48} cor={COR} raio={2} /><Barra x={243} y={147} w={20} h={20} />
    <Corpo d={caixa(262, 92, 172, 132, 12)} /><Caixa x={250} y={224} w={196} h={31} raio={3} />
    <Corpo d={dentes([300, 157], 22, 13, 9)} cor={COR} e={1.7} /><Corpo d={dentes([368, 157], 45, 26, 9, Math.PI + Math.PI / 26)} cor={COR} e={1.7} />{cada([[300, 157, 6], [368, 157, 11]] as const, ([x, y, r]) => <Circ c={[x, y]} r={r} cor={COR} e={1.7} />)}
    <Barra x={434} y={142} w={56} h={30} /><Barra x={488} y={64} w={104} h={186} ponta /><Volta x={460} y={157} r={30} />
  </>,
  letras: () => [medida("P", "potencia_kW", 107, 34, "m"), medida("n", "rotacao_rpm", 107, 64), medida("i₁", "i1", 306, 34), medida("η₁", "eta1", 306, 64), medida("i₂", "i2", 392, 34), medida("η₂", "eta2", 392, 64),
    medida("J", "inercia_carga", 542, 157), carga("T_r", "torque_resistente", 556, 34, "m"), sai("T, n₂", 460, 108)],
}

/** Os dois pares de dentes em contato, no tamanho que cabe no quadro. */
const par = (z1: number, z2: number, largo: number, alto: number) => {
  const m = Math.min(largo / (z1 + z2 + 3), alto / (Math.max(z1, z2) + 3))
  return { m, r1: (m * z1) / 2, r2: (m * z2) / 2 }
}
const engrenar = ({ v }: Dados) => {
  const z1 = limitar(Math.round(num(v, "z1", 25)), 5, 400), z2 = limitar(Math.round(num(v, "z2", 81)), 5, 400), { m, r1, r2 } = par(z1, z2, 420, 292), ini = 32 + (430 - 2 * (r1 + r2)) / 2
  return { z1, z2, m, r1, r2, c1: [ini + r1, 160] as Ponto, c2: [ini + 2 * r1 + r2, 160] as Ponto }
}
const Roda = ({ c, r, z, m, giro = 0, cor }: { c: Ponto; r: number; z: number; m: number; giro?: number; cor: string }) => {
  const cubo = limitar(r * 0.2, 8, 24), furos = r > 74
  return <>
    <Corpo d={dentes(c, r, z, 2.2 * m, giro) + circulo(c, cubo * 0.62) + (furos ? naVolta(6, c, r * 0.56, 30).map((p) => circulo(p, r * 0.15)).join("") : "")} cor={cor} quanto={22} e={r > 40 ? 1.9 : 1.6} />
    <Circ c={c} r={r} cor={FINO} e={1.2} traco="11 4 2 4" />{r > 40 && <Circ c={c} r={cubo} cor={cor} e={1.5} />}
  </>
}
const engrenagem: Croqui = {
  desenho: (d) => {
    const { z1, z2, m, r1, r2, c1, c2 } = engrenar(d), x = c1[0] + r1
    return <>
      <Roda c={c2} r={r2} z={z2} m={m} giro={Math.PI + Math.PI / z2} cor={ACO} /><Roda c={c1} r={r1} z={z1} m={m} cor={COR} />
      <Seta de={[x, 160]} ate={[x, 58]} /><Seta de={[x, 160]} ate={[x - 58, 160]} /><circle cx={x} cy={160} r={3.6} fill="var(--carga)" />
      <Momento c={c1} r={Math.max(r1 * 0.5, 20)} de={-140} ate={30} cor={ACO} e={1.8} t={5} /><CotaH x1={c1[0] - r1} x2={x} y={Math.min(160 + r1 + 30, 306)} de={160 + 6} />
    </>
  },
  letras: (d) => {
    const { r1, c1, c2 } = engrenar(d), x = c1[0] + r1
    return [medida("z₁", "z1", c1[0] - r1 - 6, 160 - r1 - 6, "m"), medida("z₂", "z2", c2[0], 160), sai("F_t", x - 8, 46), sai("F_r", x - 34, 177), sai("d₁", c1[0], Math.min(160 + r1 + 30, 306), "m", "medida"),
      medida("m", "modulo_mm", 556, 44), medida("b", "largura_mm", 556, 78), medida("φ", "angulo_pressao", 556, 112), medida("ψ", "angulo_helice", 556, 146), medida("P", "potencia_kW", 556, 214), medida("n", "rotacao_rpm", 556, 248)]
  },
}

const cones = ({ v }: Dados) => {
  const g = Math.atan(num(v, "z1", 18) / Math.max(num(v, "z2", 36), 1)), R0 = Math.min(208, 178 / Math.max(Math.cos(g), 0.2), 104 / Math.max(Math.sin(g), 0.1)), b = R0 * 0.3, O: Ponto = [330, 118]
  const em = (r: number): Ponto => [O[0] - r * Math.cos(g), O[1] + r * Math.sin(g)]
  return { g, O, fora: em(R0), dentro: em(R0 - b), meio: em(R0 - b / 2), a1: R0 * Math.sin(g), b1: (R0 - b) * Math.sin(g), a2: R0 * Math.cos(g), b2: (R0 - b) * Math.cos(g) }
}
const RAIOS = serie(11).map((i) => Math.sin((((i + 0.5) / 11) * 2 - 1) * (Math.PI / 2)))
const engrenagemConica: Croqui = {
  desenho: (d) => {
    const { O: [ox, oy], fora: [fx, fy], dentro: [dx, dy], meio, a1, b1, a2, b2 } = cones(d)
    return <>
      <Barra x={44} y={oy - 17} w={fx - 44 - 30} h={34} /><Corpo d={poligono([[fx, oy - a1], [dx, oy - b1], [dx, oy + b1], [fx, oy + a1]])} cor={COR} brilho="deitado" quanto={24} />
      {cada(RAIOS, (k) => <Reta de={[fx, oy + k * a1]} ate={[dx, oy + k * b1]} cor={COR} e={1.3} />)}<Caixa x={fx - 30} y={oy - a1 * 0.62} w={30} h={a1 * 1.24} cor={COR} brilho="deitado" raio={3} />
      <Caixa x={ox - 22} y={fy + 24} w={44} h={62} brilho="em-pe" /><Corpo d={poligono([[ox - a2, fy], [ox - b2, dy], [ox + b2, dy], [ox + a2, fy]])} brilho="em-pe" quanto={24} />
      {cada(RAIOS, (k) => <Reta de={[ox + k * a2, fy]} ate={[ox + k * b2, dy]} e={1.3} />)}<Caixa x={ox - a2} y={fy} w={2 * a2} h={24} brilho="em-pe" raio={3} />
      <Centro de={[24, oy]} ate={[ox + 40, oy]} /><Centro de={[ox, oy - 40]} ate={[ox, 312]} /><Reta de={[ox, oy]} ate={[fx - 14, fy + 14 * (fy - oy) / Math.max(ox - fx, 1)]} cor={FINO} e={1.1} traco="4 4" />
      <Seta de={meio} ate={[meio[0], meio[1] - 70]} /><Seta de={meio} ate={[meio[0] - 78, meio[1]]} /><NoPapel c={meio} r={8} /><Volta x={80} y={oy} r={32} />
    </>
  },
  letras: (d) => {
    const { O: [ox, oy], fora: [fx], meio, a1, a2 } = cones(d)
    return [carga("T", "torque_Nm", 80, oy - 50, "m"), medida("z₁", "z1", Math.max(fx + 2, 60), Math.max(oy - a1 - 18, 14), "e"), medida("z₂", "z2", ox + a2 * 0.72, 118 + a1 + 46, "m"), sai("F_r", meio[0] + 10, meio[1] - 64, "e"), sai("F_a", meio[0] - 86, meio[1], "d"),
      sai("γ", ox - 44, oy + 11, "m", "medida"), medida("m", "modulo_mm", 556, 44), medida("b", "largura_mm", 556, 78), medida("φ", "angulo_pressao", 556, 112)]
  },
}

const comSemFim = ({ v }: Dados) => {
  const z2 = limitar(Math.round(num(v, "z2", 40)), 8, 200), R = 94, m = (2 * R) / z2, r = limitar((R * num(v, "d_sem_fim_mm", 60)) / Math.max(num(v, "modulo_mm", 5) * z2, 1), 18, 46)
  return { z2, R, m, r, y: 118 + R + r - m * 0.3 }
}
const semFim: Croqui = {
  desenho: (d) => {
    const { z2, R, m, r, y } = comSemFim(d), c: Ponto = [262, 118], meia = 122
    return <>
      <Roda c={c} r={R} z={z2} m={m} giro={Math.PI / 2 + Math.PI / z2} cor={ACO} />
      <Barra x={262 - meia - 62} y={y - r * 0.55} w={62} h={r * 1.1} /><Barra x={262 + meia} y={y - r * 0.55} w={100} h={r * 1.1} />
      <g transform={`rotate(-90 262 ${y})`}><Rosca x={262} y1={y - meia} y2={y + meia} r={r} passo={Math.max(Math.PI * m, 9)} /></g>
      <Centro de={[50, y]} ate={[520, y]} /><Volta x={452} y={y} r={r + 10} /><Momento c={c} r={40} de={-140} ate={30} cor={ACO} e={1.8} t={5} /><CotaV x={58} y1={y - r} y2={y + r} de={262 - meia} />
    </>
  },
  letras: (d) => {
    const { r, y } = comSemFim(d)
    return [carga("T", "torque_Nm", 516, y - r, "m"), medida("z₂", "z2", 262, 118), medida("z₁", "entradas", 262, y), medida("d₁", "d_sem_fim_mm", 58, y - r - 22, "m"), sai("λ", 400, y + r + 12, "m", "medida"),
      medida("m", "modulo_mm", 556, 44), medida("n", "rotacao_rpm", 556, 78), medida("φ", "angulo_pressao", 556, 112)]
  },
}

/** Correia ou corrente: os dois raios, a distância e os pontos em que ela sai de cada roda. */
const laco = (r1: number, r2: number, C: number) => {
  const k = Math.min(500 / Math.max(C + r1 + r2, 1e-6), 232 / Math.max(2 * r1, 2 * r2)), cresce = Math.max(1, 15 / Math.max(Math.min(r1, r2) * k, 1e-6)), y = 150
  // Roda pequena demais para se ver: as duas crescem juntas, e a distância fica.
  const [a, b, c] = [Math.min(r1 * k * cresce, 112), Math.min(r2 * k * cresce, 112), C * k], ini = 320 - (a + b + c) / 2 + a
  const s = limitar((b - a) / Math.max(c, 1), -0.98, 0.98), q = Math.sqrt(1 - s * s), c1: Ponto = [ini, y], c2: Ponto = [ini + c, y]
  const em = ([x, h]: Ponto, r: number, lado: 1 | -1): Ponto => [x - r * s, h + lado * r * q]
  const p = { cima1: em(c1, a, -1), cima2: em(c2, b, -1), baixo1: em(c1, a, 1), baixo2: em(c2, b, 1) }
  const t = ([x, h]: Ponto) => `${x.toFixed(1)},${h.toFixed(1)}`
  return { a, b, c1, c2, p, d: `M${t(p.cima1)}L${t(p.cima2)}A${b},${b} 0 ${b > a ? 1 : 0} 1 ${t(p.baixo2)}L${t(p.baixo1)}A${a},${a} 0 ${a > b ? 1 : 0} 1 ${t(p.cima1)}Z` }
}
const forcasDoLaco = ({ p }: ReturnType<typeof laco>) => cada([[p.cima1, p.cima2, 0.36, 0.62], [p.baixo2, p.baixo1, 0.38, 0.64]] as const, ([a, b, i, f]) => {
  const em = (k: number): Ponto => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
  return <Seta de={em(i)} ate={em(f)} e={2.4} />
})
const daCorreia = ({ v }: Dados) => laco(num(v, "d_mm", 150) / 2, num(v, "D_mm", 450) / 2, num(v, "C_mm", 800))
const correia: Croqui = {
  desenho: (d) => {
    const l = daCorreia(d), { a, b, c1, c2 } = l
    return <>
      {cada([[c1, a, COR], [c2, b, ACO]] as const, ([c, r, cor]) => <><Corpo d={circulo(c, r) + (r > 54 ? naVolta(5, c, r * 0.56, -90).map((p) => circulo(p, r * 0.19)).join("") : "")} cor={cor} quanto={22} /><Circ c={c} r={r * 0.86} cor={cor} e={1.2} /><Disco c={c} r={Math.max(r * 0.2, 6)} cor={cor} e={1.6} /></>)}
      <path d={l.d} fill="none" stroke={fundo(COR, 100)} strokeWidth={7} strokeLinejoin="round" /><path d={l.d} fill="none" stroke="rgba(0,0,0,.35)" strokeWidth={2} />
      {forcasDoLaco(l)}<Momento c={c1} r={Math.max(a * 0.55, 13)} de={-130} ate={50} cor={ACO} e={1.8} t={5} /><CotaH x1={c1[0]} x2={c2[0]} y={292} de={[c1[1] + 8, c2[1] + 8]} />
    </>
  },
  letras: (d) => {
    const { a, b, c1, c2, p } = daCorreia(d), meio = (p.cima1[0] + p.cima2[0]) / 2
    return [medida("d", "d_mm", c1[0], c1[1] + a + 22), medida("D", "D_mm", c2[0], c2[1] - b * 0.05), medida("C", "C_mm", (c1[0] + c2[0]) / 2, 292), sai("F₁", meio, (p.cima1[1] + p.cima2[1]) / 2 - 16), sai("F₂", meio, (p.baixo1[1] + p.baixo2[1]) / 2 + 17),
      medida("n", "rotacao_rpm", c1[0] - 4, c1[1] - a - 24), medida("machines.word.belts", "correias", 34, 262, "e")]
  },
}
const daCorrente = ({ v }: Dados) => {
  const p = num(v, "passo_mm", 25.4), z1 = limitar(Math.round(num(v, "z1", 19)), 6, 200), z2 = limitar(Math.round(num(v, "z2", 57)), 6, 200), raio = (z: number) => p / (2 * Math.sin(Math.PI / z))
  return { z1, z2, ...laco(raio(z1), raio(z2), num(v, "C_mm", 1016)) }
}
const corrente: Croqui = {
  desenho: (d) => {
    const l = daCorrente(d), { a, b, c1, c2, z1, z2 } = l
    return <>
      {cada([[c1, a, z1, COR], [c2, b, z2, ACO]] as const, ([c, r, z, cor]) => <Roda c={c} r={r - 1} z={z} m={limitar((2 * r) / z, 1.6, 6)} cor={cor} />)}
      <path d={l.d} fill="none" stroke={COR} strokeWidth={8} strokeDasharray="7 3.4" strokeLinecap="butt" /><path d={l.d} fill="none" stroke="var(--papel,var(--panel))" strokeWidth={2.4} strokeDasharray="0.1 10.3" strokeDashoffset={-3.5} strokeLinecap="round" />
      <Seta de={[l.p.cima1[0] + (l.p.cima2[0] - l.p.cima1[0]) * 0.4, l.p.cima1[1] + (l.p.cima2[1] - l.p.cima1[1]) * 0.4 - 18]} ate={[l.p.cima1[0] + (l.p.cima2[0] - l.p.cima1[0]) * 0.7, l.p.cima1[1] + (l.p.cima2[1] - l.p.cima1[1]) * 0.7 - 18]} />
      <Momento c={c1} r={Math.max(a * 0.5, 12)} de={-130} ate={50} cor={ACO} e={1.8} t={5} /><CotaH x1={c1[0]} x2={c2[0]} y={292} de={[c1[1] + 8, c2[1] + 8]} />
    </>
  },
  letras: (d) => {
    const { a, c1, c2, p } = daCorrente(d)
    return [medida("z₁", "z1", c1[0], c1[1] + a + 24), medida("z₂", "z2", c2[0], c2[1]), medida("C", "C_mm", (c1[0] + c2[0]) / 2, 292), sai("F_t", p.cima1[0] + (p.cima2[0] - p.cima1[0]) * 0.55, p.cima1[1] + (p.cima2[1] - p.cima1[1]) * 0.55 - 36),
      medida("p", "passo_mm", (p.baixo1[0] + p.baixo2[0]) / 2, (p.baixo1[1] + p.baixo2[1]) / 2 + 26), medida("n", "rotacao_rpm", c1[0], c1[1] - a - 26)]
  },
}

const acoplamento: Croqui = {
  desenho: ({ v }) => {
    const n = limitar(Math.round(num(v, "parafusos", 8)), 2, 24), R = 112, e = 27, rp = 80
    return <>
      <Barra x={28} y={130} w={150} h={60} /><Barra x={306} y={130} w={120} h={60} />
      <Caixa x={130} y={104} w={76} h={112} brilho="deitado" raio={3} /><Caixa x={280} y={104} w={76} h={112} brilho="deitado" raio={3} />
      <Caixa x={243 - e - 9} y={160 - R} w={e + 9} h={2 * R} brilho="deitado" raio={3} /><Caixa x={243} y={160 - R} w={e + 9} h={2 * R} brilho="deitado" raio={3} />
      {cada([-1, 1], (s) => <><Caixa x={190} y={160 + s * rp - 6} w={106} h={12} cor={COR} brilho="deitado" quanto={30} /><Caixa x={194} y={160 + s * rp - 12} w={13} h={24} cor={COR} raio={2} /><Caixa x={279} y={160 + s * rp - 12} w={13} h={24} cor={COR} raio={2} /></>)}
      <Centro de={[14, 160]} ate={[440, 160]} /><Volta x={72} y={160} r={46} /><CotaH x1={243} x2={279} y={30} de={160 - R} />
      <Disco c={[540, 160]} r={78} /><Circ c={[540, 160]} r={56} cor={FINO} e={1.2} traco="11 4 2 4" />{cada(naVolta(n, [540, 160], 56, -90), (p) => <Disco c={p} r={limitar(130 / n, 4, 9)} cor={COR} brilho="esfera" e={1.6} />)}<Disco c={[540, 160]} r={22} />
      <CotaH x1={484} x2={596} y={262} de={160} />
    </>
  },
  letras: () => [carga("T", "torque_Nm", 72, 96, "m"), medida("t", "espessura_mm", 290, 30, "e"), medida("d", "d_parafuso_mm", 243, 296, "m"), medida("D", "circulo_mm", 540, 262), medida("n", "parafusos", 540, 60)],
}

const embreagem: Croqui = {
  desenho: ({ v }) => {
    const R = 122, r = limitar((R * num(v, "D_int_mm", 240)) / Math.max(num(v, "D_ext_mm", 400), 1), 30, 108), pares = limitar(Math.round(num(v, "pares", 2)), 1, 8), passo = Math.min(24, 118 / pares), ini = 488 - (pares * passo) / 2, c: Ponto = [186, 160]
    return <>
      <Disco c={c} r={R + 8} quanto={12} /><Disco c={c} r={R} furo={r} cor={COR} quanto={28} corte /><Disco c={c} r={Math.max(r - 12, 16)} quanto={20} /><Disco c={c} r={14} brilho="esfera" />
      <Centro de={[186, 18]} ate={[186, 302]} /><Momento c={c} r={Math.max(r - 26, 22)} de={-150} ate={40} /><CotaV x={36} y1={160 - R} y2={160 + R} de={[180, 180]} />
      <Barra x={376} y={144} w={228} h={32} />
      {cada(serie(pares + 1), (i) => <Caixa x={ini + i * passo - passo * 0.3} y={160 - R + (i % 2 ? 10 : 0)} w={passo * 0.6} h={2 * R - (i % 2 ? 20 : 0)} brilho="em-pe" e={1.7} raio={2} />)}
      {cada(serie(pares), (i) => cada([-1, 1], (s) => <Caixa x={ini + i * passo + passo * 0.3} y={160 + s * ((R + r) / 2) - (R - r) / 2} w={passo * 0.4} h={R - r} cor={COR} quanto={50} e={1.3} brilho={null} />))}
      {cada([-1, 1], (s) => <Seta de={[ini - passo * 0.3 - 58, 160 + s * (R + r) / 2]} ate={[ini - passo * 0.3 - 4, 160 + s * (R + r) / 2]} />)}
    </>
  },
  letras: ({ v }) => {
    const R = 122, r = limitar((R * num(v, "D_int_mm", 240)) / Math.max(num(v, "D_ext_mm", 400), 1), 30, 108)
    return [carga("T", "torque_Nm", 186, 160, "m"), carga("F", "forca_kN", 386, 160 - (R + r) / 2 - 22, "m"), medida("D", "D_ext_mm", 36, 160), medida("d", "D_int_mm", 186, 160 + r + 2), medida("machines.word.pairs", "pares", 578, 34)]
  },
}

const cinta = ({ v }: Dados) => {
  const abraco = limitar(num(v, "angulo_graus", 270), 60, 340), vao = 360 - abraco, c: Ponto = [230, 128], R = 94
  return { c, R, vao, a: polar(c, R + 6, 90 + vao / 2), b: polar(c, R + 6, 90 - vao / 2), abraco }
}
const freioCinta: Croqui = {
  desenho: (d) => {
    const { c, R, a, b, abraco } = cinta(d), pino = Math.min(a[0], c[0] - 34), ponto = Math.max(b[0], c[0] + 34)
    return <>
      <Disco c={c} r={R} brilho="luz" quanto={24} /><Circ c={c} r={R * 0.82} cor={FINO} e={1.3} /><Disco c={c} r={18} brilho="esfera" />
      <path d={`M${pino},276L${a[0]},${a[1]}A${R + 6},${R + 6} 0 ${abraco > 180 ? 1 : 0} 1 ${b[0]},${b[1]}L${ponto},276`} fill="none" stroke={COR} strokeWidth={8} /><path d={`M${a[0]},${a[1]}A${R + 6},${R + 6} 0 ${abraco > 180 ? 1 : 0} 1 ${b[0]},${b[1]}`} fill="none" stroke="rgba(0,0,0,.3)" strokeWidth={2} />
      <Caixa x={pino - 12} y={270} w={602 - pino} h={14} raio={7} brilho="deitado" /><Disco c={[pino, 277]} r={8} cor={COR} brilho="esfera" /><Disco c={[ponto, 277]} r={8} cor={COR} brilho="esfera" />
      <Momento c={c} r={52} de={-150} ate={40} /><Seta de={[576, 208]} ate={[576, 266]} /><CotaH x1={pino} x2={576} y={306} de={286} /><CotaH x1={pino} x2={ponto} y={250} />
    </>
  },
  letras: (d) => {
    const { c, a, b } = cinta(d), pino = Math.min(a[0], c[0] - 34), ponto = Math.max(b[0], c[0] + 34)
    return [carga("T", "torque_Nm", 230, 128 - 34, "m"), medida("D", "D_mm", 230, 150), sai("P₁", pino - 18, 222), sai("P₂", ponto + 20, 222), sai("F", 576, 194), medida("a", "a_mm", (ponto + 576) / 2 + 24, 306), medida("c", "c_mm", (pino + ponto) / 2, 250),
      medida("θ", "angulo_graus", 386, 48, "m"), medida("b", "b_mm", 470, 48), medida("t", "t_mm", 552, 48), medida("μ", "atrito", 386, 82)]
  },
}

const parafusoPotencia: Croqui = {
  desenho: ({ v }) => {
    const n = limitar(num(v, "filetes", 8), 2, 14), passo = limitar(96 / n, 8, 20), h = n * passo
    return <>
      <Rosca x={220} y1={58} y2={312} r={36} passo={passo * 1.0} /><Caixa x={126} y={150} w={58} h={h} corte /><Caixa x={256} y={150} w={58} h={h} corte /><Caixa x={96} y={150 + h} w={92} h={14} corte /><Caixa x={252} y={150 + h} w={92} h={14} corte />
      <Caixa x={160} y={38} w={120} h={22} cor={COR} raio={4} brilho="em-pe" /><Centro de={[220, 26]} ate={[220, 318]} /><Seta de={[220, 0]} ate={[220, 36]} />
      <g transform="rotate(90 220 106)"><Volta x={220} y={106} r={56} /></g>
      <CotaV x={348} y1={150} y2={150 + h} de={314} /><CotaV x={294} y1={74} y2={74 + passo} de={256} /><CotaH x1={184} x2={256} y={296} /><CotaV x={468} y1={58} y2={312} de={280} />
    </>
  },
  letras: ({ v }) => {
    const n = limitar(num(v, "filetes", 8), 2, 14), passo = limitar(96 / n, 8, 20), h = n * passo
    return [carga("F", "forca_kN", 236, 14), sai("T", 142, 106, "d"), medida("machines.word.threads", "filetes", 362, 150 + h / 2, "e"), medida("p", "passo_mm", 312, 74 + passo / 2, "e"), medida("d", "d_mm", 220, 296), medida("L", "comprimento_mm", 468, 112), medida("d_c", "d_colar_mm", 150, 49, "d"), medida("n", "rotacao_rpm", 556, 48)]
  },
}

const desbalanceamento: Croqui = {
  desenho: ({ v }) => {
    const molas = !comeca(v, "apoio", "Direto"), c: Ponto = [262, 104]
    return <>
      <Disco c={c} r={74} brilho="luz" quanto={24} /><Circ c={c} r={60} cor={FINO} e={1.2} /><Disco c={c} r={13} brilho="esfera" /><Disco c={[302, 72]} r={15} cor={COR} brilho="esfera" quanto={44} /><Reta de={c} ate={[302, 72]} cor={FINO} e={1.2} traco="4 4" />
      <Seta de={[314, 62]} ate={[368, 20]} /><Momento c={c} r={42} de={100} ate={250} cor={ACO} e={1.8} t={5} />
      <Corpo d={poligono([[214, 160], [310, 160], [328, 196], [196, 196]])} /><Caixa x={136} y={196} w={252} h={18} raio={3} />
      {molas ? <>{cada([164, 360], (x) => <Mola x={x} y1={218} y2={272} r={17} voltas={4} fio={5} />)}<Reta de={[262, 214]} ate={[262, 236]} e={3} /><Caixa x={246} y={240} w={32} h={34} cor={ACO} raio={2} /><Reta de={[250, 236]} ate={[274, 236]} e={3} /></> : <Caixa x={120} y={216} w={284} h={58} corte />}
      <Chao x1={96} x2={428} y={276} /><Seta de={[440, 170]} ate={[440, 212]} cor={AZUL} /><Seta de={[440, 212]} ate={[440, 168]} cor={AZUL} />
    </>
  },
  letras: ({ v }) => [medida("n", "rotacao_rpm", 150, 60, "m"), sai("m·e·ω²", 376, 16, "e"), medida("M", "massa_total_kg", 262, 205), medida("v", "v_adm_mm_s", 456, 190, "e"), medida("ζ", "amortecimento", 556, 262),
    ...(comeca(v, "apoio", "Direto") ? [medida("f_n", "fn_estrutura_Hz", 262, 246)] : [medida("δ", "deflexao_mm", 92, 246, "d")]),
    ...(comeca(v, "modo", "Massa") ? [medida("m", "massa_excentrica_kg", 380, 72, "e"), medida("e", "raio_mm", 380, 104, "e")] : [medida("m", "massa_rotor_kg", 380, 88, "e")])],
}

const baseMaquina: Croqui = {
  desenho: () => <>
    <Caixa x={70} y={216} w={440} h={66} corte cor={FINO} />{cada([140, 440], (x) => <><Traco d={`M${x},176V262q0,9 ${x < 300 ? 12 : -12},9`} cor={COR} e={6} /><Sextavada x={x} y={176} w={26} h={15} /></>)}
    <Caixa x={112} y={194} w={356} h={22} raio={3} />{cada([140, 440], (x) => <Sextavada x={x} y={180} w={26} h={14} />)}
    <Corpo d={poligono([[208, 172], [372, 172], [392, 194], [188, 194]])} /><Caixa x={186} y={62} w={208} h={112} raio={14} brilho="deitado" />{cada(serie(10), (i) => <Reta de={[204 + i * 12, 68]} ate={[204 + i * 12, 168]} cor={FINO} e={1.4} />)}
    <Disco c={[350, 118]} r={30} /><Disco c={[350, 118]} r={9} brilho="esfera" /><Seta de={[104, 118]} ate={[182, 118]} /><Momento c={[350, 118]} r={42} de={-130} ate={40} /><Seta de={[290, 8]} ate={[290, 58]} />
    <CotaH x1={140} x2={440} y={302} de={270} /><CotaV x={542} y1={118} y2={216} de={[396, 512]} />
  </>,
  letras: () => [carga("F_h", "fh_x_kN", 92, 96, "m"), carga("T", "torque_Nm", 404, 60, "e"), carga("W", "peso_kN", 306, 22), medida("ℓ_x", "lx_mm", 290, 302), medida("h", "altura_mm", 542, 160), medida("ℓ_y", "ly_mm", 542, 302)],
}

const disco = ({ v }: Dados) => {
  const D = Math.max(num(v, "D_ext_mm", 800), 1), R = 122
  return { R, r: limitar((R * num(v, "D_int_mm", 100)) / D, 8, 104), t: limitar((2 * R * num(v, "t_mm", 60)) / D, 16, 120) }
}
const discoGirante: Croqui = {
  desenho: (d) => {
    const { R, r, t } = disco(d), c: Ponto = [186, 160], x = 452
    return <>
      <Disco c={c} r={R} furo={r} quanto={24} /><Circ c={c} r={R * 0.88} cor={FINO} e={1.2} /><Centro de={[186, 22]} ate={[186, 298]} /><Centro de={[48, 160]} ate={[324, 160]} /><Momento c={c} r={R * 0.62} de={-160} ate={-20} e={3} />
      {cada([-1, 1], (s) => <Caixa x={x - t / 2} y={s < 0 ? 160 - R : 160 + r} w={t} h={R - r} cor={COR} corte />)}<Reta de={[x - t / 2, 160 - r]} ate={[x - t / 2, 160 + r]} cor={COR} e={1.6} /><Reta de={[x + t / 2, 160 - r]} ate={[x + t / 2, 160 + r]} cor={COR} e={1.6} />
      <Centro de={[x - t / 2 - 40, 160]} ate={[x + t / 2 + 34, 160]} /><CotaV x={x + t / 2 + 58} y1={160 - R} y2={160 + R} de={x + t / 2} /><CotaV x={x - t / 2 - 34} y1={160 - r} y2={160 + r} de={x - t / 2} /><CotaH x1={x - t / 2} x2={x + t / 2} y={304} de={160 + R} />
    </>
  },
  letras: (d) => {
    const { R, r, t } = disco(d)
    return [carga("ω", "rotacao_rpm", 186, 160 - R * 0.62 + 2, "m"), medida("D_e", "D_ext_mm", 452 + t / 2 + 58, 160), medida("D_i", "D_int_mm", 452 - t / 2 - 34, 160 - r - 20), medida("t", "t_mm", 452, 304)]
  },
}

const impacto: Croqui = {
  desenho: ({ v }) => {
    if (comeca(v, "modo", "Batida")) {
      return <>
        <Chao x1={40} x2={560} y={232} /><Caixa x={90} y={150} w={120} h={66} cor={COR} raio={5} />{cada([118, 182], (x) => <Disco c={[x, 222]} r={9} e={1.7} />)}<Seta de={[214, 130]} ate={[292, 130]} />
        {comeca(v, "peca", "Mola") ? <><g transform="rotate(-90 420 183)"><Mola x={420} y1={110} y2={256} r={24} voltas={6} fio={7} cor={ACO} /></g><Caixa x={338} y={150} w={10} h={66} /></> : <Barra x={340} y={164} w={168} h={38} />}
        <Engaste x={510} y1={92} y2={230} lado={1} />
      </>
    }
    if (comeca(v, "peca", "Barra")) {
      return <>
        <g transform="rotate(180 300 34)"><Chao x1={210} x2={390} y={34} /></g><Caixa x={286} y={34} w={28} h={232} brilho="em-pe" /><Caixa x={246} y={266} w={108} h={18} raio={3} />
        {cada([-1, 1], (s) => <Caixa x={s < 0 ? 232 : 318} y={92} w={50} h={54} cor={COR} raio={3} />)}<Seta de={[257, 152]} ate={[257, 206]} /><Seta de={[343, 152]} ate={[343, 206]} /><CotaV x={404} y1={146} y2={266} de={[368, 354]} /><CotaV x={192} y1={34} y2={266} de={[210, 246]} />
      </>
    }
    if (comeca(v, "peca", "Mola")) {
      return <>
        <Chao x1={210} x2={390} y={290} /><Mola x={300} y1={196} y2={286} r={38} voltas={5} fio={9} cor={ACO} /><Caixa x={246} y={184} w={108} h={10} raio={3} /><Caixa x={246} y={40} w={108} h={58} cor={COR} raio={4} /><Seta de={[300, 104]} ate={[300, 150]} /><CotaV x={404} y1={98} y2={184} de={354} />
      </>
    }
    const balanco = comeca(v, "peca", "Viga em"), x = balanco ? 452 : 300
    return <>
      <Traco d={balanco ? "M130,212C260,212 380,226 500,262" : "M110,212Q300,286 490,212"} cor={AZUL} traco={TRACEJADO} e={2} />
      <Caixa x={balanco ? 128 : 100} y={200} w={balanco ? 372 : 400} h={22} brilho="deitado" />{balanco ? <Engaste x={128} y1={150} y2={272} /> : <><ApoioFixo em={[112, 222]} /><ApoioMovel em={[488, 222]} /></>}
      <Caixa x={x - 52} y={42} w={104} h={58} cor={COR} raio={4} /><Seta de={[x, 106]} ate={[x, 152]} /><CotaV x={x + 84} y1={100} y2={200} de={x + 52} /><CotaH x1={balanco ? 128 : 112} x2={balanco ? 500 : 488} y={288} de={balanco ? [272, 224] : [246, 246]} />
    </>
  },
  letras: ({ v }) => {
    if (comeca(v, "modo", "Batida")) return [carga("W", "peso_kN", 150, 183, "m"), carga("v", "velocidade_m_s", 252, 108, "m"), ...(comeca(v, "peca", "Mola") ? [medida("k", "k_N_mm", 420, 126)] : [medida("L", "l_mm", 424, 140)])]
    if (comeca(v, "peca", "Barra")) return [carga("W", "peso_kN", 376, 112, "e"), medida("h", "altura_mm", 404, 206), medida("L", "l_mm", 192, 150), medida("A", "area_mm2", 300, 236)]
    if (comeca(v, "peca", "Mola")) return [carga("W", "peso_kN", 300, 69, "m"), medida("h", "altura_mm", 404, 141), medida("k", "k_N_mm", 352, 244, "e")]
    const x = comeca(v, "peca", "Viga em") ? 452 : 300
    return [carga("W", "peso_kN", x, 71, "m"), medida("h", "altura_mm", x + 84, 150), medida("L", "l_mm", 300, 288)]
  },
}

export const TRANSMISSAO: Record<string, Croqui> = {
  acionamento, engrenagem, engrenagem_conica: engrenagemConica, sem_fim: semFim, correia, corrente, acoplamento, embreagem_disco: embreagem, freio_cinta: freioCinta,
  parafuso_potencia: parafusoPotencia, desbalanceamento, base_maquina: baseMaquina, disco_girante: discoGirante, impacto,
}
