/** Soma, média, maior e parecidas; o acumulado e a linha de cima. */
import type { Montador, Montagem, Pronta } from "../conta"
import { vezes } from "../conta"
import { chaveDoNome, ErroDeFormula, type No } from "../ler"
import { SEM_UNIDADE, textoDaUnidade, unir, type Unidade } from "../unidades"
import { Falha, numero, vazio, type Valor } from "../valores"

/** Passa pelos valores de um argumento: as linhas de uma coluna, ou o valor só. */
export type Percorrer = (i: number, ver: (v: Valor, daColuna: boolean) => void) => void
export function percorrerValores(p: Pronta): Percorrer {
  const { por } = p
  if (!por) return (i, ver) => ver(p.f(i, 0), false)
  return (i, ver) => { for (let j = 0; j < por.n; j++) ver(p.f(i, j), true) }
}

/** Uma conta que não muda de linha para linha é feita uma vez só. */
export function umaVez<T>(muda: boolean | undefined, conta: (i: number) => T): (i: number) => T {
  if (muda) return conta
  let feita: { v: T } | undefined
  return (i) => (feita ??= { v: conta(i) }).v
}

/** Os argumentos na mesma unidade. Com um só, `soma(Custo)` dentro da tabela é a coluna toda. */
function argumentos(args: No[], m: Montador): { partes: { p: Pronta; k: number }[]; u: Unidade; muda: boolean } {
  const prontas = args.map((a) => m.coluna(a, args.length === 1))
  // O primeiro argumento com unidade manda; os números escritos na conta seguem a dele.
  const guia = prontas.find((p) => !p.literal) ?? prontas[0]!
  let u = guia.u
  const partes = prontas.map((p) => {
    if (p === guia) return { p, k: 1 }
    const [, k, nova] = m.alinhar({ ...guia, u }, p, "add")
    u = nova
    return { p, k }
  })
  return { partes, u, muda: prontas.some((p) => p.linha) }
}

/** Os números dos argumentos. Na coluna, vazio e texto ficam de fora, como no Excel; o erro passa adiante. */
export function juntarNumeros(partes: { p: Pronta; k: number }[]): (i: number) => number[] | Falha {
  const listas = partes.map(({ p, k }) => ({ k, passar: percorrerValores(p) }))
  return (i) => {
    const saida: number[] = []
    const falhas: Falha[] = []
    for (const { k, passar } of listas) {
      passar(i, (v, daColuna) => {
        if (typeof v === "number") saida.push(v * k)
        else if (v instanceof Falha) falhas.push(v)
        else if (!daColuna && !vazio(v)) { const n = numero(v); if (n instanceof Falha) falhas.push(n); else saida.push(n * k) }
      })
    }
    return falhas[0] ?? saida
  }
}

const deNumeros = (conta: (ns: number[]) => Valor): Montagem => (args, m) => {
  const { partes, u, muda } = argumentos(args, m)
  const juntar = juntarNumeros(partes)
  const f = umaVez(muda, (i) => { const ns = juntar(i); return ns instanceof Falha ? ns : conta(ns) })
  return { f, u, tipo: partes[0]!.p.tipo === "data" ? "data" : "numero", linha: muda }
}
export const somaDe = (ns: number[]) => { let s = 0; for (const n of ns) s += n; return s }
export const mediaDe = (ns: number[]): Valor => (ns.length ? somaDe(ns) / ns.length : new Falha("div0"))
export const maiorDe = (ns: number[]) => ns.reduce((a, b) => Math.max(a, b), ns[0] ?? 0)
export const menorDe = (ns: number[]) => ns.reduce((a, b) => Math.min(a, b), ns[0] ?? 0)
const crescente = (ns: number[]) => [...ns].sort((a, b) => a - b)

const contar = (conta: (v: Valor) => boolean): Montagem => (args, m) => {
  const prontas = args.map((a) => m.coluna(a, args.length === 1)), muda = prontas.some((p) => p.linha)
  const listas = prontas.map(percorrerValores)
  return { u: SEM_UNIDADE, tipo: "numero", linha: muda, f: umaVez(muda, (i) => {
    let n = 0
    for (const passar of listas) passar(i, (v) => { if (conta(v)) n++ })
    return n
  }) }
}

const posicao = (maior: boolean): Montagem => ([coluna, k], m) => {
  const c = m.coluna(coluna!), pos = m.valor(k!), ler = juntarNumeros([{ p: c, k: 1 }])
  const juntar = umaVez(c.linha, (i) => { const ns = ler(i); return ns instanceof Falha ? ns : crescente(ns) })
  return { u: c.u, tipo: c.tipo, linha: c.linha || pos.linha, f: (i, j) => {
    const ns = juntar(i), n = numero(pos.f(i, j))
    if (ns instanceof Falha) return ns
    if (n instanceof Falha) return n
    return ns[maior ? ns.length - Math.trunc(n) : Math.trunc(n) - 1] ?? new Falha("number")
  } }
}

/** A unidade de um produto e o fator que ela traz. */
function produto(prontas: Pronta[]): { u: Unidade; fator: number } {
  let u: Unidade = SEM_UNIDADE, fator = 1
  for (const p of prontas) {
    const junto = unir(u, p.u, 1)
    u = junto.unidade
    fator *= junto.fator
  }
  return { u, fator }
}

/** A coluna da própria tabela a que `anterior` e `acumulado` se referem. */
function colunaPropria(no: No, m: Montador, funcao: string) {
  const { tabela } = m.amb
  if (!tabela) throw new ErroDeFormula("onlyInTable", { nome: funcao })
  const nome = no.t === "nome" ? no.nome : no.t === "col" && chaveDoNome(no.tabela) === tabela.chave ? no.coluna : null
  const coluna = nome === null ? undefined : tabela.porChave.get(chaveDoNome(nome))
  if (!coluna) throw new ErroDeFormula("ownColumn", { nome: funcao, tabela: tabela.nome })
  return coluna
}

export const SOMAS: Record<string, Montagem> = {
  soma: deNumeros(somaDe),
  media: deNumeros(mediaDe),
  maximo: deNumeros(maiorDe),
  minimo: deNumeros(menorDe),
  med: deNumeros((ns) => {
    const s = crescente(ns), meio = s.length >> 1
    return !s.length ? new Falha("number") : s.length % 2 ? s[meio]! : (s[meio - 1]! + s[meio]!) / 2
  }),
  desvpad: deNumeros((ns) => {
    if (ns.length < 2) return new Falha("div0")
    const media = somaDe(ns) / ns.length
    return Math.sqrt(somaDe(ns.map((n) => (n - media) ** 2)) / (ns.length - 1))
  }),
  "cont.num": contar((v) => typeof v === "number"),
  "cont.valores": contar((v) => !vazio(v)),
  "contar.vazio": contar((v) => vazio(v)),
  maior: posicao(true),
  menor: posicao(false),
  mult: (args, m) => {
    const prontas = args.map((a) => m.coluna(a, args.length === 1)), muda = prontas.some((p) => p.linha)
    const comUnidade = prontas.find((p) => p.por && Object.keys(p.u.reais).length)
    if (comUnidade) throw new ErroDeFormula("units.pure", { nome: "mult", unidade: textoDaUnidade(comUnidade.u) })
    const { u, fator } = produto(prontas), juntar = juntarNumeros(prontas.map((p) => ({ p, k: 1 })))
    return { u, tipo: "numero", linha: muda, f: umaVez(muda, (i) => {
      const ns = juntar(i)
      return ns instanceof Falha ? ns : ns.reduce((a, b) => a * b, fator)
    }) }
  },
  somarproduto: (args, m) => {
    const prontas = args.map((a) => m.coluna(a)), por = prontas.find((p) => p.por)?.por, muda = prontas.some((p) => p.linha)
    const outra = prontas.find((p) => p.por && p.por !== por)?.por
    if (outra) throw new ErroDeFormula("twoTables", { a: por!.nome, b: outra.nome })
    const { u, fator } = produto(prontas)
    return { u, tipo: "numero", linha: muda, f: umaVez(muda, (i) => {
      let total = 0
      for (let j = 0; j < (por?.n ?? 1); j++) {
        let parcela = fator
        for (const p of prontas) {
          const v = p.f(i, j)
          if (v instanceof Falha) return v
          parcela *= typeof v === "number" ? v : v === true ? 1 : 0
        }
        total += parcela
      }
      return total
    }) }
  },

  /** A soma da primeira linha até esta. */
  acumulado: ([no], m) => {
    const coluna = colunaPropria(no!, m, "acumulado")
    m.amb.depende(coluna)
    let ate = -1, soma = 0, falha: Falha | null = null
    return { u: coluna.u, tipo: "numero", linha: true, f: (i) => {
      while (ate < i) {
        const v = coluna.valores[++ate] ?? null
        if (v instanceof Falha) falha ??= v
        else if (typeof v === "number") soma += v
      }
      return falha ?? soma
    } }
  },
  /** O valor da linha de cima; na primeira linha, o segundo argumento (ou zero). */
  anterior: ([no, primeira], m) => {
    const coluna = colunaPropria(no!, m, "anterior")
    const inicio = primeira && m.valor(primeira)
    m.amb.depende(coluna, true)
    if (!coluna.sabida && inicio && !inicio.literal) { coluna.u = inicio.u; coluna.sabida = true }
    const k = inicio ? m.alinhar({ f: () => 0, u: coluna.u, tipo: coluna.tipo }, inicio, "choose")[1] : 1
    return { u: coluna.u, tipo: coluna.tipo, linha: true,
      f: (i, j) => (i ? coluna.valores[i - 1] ?? null : inicio ? vezes(inicio.f(i, j), k) : null) }
  },
  linha: (_, m) => {
    if (!m.amb.tabela) throw new ErroDeFormula("onlyInTable", { nome: "linha" })
    return { f: (i) => i + 1, u: SEM_UNIDADE, tipo: "numero", linha: true }
  },
}
