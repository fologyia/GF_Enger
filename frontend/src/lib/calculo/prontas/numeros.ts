/** Arredondar, raiz, ângulo e logaritmo. */
import type { Montador, Montagem, Pronta } from "../conta"
import { nomeDaUnidade, potencia } from "../conta"
import { ErroDeFormula, percorrer, type No } from "../ler"
import { converter, ehAngulo, ehPura, lerUnidade, SEM_UNIDADE } from "../unidades"
import { arredondar, Falha, multiplo, numero, type Valor } from "../valores"

/** Uma conta sobre um número que fica na mesma unidade: arredondar 12,34 m dá 12,3 m. */
const mesma = (conta: (x: number, y: number) => number, padrao = 0): Montagem => ([no, segundo], m) => {
  const a = m.montar(no!), b = segundo ? m.montar(segundo) : null
  return { ...a, tipo: a.tipo === "data" ? "data" : "numero", literal: a.literal && (b?.literal ?? true), linha: a.linha || b?.linha, f: (i, j) => {
    const x = numero(a.f(i, j)), y = b ? numero(b.f(i, j)) : padrao
    return x instanceof Falha ? x : y instanceof Falha ? y : conta(x, y)
  } }
}
/** O segundo argumento na unidade do primeiro: `teto(2,3 m; 50 cm)` é 2,5 m. */
const comMultiplo = (modo: "cima" | "baixo" | "perto"): Montagem => ([no, passo], m) => {
  const a = m.montar(no!), b = passo ? m.montar(passo) : null, k = b ? m.alinhar(a, b, "add")[1] : 1
  return { ...a, tipo: "numero", linha: a.linha || b?.linha, f: (i, j) => {
    const x = numero(a.f(i, j)), y = b ? numero(b.f(i, j)) : 1
    return x instanceof Falha ? x : y instanceof Falha ? y : multiplo(x, y * k, modo)
  } }
}

const temGrauEscrito = (no: No) => { let achou = false; percorrer(no, (x) => { achou ||= (x.t === "fn" && ["pi", "radianos", "asen", "acos", "atan", "atan2"].includes(x.nome)) || (x.t === "nome" && /^(pi|π)$/i.test(x.nome)) }); return achou }
/** Seno e companhia: com unidade, converte; sem unidade, é radiano como no Excel, e a tela avisa. */
const angulo = (conta: (rad: number) => Valor, nome: string): Montagem => ([no], m) => {
  const a = m.montar(no!)
  if (!ehPura(a.u) || a.u.pct) throw new ErroDeFormula("units.angle", { nome, unidade: nomeDaUnidade(a.u) })
  const k = ehAngulo(a.u) ? converter(a.u, lerUnidade("rad")) : 1
  if (!ehAngulo(a.u) && !temGrauEscrito(no!)) m.amb.avisar("radians", { nome })
  return { ...a, u: SEM_UNIDADE, tipo: "numero", literal: undefined, f: (i, j) => { const x = numero(a.f(i, j)); return x instanceof Falha ? x : conta(x * k) } }
}
/** Tira o erro do número binário: sen(180°) é zero. */
const limpo = (x: number) => (Math.abs(x) < 1e-15 ? 0 : x)
const inversa = (conta: (x: number) => number): Montagem => ([no], m) => {
  const { f, pronta } = m.puro(no!, "asen")
  return { ...pronta, u: lerUnidade("rad"), tipo: "numero", literal: undefined, f: (i, j) => { const x = f(i, j); if (x instanceof Falha) return x; const v = conta(x); return Number.isNaN(v) ? new Falha("number") : v } }
}
const pura = (nome: string, conta: (x: number, y: number) => Valor, padrao = 0): Montagem => ([no, segundo], m) => {
  const a = m.puro(no!, nome), b = segundo ? m.puro(segundo, nome) : null
  return { ...a.pronta, u: SEM_UNIDADE, tipo: "numero", linha: a.pronta.linha || b?.pronta.linha, f: (i, j) => {
    const x = a.f(i, j), y = b ? b.f(i, j) : padrao
    return x instanceof Falha ? x : y instanceof Falha ? y : conta(x, y)
  } }
}
const raiz = (no: No, m: Montador): Pronta => {
  const a = m.montar(no), meio: Pronta = { f: () => 0.5, u: SEM_UNIDADE, tipo: "numero", literal: true }
  try {
    return { ...a, ...potencia(a, meio, { t: "num", v: 0.5 }) }
  } catch (e) {
    throw e instanceof ErroDeFormula ? new ErroDeFormula("units.root", e.dados) : e
  }
}

export const NUMEROS: Record<string, Montagem> = {
  arred: mesma((x, n) => arredondar(x, Math.trunc(n))),
  "arredondar.para.cima": mesma((x, n) => arredondar(x, Math.trunc(n), "cima")),
  "arredondar.para.baixo": mesma((x, n) => arredondar(x, Math.trunc(n), "baixo")),
  truncar: mesma((x, n) => arredondar(x, Math.trunc(n), "baixo")),
  int: mesma((x) => Math.floor(Number(x.toPrecision(15)))),
  abs: mesma((x) => Math.abs(x)),
  teto: comMultiplo("cima"),
  arredmultb: comMultiplo("baixo"),
  marred: comMultiplo("perto"),
  mod: ([no, divisor], m) => {
    const a = m.montar(no!), b = m.montar(divisor!), [ka, kb, u] = m.alinhar(a, b, "add")
    return { u, tipo: "numero", por: a.por ?? b.por, linha: a.linha || b.linha, f: (i, j) => {
      const x = numero(a.f(i, j)), y = numero(b.f(i, j))
      if (x instanceof Falha) return x
      if (y instanceof Falha) return y
      const d = y * kb
      return d === 0 ? new Falha("div0") : x * ka - d * Math.floor(Number(((x * ka) / d).toPrecision(14)))
    } }
  },
  sinal: ([no], m) => { const a = m.montar(no!); return { ...a, u: SEM_UNIDADE, tipo: "numero", f: (i, j) => { const x = numero(a.f(i, j)); return x instanceof Falha ? x : Math.sign(x) } } },
  raiz: ([no], m) => raiz(no!, m),
  potencia: ([base, expoente], m) => { const a = m.montar(base!), b = m.montar(expoente!); return { por: a.por ?? b.por, linha: a.linha || b.linha, ...potencia(a, b, expoente!) } },
  pi: () => ({ f: () => Math.PI, u: SEM_UNIDADE, tipo: "numero", literal: true }),
  sen: angulo((x) => limpo(Math.sin(x)), "sen"),
  cos: angulo((x) => limpo(Math.cos(x)), "cos"),
  tan: angulo((x) => { const c = Math.cos(x); return Math.abs(c) < 1e-15 ? new Falha("number") : limpo(Math.tan(x)) }, "tan"),
  asen: inversa(Math.asin),
  acos: inversa(Math.acos),
  atan: inversa(Math.atan),
  /** Como no Excel: primeiro o x, depois o y. */
  atan2: ([x, y], m) => {
    const a = m.montar(x!), b = m.montar(y!), [ka, kb] = m.alinhar(a, b, "add")
    return { u: lerUnidade("rad"), tipo: "numero", linha: a.linha || b.linha, f: (i, j) => {
      const p = numero(a.f(i, j)), q = numero(b.f(i, j))
      return p instanceof Falha ? p : q instanceof Falha ? q : Math.atan2(q * kb, p * ka)
    } }
  },
  radianos: ([no], m) => { const a = m.montar(no!), k = ehAngulo(a.u) ? converter(a.u, lerUnidade("rad")) : Math.PI / 180; return { ...a, u: lerUnidade("rad"), tipo: "numero", literal: undefined, f: (i, j) => { const x = numero(a.f(i, j)); return x instanceof Falha ? x : x * k } } },
  graus: ([no], m) => { const a = m.montar(no!), k = ehAngulo(a.u) ? converter(a.u, lerUnidade("°")) : 180 / Math.PI; return { ...a, u: lerUnidade("°"), tipo: "numero", literal: undefined, f: (i, j) => { const x = numero(a.f(i, j)); return x instanceof Falha ? x : x * k } } },
  exp: pura("exp", (x) => Math.exp(x)),
  ln: pura("ln", (x) => (x > 0 ? Math.log(x) : new Falha("number"))),
  log: pura("log", (x, b) => (x > 0 && b > 0 && b !== 1 ? limpo(b === 10 ? Math.log10(x) : Math.log(x) / Math.log(b)) : new Falha("number")), 10),
  log10: pura("log10", (x) => (x > 0 ? Math.log10(x) : new Falha("number"))),
}
