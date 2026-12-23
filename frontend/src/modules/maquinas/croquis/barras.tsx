/** Barras, vigas, colunas, treliça, pórtico e seções sob esforço. As seções vêm na forma real do cálculo. */
import {
  ACO, ApoioFixo, ApoioMovel, Avaliado, AZUL, Barra, cada, Caixa, caixa, Centro, Chamada, Chao, Circ, circulo, COR, Corpo, CotaH, CotaV, Disco, Distribuida, Engaste, FINO, fundo, Momento, NoPapel,
  PAPEL, poligono, Reta, Seta, TRACEJADO, Traco, Volta, type Ponto,
} from "@/components/desenho/tracos"

import { texto, type Entrada } from "../comum"
import { simbolos } from "./parafusos"
import { caber, carga, comeca, escolha, limitar, linhasDe, medida, nota, num, sai, type Croqui, type Dados, type Geometria, type Letra } from "./tipos"

const INDICES = ["₁", "₂", "₃", "₄", "₅", "₆", "₇", "₈", "₉"]
const barraAxial: Croqui = {
  desenho: ({ v }) => {
    const puxa = num(v, "forca_kN", 20) >= 0
    return <>
      <Barra x={136} y={112} w={300} h={84} ponta /><Centro de={[108, 154]} ate={[478, 154]} />
      <Seta de={puxa ? [134, 154] : [64, 154]} ate={puxa ? [64, 154] : [130, 154]} /><Seta de={puxa ? [462, 154] : [528, 154]} ate={puxa ? [528, 154] : [464, 154]} />
      <Reta de={[286, 92]} ate={[286, 216]} cor="var(--carga)" e={1.5} traco="5 4" />
    </>
  },
  letras: () => [carga("F", "forca_kN", 498, 128, "m"), medida("A", "area_mm2", 286, 154), nota("machines.word.tensionSign", 286, 244)],
}

const excentrica = ({ v }: Dados) => {
  const b = Math.max(num(v, "b_mm", 60), 0.1), h = Math.max(num(v, "h_mm", 100), 0.1), [w, a] = caber(b, h, 200, 216, 0.24), c: Ponto = [250, 146]
  const ey = limitar(num(v, "ey_mm", 20) / h, -0.72, 0.72) * a, ez = limitar(num(v, "ez_mm", 0) / b, -0.72, 0.72) * w
  return { w, a, c, f: [c[0] + ez, c[1] - ey] as Ponto, ey, ez }
}
const barraExcentrica: Croqui = {
  desenho: (d) => {
    const { w, a, c, f, ey, ez } = excentrica(d), comprime = num(d.v, "forca_kN", -150) < 0
    return <>
      <Caixa x={c[0] - w / 2} y={c[1] - a / 2} w={w} h={a} cor={COR} corte /><Centro de={[c[0] - w / 2 - 22, c[1]]} ate={[c[0] + w / 2 + 22, c[1]]} /><Centro de={[c[0], c[1] - a / 2 - 20]} ate={[c[0], c[1] + a / 2 + 14]} />
      <Reta de={[f[0], c[1]]} ate={f} cor="var(--carga)" e={1.3} traco="4 3" /><Reta de={[c[0], f[1]]} ate={f} cor="var(--carga)" e={1.3} traco="4 3" /><NoPapel c={f} r={10} entra={comprime} />
      <CotaH x1={c[0] - w / 2} x2={c[0] + w / 2} y={c[1] + a / 2 + 34} de={c[1] + a / 2} /><CotaV x={c[0] - w / 2 - 40} y1={c[1] - a / 2} y2={c[1] + a / 2} de={c[0] - w / 2} />
      {Math.abs(ey) > 1 && <CotaV x={c[0] + w / 2 + 34} y1={Math.min(f[1], c[1])} y2={Math.max(f[1], c[1])} de={c[0] + w / 2} />}{Math.abs(ez) > 1 && <CotaH x1={Math.min(f[0], c[0])} x2={Math.max(f[0], c[0])} y={c[1] - a / 2 - 26} />}
      <Caixa x={520} y={84} w={56} h={150} brilho="em-pe" /><Chao x1={500} x2={596} y={236} /><Centro de={[548, 60]} ate={[548, 236]} /><Seta de={comprime ? [564, 26] : [564, 82]} ate={comprime ? [564, 82] : [564, 26]} />
    </>
  },
  letras: (d) => {
    const { w, a, c, f, ey, ez } = excentrica(d)
    return [carga("F", "forca_kN", 552, 262, "m"), medida("b", "b_mm", c[0], c[1] + a / 2 + 34), medida("h", "h_mm", c[0] - w / 2 - 40, c[1]), medida("e_y", "ey_mm", c[0] + w / 2 + 46, Math.abs(ey) > 1 ? (f[1] + c[1]) / 2 : c[1] - 30, "e"),
      medida("e_z", "ez_mm", Math.abs(ez) > 1 ? (f[0] + c[0]) / 2 : c[0] + w / 2 + 80, Math.abs(ez) > 1 ? c[1] - a / 2 - 26 : c[1] + 34, "m"), sai("y", c[0] + 12, c[1] - a / 2 - 14 + (Math.abs(ez) > 1 ? 26 : 0), "m", "medida"), sai("z", c[0] + w / 2 + 28, c[1] + 12, "m", "medida")]
  },
}

/** Os trechos de uma barra escalonada: onde começam, a largura e a altura no desenho. */
const trechos = (v: Entrada, campo: string, alturaDe: (l: Entrada) => number) => {
  const linhas = linhasDe(v, "trechos").slice(0, 9), total = linhas.reduce((s, l) => s + Math.max(num(l, "l_mm", 1), 0), 0) || 1, maior = Math.max(...linhas.map(alturaDe), 1e-6)
  let x = 104
  return linhas.map((l, i) => { const w = Math.max((num(l, "l_mm", 1) / total) * 420, 20), t = { i, x, w, h: Math.max((alturaDe(l) / maior) * 124, 22), carga: num(l, campo, 0) }; x += w; return t })
}
const dosTrechos = (partes: ReturnType<typeof trechos>, letras: (t: (typeof partes)[number]) => Letra[]) => partes.flatMap((t) => [
  t.i < 2 ? medida(`L${INDICES[t.i]}`, `trechos|${t.i}|l_mm`, t.x + t.w / 2, 268) : sai(`L${INDICES[t.i]}`, t.x + t.w / 2, 268, "m", "medida"), ...letras(t)])
const escalonadaAxial = ({ v }: Dados) => trechos(v, "f_kN", (l) => Math.sqrt(Math.max(num(l, "a_mm2", 1), 0)))
const barraEscalonada: Croqui = {
  desenho: (d) => {
    const partes = escalonadaAxial(d), fim = partes.at(-1), presa = escolha(d.v, "apoio").includes("duas")
    return <>
      {cada(partes, (t) => <Caixa x={t.x} y={152 - t.h / 2} w={t.w} h={t.h} cor={t.i % 2 ? COR : ACO} brilho="deitado" quanto={22} />)}<Engaste x={104} y1={66} y2={238} />{presa && fim && <Engaste x={fim.x + fim.w} y1={66} y2={238} lado={1} />}
      {cada(partes.filter((t) => t.carga !== 0), (t) => { const x = t.x + t.w, y = t.i === partes.length - 1 && !presa ? 152 : 152 - t.h / 2 - 16; return t.carga > 0 ? <Seta de={[x + 3, y]} ate={[x + 62, y]} /> : <Seta de={[x + 62, y]} ate={[x + 3, y]} /> })}
      {cada(partes, (t) => <CotaH x1={t.x} x2={t.x + t.w} y={268} de={[152 + t.h / 2, 152 + t.h / 2]} />)}
    </>
  },
  letras: (d) => {
    const partes = escalonadaAxial(d), segunda = partes[1]
    return [...dosTrechos(partes, (t) => [t.i < 2 ? medida(`A${INDICES[t.i]}`, `trechos|${t.i}|a_mm2`, t.x + t.w / 2, 152) : sai(`A${INDICES[t.i]}`, t.x + t.w / 2, 152, "m", "medida")]),
      ...(segunda ? [carga("F", "trechos|1|f_kN", Math.min(segunda.x + segunda.w + 34, 588), 152 - (partes.length > 2 ? segunda.h / 2 + 40 : 28), "m")] : []), medida("ΔT", "dt_C", 560, 36)]
  },
}
const escalonadaTorcao = ({ v }: Dados) => trechos(v, "t_Nm", (l) => Math.max(num(l, "d_mm", 1), 0))
const barraTorcao: Croqui = {
  desenho: (d) => {
    const partes = escalonadaTorcao(d), fim = partes.at(-1), presa = escolha(d.v, "apoio").includes("duas")
    return <>
      {cada([...partes].reverse(), (t) => <Barra x={t.x} y={152 - t.h / 2} w={t.w} h={t.h} cor={t.i % 2 ? COR : ACO} ponta={t.i === partes.length - 1 && !presa} />)}<Centro de={[80, 152]} ate={[600, 152]} />
      <Engaste x={104} y1={66} y2={238} />{presa && fim && <Engaste x={fim.x + fim.w} y1={66} y2={238} lado={1} />}
      {cada(partes.filter((t) => t.carga !== 0), (t) => <Volta x={t.x + t.w - (t.i === partes.length - 1 ? 24 : 0)} y={152} r={t.h / 2 + 14} sentido={t.carga > 0 ? 1 : -1} />)}
      {cada(partes, (t) => <CotaH x1={t.x} x2={t.x + t.w} y={268} de={[152 + t.h / 2, 152 + t.h / 2]} />)}
    </>
  },
  letras: (d) => {
    const partes = escalonadaTorcao(d), segunda = partes[1]
    return [...dosTrechos(partes, (t) => [t.i < 2 ? medida(`d${INDICES[t.i]}`, `trechos|${t.i}|d_mm`, t.x + t.w / 2 - (t.i ? 20 : 0), 152) : sai(`d${INDICES[t.i]}`, t.x + t.w / 2, 152, "m", "medida")]),
      ...(segunda ? [carga("T", "trechos|1|t_Nm", segunda.x + segunda.w - 24, 152 - segunda.h / 2 - 30, "m")] : []), medida("G", "g_GPa", 560, 36)]
  },
}

// ------------------------------------------------------------------------------------- a seção real
/** A seção que veio do cálculo, no maior tamanho que cabe em volta de `c`. */
function forma(g: Geometria | null | undefined, c: Ponto, w: number, h: number) {
  const pontos: Ponto[] = [...(g?.cheios ?? []).flat().map((p): Ponto => [p[0]!, p[1]!]), ...(g?.aneis ?? []).flatMap(([r]): Ponto[] => [[-r!, -r!], [r!, r!]])]
  if (!pontos.length) return null
  const xs = pontos.map((p) => p[0]), ys = pontos.map((p) => p[1]), [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const k = Math.min(w / Math.max(x2 - x1, 1e-6), h / Math.max(y2 - y1, 1e-6)), em = ([x, y]: Ponto): Ponto => [c[0] + (x - (x1 + x2) / 2) * k, c[1] - (y - (y1 + y2) / 2) * k]
  const contornos = [...(g?.cheios ?? []), ...(g?.vazados ?? [])].map((l) => poligono(l.map((p) => em([p[0]!, p[1]!])))), aneis = (g?.aneis ?? []).flatMap(([r, dentro]) => [circulo(em([0, 0]), r! * k), ...(dentro ? [circulo(em([0, 0]), dentro * k)] : [])])
  const [a, b] = [em([x1, y2]), em([x2, y1])]
  return { d: [...contornos, ...aneis].join(""), esq: a[0], cima: a[1], dir: b[0], baixo: b[1] }
}
const SemForma = ({ c }: { c: Ponto }) => <><Caixa x={c[0] - 46} y={c[1] - 62} w={92} h={124} cor={FINO} brilho={null} quanto={8} raio={6} /><text x={c[0]} y={c[1] + 6} textAnchor="middle" fontSize="20" fill="var(--muted)">A, I, W</text></>
/** A seção ao lado da barra, com as medidas dela que estão à vista. */
const SecaoAoLado = ({ g, c, w = 116, h = 150 }: { g?: Geometria | null; c: Ponto; w?: number; h?: number }) => {
  const f = forma(g, c, w, h)
  return f ? <><Corpo d={f.d} cor={COR} corte /><Centro de={[f.esq - 16, c[1]]} ate={[f.dir + 16, c[1]]} /><Centro de={[c[0], f.cima - 14]} ate={[c[0], f.baixo + 14]} /></> : <SemForma c={c} />
}
const medidasDaSecao = (v: Entrada, [x, y]: Ponto): Letra[] => {
  const tipo = escolha(v, "tipo_secao"), campos: [string, string][] = tipo.startsWith("Ret") ? [["b", "b_mm"], ["h", "h_mm"]] : tipo.startsWith("Circ") ? [["d", "d_mm"]] : tipo === "Tubo circular" ? [["d", "d_mm"], ["t", "t_mm"]]
    : tipo.startsWith("Tubo") ? [["b", "b_mm"], ["h", "h_mm"], ["t", "t_mm"]] : tipo.startsWith("Inf") ? [["A", "a_mm2"], ["I", "i_mm4"], ["W", "w_mm3"]] : []
  return campos.map(([l, campo], i) => medida(l, campo, x, y + i * 28))
}

const CONDICOES: Record<string, (s: number) => number> = {
  "Articulada": (s) => Math.sin(Math.PI * s), "Engastada e livre": (s) => 1 - Math.cos((Math.PI / 2) * s), "Engastada e articulada": (s) => Math.sin(4.4934 * s) - 4.4934 * Math.cos(4.4934 * s) + 4.4934 * (1 - s), "Engastada nas duas": (s) => (1 - Math.cos(2 * Math.PI * s)) / 2,
}
const coluna: Croqui = {
  desenho: ({ v, g }) => {
    const nome = Object.keys(CONDICOES).find((k) => comeca(v, "condicao", k)) ?? "Articulada", f = CONDICOES[nome]!, x = 206, topo = 52, base = 268
    const pontos = Array.from({ length: 41 }, (_, i) => { const s = i / 40; return [f(s), base - s * (base - topo)] as const }), maior = Math.max(...pontos.map(([a]) => Math.abs(a)), 1e-6)
    return <>
      <Traco d={`M${pontos.map(([a, y]) => `${(x + (a / maior) * 58).toFixed(1)},${y.toFixed(1)}`).join("L")}`} cor={AZUL} traco={TRACEJADO} e={2.4} />
      <Caixa x={x - 11} y={topo} w={22} h={base - topo} brilho="em-pe" />
      {nome === "Articulada" ? <ApoioFixo em={[x, base]} /> : <Chao x1={x - 44} x2={x + 44} y={base} />}
      {nome === "Engastada nas duas" ? <g transform={`rotate(180 ${x} ${topo})`}><Chao x1={x - 44} x2={x + 44} y={topo} /></g> : nome !== "Engastada e livre" && cada([-1, 1], (s) => <><Circ c={[x + s * 17, topo + 7]} r={5} e={1.6} /><Reta de={[x + s * 24, topo - 8]} ate={[x + s * 24, topo + 22]} e={2.4} /></>)}
      <Seta de={[x, 0]} ate={[x, topo - (nome === "Engastada nas duas" ? 14 : 4)]} /><CotaV x={106} y1={topo} y2={base} de={[x - 26, x - 44]} /><SecaoAoLado g={g} c={[470, 132]} w={150} h={164} />
    </>
  },
  letras: ({ v }) => [carga("P", "p_kN", 222, 18), medida("L", "l_m", 106, 160), sai(/K = [\d,.]+/.exec(escolha(v, "condicao"))?.[0] ?? "K", 290, 160, "e", "medida"), medida("E", "e_GPa", 580, 40), ...medidasDaSecao(v, [470, 242])],
}

/** As reações sobem até o apoio; com cota de vão embaixo, a do comprimento desce mais. */
const daViga = ({ v }: Dados) => {
  const L = Math.max(num(v, "l_m", 6), 1e-6), esquema = escolha(v, "esquema"), a = num(v, "a_m", 1), b = num(v, "b_m", 5), em = (x: number) => 56 + (limitar(x, 0, L) / L) * 392
  const apoios: [number, "fixo" | "movel" | "esq" | "dir"][] = esquema.startsWith("Em balanço, engastada à e") ? [[0, "esq"]] : esquema.startsWith("Em balanço") ? [[L, "dir"]] : esquema.startsWith("Engastada à") ? [[0, "esq"], [L, "movel"]]
    : esquema.startsWith("Engastada nas") ? [[0, "esq"], [L, "dir"]] : esquema.startsWith("Dois apoios") ? [[a, "fixo"], [b, "movel"]] : esquema.startsWith("Contínua de 2") ? [[0, "fixo"], [a, "movel"], [L, "movel"]]
      : esquema.startsWith("Contínua de 3") ? [[0, "fixo"], [a, "movel"], [b, "movel"], [L, "movel"]] : [[0, "fixo"], [L, "movel"]]
  const cargas = linhasDe(v, "cargas").slice(0, 8), maior = Math.max(...cargas.flatMap((c) => [Math.abs(num(c, "valor", 0)), Math.abs(num(c, "valor2", 0))]), 1e-9)
  return { L, em, apoios, cargas, maior, interno: esquema.startsWith("Dois apoios") || esquema.startsWith("Contínua"), tres: esquema.startsWith("Dois apoios") || esquema.startsWith("Contínua de 3") }
}
const TOPO = 150
const viga: Croqui = {
  desenho: (d) => {
    const { L, em, apoios, cargas, interno, tres } = daViga(d), a = num(d.v, "a_m", 1), b = num(d.v, "b_m", 5)
    return <>
      <Caixa x={56} y={TOPO} w={392} h={18} brilho="deitado" />
      {cada(apoios, ([x, tipo]) => tipo === "fixo" ? <ApoioFixo em={[em(x), TOPO + 18]} /> : tipo === "movel" ? <ApoioMovel em={[em(x), TOPO + 18]} /> : <Engaste x={em(x)} y1={TOPO - 38} y2={TOPO + 58} lado={tipo === "esq" ? -1 : 1} />)}
      {cada(cargas, (c) => {
        const x1 = em(num(c, "x1_m", 0)), q = num(c, "valor", 0)
        if (c.tipo === "Distribuída") return <Distribuida x1={x1} x2={em(num(c, "x2_m", L))} y={TOPO} h={q < 0 ? -34 : 34} h2={(num(c, "valor2", q) / (Math.abs(q) || 1)) * 34} />
        return c.tipo === "Momento" ? <Momento c={[x1, TOPO + 9]} r={24} de={q >= 0 ? 130 : 50} ate={q >= 0 ? -60 : 240} /> : <Seta de={q >= 0 ? [x1, 62] : [x1, TOPO]} ate={q >= 0 ? [x1, TOPO - 2] : [x1, 62]} e={2.8} t={7} />
      })}
      {cada(apoios, ([x]) => <Seta de={[em(x), 258]} ate={[em(x), 214]} cor={ACO} />)}
      <CotaH x1={56} x2={448} y={302} de={262} />{interno && <CotaH x1={56} x2={em(a)} y={272} />}{tres && <CotaH x1={em(a)} x2={em(b)} y={272} />}<SecaoAoLado g={d.g} c={[558, 140]} w={100} h={124} />
    </>
  },
  letras: (d) => {
    const { L, em, apoios, cargas, interno, tres } = daViga(d), v = d.v, a = num(v, "a_m", 1), b = num(v, "b_m", 5)
    const postas: number[] = [], livre = (x: number) => { const n = postas.filter((p) => Math.abs(p - x) < 74).length; postas.push(x); return n * 25 }
    return [medida("L", "l_m", 252, 302), ...(interno ? [medida("a", "a_m", (56 + em(a)) / 2, 272)] : []), ...(tres ? [medida("b", "b_m", (em(a) + em(b)) / 2, 272)] : []),
      ...apoios.map(([x], i) => sai(`R_${"ABCD"[i]}`, em(x) + 12, 246, "e", "medida")),
      ...cargas.map((c, i): Letra => {
        const q = num(c, "valor", 0), x1 = em(num(c, "x1_m", 0)), junta = c.tipo === "Distribuída", x = junta ? (x1 + em(num(c, "x2_m", L))) / 2 - (cargas.some((o) => o.tipo === "Concentrada") ? 82 : 0) : x1, y = (junta ? TOPO - 52 : c.tipo === "Momento" ? TOPO - 36 : 46) - (junta ? 0 : livre(x1))
        return i === 0 && junta ? carga("q", "cargas|0|valor", x, y, "m") : sai(`${texto(q)} ${junta ? "kN/m" : c.tipo === "Momento" ? "kN·m" : "kN"}`, x, y)
      }), ...medidasDaSecao(v, [558, 226])]
  },
}

const flexao: Croqui = {
  desenho: ({ g }) => {
    const f = forma(g, [206, 150], 190, 212), cima = f?.cima ?? 60, baixo = f?.baixo ?? 240, [ts, ti] = g?.tensoes ?? [-1, 1], maior = Math.max(Math.abs(ts!), Math.abs(ti!), 1e-9), px = (t: number) => 446 + (t / maior) * 62
    return <>
      {f ? <Corpo d={f.d} cor={COR} corte /> : <SemForma c={[206, 150]} />}<Centro de={[(f?.esq ?? 160) - 22, 150]} ate={[(f?.dir ?? 252) + 22, 150]} /><Momento c={[60, 150]} r={34} de={130} ate={240} e={2.8} />
      <path d={`M446,${cima}L${px(ts!)},${cima}L${px(ti!)},${baixo}L446,${baixo}Z`} fill={fundo("var(--carga)", 18)} stroke="var(--carga)" strokeWidth={2.2} strokeLinejoin="round" /><Reta de={[446, cima - 14]} ate={[446, baixo + 14]} e={2.2} />
      {cada([cima, baixo], (y) => <Reta de={[(f?.dir ?? 252) + 8, y]} ate={[440, y]} cor={FINO} e={1} traco="3 5" />)}
    </>
  },
  letras: ({ v, g }) => {
    const f = forma(g, [206, 150], 190, 212), cima = f?.cima ?? 60, baixo = f?.baixo ?? 240, [ts, ti] = g?.tensoes ?? [], maior = Math.max(Math.abs(ts ?? 1), Math.abs(ti ?? 1), 1e-9), lado = (t: number): Letra["lado"] => (t >= 0 ? "e" : "d")
    return [carga("M", "m_kNm", 60, 96, "m"), carga("V", "v_kN", 60, 214, "m"), carga("N", "n_kN", 60, 246, "m"),
      ...(ts === undefined || ti === undefined ? [sai("σ", 446, 34)] : [sai(`${texto(ts, 1)} MPa`, 446 + (ts / maior) * 62 + (ts >= 0 ? 8 : -8), cima, lado(ts)), sai(`${texto(ti, 1)} MPa`, 446 + (ti / maior) * 62 + (ti >= 0 ? 8 : -8), baixo, lado(ti))]),
      ...medidasDaSecao(v, [330, 206])]
  },
}

const perfilNbr: Croqui = {
  desenho: ({ g }) => <>
    <SecaoAoLado g={g} c={[196, 150]} w={150} h={206} /><Momento c={[84, 150]} r={34} de={130} ate={240} e={2.8} /><Momento c={[196, 150]} r={128} de={-112} ate={-68} e={2.4} /><Seta de={[318, 92]} ate={[318, 160]} />
    <Barra x={392} y={132} w={218} h={30} /><ApoioFixo em={[400, 162]} k={0.8} /><ApoioMovel em={[602, 162]} k={0.8} />{cada([392, 501, 610], (x) => <Corpo d={poligono([[x - 7, 118], [x + 7, 118], [x, 131]])} cor={COR} e={1.6} />)}
    <CotaH x1={392} x2={501} y={98} de={116} /><CotaH x1={400} x2={602} y={212} de={184} />
  </>,
  letras: () => [carga("M_x", "mx_kNm", 74, 96, "m"), carga("M_y", "my_kNm", 280, 24, "e"), carga("V", "v_kN", 332, 74, "m"), carga("N", "n_kN", 74, 206, "m"), medida("L_b", "lb_m", 446, 98), medida("L_x", "lx_m", 501, 212), medida("L_y", "ly_m", 501, 244), medida("C_b", "cb", 560, 76), sai("x", 292, 150, "e", "medida")],
}

const montada = ({ v }: Dados) => {
  const partes = linhasDe(v, "partes").slice(0, 40).map((p) => ({ furo: p.tipo === "Furo", redonda: p.forma === "Círculo", b: Math.max(num(p, "b_mm", 0), 0), h: Math.max(num(p, p.forma === "Círculo" ? "b_mm" : "h_mm", 0), 0), x: num(p, "x_mm", 0), y: num(p, "y_mm", 0) }))
  const xs = partes.flatMap((p) => [p.x - p.b / 2, p.x + p.b / 2]), ys = partes.flatMap((p) => [p.y - p.h / 2, p.y + p.h / 2]), [x1, x2, y1, y2] = [Math.min(...xs, 0), Math.max(...xs, 1), Math.min(...ys, 0), Math.max(...ys, 1)]
  const k = Math.min(300 / (x2 - x1), 250 / (y2 - y1)), em = (x: number, y: number): Ponto => [260 + (x - (x1 + x2) / 2) * k, 158 - (y - (y1 + y2) / 2) * k]
  const area = partes.map((p) => (p.furo ? -1 : 1) * (p.redonda ? (Math.PI * p.b ** 2) / 4 : p.b * p.h)), A = area.reduce((s, a) => s + a, 0) || 1
  return { partes, k, em, cg: em(partes.reduce((s, p, i) => s + p.x * area[i]!, 0) / A, partes.reduce((s, p, i) => s + p.y * area[i]!, 0) / A), base: em(0, y1)[1], esq: em(x1, 0)[0], dir: em(x2, 0)[0] }
}
const secaoMontada: Croqui = {
  desenho: (d) => {
    const { partes, k, em, cg, base, esq, dir } = montada(d)
    return <>
      {cada(partes, (p) => { const c = em(p.x, p.y), caminho = p.redonda ? circulo(c, (p.b * k) / 2) : caixa(c[0] - (p.b * k) / 2, c[1] - (p.h * k) / 2, p.b * k, p.h * k); return p.furo ? <path d={caminho} fill={PAPEL} stroke={ACO} strokeWidth={1.7} strokeDasharray="5 3" /> : <Corpo d={caminho} cor={COR} corte /> })}
      <Centro de={[esq - 26, cg[1]]} ate={[dir + 40, cg[1]]} /><Centro de={[cg[0], 14]} ate={[cg[0], 306]} /><Circ c={cg} r={6} cor="var(--text)" e={1.8} cheio={PAPEL} /><circle cx={cg[0]} cy={cg[1]} r={2.2} fill="var(--text)" /><CotaV x={esq - 44} y1={cg[1]} y2={base} de={esq} />
    </>
  },
  letras: (d) => { const { cg, base, esq, dir } = montada(d); return [sai("CG", dir + 50, cg[1], "e", "medida"), sai("ȳ", esq - 44, (cg[1] + base) / 2, "m", "medida"), nota("machines.word.partsFromTable", 540, 296)] },
}

// ---------------------------------------------------------------------------- seções com esforços juntos
type Peca = { d: string; cotas?: React.ReactNode; letras: Letra[]; ponto?: Ponto; /** Onde os eixos se cruzam, quando não é no meio do desenho. */ centro?: Ponto }
/** Uma seção com as medidas dela à esquerda e as cargas na coluna da direita. */
const comEsforcos = (peca: (v: Entrada) => Peca, cargas: [keyof typeof simbolos, string, string][]): Croqui => ({
  desenho: ({ v }) => {
    const p = peca(v), [x, y] = p.centro ?? [240, 150]
    return <><Corpo d={p.d} cor={COR} corte /><Centro de={[90, y]} ate={[390, y]} /><Centro de={[x, 14]} ate={[x, 296]} />{p.cotas}{p.ponto && <Avaliado c={p.ponto} />}{cada(cargas, ([s], i) => simbolos[s]([462, 64 + i * 46]))}</>
  },
  letras: ({ v }) => {
    const { letras, centro: [x, y] = [240, 150] } = peca(v)
    return [...letras, ...cargas.map(([, letra, campo], i) => carga(letra, campo, 486, 64 + i * 46)), sai("y", x + 12, 16, "e", "medida"), sai("z", 398, y, "e", "medida")]
  },
})
const extra = (v: Entrada, h: number, alto: number, lado = 0): Ponto => [240 + lado, 150 - (v.ponto_extra === true ? limitar(num(v, "y_extra_mm", 0) / Math.max(h, 0.1), -0.5, 0.5) * alto : alto / 2 - 12)]
const retangulo = (v: Entrada, b: number, h: number): Peca => {
  const [w, a] = caber(b, h, 200, 216, 0.24)
  return { d: caixa(240 - w / 2, 150 - a / 2, w, a), ponto: extra(v, h, a), cotas: <><CotaH x1={240 - w / 2} x2={240 + w / 2} y={150 + a / 2 + 30} de={150 + a / 2} /><CotaV x={240 - w / 2 - 38} y1={150 - a / 2} y2={150 + a / 2} de={240 - w / 2} /></>,
    letras: [medida("b", "b_mm", 240, 150 + a / 2 + 30), medida("h", "h_mm", 240 - w / 2 - 38, 128)] }
}
const doPerfil = (v: Entrada) => {
  const h = num(v, "h_mm", 200), b = num(v, "b_mm", 100), [w, a] = caber(b, h, 196, 212, 0.3), kx = w / Math.max(b, 0.1), ky = a / Math.max(h, 0.1)
  return { h, w, a, tf: limitar(num(v, "tf_mm", 10) * ky, 8, a * 0.4), tw: limitar(num(v, "tw_mm", 6) * kx, 7, w * 0.5), x: 240 - w / 2, y: 150 - a / 2 }
}
const cotasDoPerfil = ({ w, a, tf, x, y }: ReturnType<typeof doPerfil>, alma: number) => <>
  <CotaH x1={x} x2={x + w} y={y + a + 28} de={y + a} /><CotaV x={x - 38} y1={y} y2={y + a} de={x} /><CotaV x={x + w + 26} y1={y} y2={y + tf} de={x + w} /><Chamada de={[x + w + 24, 206]} ate={[alma, 186]} />
</>
const letrasDoPerfil = ({ w, a, tf, x, y }: ReturnType<typeof doPerfil>): Letra[] => [medida("b", "b_mm", 240, y + a + 28), medida("h", "h_mm", x - 38, 128), medida("t_f", "tf_mm", x + w + 38, y + tf / 2, "e"), medida("t_w", "tw_mm", x + w + 28, 212, "e")]
const secaoI = (v: Entrada): Peca => {
  const p = doPerfil(v), { w, a, tf, tw, x, y } = p
  return { d: `M${x},${y}h${w}v${tf}h${-(w - tw) / 2}v${a - 2 * tf}h${(w - tw) / 2}v${tf}h${-w}v${-tf}h${(w - tw) / 2}v${-(a - 2 * tf)}h${-(w - tw) / 2}z`, ponto: extra(v, p.h, a), cotas: cotasDoPerfil(p, 240 + tw / 2), letras: letrasDoPerfil(p) }
}
const secaoU = (v: Entrada): Peca => {
  const p = doPerfil(v), { w, a, tf, tw, x, y } = p, corte = x - 74, [alma, mesas] = [tw * a, 2 * (w - tw) * tf]
  return { centro: [x + (alma * (tw / 2) + mesas * (tw + (w - tw) / 2)) / (alma + mesas), 150], d: `M${x},${y}h${w}v${tf}h${-(w - tw)}v${a - 2 * tf}h${w - tw}v${tf}h${-w}z`, ponto: extra(v, p.h, a), cotas: <>{cotasDoPerfil(p, x + tw)}<Circ c={[corte - 6, 150]} r={6} cor="var(--carga)" e={1.8} /><CotaH x1={corte - 6} x2={x + tw / 2} y={174} /></>,
    letras: [...letrasDoPerfil(p).map((l) => (l.letra === "h" ? { ...l, em: [x - 38, 96] as Ponto } : l)), sai("e", (corte + x) / 2, 188, "m", "medida"), nota("machines.word.shearCenter", corte - 6, 126)] }
}
const cantoneira = (v: Entrada): Peca => {
  const lado = 200, t = limitar((lado * num(v, "t_mm", 10)) / Math.max(num(v, "aba_mm", 100), 0.1), 10, 80), x = 196, y = 38, cg = (lado ** 2 + lado * t - t ** 2) / (2 * (2 * lado - t))
  return { centro: [x + cg, y + lado - cg], d: `M${x},${y}h${t}v${lado - t}h${lado - t}v${t}h${-lado}z`, letras: [medida("b", "aba_mm", x + lado / 2 + 20, y + lado + 30), medida("t", "t_mm", x - 26, y + 16, "d"), nota("machines.word.principalAxis", x + 172, 60)],
    cotas: <><CotaH x1={x} x2={x + lado} y={y + lado + 30} de={y + lado} /><CotaH x1={x} x2={x + t} y={y - 16} de={y} /><Reta de={[x - 26, y + lado + 26]} ate={[x + 172, y + 28]} cor="var(--carga)" e={1.4} traco="6 4" /></>, ponto: v.ponto_extra === true ? [x + t, y + lado - t] : [x + 6, y + 10] }
}
const tubo = (v: Entrada): Peca => {
  const b = num(v, "b_mm", 60), h = num(v, "h_mm", 100), [w, a] = caber(b, h, 196, 212, 0.3), t = limitar((w * num(v, "t_mm", 5)) / Math.max(b, 0.1), 7, Math.min(w, a) * 0.42), x = 240 - w / 2, y = 150 - a / 2
  return { d: caixa(x, y, w, a, 8) + caixa(x + t, y + t, w - 2 * t, a - 2 * t, 4), ponto: extra(v, h, a), letras: [medida("b", "b_mm", 240, y + a + 28), medida("h", "h_mm", x - 38, 128), medida("t", "t_mm", x + w + 40, 206, "e")],
    cotas: <><CotaH x1={x} x2={x + w} y={y + a + 28} de={y + a} /><CotaV x={x - 38} y1={y} y2={y + a} de={x} /><Chamada de={[x + w + 36, 204]} ate={[x + w - t / 2, 190]} /></> }
}
const torcaoRetangular: Croqui = {
  desenho: ({ v }) => {
    const [w, a] = caber(num(v, "b_mm", 60), num(v, "c_mm", 30), 170, 150, 0.24), x = 96, y = 236, dx = 300, dy = 96, c: Ponto = [x + w / 2, y - a / 2]
    const p = (px: number, py: number, k: number): Ponto => [px + dx * k, py - dy * k]
    return <>
      <Corpo d={poligono([p(x, y - a, 0), p(x + w, y - a, 0), p(x + w, y - a, 1), p(x, y - a, 1)])} quanto={26} /><Corpo d={poligono([p(x + w, y - a, 0), p(x + w, y, 0), p(x + w, y, 1), p(x + w, y - a, 1)])} quanto={10} /><Caixa x={x} y={y - a} w={w} h={a} cor={COR} corte />
      <Momento c={c} r={Math.min(a * 0.36, w * 0.32)} de={-150} ate={80} /><Avaliado c={[c[0], y - a]} /><CotaH x1={x} x2={x + w} y={y + 32} de={y} /><CotaV x={x - 32} y1={y - a} y2={y} de={x} />
      <Reta de={[p(x + w, y, 0)[0] + 16, y + 14]} ate={[p(x + w, y, 1)[0] + 16, p(x + w, y, 1)[1] + 14]} cor="var(--muted)" e={1.1} /><Momento c={[p(c[0], c[1], 1)[0] + 30, p(c[0], c[1], 1)[1]]} r={a / 2 + 14} de={60} ate={-60} />
    </>
  },
  letras: ({ v }) => {
    const [w, a] = caber(num(v, "b_mm", 60), num(v, "c_mm", 30), 170, 150, 0.24)
    return [carga("T", "torque_Nm", 96 + w / 2, 236 - a / 2, "m"), medida("b", "b_mm", 96 + w / 2, 268), medida("c", "c_mm", 64, 236 - a / 2), medida("L", "comprimento_mm", 96 + w + 178, 214, "e"), sai("τ", 96 + w / 2, 236 - a - 20), medida("G", "g_GPa", 566, 280)]
  },
}

// --------------------------------------------------------------------------------- treliça e pórtico
const daTrelica = ({ v }: Dados) => {
  const nos = linhasDe(v, "nos").slice(0, 60).map((n) => ({ nome: String(n.nome ?? ""), x: num(n, "x_m", 0), y: num(n, "y_m", 0), apoio: String(n.apoio ?? ""), fx: num(n, "fx_kN", 0), fy: num(n, "fy_kN", 0) }))
  const xs = nos.map((n) => n.x), ys = nos.map((n) => n.y), [x1, x2, y1, y2] = [Math.min(...xs, 0), Math.max(...xs, 0.1), Math.min(...ys, 0), Math.max(...ys, 0.1)], k = Math.min(400 / Math.max(x2 - x1, 1e-6), 150 / Math.max(y2 - y1, 1e-6))
  const em = (n: { x: number; y: number }): Ponto => [262 + (n.x - (x1 + x2) / 2) * k, 152 - (n.y - (y1 + y2) / 2) * k]
  return { nos: nos.map((n) => ({ ...n, p: em(n) })), barras: linhasDe(v, "barras").slice(0, 120).map((b) => [String(b.i ?? ""), String(b.j ?? "")] as const) }
}
const trelica: Croqui = {
  desenho: (d) => {
    const { nos, barras } = daTrelica(d), por = new Map(nos.map((n) => [n.nome, n.p]))
    return <>
      {cada(barras, ([i, j]) => { const a = por.get(i), b = por.get(j); return a && b ? <><Reta de={a} ate={b} cor={ACO} e={7} /><Reta de={a} ate={b} cor="var(--papel,var(--panel))" e={3} /></> : null })}
      {cada(nos.filter((n) => n.apoio && n.apoio !== "Livre"), (n) => n.apoio === "Pino" ? <ApoioFixo em={[n.p[0], n.p[1] + 6]} /> : n.apoio.endsWith("X") ? <g transform={`rotate(90 ${n.p[0]} ${n.p[1]})`}><ApoioMovel em={[n.p[0], n.p[1] + 6]} /></g> : <ApoioMovel em={[n.p[0], n.p[1] + 6]} />)}
      {cada(nos, (n) => <Disco c={n.p} r={7} cor={COR} e={2} brilho="esfera" quanto={40} />)}
      {cada(nos.filter((n) => n.fy), (n) => <Seta de={[n.p[0], n.p[1] + (n.fy < 0 ? 10 : -10)]} ate={[n.p[0], n.p[1] + (n.fy < 0 ? 58 : -58)]} />)}{cada(nos.filter((n) => n.fx), (n) => <Seta de={[n.p[0] + Math.sign(n.fx) * 10, n.p[1]]} ate={[n.p[0] + Math.sign(n.fx) * 58, n.p[1]]} />)}
      <SecaoAoLado g={d.g} c={[564, 136]} w={92} h={112} />
    </>
  },
  letras: (d) => {
    const { nos } = daTrelica(d)
    return [...nos.flatMap((n): Letra[] => [sai(n.nome, n.p[0] - 14, n.p[1] - 14, "m", "medida"), ...(n.fy ? [sai(`${texto(Math.abs(n.fy))} kN`, n.p[0], n.p[1] + (n.fy < 0 ? 72 : -72))] : []), ...(n.fx ? [sai(`${texto(Math.abs(n.fx))} kN`, n.p[0] + Math.sign(n.fx) * 66, n.p[1], n.fx > 0 ? "e" : "d")] : [])]), ...medidasDaSecao(d.v, [564, 214])]
  },
}

const portico: Croqui = {
  desenho: ({ v }) => {
    const console_ = comeca(v, "forma", "Console"), mao = escolha(v, "forma").includes("francesa"), presa = console_ || comeca(v, "base", "Eng"), h = num(v, "h_m", 3), l = num(v, "l_m", 5), k = Math.min(330 / Math.max(l, 0.1), 176 / Math.max(h, 0.1)), w = Math.max(l * k, 90), a = Math.max(h * k, 70), x = 306 - w / 2, y = 262 - a, x2 = x + w
    const viga = 14, mf = mao ? limitar(num(v, "a_m", 1.5) * k, 30, Math.min(w, a) * 0.92) : 0
    return <>
      <Distribuida x1={x} x2={x2} y={y - viga / 2} h={30} /><Seta de={[x - 74, y]} ate={[x - 10, y]} /><Seta de={[console_ ? x2 : (x + x2) / 2, y - 78]} ate={[console_ ? x2 : (x + x2) / 2, y - viga / 2 - 2]} e={3} t={7} />
      {mao && <Reta de={[x, y + mf]} ate={[x + mf, y]} cor={ACO} e={8} />}
      <Caixa x={x - viga / 2} y={y - viga / 2} w={viga} h={a + viga / 2} brilho="em-pe" />{!console_ && <Caixa x={x2 - viga / 2} y={y - viga / 2} w={viga} h={a + viga / 2} brilho="em-pe" />}<Caixa x={x - viga / 2} y={y - viga / 2} w={w + (console_ ? viga / 2 : viga)} h={viga} cor={COR} brilho="deitado" />
      {cada(console_ ? [x] : [x, x2], (p) => presa ? <Chao x1={p - 30} x2={p + 30} y={262} /> : <ApoioFixo em={[p, 262]} />)}
      <CotaV x={x2 + 62} y1={y} y2={262} de={[x2 + (console_ ? 6 : 12), (console_ ? x : x2) + 34]} /><CotaH x1={x} x2={x2} y={306} />{mao && <CotaV x={x + 40} y1={y} y2={y + mf} />}
    </>
  },
  letras: ({ v }) => {
    const console_ = comeca(v, "forma", "Console"), mao = escolha(v, "forma").includes("francesa"), h = num(v, "h_m", 3), l = num(v, "l_m", 5), k = Math.min(330 / Math.max(l, 0.1), 176 / Math.max(h, 0.1)), w = Math.max(l * k, 90), a = Math.max(h * k, 70), x = 306 - w / 2, y = 262 - a, meio = console_ ? x + w : 306
    const mf = mao ? limitar(num(v, "a_m", 1.5) * k, 30, Math.min(w, a) * 0.92) : 0
    return [carga("H", "h_kN", x - 48, y - 22, "m"), carga("P", "p_kN", meio + 14, Math.max(y - 70, 14)), carga("q", "q_kNm", console_ ? x + w * 0.35 : x + w * 0.2, Math.max(y - 52, 16), "m"), medida("L", "l_m", 306, 306), medida("h", "h_m", x + w + 62, y + a / 2), ...(mao ? [medida("a", "a_m", x + 40, y + mf / 2 + 6)] : [])]
  },
}

export const BARRAS: Record<string, Croqui> = {
  "Barra sob carga axial": barraAxial, "Barra sob carga axial excêntrica": barraExcentrica, barra_axial: barraEscalonada, barra_torcao: barraTorcao, coluna_simples: coluna, viga_reacoes: viga, flexao_secao: flexao, perfil_nbr8800: perfilNbr,
  secao_montada: secaoMontada, "Torção de seção retangular": torcaoRetangular, trelica_plana: trelica, portico_simples: portico,
  "Viga de seção retangular": comEsforcos((v) => retangulo(v, num(v, "b_mm", 20), num(v, "h_mm", 40)), [["Mx", "M", "momento_Nm"], ["V", "V", "cortante_kN"], ["N", "F", "forca_kN"]]),
  "Seção retangular com flexão biaxial": comEsforcos((v) => ({ ...retangulo(v, num(v, "b_mm", 40), num(v, "h_mm", 60)), ponto: undefined }), [["Mx", "M_z", "mz_Nm"], ["My", "M_y", "my_Nm"], ["N", "F", "forca_kN"]]),
  "Seção I sob força axial, flexão e cortante": comEsforcos(secaoI, [["Mx", "M", "momento_Nm"], ["V", "V", "cortante_kN"], ["N", "F", "forca_kN"]]),
  "Perfil U sob força axial, flexão e cortante": comEsforcos(secaoU, [["Mx", "M", "momento_Nm"], ["V", "V", "cortante_kN"], ["N", "F", "forca_kN"]]),
  "Cantoneira de abas iguais": comEsforcos(cantoneira, [["Mx", "M_z", "mz_Nm"], ["My", "M_y", "my_Nm"], ["N", "F", "forca_kN"]]),
  "Perfil tubular retangular (caixão)": comEsforcos(tubo, [["Mx", "M", "momento_Nm"], ["T", "T", "torque_Nm"], ["N", "F", "forca_kN"]]),
}
