/** Molas, içamento, vasos, cilindro e placas. */
import {
  ACO, ApoioFixo, ApoioMovel, Avaliado, AZUL, Barra, cada, Caixa, Centro, Chamada, Chao, Circ, circulo, COR, Corpo, CotaH, CotaV, Disco, Distribuida, FINO, fundo, Mola, Momento, naVolta,
  poligono, polar, Reta, Rosca, serie, Seta, TRACEJADO, Traco, Volta, type Ponto,
} from "@/components/desenho/tracos"

import { caber, carga, comeca, limitar, medida, nota, num, sai, type Croqui, type Dados } from "./tipos"

// --------------------------------------------------------------------------------------------- molas
const compressao = ({ v }: Dados) => {
  const D = Math.max(num(v, "D_mm", 72), 0.1), L = Math.max(num(v, "L0_mm", 142), 0.1), [w, h] = caber(D, L, 190, 206, 0.24)
  return { r: w / 2, h, y: 58, fio: limitar((w * num(v, "d_mm", 12)) / D, 4, 24), voltas: limitar(num(v, "ativas", 6) + 1.5, 2.5, 18) }
}
const molaCompressao: Croqui = {
  desenho: (d) => {
    const { r, h, y, fio, voltas } = compressao(d), x = 280, guia = !comeca(d.v, "apoio", "Uma ponta l")
    return <>
      <Mola x={x} y1={y + fio / 2} y2={y + h - fio / 2} r={r - fio / 2} voltas={voltas} fio={fio} />
      <Caixa x={x - r - 34} y={y - 14} w={2 * r + 68} h={14} raio={3} /><Caixa x={x - r - 34} y={y + h} w={2 * r + 68} h={14} raio={3} /><Chao x1={x - r - 50} x2={x + r + 50} y={y + h + 15} />
      <Seta de={[x, 2]} ate={[x, y - 16]} /><CotaV x={x - r - 66} y1={y} y2={y + h} de={x - r - 34} /><CotaH x1={x - r + fio / 2} x2={x + r - fio / 2} y={y + h + 44} />
      {!guia && <Momento c={[x, y - 7]} r={r + 46} de={-20} ate={-4} cor={FINO} />}<Chamada de={[x + r + 70, y + h * 0.42]} ate={[x + r - 2, y + h * 0.42]} />
    </>
  },
  letras: (d) => {
    const { r, h, y } = compressao(d), x = 280
    return [carga("F", "f_max_N", x + 14, 20), medida("L₀", "L0_mm", x - r - 66, y + h / 2), medida("D", "D_mm", x, y + h + 44), medida("d", "d_mm", x + r + 76, y + h * 0.42, "e"), medida("N_a", "ativas", x + r + 76, y + h * 0.42 + 32, "e"),
      ...(d.v.ciclica === true ? [carga("F_mín", "f_min_N", x + 116, 20)] : [])]
  },
}

const noFio: Croqui = {
  desenho: ({ v }) => {
    const D = Math.max(num(v, "D_mm", 40), 0.1), r = 92, fio = limitar((2 * r * num(v, "d_mm", 5)) / D, 9, 44), x = 230
    return <>
      <Mola x={x} y1={58} y2={236} r={r} voltas={3.5} fio={fio} cor={ACO} /><Centro de={[x, 26]} ate={[x, 292]} /><Seta de={[x, 6]} ate={[x, 48]} /><Seta de={[x, 312]} ate={[x, 262]} />
      <Disco c={[486, 150]} r={62} cor={COR} quanto={30} /><Circ c={[486, 150]} r={42} cor={FINO} e={1.1} traco="4 4" /><Circ c={[486, 150]} r={22} cor={FINO} e={1.1} traco="4 4" /><Centro de={[486, 74]} ate={[486, 226]} /><Centro de={[410, 150]} ate={[562, 150]} />
      <Avaliado c={[424, 150]} /><Momento c={[486, 150]} r={42} de={-150} ate={-30} /><Chamada de={[356, 96]} ate={[322, 112]} /><CotaH x1={424} x2={548} y={246} de={156} /><CotaH x1={x - r} x2={x + r} y={284} />
    </>
  },
  letras: () => [carga("F", "forca_N", 246, 20), medida("d", "d_mm", 486, 246), medida("D", "D_mm", 230, 284), sai("τ", 402, 150, "d"), nota("machines.word.wire", 486, 60)],
}

const Deitada = ({ children, x, y }: { children: React.ReactNode; x: number; y: number }) => <g transform={`rotate(-90 ${x} ${y})`}>{children}</g>
const molaTracao: Croqui = {
  desenho: ({ v }) => {
    const D = Math.max(num(v, "D_mm", 24), 0.1), r = 52, fio = limitar((2 * r * num(v, "d_mm", 3)) / D, 6, 20), voltas = limitar(num(v, "espiras", 12), 4, 22), x = 320, y = 150, meia = limitar(voltas * fio * 0.62, 80, 150)
    const gancho = (s: 1 | -1) => `M${x + s * meia},${y - r}C${x + s * (meia + 26)},${y - r} ${x + s * (meia + 22)},${y} ${x + s * (meia + 34)},${y}A26,26 0 1 ${s > 0 ? 1 : 0} ${x + s * (meia + 60)},${y + 26}`
    return <>
      {cada([1, -1] as const, (s) => <><path d={gancho(s)} fill="none" stroke={COR} strokeWidth={fio} /><path d={gancho(s)} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth={fio * 0.24} /></>)}
      <Deitada x={x} y={y}><Mola x={x} y1={y - meia} y2={y + meia} r={r} voltas={voltas} fio={fio} /></Deitada>
      <Centro de={[60, y]} ate={[580, y]} /><Seta de={[x + meia + 92, y]} ate={[x + meia + 150, y]} /><Seta de={[x - meia - 92, y]} ate={[x - meia - 150, y]} />
      <CotaV x={x} y1={y - r} y2={y + r} /><Chamada de={[x - 60, 262]} ate={[x - 60, y + r + 4]} /><Chamada de={[x + meia + 34, 250]} ate={[x + meia + 44, y + 22]} />
    </>
  },
  letras: ({ v }) => {
    const meia = limitar(limitar(num(v, "espiras", 12), 4, 22) * limitar((104 * num(v, "d_mm", 3)) / Math.max(num(v, "D_mm", 24), 0.1), 6, 20) * 0.62, 80, 150)
    return [carga("F", "f_max_N", 320 + meia + 122, 122, "m"), medida("D", "D_mm", 320, 150), medida("d", "d_mm", 260, 276), medida("N_b", "espiras", 320, 46), medida("r₂", "r2_mm", 320 + meia + 34, 264), carga("F_i", "f_inicial_N", 320 - meia - 122, 122, "m")]
  },
}

const daTorcao = ({ v }: Dados) => {
  const D = Math.max(num(v, "D_mm", 20), 0.1), R = 80, k = (2 * R) / D
  return { R, fio: limitar(num(v, "d_mm", 3) * k, 6, 22), pino: limitar((num(v, "d_pino_mm", 14) * k) / 2, 12, 62), braco: limitar(num(v, "braco_mm", 40) * k, 130, 300) }
}
const molaTorcao: Croqui = {
  desenho: (d) => {
    const { R, fio, pino, braco } = daTorcao(d), c: Ponto = [226, 182]
    return <>
      <Traco d={`M${c[0]},${c[1] - R}H${c[0] + braco + 24}`} cor={COR} e={fio} /><Traco d={`M${polar(c, R, 150).join(",")}L${polar(c, R, 150)[0] - 74},${polar(c, R, 150)[1] + 66}`} cor={COR} e={fio} />
      <circle cx={c[0]} cy={c[1]} r={R} fill="none" stroke={COR} strokeWidth={fio} /><circle cx={c[0]} cy={c[1]} r={R + fio * 0.16} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth={fio * 0.24} />
      <Disco c={c} r={pino} brilho="esfera" /><Centro de={[226, 78]} ate={[226, 292]} /><Seta de={[c[0] + braco, 34]} ate={[c[0] + braco, c[1] - R - fio / 2 - 2]} />
      <CotaH x1={c[0]} x2={c[0] + braco} y={292} de={[c[1] + R + 8, c[1] - R + 8]} /><CotaV x={c[0] + R + 46} y1={c[1] - R} y2={c[1] + R} de={[c[0] + 40, c[0] + 6]} />
    </>
  },
  letras: (d) => {
    const { R, braco } = daTorcao(d)
    return [carga("F", "f_max_N", 226 + braco + 14, 46), medida("a", "braco_mm", 226 + braco / 2, 292), medida("D", "D_mm", 226 + R + 46, 182), medida("D_p", "d_pino_mm", 226, 182), medida("d", "d_mm", 160, 62, "d"), medida("N_b", "espiras", 226, 62)]
  },
}

const daBelleville = ({ v }: Dados) => {
  const De = Math.max(num(v, "de_mm", 40), 0.1), k = 340 / De, grupos = limitar(Math.round(num(v, "grupos", 4)), 1, 10), por = limitar(Math.round(num(v, "por_grupo", 1)), 1, 4)
  const t = num(v, "t_mm", 2.25) * k, h = num(v, "h0_mm", 0.9) * k, altura = (h + t * por) * grupos, reduz = Math.min(1, 176 / Math.max(altura, 1))
  return { grupos, por, t: Math.max(t * reduz, 4), h: Math.max(h * reduz, 3), R: 170, r: limitar((num(v, "di_mm", 20.4) * k) / 2, 20, 150) }
}
const molaPrato: Croqui = {
  desenho: (d) => {
    const { grupos, por, t, h, R, r } = daBelleville(d), passo = h + t * por, x = 268, y0 = 156 - (grupos * passo) / 2
    return <>
      {cada(serie(grupos), (g) => cada(serie(por), (p) => cada([-1, 1], (s) => {
        const sobe = g % 2 === 0, base = y0 + g * passo + p * t, [ye, yi] = sobe ? [base + h, base] : [base, base + h]
        return <Corpo d={poligono([[x + s * r, yi], [x + s * R, ye], [x + s * R, ye + t], [x + s * r, yi + t]])} cor={COR} e={1.8} corte quanto={24} />
      })))}
      <Centro de={[x, 30]} ate={[x, 288]} />{cada([-1, 1], (s) => <Seta de={[x + s * (r + 6), 14]} ate={[x + s * (r + 6), y0 - 4]} />)}
      <CotaH x1={x - R} x2={x + R} y={302} de={[y0 + grupos * passo, y0 + grupos * passo]} /><CotaH x1={x - r} x2={x + r} y={y0 + grupos * passo + 26} de={y0 + grupos * passo} />
      <CotaV x={x + R + 30} y1={y0} y2={y0 + h} de={x + R} /><CotaV x={x - R - 30} y1={y0 + h} y2={y0 + h + t} de={x - R} />
    </>
  },
  letras: (d) => {
    const { grupos, por, t, h, R } = daBelleville(d), y0 = 156 - (grupos * (h + t * por)) / 2, fim = y0 + grupos * (h + t * por)
    return [carga("F", "f_max_N", 268, 16, "m"), medida("D_e", "de_mm", 268, 302), medida("D_i", "di_mm", 268, fim + 26), medida("h₀", "h0_mm", 268 + R + 42, y0 + h / 2, "e"), medida("t", "t_mm", 268 - R - 42 + 10, y0 + h + t / 2 + 26, "m"),
      medida("machines.word.groups", "grupos", 590, 250, "d"), medida("machines.word.perGroup", "por_grupo", 590, 280, "d")]
  },
}

// ------------------------------------------------------------------------------------------ içamento
const acoesIcamento: Croqui = {
  desenho: ({ v }) => {
    const lanca = comeca(v, "tipo", "Guind"), x = lanca ? 446 : 300
    return <>
      {lanca ? <>
        <Chao x1={60} x2={250} y={288} /><Caixa x={138} y={74} w={34} h={214} brilho="em-pe" /><Corpo d={poligono([[134, 82], [176, 66], [462, 40], [464, 52], [176, 94]])} /><Reta de={[155, 34]} ate={[450, 44]} cor={ACO} e={2} /><Reta de={[155, 34]} ate={[155, 78]} e={3} /><Disco c={[454, 48]} r={9} />
      </> : <>
        <Caixa x={92} y={52} w={416} h={36} brilho="deitado" raio={3} />{cada([88, 484], (a) => <><Caixa x={a} y={90} w={28} h={12} /><Disco c={[a + 14, 108]} r={8} e={1.7} /><Caixa x={a - 10} y={117} w={48} h={9} corte /></>)}
        <Caixa x={250} y={24} w={100} h={20} cor={COR} raio={4} />{cada([268, 332], (a) => <Disco c={[a, 47]} r={7} cor={COR} e={1.7} />)}
      </>}
      {cada([-13, 13], (k) => <Reta de={[x + k, lanca ? 56 : 88]} ate={[x + k * 0.8, 158]} e={2.2} />)}<Caixa x={x - 20} y={156} w={40} h={24} cor={COR} raio={5} /><path d={`M${x},180v7a11,11 0 1 1 -11,12`} fill="none" stroke={COR} strokeWidth={5} />
      <Traco d={`M${x - 44},236L${x},206L${x + 44},236`} cor={FINO} e={1.8} /><Caixa x={x - 62} y={236} w={124} h={60} raio={3} />
      <Seta de={[x + 96, 292]} ate={[x + 96, 226]} cor={AZUL} /><Seta de={[x - 96, 226]} ate={[x - 96, 292]} />
    </>
  },
  letras: ({ v }) => {
    const x = comeca(v, "tipo", "Guind") ? 446 : 300
    return [carga("S_L", "carga_kN", x, 266, "m"), carga("S_G", "peso_kN", comeca(v, "tipo", "Guind") ? 300 : 190, 70, "m"), medida("v", "velocidade_m_s", x + 108, 258, "e"), sai("ψ·S_L", x - 108, 258, "d"), carga("S_H", "horizontal_kN", comeca(v, "tipo", "Guind") ? 562 : 388, 28, "e")]
  },
}

const caboTambor: Croqui = {
  desenho: ({ v }) => {
    const ramais = limitar(Math.round(num(v, "ramais", 4)), 1, 12), xs = serie(ramais).map((i) => 292 + (ramais === 1 ? 0 : (i / (ramais - 1) - 0.5) * Math.min(150, 40 + ramais * 22)))
    return <>
      <Barra x={96} y={64} w={392} h={12} /><Caixa x={140} y={24} w={12} h={92} brilho="em-pe" raio={2} /><Caixa x={432} y={24} w={12} h={92} brilho="em-pe" raio={2} /><Caixa x={152} y={34} w={280} h={72} brilho="deitado" />
      {cada(serie(24), (i) => <Reta de={[161 + i * 11.4, 35]} ate={[165 + i * 11.4, 105]} cor={COR} e={3.4} />)}
      {cada(xs, (x) => <Reta de={[x, 104]} ate={[x, 212]} cor={COR} e={3.4} />)}
      <Corpo d={poligono([[196, 200], [388, 200], [372, 250], [212, 250]])} />{cada([244, 292, 340], (x) => <><Disco c={[x, 214]} r={19} cor={COR} brilho="esfera" e={1.9} /><Disco c={[x, 214]} r={5} cor={COR} e={1.4} /></>)}
      <Traco d="M292,250v10a13,13 0 1 1 -13,14" e={6} /><Seta de={[330, 262]} ate={[330, 312]} /><CotaV x={64} y1={34} y2={106} de={140} /><Chamada de={[468, 158]} ate={[xs.at(-1)! + 4, 158]} />
    </>
  },
  letras: () => [medida("D", "d_tambor_mm", 64, 70), medida("d", "d_cabo_mm", 474, 158, "e"), medida("D_p", "d_polia_mm", 408, 224, "e"), carga("Q", "carga_kN", 344, 294), carga("G", "moitao_kN", 176, 226, "d"), medida("machines.word.falls", "ramais", 176, 158, "d"),
    medida("η", "eta_polia", 560, 40)],
}

const rodaPonte: Croqui = {
  desenho: ({ v }) => {
    const raio = !comeca(v, "superficie", "Plana"), c: Ponto = [180, 134]
    return <>
      <Caixa x={24} y={236} w={312} h={16} /><Caixa x={24} y={252} w={312} h={20} cor={FINO} /><Caixa x={24} y={272} w={312} h={10} /><Disco c={c} r={112} brilho="luz" quanto={18} /><Disco c={c} r={102} cor={COR} quanto={26} /><Circ c={c} r={82} cor={COR} e={1.3} />
      <Corpo d={circulo(c, 30)} /><Disco c={c} r={13} brilho="esfera" /><Seta de={[180, 0]} ate={[180, 98]} /><Seta de={[306, 60]} ate={[366, 60]} cor={AZUL} />
      <Caixa x={446} y={32} w={92} h={204} cor={COR} corte /><Corpo d="M434,214H448V236H536V214H550V250H434Z" cor={COR} corte /><Corpo d="M452,236H532V236H452Z" />
      <Corpo d={`M${raio ? "454,246q0,-10 10,-10H520q10,0 10,10" : "454,236H530"}V262H504V292H542V304H442V292H480V262H454Z`} corte /><Centro de={[492, 14]} ate={[492, 314]} />
      <CotaV x={596} y1={32} y2={236} de={[538, 550]} /><Reta de={[454, 262]} ate={[454, 280]} cor={FINO} e={1} /><CotaH x1={454} x2={530} y={274} />
    </>
  },
  letras: () => [carga("F", "f_max_kN", 196, 14), medida("D", "d_mm", 596, 130), medida("ℓ", "boleto_mm", 418, 274, "d"), medida("v", "velocidade_m_min", 336, 40, "m"), medida("r", "raio_mm", 418, 212, "d")],
}

const mecanismo: Croqui = {
  desenho: () => <>
    <Barra x={76} y={104} w={112} h={92} /><Barra x={186} y={122} w={138} h={56} ponta /><Centro de={[56, 150]} ate={[352, 150]} /><Avaliado c={[198, 122]} /><Momento c={[82, 150]} r={56} de={118} ate={242} /><Volta x={274} y={150} r={40} />
    <Reta de={[208, 116]} ate={[420, 78]} cor={FINO} e={1.1} traco="4 4" /><Reta de={[206, 130]} ate={[420, 224]} cor={FINO} e={1.1} traco="4 4" />
    <Caixa x={428} y={92} w={118} h={118} cor={COR} quanto={24} /><Seta de={[552, 151]} ate={[612, 151]} /><Seta de={[422, 151]} ate={[362, 151]} />
    <Seta de={[440, 80]} ate={[534, 80]} e={2} /><Seta de={[534, 222]} ate={[440, 222]} e={2} />
  </>,
  letras: () => [carga("σ_t", "sigma_axial_MPa", 487, 128, "m"), carga("σ_f", "sigma_flexao_MPa", 487, 170, "m"), carga("τ", "tau_MPa", 487, 58, "m"), medida("σ_r", "sigma_r_MPa", 132, 150), sai("σ_a = σ_r/(q·FS)", 487, 258, "m", "medida")],
}

const daSecaoDoGancho = ({ v }: Dados) => {
  const [h, b] = caber(num(v, "h_mm", 80), num(v, "b_mm", 60), 128, 118, 0.3), bo = limitar((b * num(v, "bo_mm", 20)) / Math.max(num(v, "b_mm", 60), 0.1), 8, 118)
  return { h, b, bo, redonda: comeca(v, "secao", "Circ"), reta: comeca(v, "secao", "Ret") }
}
const gancho: Croqui = {
  desenho: (d) => {
    const { h, b, bo, redonda, reta } = daSecaoDoGancho(d), x = 424, y = 168
    return <>
      <Rosca x={214} y1={18} y2={56} r={20} cor={ACO} /><Caixa x={190} y={56} w={48} h={34} raio={3} brilho="em-pe" />
      <Corpo cor={COR} quanto={26} d="M192,88H236C240,100 250,106 262,114C296,134 312,160 312,190C312,240 268,282 212,282C158,282 118,246 112,204C110,188 118,176 130,174C142,172 150,180 153,194C160,220 184,236 212,236C242,236 264,216 264,190C264,166 248,152 226,146C202,140 190,118 192,88Z" />
      <Centro de={[214, 8]} ate={[214, 306]} /><Reta de={[252, 190]} ate={[334, 190]} cor="var(--carga)" e={1.6} traco="5 4" /><circle cx={212} cy={190} r={3} fill="var(--traco)" />
      <Seta de={[212, 194]} ate={[212, 234]} /><Chamada de={[176, 150]} ate={[254, 172]} /><Seta de={[212, 286]} ate={[212, 318]} />
      {redonda ? <Disco c={[x + 62, y]} r={58} cor={COR} corte /> : <Corpo cor={COR} corte d={poligono([[x, y - b / 2], [x + h, y - (reta ? b : bo) / 2], [x + h, y + (reta ? b : bo) / 2], [x, y + b / 2]])} />}
      <Centro de={[x - 26, y]} ate={[x + 158, y]} />
      {redonda ? <CotaH x1={x + 4} x2={x + 120} y={y + 86} de={y} /> : <><CotaH x1={x} x2={x + h} y={y + b / 2 + 32} de={[y + b / 2, y + (reta ? b : bo) / 2]} /><CotaV x={x - 34} y1={y - b / 2} y2={y + b / 2} de={x} />{!reta && <CotaV x={x + h + 34} y1={y - bo / 2} y2={y + bo / 2} de={x + h} />}</>}
    </>
  },
  letras: (d) => {
    const { h, b, redonda, reta } = daSecaoDoGancho(d), x = 424, y = 168
    return [carga("F", "forca_kN", 228, 302), medida("r_i", "ri_mm", 170, 142, "d"), nota("machines.word.sectionAA", x + 62, y - 92), ...(redonda ? [medida("d", "diametro_mm", x + 62, y + 86)]
      : [medida("h", "h_mm", x + h / 2, y + b / 2 + 32), medida("b", "b_mm", x - 34, y), ...(reta ? [] : [medida("b_o", "bo_mm", x + h + 34, y + 34, "m")])]), ...(comeca(d.v, "braco_modo", "Informar") ? [medida("e", "braco_mm", 96, 236)] : [])]
  },
}

const doOlhal = ({ v }: Dados) => {
  const h = num(v, "h_mm", 100), a = num(v, "a_mm", 90), L = num(v, "base_mm", 200), w = num(v, "w_mm", 150), k = Math.min(196 / Math.max(h + a, 1), 300 / Math.max(L, w, 1))
  return { h: h * k, a: a * k, L: L * k, w: w * k, r: limitar((num(v, "d_furo_mm", 33) * k) / 2, 8, 60), t: limitar(num(v, "t_mm", 20) * k, 10, 60), s: limitar(num(v, "solda_mm", 8) * k, 7, 26) }
}
const olhal: Croqui = {
  desenho: (d) => {
    const { h, a, L, w, r, t, s } = doOlhal(d), x = 220, y = 254, furo: Ponto = [x, y - h], ang = -90 + num(d.v, "angulo_graus", 0)
    return <>
      <Caixa x={x - Math.max(L / 2, w / 2) - 26} y={y} w={Math.max(L, w) + 52} h={22} corte />
      <Corpo cor={COR} quanto={24} d={`M${x - L / 2},${y}L${x - w / 2},${y - h}C${x - w / 2},${y - h - a * 0.72} ${x - w * 0.3},${y - h - a} ${x},${y - h - a}C${x + w * 0.3},${y - h - a} ${x + w / 2},${y - h - a * 0.72} ${x + w / 2},${y - h}L${x + L / 2},${y}Z${circulo(furo, r)}`} />
      <Centro de={[x, y - h - a - 14]} ate={[x, y + 30]} /><Centro de={[x - w / 2 - 12, y - h]} ate={[x + w / 2 + 12, y - h]} /><Seta de={furo} ate={polar(furo, a + 34, ang)} e={2.6} />
      <CotaV x={x + Math.max(L, w) / 2 + 44} y1={y - h - a} y2={y - h} de={[x + 10, x + w / 2]} /><CotaV x={x + Math.max(L, w) / 2 + 44} y1={y - h} y2={y} de={[x + w / 2, x + L / 2 + 26]} /><CotaH x1={x - L / 2} x2={x + L / 2} y={302} de={y + 22} />
      <Chamada de={[x - w / 2 - 34, y - h - a * 0.62]} ate={[x - r * 0.76, y - h - r * 0.66]} />
      <Caixa x={500} y={y} w={112} h={22} corte /><Caixa x={556 - t / 2} y={y - h - a} w={t} h={h + a} cor={COR} corte />{cada([-1, 1], (l) => <Corpo d={poligono([[556 + (l * t) / 2, y], [556 + (l * t) / 2, y - s], [556 + l * (t / 2 + s), y]])} cor={ACO} quanto={50} e={1.6} />)}
      <CotaH x1={556 - t / 2} x2={556 + t / 2} y={Math.max(y - h - a - 20, 22)} de={y - h - a} />
    </>
  },
  letras: (d) => {
    const { h, a, L, w, t } = doOlhal(d), x = 220, y = 254, cx = x + Math.max(L, w) / 2 + 44
    const ponta = polar([x, y - h], a + 34, -90 + num(d.v, "angulo_graus", 0))
    return [carga("F", "forca_kN", ponta[0] + 14, Math.max(ponta[1] + 6, 14)), medida("a", "a_mm", cx, y - h - a / 2), medida("h", "h_mm", cx, y - h / 2), medida("L", "base_mm", x, 302), medida("d", "d_furo_mm", x - w / 2 - 38, y - h - a * 0.62 - 6, "d"),
      medida("w", "w_mm", x - w / 2 - 14, y - h, "d"), medida("t", "t_mm", 556 + t / 2 + 14, Math.max(y - h - a - 20, 22) + 6, "e"), medida("z", "solda_mm", 556, 302), medida("θ", "angulo_graus", x + 40, y - h * 0.42, "m")]
  },
}

const daLinga = ({ v }: Dados) => {
  const pernas = Number.parseInt(String(v.pernas ?? "2"), 10) || 2, beta = pernas > 1 ? limitar(num(v, "beta_max", 40), 8, 62) : 0
  return { pernas, beta, meia: pernas > 1 ? Math.min(150 * Math.tan((beta * Math.PI) / 180), 230) : 0 }
}
const Corrente = ({ de, ate, apagada }: { de: Ponto; ate: Ponto; apagada?: boolean }) => <g opacity={apagada ? 0.5 : 1}>
  <Reta de={de} ate={ate} cor={COR} e={8} traco="9 6" /><Reta de={de} ate={ate} cor={COR} e={2.4} /><Reta de={de} ate={ate} cor="var(--papel,var(--panel))" e={2.6} traco="5 10" />
</g>
const linga: Croqui = {
  desenho: (d) => {
    const { pernas, beta, meia } = daLinga(d), y = 212, topo: Ponto = [310, 62]
    return <>
      <Seta de={[310, 26]} ate={[310, 0]} /><ellipse cx={310} cy={44} rx={13} ry={19} fill="none" stroke={ACO} strokeWidth={7} />
      <Corpo d={poligono([[310 - Math.max(meia, 70) - 34, y], [310 + Math.max(meia, 70) + 34, y], [310 + Math.max(meia, 70) + 34, y + 72], [310 - Math.max(meia, 70) - 34, y + 72]])} />
      {pernas > 2 && cada(pernas === 3 ? [0] : [-0.42, 0.42], (k) => <Corrente de={topo} ate={[310 + meia * k, y - 14]} apagada />)}
      {pernas > 1 ? cada([-1, 1], (s) => <Corrente de={topo} ate={[310 + s * meia, y - 4]} />) : <Corrente de={topo} ate={[310, y - 4]} />}
      {cada(pernas > 1 ? [-1, 1] : [0], (s) => <Disco c={[310 + s * meia, y - 2]} r={7} cor={ACO} brilho="esfera" />)}
      {pernas > 1 && <><Centro de={[310, 64]} ate={[310, y - 6]} /><Momento c={topo} r={78} de={90} ate={90 - beta + 3} cor="var(--muted)" e={1.3} t={4.4} /></>}
    </>
  },
  letras: (d) => {
    const { pernas, meia } = daLinga(d)
    return [carga("m", "massa_t", 310, 248, "m"), medida("CMT", "cmt_t", 336, 44, "e"), ...(pernas > 1 ? [medida("β", "beta_max", 310 + Math.min(meia * 0.32, 40) + 6, 164, "m"), medida("machines.word.legs", "pernas_usadas", 200, 44, "d")] : [])]
  },
}

// ---------------------------------------------------------------------------------------------- vasos
const Pressao = ({ c, r, quantas = 8, cor }: { c: Ponto; r: number; quantas?: number; cor?: string }) => cada(naVolta(quantas, [0, 0], 1, 22.5), (p) => <Seta de={[c[0] + p[0] * r * 0.42, c[1] + p[1] * r * 0.42]} ate={[c[0] + p[0] * r, c[1] + p[1] * r]} e={1.8} t={5} cor={cor} />)
const parede = ({ v }: Dados, R: number) => limitar((2 * R * num(v, "t_mm", 5)) / Math.max(num(v, "d_mm", 500), 0.1), 7, 44)
const vasoCilindrico: Croqui = {
  desenho: (d) => {
    const c: Ponto = [150, 156], t = parede(d, 108)
    return <>
      <Disco c={c} r={108 + t} furo={108} cor={COR} corte quanto={28} /><Pressao c={c} r={100} /><CotaH x1={42} x2={258} y={304} de={156} /><Chamada de={[276, 36]} ate={polar(c, 108 + t * 0.6, -50)} />
      <Corpo brilho="deitado" d="M360,84H548C592,84 608,120 608,156C608,192 592,228 548,228H360C338,228 326,192 326,156C326,120 338,84 360,84Z" /><Traco d="M360,84C378,100 384,130 384,156C384,182 378,212 360,228" cor={FINO} e={1.4} /><Traco d="M548,84C530,100 524,130 524,156C524,182 530,212 548,228" cor={FINO} e={1.4} />
      <Caixa x={436} y={138} w={36} h={36} cor={COR} quanto={30} /><Seta de={[476, 156]} ate={[508, 156]} /><Seta de={[432, 156]} ate={[400, 156]} /><Seta de={[454, 134]} ate={[454, 98]} e={2.6} /><Seta de={[454, 178]} ate={[454, 214]} e={2.6} />
    </>
  },
  letras: () => [carga("p", "pressao_MPa", 150, 156, "m"), medida("D", "d_mm", 150, 304), medida("t", "t_mm", 280, 28, "e"), sai("σ_θ", 466, 110, "e"), sai("σ_L", 504, 140, "e"), carga("F", "forca_kN", 420, 268, "m"), carga("T", "torque_Nm", 510, 268, "m")],
}
const vasoEsferico: Croqui = {
  desenho: (d) => {
    const c: Ponto = [250, 158], t = parede(d, 116)
    return <><Disco c={c} r={116 + t} furo={116} cor={COR} corte quanto={28} /><Pressao c={c} r={108} quantas={12} /><CotaH x1={134} x2={366} y={306} de={158} /><Chamada de={[430, 50]} ate={polar(c, 116 + t * 0.6, -36)} /></>
  },
  letras: () => [carga("p", "pressao_MPa", 250, 158, "m"), medida("D", "d_mm", 250, 306), medida("t", "t_mm", 436, 44, "e"), sai("σ", 470, 158), nota("machines.word.sameAllWays", 470, 182)],
}
const paredeEspessa: Croqui = {
  desenho: ({ v }) => {
    const c: Ponto = [270, 160], R = 116, r = limitar((R * num(v, "ri_mm", 50)) / Math.max(num(v, "re_mm", 80), 0.1), 26, 104)
    return <>
      <Disco c={c} r={R} furo={r} cor={COR} corte quanto={28} /><Pressao c={c} r={r - 3} />{cada(naVolta(8, c, R + 34, 22.5), (p) => { const a: Ponto = [c[0] + (p[0] - c[0]) * (R + 3) / (R + 34), c[1] + (p[1] - c[1]) * (R + 3) / (R + 34)]; return <Seta de={p} ate={a} cor={AZUL} e={1.8} t={5} /> })}
      <CotaV x={470} y1={160 - r} y2={160} de={[272, 274]} /><CotaV x={536} y1={160 - R} y2={160} de={[272, 274]} />
    </>
  },
  letras: () => [carga("p_i", "pi_MPa", 270, 160, "m"), medida("p_e", "pe_MPa", 96, 60, "d"), medida("r_i", "ri_mm", 470, 126), medida("r_e", "re_mm", 536, 80), nota("machines.word.thickWall", 470, 250)],
}

const cilindro: Croqui = {
  desenho: ({ v }) => {
    const D = Math.max(num(v, "d_camisa_mm", 100), 0.1), R = 74, rh = limitar((R * num(v, "d_haste_mm", 56)) / D, 12, 66), t = limitar((2 * R * num(v, "parede_mm", 10)) / D, 8, 34), y = 146
    return <>
      <Caixa x={92} y={y - R} w={300} h={2 * R} brilho={null} quanto={7} /><rect x={118} y={y - R} width={104} height={2 * R} fill={fundo("var(--carga)", 20)} />
      {cada([-1, 1], (s) => <Caixa x={92} y={s < 0 ? y - R - t : y + R} w={314} h={t} corte />)}<Caixa x={92} y={y - R} w={26} h={2 * R} corte /><Caixa x={380} y={y - R} w={26} h={R - rh} corte /><Caixa x={380} y={y + rh} w={26} h={R - rh} corte />
      <Barra x={262} y={y - rh} w={282} h={2 * rh} /><Caixa x={222} y={y - R + 1} w={40} h={2 * R - 2} cor={COR} raio={3} quanto={34} />{cada([232, 250], (x) => <Reta de={[x, y - R + 2]} ate={[x, y + R - 2]} cor={COR} e={3} />)}
      {cada([-46, 0, 46], (h) => <Seta de={[136, y + h]} ate={[218, y + h]} e={2} />)}<Seta de={[550, y]} ate={[614, y]} /><Caixa x={132} y={y - R - t - 20} w={26} h={20} />
      <CotaV x={54} y1={y - R} y2={y + R} de={92} /><CotaV x={478} y1={y - rh} y2={y + rh} /><CotaH x1={262} x2={380} y={292} de={[y + R + 4, y + R + t]} />
    </>
  },
  letras: () => [carga("p", "pressao_bar", 176, 122, "m"), medida("D", "d_camisa_mm", 54, 146), medida("d", "d_haste_mm", 478, 146), medida("machines.word.stroke", "curso_mm", 321, 292), sai("F", 588, 122), medida("t", "parede_mm", 440, 60, "e"), medida("Q", "vazao_l_min", 145, 26)],
}

const placaCircular: Croqui = {
  desenho: ({ v }) => {
    const presa = comeca(v, "borda", "Eng"), t = limitar((400 * num(v, "t_mm", 20)) / Math.max(num(v, "d_mm", 400), 0.1), 10, 42)
    return <>
      <Distribuida x1={96} x2={436} y={112} h={46} /><Traco d={presa ? `M96,${114 + t}C180,${114 + t} 200,${154 + t} 266,${154 + t}C332,${154 + t} 352,${114 + t} 436,${114 + t}` : `M96,${114 + t}Q266,${182 + t} 436,${114 + t}`} cor={AZUL} traco={TRACEJADO} />
      <Caixa x={presa ? 60 : 72} y={112} w={presa ? 412 : 388} h={t} cor={COR} corte />
      {presa ? cada([48, 436], (x) => <Caixa x={x} y={84} w={48} h={t + 56} corte />) : <><ApoioFixo em={[96, 114 + t]} /><ApoioMovel em={[436, 114 + t]} /></>}
      <CotaH x1={96} x2={436} y={240} de={presa ? 142 + t : 140 + t} /><CotaV x={500} y1={112} y2={112 + t} de={472} /><Disco c={[566, 236]} r={52} cor={COR} quanto={20} /><Circ c={[566, 236]} r={44} cor={FINO} e={1.2} traco="4 4" />
    </>
  },
  letras: ({ v }) => {
    const t = limitar((400 * num(v, "t_mm", 20)) / Math.max(num(v, "d_mm", 400), 0.1), 10, 42)
    return [carga("p", "pressao_MPa", 266, 46, "m"), medida("d", "d_mm", 266, 240), medida("t", "t_mm", 514, 112 + t / 2, "e"), medida("machines.word.maxDeflection", "flecha_adm_mm", 266, 284)]
  },
}
const placaRetangular: Croqui = {
  desenho: ({ v }) => {
    const [a, b] = caber(num(v, "a_mm", 800), num(v, "b_mm", 500), 330, 176, 0.3), t = limitar(num(v, "t_mm", 20) * 0.7, 9, 34), dx = b * 0.72, dy = b * 0.62, x = 284 - (a + dx) / 2 + 20, y = 236 - (150 - dy) / 2
    const p = (u: number, w: number): Ponto => [x + a * u + dx * w, y - dy * w]
    return <>
      <Corpo d={poligono([p(0, 0), p(1, 0), [p(1, 0)[0], p(1, 0)[1] + t], [p(0, 0)[0], p(0, 0)[1] + t]])} cor={COR} quanto={36} /><Corpo d={poligono([p(1, 0), p(1, 1), [p(1, 1)[0], p(1, 1)[1] + t], [p(1, 0)[0], p(1, 0)[1] + t]])} cor={COR} quanto={12} />
      <Corpo d={poligono([p(0, 0), p(1, 0), p(1, 1), p(0, 1)])} cor={COR} quanto={24} />
      {cada([0.2, 0.5, 0.8], (w) => cada([0.12, 0.37, 0.63, 0.88], (u) => { const [px, py] = p(u, w); return <Seta de={[px, py - 44]} ate={[px, py - 3]} e={1.8} t={5} /> }))}
      <CotaH x1={p(0, 0)[0]} x2={p(1, 0)[0]} y={y + t + 28} de={y + t} /><Reta de={[p(1, 0)[0] + 30, y]} ate={[p(1, 1)[0] + 30, p(1, 1)[1]]} cor="var(--muted)" e={1.1} /><CotaV x={p(0, 0)[0] - 28} y1={y} y2={y + t} de={p(0, 0)[0]} />
    </>
  },
  letras: ({ v }) => {
    const [a, b] = caber(num(v, "a_mm", 800), num(v, "b_mm", 500), 330, 176, 0.3), t = limitar(num(v, "t_mm", 20) * 0.7, 9, 34), dx = b * 0.72, dy = b * 0.62, x = 284 - (a + dx) / 2 + 20, y = 236 - (150 - dy) / 2
    return [carga("q", "pressao_MPa", x + a / 2 + dx / 2, Math.max(y - dy - 40, 16), "m"), medida("a", "a_mm", x + a / 2, y + t + 28), medida("b", "b_mm", x + a + dx / 2 + 40, y - dy / 2 + 8, "e"), medida("t", "t_mm", x - 42, y + t / 2, "d")]
  },
}

export const MOLAS_E_MAIS: Record<string, Croqui> = {
  mola_compressao: molaCompressao, "Mola helicoidal de compressão": noFio, mola_tracao: molaTracao, mola_torcao: molaTorcao, mola_prato: molaPrato,
  acoes_icamento: acoesIcamento, cabo_tambor: caboTambor, roda_ponte: rodaPonte, mecanismo_nbr8400: mecanismo, gancho, olhal, linga_corrente: linga,
  "Vaso cilíndrico de parede fina": vasoCilindrico, "Vaso esférico de parede fina": vasoEsferico, "Cilindro de parede espessa": paredeEspessa,
  cilindro_hidraulico: cilindro, placa_circular: placaCircular, placa_retangular: placaRetangular,
}
