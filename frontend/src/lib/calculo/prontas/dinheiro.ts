/** Parcela, valor presente, juros e retorno, com o sinal do Excel: o que sai do bolso é negativo. */
import type { Montador, Montagem, Pronta } from "../conta"
import type { No } from "../ler"
import { PORCENTO, type Unidade } from "../unidades"
import { Falha, numero, type Valor } from "../valores"
import { juntarNumeros, umaVez } from "./somas"

type Ler = (i: number, j: number) => number | Falha
/** Os valores em dinheiro na mesma unidade, e os outros (taxa, parcelas) como número puro. */
function preparar(m: Montador, nome: string, puros: (No | undefined)[], valores: (No | undefined)[]): { ler: Ler[]; u: Unidade; linha: boolean } {
  const linhas: (boolean | undefined)[] = []
  const deles = puros.map((no): Ler => { if (!no) return () => 0; const p = m.puro(no, nome); linhas.push(p.pronta.linha); return p.f })
  const prontas = valores.map((no) => (no ? m.montar(no) : null)), guia = prontas.find((p): p is Pronta => !!p && !p.literal) ?? prontas.find((p) => p) ?? null
  const doDinheiro = prontas.map((p): Ler => {
    if (!p) return () => 0
    linhas.push(p.linha)
    const k = guia && p !== guia ? m.alinhar(guia, p, "add")[1] : 1
    return (i, j) => { const x = numero(p.f(i, j)); return x instanceof Falha ? x : x * k }
  })
  return { ler: [...deles, ...doDinheiro], u: guia?.u ?? { reais: {}, moeda: {} }, linha: linhas.some(Boolean) }
}
/** Lê tudo, para no primeiro erro e faz a conta. */
const rodar = (ler: Ler[], conta: (ns: number[]) => Valor) => (i: number, j: number): Valor => {
  const ns: number[] = []
  for (const f of ler) { const x = f(i, j); if (x instanceof Falha) return x; ns.push(x) }
  const v = conta(ns)
  return typeof v === "number" && !Number.isFinite(v) ? new Falha("number") : v
}

const parcela = (i: number, n: number, vp: number, vf: number, comeco: number) => (i === 0 ? -(vp + vf) / n : (-(vp * (1 + i) ** n + vf) * i) / (((1 + i) ** n - 1) * (comeco ? 1 + i : 1)))
const futuro = (i: number, n: number, p: number, vp: number, comeco: number) => (i === 0 ? -(vp + p * n) : -(vp * (1 + i) ** n + (p * (comeco ? 1 + i : 1) * ((1 + i) ** n - 1)) / i))
const presente = (i: number, n: number, p: number, vf: number, comeco: number) => (i === 0 ? -(vf + p * n) : -(vf + (p * (comeco ? 1 + i : 1) * ((1 + i) ** n - 1)) / i) / (1 + i) ** n)

/** O juro da parcela `k`. O resto dela é amortização. */
function juros(i: number, k: number, n: number, vp: number, vf: number, comeco: number): Valor {
  if (k < 1 || k > n) return new Falha("number")
  const p = parcela(i, n, vp, vf, comeco)
  if (comeco && k === 1) return 0
  const j = futuro(i, k - 1, p, vp, comeco) * i
  return comeco ? j / (1 + i) : j
}

/** Onde a função cruza zero: anda pela tangente e, se ela fugir, divide o intervalo. */
export function resolver(f: (x: number) => number, palpite: number, minimo: number, maximo: number): number | null {
  let x = palpite
  for (let k = 0; k < 40; k++) {
    const y = f(x), h = 1e-7 * Math.max(1, Math.abs(x)), d = (f(x + h) - y) / h
    if (Math.abs(y) < 1e-10) return x
    const novo = x - y / d
    if (!Number.isFinite(novo) || novo <= minimo || novo >= maximo) break
    if (Math.abs(novo - x) < 1e-13 * Math.max(1, Math.abs(x))) return novo
    x = novo
  }
  const pontos = Array.from({ length: 240 }, (_, k) => minimo + (maximo - minimo) * ((k + 1) / 241) ** 3)
  for (let k = 1; k < pontos.length; k++) {
    let [a, b] = [pontos[k - 1]!, pontos[k]!]
    if (!(f(a) * f(b) <= 0)) continue
    for (let v = 0; v < 200; v++) { const meio = (a + b) / 2; if (f(a) * f(meio) <= 0) b = meio; else a = meio }
    return (a + b) / 2
  }
  return null
}

export const DINHEIRO: Record<string, Montagem> = {
  pgto: ([taxa, n, vp, vf, tipo], m) => { const { ler: [i, k, c, a, b], u, linha } = preparar(m, "pgto", [taxa, n, tipo], [vp, vf]); return { u, tipo: "numero", linha, f: rodar([i!, k!, a!, b!, c!], ([i, n, vp, vf, c]) => parcela(i!, n!, vp!, vf!, c!)) } },
  vp: ([taxa, n, p, vf, tipo], m) => { const { ler: [i, k, c, a, b], u, linha } = preparar(m, "vp", [taxa, n, tipo], [p, vf]); return { u, tipo: "numero", linha, f: rodar([i!, k!, a!, b!, c!], ([i, n, p, vf, c]) => presente(i!, n!, p!, vf!, c!)) } },
  vf: ([taxa, n, p, vp, tipo], m) => { const { ler: [i, k, c, a, b], u, linha } = preparar(m, "vf", [taxa, n, tipo], [p, vp]); return { u, tipo: "numero", linha, f: rodar([i!, k!, a!, b!, c!], ([i, n, p, vp, c]) => futuro(i!, n!, p!, vp!, c!)) } },
  nper: ([taxa, p, vp, vf, tipo], m) => {
    const { ler: [i, c, a, b, d], linha } = preparar(m, "nper", [taxa, tipo], [p, vp, vf])
    return { u: { reais: {}, moeda: {} }, tipo: "numero", linha, f: rodar([i!, c!, a!, b!, d!], ([i, c, p, vp, vf]) => {
      if (i === 0) return p === 0 ? new Falha("div0") : -(vp! + vf!) / p!
      const q = (p! * (c ? 1 + i! : 1)) / i!
      return Math.log((q - vf!) / (vp! + q)) / Math.log(1 + i!)
    }) }
  },
  taxa: ([n, p, vp, vf, tipo, palpite], m) => {
    const { ler: [k, c, g, a, b, d], linha } = preparar(m, "taxa", [n, tipo, palpite], [p, vp, vf])
    return { u: PORCENTO, tipo: "numero", linha, f: rodar([k!, c!, g!, a!, b!, d!], ([n, c, g, p, vp, vf]) => {
      const x = resolver((i) => (Math.abs(i) < 1e-12 ? vp! + p! * n! + vf! : vp! * (1 + i) ** n! + (p! * (c ? 1 + i : 1) * ((1 + i) ** n! - 1)) / i + vf!), g || 0.1, -0.99, 10)
      return x === null ? new Falha("number") : x * 100
    }) }
  },
  ipgto: ([taxa, k, n, vp, vf, tipo], m) => { const { ler: [i, q, t, c, a, b], u, linha } = preparar(m, "ipgto", [taxa, k, n, tipo], [vp, vf]); return { u, tipo: "numero", linha, f: rodar([i!, q!, t!, a!, b!, c!], ([i, k, n, vp, vf, c]) => juros(i!, k!, n!, vp!, vf!, c!)) } },
  ppgto: ([taxa, k, n, vp, vf, tipo], m) => {
    const { ler: [i, q, t, c, a, b], u, linha } = preparar(m, "ppgto", [taxa, k, n, tipo], [vp, vf])
    return { u, tipo: "numero", linha, f: rodar([i!, q!, t!, a!, b!, c!], ([i, k, n, vp, vf, c]) => { const j = juros(i!, k!, n!, vp!, vf!, c!); return typeof j === "number" ? parcela(i!, n!, vp!, vf!, c!) - j : j }) }
  },
  /** Valor presente de um fluxo, com o primeiro valor já um período à frente, como no Excel. */
  vpl: ([taxa, ...valores], m) => {
    const t = m.puro(taxa!, "vpl"), prontas = valores.map((v) => m.coluna(v, valores.length === 1)), muda = t.pronta.linha || prontas.some((p) => p.linha)
    const juntar = juntarNumeros(prontas.map((p) => ({ p, k: 1 })))
    return { u: prontas[0]!.u, tipo: "numero", linha: muda, f: umaVez(muda, (i): Valor => {
      const x = t.f(i, 0), ns = juntar(i)
      return x instanceof Falha ? x : ns instanceof Falha ? ns : ns.reduce((s, v, k) => s + v / (1 + x) ** (k + 1), 0)
    }) }
  },
  tir: ([coluna, palpite], m) => {
    const c = m.coluna(coluna!), g = palpite ? m.puro(palpite, "tir") : null, juntar = juntarNumeros([{ p: c, k: 1 }])
    return { u: PORCENTO, tipo: "numero", linha: c.linha, f: umaVez(c.linha, (i): Valor => {
      const ns = juntar(i), inicio = g ? g.f(i, 0) : 0.1
      if (ns instanceof Falha) return ns
      if (inicio instanceof Falha) return inicio
      if (!ns.some((v) => v > 0) || !ns.some((v) => v < 0)) return new Falha("number")
      const x = resolver((r) => ns.reduce((s, v, k) => s + v / (1 + r) ** k, 0), inicio, -0.99, 10)
      return x === null ? new Falha("number") : x * 100
    }) }
  },
}
