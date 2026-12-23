/** Se, e, ou; e as somas com critério, que andam na tabela uma vez só, mesmo usadas em cada linha. */
import type { Montador, Montagem, Pronta } from "../conta"
import { mesmaTabela, vezes } from "../conta"
import { ErroDeFormula, lerNumero, type Escrita, type No } from "../ler"
import { converter, ehPura, mesmaGrandeza, SEM_UNIDADE, type Unidade } from "../unidades"
import { chaveDoValor, comparar, Falha, logico, vazio, type Tipo, type Valor } from "../valores"
import { maiorDe, mediaDe, menorDe, percorrerValores, somaDe, umaVez } from "./somas"

const doMesmo = (a: Pronta, b: Pronta): Tipo =>
  a.tipo === b.tipo ? a.tipo : b.literal && b.tipo === "texto" ? a.tipo : a.literal && a.tipo === "texto" ? b.tipo : "qualquer"
const soNumero = (p: Pronta) => p.tipo === "numero" || p.tipo === "data" || p.tipo === "qualquer"

/** As duas saídas de um `se` na mesma unidade. Texto ("ok", vazio) não tem unidade para conferir. */
function saidas(a: Pronta, b: Pronta, m: Montador): [ka: number, kb: number, u: Unidade] {
  if (!soNumero(a)) return [1, 1, b.u]
  if (!soNumero(b)) return [1, 1, a.u]
  return m.alinhar(a, b, "choose")
}

const logicos = (parar: boolean): Montagem => (args, m) => {
  const prontas = args.map((a) => m.coluna(a, false)), listas = prontas.map(percorrerValores), muda = prontas.some((p) => p.linha)
  return { u: SEM_UNIDADE, tipo: "logico", linha: muda, f: umaVez(muda, (i): Valor => {
    let saida = !parar
    const falhas: Falha[] = []
    for (const passar of listas) {
      passar(i, (v, daColuna) => {
        if (daColuna && vazio(v)) return
        const x = logico(v)
        if (x instanceof Falha) falhas.push(x)
        else if (x === parar) saida = parar
      })
    }
    return falhas[0] ?? saida
  }) }
}

// ------------------------------------------------------------------------------------------ critérios

type Criterio = { chave: string } | { passa: (v: Valor) => boolean }
/** ">100", "<>feito", "W310*", 25 ou o texto igual. Critério vazio não pega linha nenhuma. */
export function lerCriterio(v: Valor, escrita: Escrita): Criterio | null {
  if (vazio(v)) return null
  if (typeof v !== "string") return { chave: chaveDoValor(v) }
  const m = /^(<=|>=|<>|=|<|>)([\s\S]*)$/.exec(v.trim())
  const op = m?.[1] ?? "=", texto = (m ? m[2]! : v).trim()
  const n = lerNumero(texto, escrita === "neutra" ? "pt-BR" : escrita)
  const alvo: Valor = n ?? texto
  if (op === "=" || op === "<>") {
    const padrao = n === null && /[*?]/.test(texto)
      ? new RegExp(`^${texto.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replaceAll("?", ".")}$`, "iu") : null
    if (op === "=" && !padrao) return { chave: chaveDoValor(alvo) }
    const igual = (x: Valor) => (padrao ? typeof x === "string" && padrao.test(x.trim()) : chaveDoValor(x) === chaveDoValor(alvo))
    return { passa: op === "=" ? igual : (x) => !(x instanceof Falha) && !igual(x) }
  }
  return { passa: (x) => {
    if (x === null || x instanceof Falha || typeof x !== typeof alvo) return false
    const c = comparar(x, alvo)
    return op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0
  } }
}

/** Por quanto multiplicar o critério para ele ficar na unidade da coluna em que se procura. */
function fatorDoCriterio(p: Pronta, coluna: Pronta): number {
  if (!soNumero(p)) return 1
  if (!!p.u.pct !== !!coluna.u.pct) return p.u.pct ? 0.01 : p.literal ? 1 : 100
  return !ehPura(p.u) && mesmaGrandeza(p.u, coluna.u) ? converter(p.u, coluna.u) : 1
}

/** Soma, conta ou tira a média das linhas em que todos os critérios passam. */
function comCriterio(conta: (ns: number[], linhas: number) => Valor, alvo: No | null, pares: [No, No][], m: Montador): Pronta {
  const { escrita } = m.amb
  const colunas = pares.map(([coluna]) => m.coluna(coluna))
  const criterios = pares.map(([, criterio], n) => { const p = m.valor(criterio); return { p, k: fatorDoCriterio(p, colunas[n]!) } })
  const somar = alvo ? m.coluna(alvo) : null
  const por = mesmaTabela(...colunas, ...(somar ? [somar] : []))
  if (!por) throw new ErroDeFormula("needsColumn", {})
  const muda = colunas.some((c) => c.linha) || somar?.linha
  let indice: Map<string, number[]> | undefined
  const feitas = new Map<string, Valor>()
  const fazer = (linhas: number[], i: number): Valor => {
    if (!somar) return conta([], linhas.length)
    const ns: number[] = []
    for (const j of linhas) {
      const v = somar.f(i, j)
      if (v instanceof Falha) return v
      if (typeof v === "number") ns.push(v)
    }
    return conta(ns, linhas.length)
  }
  const montarIndice = (i: number) => {
    const novo = new Map<string, number[]>()
    for (let l = 0; l < por.n; l++) {
      const chave = colunas.map((c) => chaveDoValor(c.f(i, l))).join("\u0001"), grupo = novo.get(chave)
      if (grupo) grupo.push(l)
      else novo.set(chave, [l])
    }
    return novo
  }
  const f = (i: number, j: number): Valor => {
    const lidos: Criterio[] = []
    for (const { p, k } of criterios) {
      const v = vezes(p.f(i, j), k)
      if (v instanceof Falha) return v
      const lido = lerCriterio(v, escrita)
      if (!lido) return fazer([], i)
      lidos.push(lido)
    }
    if (!muda && lidos.every((c): c is { chave: string } => "chave" in c)) {
      indice ??= montarIndice(i)
      const chave = lidos.map((c) => c.chave).join("\u0001")
      if (!feitas.has(chave)) feitas.set(chave, fazer(indice.get(chave) ?? [], i))
      return feitas.get(chave)!
    }
    const linhas: number[] = []
    for (let l = 0; l < por.n; l++) {
      if (lidos.every((c, n) => { const v = colunas[n]!.f(i, l); return "chave" in c ? chaveDoValor(v) === c.chave : c.passa(v) })) linhas.push(l)
    }
    return fazer(linhas, i)
  }
  return { f, u: somar?.u ?? SEM_UNIDADE, tipo: somar?.tipo === "data" ? "data" : "numero", linha: criterios.some(({ p }) => p.linha) || muda }
}

function emPares(args: No[]): [No, No][] {
  if (args.length % 2) throw new ErroDeFormula("pairs", {})
  return Array.from({ length: args.length / 2 }, (_, n) => [args[2 * n]!, args[2 * n + 1]!])
}
type Conta = (ns: number[], linhas: number) => Valor
const umCriterio = (conta: Conta): Montagem => ([coluna, criterio, somar], m) => comCriterio(conta, somar ?? coluna!, [[coluna!, criterio!]], m)
const varios = (conta: Conta): Montagem => ([somar, ...resto], m) => comCriterio(conta, somar!, emPares(resto), m)

/** Uma pergunta sobre o valor: devolve sim ou não, sem unidade. */
const pergunta = (conta: (v: Valor) => Valor): Montagem => ([no], m) => {
  const a = m.montar(no!)
  return { por: a.por, linha: a.linha, u: SEM_UNIDADE, tipo: "logico", f: (i, j) => conta(a.f(i, j)) }
}

export const CONDICOES: Record<string, Montagem> = {
  se: ([condicao, sim, nao], m) => {
    const c = m.montar(condicao!), a = m.montar(sim!)
    const b: Pronta = nao ? m.montar(nao) : { f: () => null, u: a.u, tipo: a.tipo, literal: true }
    const [ka, kb, u] = saidas(a, b, m)
    return { u, tipo: doMesmo(a, b), por: mesmaTabela(c, a, b), linha: c.linha || a.linha || b.linha, f: (i, j) => {
      const x = logico(c.f(i, j))
      return x instanceof Falha ? x : x ? vezes(a.f(i, j), ka) : vezes(b.f(i, j), kb)
    } }
  },
  ses: (args, m) => {
    const pares = emPares(args).map(([c, v]) => ({ c: m.montar(c), v: m.montar(v) }))
    const guia = pares.find(({ v }) => soNumero(v) && !v.literal)?.v ?? pares[0]!.v
    const ks = pares.map(({ v }) => (v === guia || !soNumero(v) || !soNumero(guia) ? 1 : m.alinhar(guia, v, "choose")[1]))
    const partes = pares.flatMap(({ c, v }) => [c, v])
    const tipo = pares.reduce<Tipo>((t, { v }) => (t === v.tipo ? t : "qualquer"), pares[0]!.v.tipo)
    return { u: guia.u, tipo, por: mesmaTabela(...partes), linha: partes.some((p) => p.linha), f: (i, j) => {
      for (const [n, { c, v }] of pares.entries()) {
        const x = logico(c.f(i, j))
        if (x instanceof Falha) return x
        if (x) return vezes(v.f(i, j), ks[n]!)
      }
      return new Falha("noCase")
    } }
  },
  seerro: ([conta, senao], m) => {
    const a = m.montar(conta!), b = m.montar(senao!), [ka, kb, u] = saidas(a, b, m)
    return { u, tipo: doMesmo(a, b), por: mesmaTabela(a, b), linha: a.linha || b.linha, f: (i, j) => {
      const v = a.f(i, j)
      return v instanceof Falha ? vezes(b.f(i, j), kb) : vezes(v, ka)
    } }
  },
  e: logicos(false),
  ou: logicos(true),
  nao: pergunta((v) => { const x = logico(v); return x instanceof Falha ? x : !x }),
  somase: umCriterio(somaDe),
  somases: varios(somaDe),
  "cont.se": ([coluna, criterio], m) => comCriterio((_, n) => n, null, [[coluna!, criterio!]], m),
  "cont.ses": (args, m) => comCriterio((_, n) => n, null, emPares(args), m),
  mediase: umCriterio(mediaDe),
  mediases: varios(mediaDe),
  maximoses: varios(maiorDe),
  minimoses: varios(menorDe),
  "ecel.vazia": pergunta(vazio),
  enum: pergunta((v) => typeof v === "number"),
}
