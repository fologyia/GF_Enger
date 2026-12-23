/** Datas. Uma data vazia dá resultado vazio, e não 1899. */
import type { Montador, Montagem, Pronta } from "../conta"
import type { No } from "../ler"
import { lerUnidade, SEM_UNIDADE } from "../unidades"
import { diaDaSemana, Falha, hoje, lerData, numero, partesDaData, serial, somarMeses, vazio, type Tipo, type Valor } from "../valores"
import { percorrerValores, umaVez } from "./somas"

/** O valor como data: a data mesmo, o número do Excel ou o texto "22/12/2026". */
function comoData(p: Pronta): (i: number, j: number) => number | null | Falha {
  return (i, j) => {
    const v = p.f(i, j)
    if (v instanceof Falha) return v
    if (vazio(v)) return null
    if (typeof v === "string") return lerData(v) ?? new Falha("date", { texto: v })
    return numero(v)
  }
}
/** Uma conta sobre datas e números; sem a primeira data, não há resultado. */
const conta = (tipo: Tipo, datas: number, fazer: (ns: number[]) => Valor, unidade = ""): Montagem => (args, m) => {
  const prontas = args.map((a) => m.montar(a)), ler = prontas.map((p, n) => (n < datas ? comoData(p) : (i: number, j: number) => numero(p.f(i, j))))
  return { u: unidade ? lerUnidade(unidade) : SEM_UNIDADE, tipo, por: prontas.find((p) => p.por)?.por, linha: prontas.some((p) => p.linha), f: (i, j) => {
    const ns: number[] = []
    for (const f of ler) { const x = f(i, j); if (x instanceof Falha) return x; if (x === null) return null; ns.push(x) }
    return fazer(ns)
  } }
}

const util = (n: number, feriados: ReadonlySet<number>) => diaDaSemana(n) !== 0 && diaDaSemana(n) !== 6 && !feriados.has(n)
/** Os feriados: uma coluna de datas ou uma data só. */
function lerFeriados(no: No | undefined, m: Montador): (i: number) => ReadonlySet<number> {
  if (!no) { const nenhum = new Set<number>(); return () => nenhum }
  const p = m.coluna(no), passar = percorrerValores(p)
  return umaVez(p.linha, (i) => {
    const datas = new Set<number>()
    passar(i, (v) => { const d = typeof v === "string" ? lerData(v) : typeof v === "number" ? v : null; if (d !== null) datas.add(Math.floor(d)) })
    return datas
  })
}

export const DATAS: Record<string, Montagem> = {
  hoje: () => { const n = hoje(); return { f: () => n, u: SEM_UNIDADE, tipo: "data" } },
  data: conta("data", 0, ([a, m, d]) => serial(Math.trunc(a!), Math.trunc(m!), Math.trunc(d!))),
  ano: conta("numero", 1, ([n]) => partesDaData(n!)[0]),
  mes: conta("numero", 1, ([n]) => partesDaData(n!)[1]),
  dia: conta("numero", 1, ([n]) => partesDaData(n!)[2]),
  /** Tipo 1: domingo é 1. Tipo 2: segunda é 1. */
  "dia.da.semana": conta("numero", 1, ([n, tipo = 1]) => (tipo === 2 ? ((diaDaSemana(n!) + 6) % 7) + 1 : diaDaSemana(n!) + 1)),
  "fimmes": conta("data", 1, ([n, meses]) => somarMeses(n!, Math.trunc(meses!), true)),
  datam: conta("data", 1, ([n, meses]) => somarMeses(n!, Math.trunc(meses!))),
  dias: conta("numero", 2, ([fim, comeco]) => Math.floor(fim!) - Math.floor(comeco!), "dias"),
  datadif: ([comeco, fim, unidade], m) => {
    const a = m.montar(comeco!), b = m.montar(fim!), u = m.montar(unidade!), [x, y] = [comoData(a), comoData(b)]
    return { u: SEM_UNIDADE, tipo: "numero", linha: a.linha || b.linha, f: (i, j) => {
      const p = x(i, j), q = y(i, j), modo = String(u.f(i, j) ?? "d").toLowerCase()
      if (p instanceof Falha) return p
      if (q instanceof Falha) return q
      if (p === null || q === null) return null
      if (q < p) return new Falha("number")
      if (modo === "d") return Math.floor(q) - Math.floor(p)
      const [a1, m1, d1] = partesDaData(p), [a2, m2, d2] = partesDaData(q), meses = (a2 - a1) * 12 + m2 - m1 - (d2 < d1 ? 1 : 0)
      return modo.startsWith("m") ? meses : Math.floor(meses / 12)
    } }
  },
  diatrabalho: ([inicio, dias, feriados], m) => {
    const a = m.montar(inicio!), b = m.montar(dias!), ler = comoData(a), feriado = lerFeriados(feriados, m)
    return { u: SEM_UNIDADE, tipo: "data", linha: a.linha || b.linha, f: (i, j) => {
      const n = ler(i, j), k = numero(b.f(i, j)), livres = feriado(i)
      if (n instanceof Falha || n === null) return n
      if (k instanceof Falha) return k
      const passo = Math.sign(k)
      let d = Math.floor(n)
      for (let faltam = Math.min(Math.abs(Math.trunc(k)), 100_000); faltam > 0;) { d += passo; if (util(d, livres)) faltam-- }
      return d
    } }
  },
  diatrabalhototal: ([inicio, fim, feriados], m) => {
    const a = m.montar(inicio!), b = m.montar(fim!), [x, y] = [comoData(a), comoData(b)], feriado = lerFeriados(feriados, m)
    return { u: lerUnidade("dias"), tipo: "numero", linha: a.linha || b.linha, f: (i, j) => {
      const p = x(i, j), q = y(i, j), livres = feriado(i)
      if (p instanceof Falha || p === null) return p
      if (q instanceof Falha || q === null) return q
      const [de, ate] = [Math.floor(Math.min(p, q)), Math.floor(Math.max(p, q))]
      if (ate - de > 200_000) return new Falha("number")
      let n = 0
      for (let d = de; d <= ate; d++) if (util(d, livres)) n++
      return q < p ? -n : n
    } }
  },
}
