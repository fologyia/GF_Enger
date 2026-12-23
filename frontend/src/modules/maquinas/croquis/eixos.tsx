/** Eixos, chavetas, ajustes, mancais e contato. */
import {
  ACO, Avaliado, Barra, cada, Caixa, Centro, Chamada, Circ, COR, Corpo, CotaH, CotaV, Disco, FINO, fundo, MancalEmCorte, Momento, naVolta, PAPEL, Reta, serie, Seta, Traco,
  Volta, type Ponto,
} from "@/components/desenho/tracos"

import { carga, comeca, limitar, medida, num, sai, type Croqui, type Dados, type Letra } from "./tipos"

/** As cargas ligadas, os mancais e a escala do eixo inteiro. */
const eixoInteiro = ({ v }: Dados) => {
  const a = num(v, "xa_mm", 50), b = num(v, "xb_mm", 450)
  const cargas = [1, 2, 3, 4].filter((i) => v[`f${i}_ativa`] === true || (v[`f${i}_ativa`] === undefined && i < 3)).map((i) => ({ i, x: num(v, `f${i}_x_mm`, 150), fy: num(v, `f${i}_fy_kN`, 0), t: num(v, `f${i}_torque_Nm`, 0) }))
  const todos = [0, a, b, ...cargas.map((c) => c.x)], ini = Math.min(...todos), fim = Math.max(...todos), vao = Math.max(fim - ini, 1) * 1.06
  return { a, b, cargas, em: (x: number) => 84 + ((x - ini) / vao) * 500 }
}
const eixoTransmissao: Croqui = {
  desenho: (d) => {
    const { a, b, cargas, em } = eixoInteiro(d)
    return <>
      <Barra x={66} y={132} w={524} h={28} ponta /><Centro de={[44, 146]} ate={[622, 146]} />
      {cada([a, b], (x) => <><MancalEmCorte x={em(x)} y={146} raio={14} rolo={comeca(d.v, x === a ? "mancal_a" : "mancal_b", "Rolos")} /><Reta de={[em(x), 194]} ate={[em(x), 236]} cor={FINO} e={1.1} traco="4 4" /></>)}
      {cada(cargas, ({ x, fy, t }) => <>
        <Caixa x={em(x) - 13} y={92} w={26} h={108} cor={COR} brilho="em-pe" raio={2} /><Reta de={[em(x), 202]} ate={[em(x), 268]} cor={FINO} e={1.1} traco="4 4" />
        {fy !== 0 && <Seta de={[em(x), fy > 0 ? 88 : 44]} ate={[em(x), fy > 0 ? 44 : 90]} />}{t !== 0 && <Volta x={em(x) + 26} y={146} r={34} sentido={t > 0 ? 1 : -1} />}
      </>)}
      <CotaV x={40} y1={132} y2={160} de={66} />
    </>
  },
  letras: (d) => {
    const { a, b, cargas, em } = eixoInteiro(d), indice = ["", "₁", "₂", "₃", "₄"]
    return [medida("x_A", "xa_mm", em(a), 246), medida("x_B", "xb_mm", em(b), 246), sai("A", em(a) - 24, 104, "m", "medida"), sai("B", em(b) - 24, 104, "m", "medida"), medida("d", "d_mm", 30, 184, "e"),
      ...cargas.flatMap(({ i, x }): Letra[] => {
        // Quem cai perto de outra carga ou de um mancal desce um degrau.
        const antes = cargas.filter((c) => c.i < i && Math.abs(em(c.x) - em(x)) < 96).length, sobe = antes * 27
        return [carga(`F${indice[i]}`, `f${i}_fy_kN`, em(x), 24 + sobe, "m"), carga(`T${indice[i]}`, `f${i}_torque_Nm`, em(x) + (antes ? 0 : 50), antes ? 218 + sobe : 84, "m"), medida(`x${indice[i]}`, `f${i}_x_mm`, em(x), antes ? 306 : 279, "m")]
      })]
  },
}

const comEntalhe = ({ v }: Dados) => {
  const tipo = ["Ressalto", "Rasgo", "Canal", "Furo", "Cubo"].find((t) => comeca(v, "entalhe", t)) ?? "Liso", D = num(v, "D_mm", 70), dd = num(v, "d_mm", 50)
  const R = 84, r = tipo === "Ressalto" ? limitar((R * dd) / Math.max(D, 1), 34, 78) : 62
  return { tipo, R, r, raio: limitar((num(v, "r_mm", 3) / Math.max(D, 1)) * 2 * R, 5, Math.max(R - r, 5.5)) }
}
const eixoSecao: Croqui = {
  desenho: (d) => {
    const { tipo, R, r, raio } = comEntalhe(d), y = 158, cima = y - r, baixo = y + r
    return <>
      {tipo === "Ressalto"
        ? <Corpo brilho="deitado" d={`M96,${cima}H${320 - raio}A${raio},${raio} 0 0 0 320,${cima - raio}V${y - R}H540V${y + R}H320V${baixo + raio}A${raio},${raio} 0 0 0 ${320 - raio},${baixo}H96Z`} />
        : tipo === "Canal" ? <Corpo brilho="deitado" d={`M96,${cima}H308V${cima + 14}H332V${cima}H540V${baixo}H332V${baixo - 14}H308V${baixo}H96Z`} />
          : <Caixa x={96} y={cima} w={444} h={2 * r} brilho="deitado" />}
      {tipo === "Rasgo" && <Caixa x={236} y={y - 15} w={168} h={30} raio={15} cor={COR} brilho={null} />}
      {tipo === "Furo" && <Disco c={[320, y]} r={15} cor={COR} brilho={null} />}
      {tipo === "Cubo" && cada([cima - 40, baixo], (h) => <Caixa x={240} y={h} w={160} h={40} cor={COR} corte />)}
      <Centro de={[66, y]} ate={[572, y]} />
      <Momento c={[96, y]} r={46} de={118} ate={242} /><Momento c={[540, y]} r={46} de={62} ate={-62} />
      <Avaliado c={tipo === "Ressalto" ? [320 - raio * 0.7, cima - raio * 0.3] : tipo === "Cubo" ? [240, cima] : tipo === "Canal" ? [308, cima + 14] : tipo === "Furo" ? [320, y - 15] : tipo === "Rasgo" ? [236, y] : [320, cima]} />
      {tipo === "Ressalto" && <><Chamada de={[262, 38]} ate={[314 - raio * 0.6, cima - raio * 0.45]} /><CotaV x={500} y1={y - R} y2={y + R} /></>}<CotaV x={186} y1={cima} y2={baixo} />
      <Volta x={432} y={y} r={(tipo === "Ressalto" ? R : r) + 12} />
    </>
  },
  letras: (d) => {
    const { tipo, R, r } = comEntalhe(d)
    return [carga("M", "ma_Nm", 60, 84, "m"), carga("T", "tm_Nm", 432, 158 - (tipo === "Ressalto" ? R : r) - 28, "m"), medida("d", "d_mm", 186, 158),
      ...(tipo === "Ressalto" ? [medida("D", "D_mm", 500, 158), medida("r", "r_mm", 258, 32, "d")] : [])]
  },
}

const eixoCheio = (furo: boolean): Croqui => ({
  desenho: ({ v }) => {
    const d = furo ? num(v, "de_mm", 40) : 1, r = 56, ri = furo ? limitar((r * num(v, "di_mm", 25)) / Math.max(d, 1e-6), 10, 50) : 0, puxa = num(v, "forca_kN", 0) >= 0
    return <>
      <Barra x={150} y={156 - r} w={320} h={2 * r} ponta />
      {furo && <><ellipse cx={470} cy={156} rx={ri * 0.27} ry={ri} fill={PAPEL} stroke={ACO} strokeWidth={2} />{cada([-1, 1], (s) => <Reta de={[152, 156 + s * ri]} ate={[468, 156 + s * ri]} cor={FINO} e={1.3} traco="6 5" />)}</>}
      <Centro de={[118, 156]} ate={[520, 156]} /><Seta de={puxa ? [146, 156] : [84, 156]} ate={puxa ? [84, 156] : [146, 156]} />
      <Volta x={300} y={156} r={r + 14} /><Momento c={[486, 156]} r={74} de={-52} ate={52} /><Seta de={[404, 42]} ate={[404, 96]} /><CotaV x={196} y1={156 - r} y2={156 + r} />
      {furo && <Chamada de={[540, 262]} ate={[472, 156 + ri * 0.8]} />}
    </>
  },
  letras: () => [carga("F", "forca_kN", 96, 130, "m"), carga("T", "torque_Nm", 300, 66, "m"), carga("M", "momento_Nm", 576, 156, "m"), carga("V", "cortante_kN", 404, 28, "m"),
    furo ? medida("d_e", "de_mm", 196, 156) : medida("d", "d_mm", 196, 156), ...(furo ? [medida("d_i", "di_mm", 546, 270, "e")] : [])],
})

const naChaveta = ({ v }: Dados) => {
  const d = Math.max(num(v, "d_mm", 50), 1), k = 140 / d, informar = comeca(v, "dimensoes", "Informar")
  const b = informar ? num(v, "b_mm", 14) : d * 0.28, h = informar ? num(v, "h_mm", 9) : d * 0.18, t1 = informar ? num(v, "t1_mm", 5.5) : h * 0.6
  return { w: limitar(b * k, 18, 70), h: limitar(h * k, 12, 56), t: limitar(t1 * k, 6, 40), informar }
}
const chaveta: Croqui = {
  desenho: (d) => {
    const { w, h, t } = naChaveta(d), c: Ponto = [196, 170], topo = 100 + t - h, redonda = !comeca(d.v, "pontas", "Ret")
    return <>
      <Disco c={c} r={118} furo={70} corte /><Disco c={c} r={70} /><Caixa x={196 - w / 2} y={topo} w={w} h={h} cor={COR} quanto={34} raio={1.5} />
      <Momento c={c} r={42} de={-150} ate={40} /><Seta de={[196 - w / 2 - 44, topo + h * 0.34]} ate={[196 - w / 2 - 3, topo + h * 0.34]} />
      <CotaH x1={196 - w / 2} x2={196 + w / 2} y={30} de={topo} /><CotaV x={196 + w / 2 + 30} y1={topo} y2={topo + h} de={196 + w / 2} />
      <Barra x={366} y={110} w={240} h={120} /><Caixa x={418} y={170 - w / 2} w={136} h={w} cor={COR} quanto={30} raio={redonda ? w / 2 : 1.5} brilho="deitado" />
      <Centro de={[350, 170]} ate={[624, 170]} /><CotaH x1={418} x2={554} y={262} de={170 + w / 2} />
    </>
  },
  letras: (d) => {
    const { w, h, t, informar } = naChaveta(d), topo = 100 + t - h, dim = (l: string, campo: string, x: number, y: number, lado: "e" | "m") => (informar ? medida(l, campo, x, y, lado) : sai(l, x, y, lado, "medida"))
    return [carga("T", "torque_Nm", 196, 186, "m"), medida("d", "d_mm", 196, 250), sai("F", 196 - w / 2 - 56, topo + h * 0.34, "d"), dim("b", "b_mm", 196, 30, "m"), dim("h", "h_mm", 196 + w / 2 + 42, topo + h / 2, "e"), medida("L", "comprimento_mm", 486, 262)]
  },
}

const prensado = ({ v }: Dados) => {
  const D = Math.max(num(v, "D_cubo_mm", 140), 1), R = 116
  return { R, r: limitar((R * num(v, "d_mm", 80)) / D, 30, 98), furo: num(v, "d_furo_mm", 0) > 0 ? limitar((R * num(v, "d_furo_mm", 0)) / D, 8, 80) : 0 }
}
const ajustePrensado: Croqui = {
  desenho: (d) => {
    const { R, r, furo } = prensado(d), y = 148
    return <>
      <Barra x={96} y={y - r} w={416} h={2 * r} />{furo > 0 && cada([-1, 1], (s) => <Reta de={[98, y + s * furo]} ate={[510, y + s * furo]} cor={FINO} e={1.4} traco="6 5" />)}
      {cada([y - R, y + r], (h) => <Caixa x={196} y={h} w={216} h={R - r} cor={COR} corte />)}
      <Centro de={[70, y]} ate={[540, y]} />
      {cada(serie(5), (i) => cada([-1, 1], (s) => <Seta de={[228 + i * 38, y + s * (r - 24)]} ate={[228 + i * 38, y + s * (r - 2)]} e={1.6} t={4.4} />))}
      <CotaH x1={196} x2={412} y={y + R + 26} de={y + R} /><CotaV x={568} y1={y - R} y2={y + R} de={412} /><CotaV x={132} y1={y - r} y2={y + r} /><Volta x={466} y={y} r={r + 14} />
    </>
  },
  letras: (d) => {
    const { r } = prensado(d)
    return [medida("L", "L_mm", 304, 290), medida("D", "D_cubo_mm", 568, 148), medida("d", "d_mm", 132, 148), sai("p", 304, 148 - r + 36), carga("T", "torque_Nm", 474, 148 + r + 34, "m")]
  },
}

const rolamento: Croqui = {
  desenho: ({ v }) => {
    const rolo = comeca(v, "tipo", "Rolos"), c: Ponto = [184, 166]
    return <>
      <Disco c={c} r={120} furo={97} brilho="luz" quanto={24} /><Disco c={c} r={67} furo={45} brilho="luz" quanto={24} />
      <Circ c={c} r={104} cor={FINO} e={1.2} /><Circ c={c} r={60} cor={FINO} e={1.2} />
      <circle cx={c[0]} cy={c[1]} r={82} fill="none" stroke={fundo(COR, 40)} strokeWidth={6} />
      {cada(naVolta(rolo ? 12 : 9, c, 82, -90), (p) => <Disco c={p} r={rolo ? 13 : 15.5} cor={COR} brilho="esfera" quanto={42} />)}
      <Centro de={[184, 30]} ate={[184, 302]} /><Centro de={[48, 166]} ate={[320, 166]} /><Seta de={[184, 2]} ate={[184, 44]} />
      <Barra x={404} y={121} w={150} h={90} /><Centro de={[384, 166]} ate={[622, 166]} />
      {cada([-1, 1], (s) => <>
        <Caixa x={448} y={166 + s * 108.5 - 11.5} w={60} h={23} corte raio={2} /><Caixa x={448} y={166 + s * 56 - 11} w={60} h={22} corte raio={2} />
        {rolo ? <Caixa x={460} y={166 + s * 82 - 15.5} w={36} h={31} cor={COR} brilho="deitado" quanto={42} raio={2} /> : <Disco c={[478, 166 + s * 82]} r={18.5} cor={COR} brilho="esfera" quanto={42} />}
      </>)}
      <Seta de={[616, 166]} ate={[560, 166]} /><Momento c={[404, 166]} r={26} de={118} ate={242} cor={ACO} e={1.8} t={5} />
    </>
  },
  letras: () => [carga("F_r", "fr_kN", 200, 18), carga("F_a", "fa_kN", 592, 142, "m"), medida("n", "rotacao_rpm", 366, 122, "m"), medida("C", "c_kN", 478, 24, "d"), medida("C₀", "c0_kN", 486, 24, "e")],
}

const bucha: Croqui = {
  desenho: ({ v }) => {
    const oscila = !comeca(v, "movimento", "Rota"), c: Ponto = [178, 172]
    return <>
      <Caixa x={66} y={60} w={224} h={224} raio={10} corte /><Disco c={c} r={86} cor={COR} quanto={34} /><Disco c={c} r={66} brilho="esfera" quanto={26} />
      <Centro de={[178, 40]} ate={[178, 300]} /><Centro de={[48, 172]} ate={[308, 172]} />
      <Momento c={c} r={42} de={-140} ate={oscila ? -40 : 60} cor={ACO} />{oscila && <Momento c={c} r={42} de={-90} ate={-142} cor={ACO} />}<Seta de={[178, 4]} ate={[178, 104]} />
      <Barra x={372} y={106} w={232} h={132} />{cada([-1, 1], (s) => <><Caixa x={412} y={s < 0 ? 60 : 258} w={140} h={26} corte /><Caixa x={412} y={s < 0 ? 86 : 238} w={140} h={20} cor={COR} quanto={34} /></>)}
      <Centro de={[352, 172]} ate={[624, 172]} /><CotaH x1={412} x2={552} y={304} de={284} /><CotaV x={586} y1={106} y2={238} />
    </>
  },
  letras: ({ v }) => [carga("F", "forca_kN", 194, 20), medida("d", "d_mm", 582, 172), medida("L", "largura_mm", 482, 304), comeca(v, "movimento", "Rota") ? medida("n", "rotacao_rpm", 178, 186) : medida("θ", "giro_graus", 178, 186)],
}

const hertz: Croqui = {
  desenho: ({ v }) => {
    const esfera = comeca(v, "geometria", "Esfera"), curvo = String(v.geometria ?? "").includes("contra"), brilho = esfera ? "esfera" as const : "luz" as const
    const r2 = curvo ? limitar((82 * num(v, "d2_mm", 200)) / Math.max(num(v, "d1_mm", 500), 1), 34, 100) : 0
    return <>
      <Seta de={[210, 0]} ate={[210, 34]} /><Disco c={[210, 118]} r={82} brilho={brilho} quanto={24} /><Centro de={[210, 22]} ate={[210, 306]} />
      {curvo ? <><clipPath id="d-hertz"><rect x="60" y="196" width="300" height="118" /></clipPath><g clipPath="url(#d-hertz)"><Disco c={[210, 200 + r2]} r={r2} brilho={brilho} quanto={24} /></g></> : <Caixa x={70} y={200} w={280} h={78} corte />}
      <ellipse cx={210} cy={200} rx={34} ry={6} fill="var(--carga)" opacity={0.85} />
      <Chamada de={[262, 236]} ate={[232, 206]} />
      <Traco d="M400,230H610" cor={FINO} e={1.6} /><path d="M430,230A75,104 0 0 1 580,230Z" fill={fundo("var(--carga)", 16)} stroke="var(--carga)" strokeWidth={2.2} />
      {cada(serie(7), (i) => { const x = 446 + i * 19.7, h = 104 * Math.sqrt(Math.max(0, 1 - ((x - 505) / 75) ** 2)); return <Seta de={[x, 230 - h + 2]} ate={[x, 227]} e={1.5} t={4.2} /> })}
      <CotaH x1={430} x2={580} y={258} de={230} />
    </>
  },
  letras: ({ v }) => {
    const curvo = String(v.geometria ?? "").includes("contra")
    return [carga("F", "forca_kN", 226, 14), medida("d₁", "d1_mm", 210, 118), sai("p₀", 505, 108), sai("2a", 505, 276, "m", "medida"), ...(curvo ? [medida("d₂", "d2_mm", 210, 264)] : []),
      ...(comeca(v, "geometria", "Cilindro") ? [medida("L", "comprimento_mm", curvo ? 320 : 292, 118, "e")] : [])]
  },
}

export const EIXOS: Record<string, Croqui> = {
  eixo_transmissao: eixoTransmissao,
  eixo_secao: eixoSecao,
  "Eixo circular maciço": eixoCheio(false),
  "Eixo circular vazado": eixoCheio(true),
  chaveta,
  ajuste_prensado: ajustePrensado,
  rolamento,
  bucha,
  hertz,
}
