/** Do esboço às regiões que viram sólido: contornos fechados, com os furos de cada um, e as arestas da face que ele segue. */
import { esContornos, esResolver, esSistema } from "@/modules/secao/prancheta/esboco.js"

import { parar, type Contorno, type Curva, type Esboco, type Ponto, type Referencia } from "./tipos"

export type Trecho =
  | { tipo: "linha"; curva: string; a: Ponto; b: Ponto }
  | { tipo: "arco"; curva: string; a: Ponto; meio: Ponto; b: Ponto }
  | { tipo: "circulo"; curva: string; c: Ponto; r: number }
/** Um contorno fechado, no sentido anti-horário. */
export interface Laco { trechos: Trecho[]; pontos: Ponto[]; area: number }
export interface Regiao { fora: Laco; furos: Laco[] }

const VOLTA = 2 * Math.PI
const em = (c: Ponto, r: number, t: number): Ponto => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]
const areaDe = (p: Ponto[]) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]!; return s + x * v - u * y }, 0) / 2

/** O arco do editor vai de `a` para `b` no sentido anti-horário: os pontos dele, das duas pontas. */
function doArco(esboco: Esboco, c: Curva): Ponto[] {
  const [o, a, b] = c.pontos.map((p) => esboco.pontos[p]!) as [Ponto, Ponto, Ponto]
  const r = Math.hypot(a[0] - o[0], a[1] - o[1]), ta = Math.atan2(a[1] - o[1], a[0] - o[0])
  let volta = (Math.atan2(b[1] - o[1], b[0] - o[0]) - ta) % VOLTA
  if (volta <= 0) volta += VOLTA
  const n = 2 * Math.max(1, Math.ceil(volta / 0.35))
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? a : i === n ? b : em(o, r, ta + (volta * i) / n)))
}

const virar = (t: Trecho): Trecho => (t.tipo === "circulo" ? t : { ...t, a: t.b, b: t.a })

function lacos(esboco: Esboco): Laco[] {
  const { lacos: fechados, circulos, soltas, bifurcacoes } = esContornos(esboco)
  if (soltas.length) parar("esbocoAberto", { count: soltas.length })
  if (bifurcacoes.length) parar("esbocoBifurca", { count: bifurcacoes.length })
  const porId = new Map(esboco.curvas.map((c) => [c.id, c]))
  const saida: Laco[] = fechados.map((laco) => {
    let trechos: Trecho[] = []
    let pontos: Ponto[] = []
    for (const { curva, sentido } of laco) {
      const c = porId.get(curva)!
      let caminho = c.tipo === "linha" ? c.pontos.map((p) => esboco.pontos[p]!) : doArco(esboco, c)
      if (sentido !== 1) caminho = [...caminho].reverse()
      const a = caminho[0]!, b = caminho.at(-1)!
      trechos.push(c.tipo === "linha" ? { tipo: "linha", curva, a, b } : { tipo: "arco", curva, a, meio: caminho[(caminho.length - 1) / 2]!, b })
      pontos.push(...caminho.slice(0, -1))
    }
    const area = areaDe(pontos)
    if (area < 0) { trechos = trechos.map(virar).reverse(); pontos = pontos.reverse() }
    return { trechos, pontos, area: Math.abs(area) }
  })
  for (const id of circulos) {
    const c = porId.get(id)!, centro = esboco.pontos[c.pontos[0]!]!, r = c.raio!
    saida.push({ trechos: [{ tipo: "circulo", curva: id, c: centro, r }], pontos: Array.from({ length: 48 }, (_, i) => em(centro, r, (VOLTA * i) / 48)), area: Math.PI * r * r })
  }
  return saida
}

function dentro([x, y]: Ponto, poligono: Ponto[]): boolean {
  let sim = false
  poligono.forEach(([ax, ay], i) => {
    const [bx, by] = poligono[(i + 1) % poligono.length]!
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) sim = !sim
  })
  return sim
}

const lado = (a: Ponto, b: Ponto, p: Ponto) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
const cruzam = (p: Ponto[], q: Ponto[]) => p.some((a, i) => {
  const b = p[(i + 1) % p.length]!
  return q.some((c, j) => {
    const d = q[(j + 1) % q.length]!
    return lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0
  })
})

/** As regiões do esboço: contorno dentro de contorno é furo, e contorno dentro de furo é outra região. */
export function regioes(esboco: Esboco): Regiao[] {
  const todos = lacos(esboco).sort((a, b) => b.area - a.area)
  if (!todos.length) parar("esbocoVazio")
  if (todos.some((l) => l.area < 1e-9)) parar("esbocoSemArea")
  todos.forEach((a, i) => { for (const b of todos.slice(i + 1)) if (cruzam(a.pontos, b.pontos)) parar("contornosCruzam") })
  // Do maior para o menor, o último que contém este é o vizinho de fora.
  const saida: Regiao[] = [], donos = new Map<Laco, Regiao | null>()
  todos.forEach((l, i) => {
    const pai = todos.slice(0, i).findLast((m) => dentro(l.pontos[0]!, m.pontos))
    const regiao = pai && donos.get(pai)
    if (regiao) { regiao.furos.push(l); donos.set(l, null) } else {
      const nova: Regiao = { fora: l, furos: [] }
      saida.push(nova); donos.set(l, nova)
    }
  })
  return saida
}

const PREFIXO = "ref"
const perto = (a: Ponto, b: Ponto) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6
export const chaveDa = (c: Pick<Referencia, "outra" | "i" | "n">) => `${c.outra}#${c.i}/${c.n}`

const daBorda = (curva: string) => `${curva}b`
const naBorda = (c: { c: Ponto; r: number }): Ponto => [c.c[0] + c.r, c.c[1]]

/** Traz o contorno da face para o esboço: curvas de construção, com os pontos presos, para cotar e apoiar o desenho. */
export function trazerContorno(esboco: Esboco, contorno: Contorno[]): { esboco: Esboco; referencias: Referencia[] } {
  const novo: Esboco = { ...esboco, pontos: { ...esboco.pontos }, curvas: [...esboco.curvas], restricoes: [...esboco.restricoes] }
  const presos: string[] = [], referencias: Referencia[] = []
  let n = 0
  const livre = () => { do n += 1; while (`${PREFIXO}${n}` in novo.pontos || novo.curvas.some((c) => c.id === `${PREFIXO}${n}`)); return `${PREFIXO}${n}` }
  const ponto = (p: Ponto) => {
    const achado = presos.find((id) => perto(novo.pontos[id]!, p))
    if (achado) return achado
    const id = livre()
    novo.pontos[id] = p
    novo.restricoes.push({ id: `${id}f`, tipo: "fixo", curvas: [], pontos: [id], valores: [...p] })
    presos.push(id)
    return id
  }
  for (const c of contorno) {
    const pontos = c.tipo === "linha" ? [ponto(c.a), ponto(c.b)] : c.tipo === "arco" ? [ponto(c.c), ponto(c.a), ponto(c.b)] : [ponto(c.c)]
    const id = livre()
    novo.curvas.push({ id, tipo: c.tipo, pontos, construcao: true, ...(c.tipo === "circulo" ? { raio: c.r } : {}) })
    if (c.tipo === "circulo") {
      // Um ponto preso na borda segura o raio: sem ele, a referência se deixaria arrastar.
      const borda = daBorda(id)
      novo.pontos[borda] = naBorda(c)
      novo.restricoes.push({ id: `${borda}f`, tipo: "fixo", curvas: [], pontos: [borda], valores: naBorda(c) },
        { id: `${borda}c`, tipo: "na_curva", curvas: [id], pontos: [borda] })
    }
    referencias.push({ curva: id, outra: c.outra, i: c.i, n: c.n })
  }
  return { esboco: novo, referencias }
}

/**
 * O esboço com as referências no lugar em que as arestas da face estão agora. A que não tem mais a aresta fica onde
 * estava e volta em `perdidas`: quem decide é a pessoa.
 */
export function acompanhar(esboco: Esboco, referencias: Referencia[], contorno: Contorno[]): { esboco: Esboco; perdidas: string[] } {
  const porChave = new Map(contorno.map((c) => [chaveDa(c), c])), curvas = new Map(esboco.curvas.map((c) => [c.id, c]))
  const lugares = new Map<string, Ponto>(), raios = new Map<string, number>(), perdidas: string[] = []
  for (const r of referencias) {
    const curva = curvas.get(r.curva), agora = porChave.get(chaveDa(r))
    if (!curva) continue
    if (!agora || agora.tipo !== curva.tipo) { perdidas.push(r.curva); continue }
    let alvos: Ponto[] = agora.tipo === "linha" ? [agora.a, agora.b] : agora.tipo === "arco" ? [agora.c, agora.a, agora.b] : [agora.c]
    if (agora.tipo === "linha") {
      // A aresta pode ter virado de sentido: fica o que menos mexe nas pontas.
      const [p, q] = curva.pontos.map((id) => esboco.pontos[id]!) as [Ponto, Ponto], d = (a: Ponto, b: Ponto) => Math.hypot(a[0] - b[0], a[1] - b[1])
      if (d(p, agora.b) + d(q, agora.a) < d(p, agora.a) + d(q, agora.b)) alvos = [agora.b, agora.a]
    }
    curva.pontos.forEach((id, i) => lugares.set(id, alvos[i]!))
    if (agora.tipo === "circulo") {
      raios.set(curva.id, agora.r)
      if (daBorda(curva.id) in esboco.pontos) lugares.set(daBorda(curva.id), naBorda(agora))
    }
  }
  const mudou = [...lugares].some(([id, p]) => !perto(esboco.pontos[id]!, p)) || [...raios].some(([id, r]) => Math.abs(curvas.get(id)!.raio! - r) > 1e-6)
  if (!mudou) return { esboco, perdidas }
  const novo: Esboco = {
    ...esboco,
    pontos: { ...esboco.pontos },
    restricoes: esboco.restricoes.map((r) => (r.tipo === "fixo" && lugares.has(r.pontos?.[0] ?? "") ? { ...r, valores: [...lugares.get(r.pontos![0]!)!] } : r)),
    curvas: esboco.curvas.map((c) => (raios.has(c.id) ? { ...c, raio: raios.get(c.id)! } : { ...c })),
  }
  const s = esSistema(novo), { q, convergiu } = esResolver(s)
  if (!convergiu) parar("esbocoNaoAcompanha")
  for (const [id, i] of s.colunas) novo.pontos[id] = [q[i]!, q[i + 1]!]
  novo.curvas = novo.curvas.map((c) => (c.tipo === "circulo" ? { ...c, raio: q[s.raios.get(c.id)!]! } : c))
  return { esboco: novo, perdidas }
}
