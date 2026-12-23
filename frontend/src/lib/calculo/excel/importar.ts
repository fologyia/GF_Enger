/**
 * Uma planilha do Excel vira caderno: acha as tabelas, dá nome às contas soltas pelo rótulo ao lado, troca
 * endereço por nome nas fórmulas e, no fim, confere cada resultado com o valor que o Excel tinha guardado.
 * O que não tem tradução entra como valor, e a lista do que mudou vai junto. Nada passa calado.
 */
import { calcular, numeroDe, type Celula, type ColunaDeTabela, type LinhaDeConta, type TabelaDoCaderno } from "../caderno"
import { funcaoPeloNome } from "../funcoes"
import { chaveDoNome, nomeDeFormula } from "../ler"
import { comporLinha } from "../linha"
import { nomeEUnidade, nomeLivre } from "../tabela"
import { lerUnidade, textoDaUnidade } from "../unidades"
import { dataIso } from "../valores"

export interface CelulaLida { l: number; c: number; v: number | string | boolean | null; f?: string | null; n?: string | null; d?: boolean }
export interface PlanilhaLida { nome: string; abas: { nome: string; celulas: CelulaLida[] }[]; nomes: { nome: string; onde: string }[] }
/** `digitado`: número no lugar da fórmula; `outra`: fórmula diferente das vizinhas; `soma`: soma que não pega a tabela toda; `constante`: um dado escrito à mão dentro da fórmula. */
export interface Problema { tipo: "digitado" | "outra" | "soma" | "constante"; onde: string; linhas: number[]; dados: Record<string, string | number> }
export interface Importada {
  contas: LinhaDeConta[]
  tabelas: TabelaDoCaderno[]
  /** Fórmulas conferidas com o valor que o Excel guardou. */
  conferidas: number
  iguais: number
  diferentes: { onde: string; aqui: number | null; excel: number }[]
  problemas: Problema[]
  /** Fórmulas sem tradução, que entraram como valor. */
  comoValor: { onde: string; formula: string }[]
  /** Números sem rótulo nem uso, que ficaram de fora. */
  semNome: number
}

// ------------------------------------------------------------------------------- a fórmula do Excel

type No =
  | { t: "num"; v: number } | { t: "txt"; v: string } | { t: "log"; v: boolean } | { t: "vazio" }
  | { t: "ref"; aba?: string; l: number; c: number; l2: number; c2: number; faixa: boolean; /** A linha tem $: não anda quando se arrasta. */ fixa: boolean; fixa2: boolean }
  /** `Tabela1[Qtd]` e `[@Qtd]`. */
  | { t: "titulo"; coluna: string; daLinha: boolean }
  | { t: "nome"; nome: string } | { t: "fn"; nome: string; args: No[] } | { t: "op"; op: string; a: No; b: No } | { t: "neg"; a: No } | { t: "pct"; a: No }
class NaoSei extends Error {}

const ABA = String.raw`(?:(?:'((?:[^']|'')+)'|([\p{L}\p{Nd}_.]+))!)?`, FIM = String.raw`(?![\p{L}\p{Nd}_(.])`
const REFERENCIA = new RegExp(String.raw`^${ABA}(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?::\$?([A-Z]{1,3})(\$?)(\d{1,7}))?${FIM}`, "u")
const COLUNAS = new RegExp(String.raw`^${ABA}\$?([A-Z]{1,3}):\$?([A-Z]{1,3})${FIM}`, "u")
const TITULO = /^[\p{L}_]?[\p{L}\p{Nd}_.]*\[(?:@\[?([^\][]+)\]?|\[#(?:This Row|Esta Linha)\]\s*[,;]\s*\[([^\][]+)\]|([^\][#@]+))\]/u
const letras = (t: string) => [...t].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1

function lerFormula(texto: string): No {
  let i = 0
  const resto = () => texto.slice(i), pular = () => { i += /^\s*/.exec(resto())![0].length }
  const sinal = (...quais: string[]) => { pular(); const achado = quais.find((q) => resto().startsWith(q)); if (achado) i += achado.length; return achado }
  const nivel = (ops: readonly string[], abaixo: () => No) => (): No => { let a = abaixo(); for (let op = sinal(...ops); op; op = sinal(...ops)) a = { t: "op", op, a, b: abaixo() }; return a }
  function atomo(): No {
    pular()
    const r = resto(), pegar = (m: RegExpExecArray) => { i += m[0].length; return m }
    let m = /^"((?:[^"]|"")*)"/.exec(r)
    if (m) { pegar(m); return { t: "txt", v: m[1]!.replaceAll('""', '"') } }
    m = TITULO.exec(r)
    if (m) { pegar(m); return { t: "titulo", coluna: (m[1] ?? m[2] ?? m[3])!.trim(), daLinha: !m[3] } }
    m = REFERENCIA.exec(r)
    if (m) {
      pegar(m)
      const aba = (m[1] ?? m[2])?.replaceAll("''", "'"), l = Number(m[6]), c = letras(m[4]!)
      return { t: "ref", ...(aba ? { aba } : {}), l, c, l2: m[9] ? Number(m[9]) : l, c2: m[7] ? letras(m[7]) : c, faixa: !!m[9], fixa: !!m[5], fixa2: !!m[8] }
    }
    m = COLUNAS.exec(r)
    if (m) { pegar(m); const aba = (m[1] ?? m[2])?.replaceAll("''", "'"); return { t: "ref", ...(aba ? { aba } : {}), l: 1, l2: 1_048_576, c: letras(m[3]!), c2: letras(m[4]!), faixa: true, fixa: true, fixa2: true } }
    m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(r)
    if (m) { pegar(m); return { t: "num", v: Number(m[0]) } }
    m = /^((?:_xlfn\.|_xlws\.)*[\p{L}][\p{L}\p{Nd}_.]*)\s*\(/u.exec(r)
    if (m) {
      pegar(m)
      const args: No[] = []
      if (sinal(")")) return { t: "fn", nome: m[1]!.replace(/_xl(?:fn|ws)\./g, "").toUpperCase(), args }
      for (;;) {
        pular()
        args.push(/^[,;)]/.test(resto()) ? { t: "vazio" } : comparar())
        const s = sinal(",", ";", ")")
        if (!s) throw new NaoSei()
        if (s === ")") return { t: "fn", nome: m[1]!.replace(/_xl(?:fn|ws)\./g, "").toUpperCase(), args }
      }
    }
    m = /^(TRUE|FALSE)\b/i.exec(r)
    if (m) { pegar(m); return { t: "log", v: m[1]!.toUpperCase() === "TRUE" } }
    m = /^[\p{L}_][\p{L}\p{Nd}_.]*/u.exec(r)
    if (m) { pegar(m); return { t: "nome", nome: m[0] } }
    if (sinal("(")) { const x = comparar(); if (!sinal(")")) throw new NaoSei(); return x }
    throw new NaoSei()
  }
  // No Excel o menos vem antes do expoente, e a porcentagem, logo depois do número.
  const unario = (): No => { const s = sinal("-", "+"); if (s) { const a = unario(); return s === "-" ? { t: "neg", a } : a } let a = atomo(); while (sinal("%")) a = { t: "pct", a }; return a }
  const junto = nivel(["&"], nivel(["+", "-"], nivel(["*", "/"], nivel(["^"], unario))))
  function comparar(): No { return nivel(["<=", ">=", "<>", "=", "<", ">"], junto)() }
  const x = comparar()
  pular()
  if (i < texto.length) throw new NaoSei()
  return x
}

// ------------------------------------------------------------------------------- o que há na planilha

interface Aba { nome: string; em: Map<string, CelulaLida>; linhas: number; colunas: number }
interface Coluna { c: number; nome: string; unidade?: string; pct: boolean; data: boolean }
interface Tabela { nome: string; aba: Aba; de: number; ate: number; colunas: Coluna[] }
interface Solta { nome: string; unidade?: string; aba: Aba; cel: CelulaLida; pct: boolean }
interface Modo { /** As unidades dos títulos valem de verdade. */ unidades: boolean; /** Célula em % vira porcentagem do caderno. */ porcento: boolean }

const lugar = (l: number, c: number) => `${l},${c}`
const endereco = (l: number, c: number): string => { let t = "", n = c + 1; while (n > 0) { t = String.fromCharCode(65 + ((n - 1) % 26)) + t; n = Math.floor((n - 1) / 26) } return t + l }
const ehTexto = (x: CelulaLida | undefined): x is CelulaLida & { v: string } => !!x && !x.f && typeof x.v === "string" && !!x.v.trim()
const ehPct = (x: CelulaLida) => /%/.test(x.n ?? "") && typeof x.v === "number"
const moedaDe = (x: CelulaLida) => /(US\$|R\$|€|£)/.exec(x.n ?? "")?.[1]
const curto = (t: string) => t.trim().replace(/\s+/g, " ").replace(/[:=]\s*$/, "").slice(0, 60)
/** O rótulo separado da unidade. O que está entre parênteses e não é unidade fica no nome. */
const doRotulo = (t: string, unidades: boolean) => { const lido = nomeEUnidade(curto(t)); return unidades ? lido : { nome: curto(t) } }

/** O nome de uma conta só tem letra, número e espaço: "Prazo (meses)" vira "Prazo meses". */
const nomeDeConta = (t: string) => { const limpo = t.replace(/[^\p{L}\p{Nd}_.' -]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60); return /^[\p{L}_]/u.test(limpo) || !limpo ? limpo : `_${limpo}` }

/** Os intervalos que uma fórmula usa, para saber se a linha é a de totais. */
function faixasDe(f: string | null | undefined): Extract<No, { t: "ref" }>[] {
  if (!f) return []
  const saida: Extract<No, { t: "ref" }>[] = [], ver = (n: No) => { if (n.t === "ref") { if (n.faixa) saida.push(n) } else if (n.t === "fn") n.args.forEach(ver); else if (n.t === "op") { ver(n.a); ver(n.b) } else if (n.t === "neg" || n.t === "pct") ver(n.a) }
  try { ver(lerFormula(f)) } catch { /* não se lê: não conta */ }
  return saida
}

function acharTabelas(aba: Aba): Tabela[] {
  const tabelas: Tabela[] = [], usada = new Set<string>()
  for (let l = 1; l < aba.linhas; l++) {
    for (let c = 0; c <= aba.colunas; c++) {
      let fim = c
      while (ehTexto(aba.em.get(lugar(l, fim))) && !usada.has(lugar(l, fim))) fim++
      if (fim - c < 2) { if (fim > c) c = fim; continue }
      const colunas = Array.from({ length: fim - c }, (_, k) => c + k), tem = (r: number) => colunas.some((k) => aba.em.has(lugar(r, k)) && !usada.has(lugar(r, k)))
      let ate = l
      while (ate < aba.linhas && tem(ate + 1)) {
        // A linha de totais soma as de cima: ela fica fora da tabela.
        if (ate > l && colunas.some((k) => faixasDe(aba.em.get(lugar(ate + 1, k))?.f).some((f) => (!f.aba || f.aba === aba.nome) && f.c === k && f.c2 === k && f.l <= l + 1 && f.l2 >= ate && !(f.l2 >= ate + 1)))) {
          // Um acumulado também soma do começo até a linha de cima; ele se repete em todas as linhas.
          const antes = colunas.some((k) => ate > l + 1 && faixasDe(aba.em.get(lugar(ate, k))?.f).some((f) => f.c === k && f.l <= l + 1 && f.l2 === ate - 1))
          if (!antes) break
        }
        ate++
      }
      const corpo = Array.from({ length: ate - l }, (_, k) => l + 1 + k), numeros = corpo.some((r) => colunas.some((k) => { const x = aba.em.get(lugar(r, k)); return !!x && (!!x.f || typeof x.v === "number" || !!x.d) }))
      if (corpo.length && (numeros || corpo.length > 1)) {
        for (const r of [l, ...corpo]) for (const k of colunas) usada.add(lugar(r, k))
        tabelas.push({ nome: aba.nome, aba, de: l + 1, ate, colunas: colunas.map((k) => ({ c: k, nome: curto(String(aba.em.get(lugar(l, k))!.v)), pct: false, data: false })) })
      }
      c = fim
    }
  }
  return tabelas
}

export function importar(p: PlanilhaLida, novoId: () => string): Importada {
  const tentativas = ([{ unidades: true, porcento: true }, { unidades: false, porcento: true }, { unidades: false, porcento: false }] satisfies Modo[]).map((m) => () => montar(p, m, novoId))
  // As unidades do título ajudam, mas a planilha pode já converter à mão. Vale a leitura que mais bate com o Excel.
  let melhor: Importada | undefined
  for (const tentar of tentativas) { const x = tentar(); if (!melhor || x.iguais > melhor.iguais) melhor = x; if (melhor.iguais === melhor.conferidas) break }
  return melhor!
}

function montar(p: PlanilhaLida, modo: Modo, novoId: () => string): Importada {
  const abas = p.abas.map(({ nome, celulas }): Aba => ({ nome, em: new Map(celulas.map((x) => [lugar(x.l, x.c), x])), linhas: Math.max(...celulas.map((x) => x.l)), colunas: Math.max(...celulas.map((x) => x.c)) }))
  const daAba = new Map(abas.map((a) => [a.nome, a])), problemas: Problema[] = [], comoValor: Importada["comoValor"] = []
  const apelidos = new Map(p.nomes.flatMap((n): [string, No][] => { try { const x = lerFormula(n.onde); return x.t === "ref" ? [[n.nome.toLowerCase(), x]] : [] } catch { return [] } }))

  // ------------------------------------------------------------------ nomes das tabelas e das colunas
  const usados: string[] = []
  let tabelas = abas.flatMap(acharTabelas)
  for (const t of tabelas) {
    const daqui = tabelas.filter((o) => o.aba === t.aba), acima = ehTexto(t.aba.em.get(lugar(t.de - 2, t.colunas[0]!.c))) ? String(t.aba.em.get(lugar(t.de - 2, t.colunas[0]!.c))!.v) : ""
    t.nome = nomeLivre(curto(daqui.length > 1 && acima ? acima : t.aba.nome) || "Tabela", usados)
    usados.push(t.nome)
    const dela: string[] = []
    for (const c of t.colunas) {
      const celulas = Array.from({ length: t.ate - t.de + 1 }, (_, k) => t.aba.em.get(lugar(t.de + k, c.c))).filter((x): x is CelulaLida => !!x), { nome, unidade } = doRotulo(c.nome, modo.unidades)
      c.nome = nomeLivre(nome || "Coluna", dela)
      dela.push(c.nome)
      const comNumero = celulas.filter((x) => typeof x.v === "number")
      c.data = comNumero.length > 0 && comNumero.every((x) => x.d)
      c.pct = modo.porcento && comNumero.length > 0 && comNumero.every(ehPct)
      const moeda = comNumero.map(moedaDe).find(Boolean), u = c.pct ? "%" : unidade ?? moeda
      if (u && !c.data) c.unidade = u
    }
  }
  const tabelaEm = (aba: Aba, l: number, c: number) => tabelas.find((t) => t.aba === aba && l >= t.de && l <= t.ate && t.colunas.some((x) => x.c === c))

  // --------------------------------------------------------------------------------- endereço → nome
  const soltas = new Map<CelulaLida, Solta>()
  interface Contexto { aba: Aba; tabela?: Tabela; linha: number; onde: string; /** Dentro de uma soma, uma coluna pode entrar numa conta: `soma(Qtd * 2)`. */ vetor?: boolean }
  const nomeDaColuna = (t: Tabela, c: number, ctx: Contexto, so = false) => { const x = nomeDeFormula(t.colunas.find((k) => k.c === c)!.nome); return so && ctx.tabela === t ? x : `${nomeDeFormula(t.nome)}.${x}` }
  const texto = (v: string) => `"${v.replaceAll('"', '""')}"`, numero = (v: number) => { const t = String(Number(v.toPrecision(15))); return v < 0 ? `(${t})` : t }
  /** Uma célula sozinha: a coluna da própria linha, a linha de cima, um dado com nome ou uma linha certa de outra tabela. */
  function celula(n: Extract<No, { t: "ref" }>, ctx: Contexto): string {
    const aba = n.aba ? daAba.get(n.aba) : ctx.aba
    if (!aba) throw new NaoSei()
    const t = tabelaEm(aba, n.l, n.c), x = aba.em.get(lugar(n.l, n.c))
    if (t) {
      const c = nomeDaColuna(t, n.c, ctx, true)
      if (t === ctx.tabela && n.l === ctx.linha) return c
      if (t === ctx.tabela && n.l === ctx.linha - 1 && !n.fixa) return `anterior(${c})`
      if (t === ctx.tabela && !n.fixa) throw new NaoSei()
      return `índice(${nomeDaColuna(t, n.c, ctx)}; ${n.l - t.de + 1})`
    }
    if (!x) return "0"
    if (!x.f && typeof x.v === "string") return texto(x.v)
    const s = soltas.get(x)
    if (!s) throw new NaoSei()
    return nomeDeFormula(s.nome)
  }
  /** Um intervalo dentro de uma soma: a coluna inteira, o acumulado ou a lista das células soltas. */
  function intervalo(n: Extract<No, { t: "ref" }>, ctx: Contexto): string[] {
    const aba = n.aba ? daAba.get(n.aba) : ctx.aba
    if (!aba) throw new NaoSei()
    const saida: string[] = []
    for (let c = n.c; c <= Math.min(n.c2, aba.colunas); c++) {
      const t = tabelas.find((x) => x.aba === aba && x.colunas.some((k) => k.c === c) && n.l <= x.ate && n.l2 >= x.de)
      if (!t) {
        const daColuna: string[] = []
        for (let l = n.l; l <= Math.min(n.l2, aba.linhas); l++) { const x = aba.em.get(lugar(l, c)), s = x && soltas.get(x); if (s) daColuna.push(nomeDeFormula(s.nome)); else if (x && (x.f || typeof x.v === "number")) throw new NaoSei() }
        if (daColuna.length > 30) throw new NaoSei()
        saida.push(...daColuna)
        continue
      }
      if (t === ctx.tabela && n.l <= t.de && n.l2 === ctx.linha && !n.fixa2) { saida.push(`acumulado(${nomeDaColuna(t, c, ctx, true)})`); continue }
      const faltam = Array.from({ length: t.ate - t.de + 1 }, (_, k) => t.de + k).filter((l) => (l < n.l || l > n.l2) && t.aba.em.has(lugar(l, c)))
      if (faltam.length) {
        if (faltam.length > (t.ate - t.de + 1) / 2) throw new NaoSei()
        if (!problemas.some((q) => q.tipo === "soma" && q.onde === ctx.onde)) problemas.push({ tipo: "soma", onde: ctx.onde, linhas: faltam.map((l) => l - t.de + 1), dados: { coluna: `${t.nome}.${t.colunas.find((k) => k.c === c)!.nome}`, faltam: faltam.length } })
      }
      saida.push(nomeDaColuna(t, c, ctx))
    }
    if (!saida.length) throw new NaoSei()
    return saida
  }
  /** As colunas de uma tabela que um intervalo pega, para as buscas. */
  function quadro(n: No | undefined, ctx: Contexto): { t: Tabela; colunas: Coluna[] } {
    if (n?.t === "nome") n = apelidos.get(n.nome.toLowerCase())
    const aba = n?.t === "ref" ? (n.aba ? daAba.get(n.aba) : ctx.aba) : undefined
    if (n?.t !== "ref" || !aba) throw new NaoSei()
    const { c, c2, l, l2 } = n, t = tabelas.find((x) => x.aba === aba && l <= x.de && l2 >= x.ate && x.colunas.some((k) => k.c === c) && x.colunas.some((k) => k.c === c2))
    if (!t) throw new NaoSei()
    return { t, colunas: t.colunas.filter((k) => k.c >= c && k.c <= c2) }
  }
  const PESO: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 }
  function escrever(n: No, ctx: Contexto, forca = 0): string {
    const so = (x: No) => escrever(x, ctx)
    switch (n.t) {
      case "num": return numero(n.v)
      case "txt": return texto(n.v)
      case "log": return n.v ? "verdadeiro" : "falso"
      case "vazio": return "0"
      case "pct": return n.a.t === "num" ? numero(n.a.v / 100) : `(${escrever(n.a, ctx, 4)} / 100)`
      case "neg": { const t = `-${escrever(n.a, ctx, 5)}`; return forca > 3 ? `(${t})` : t }
      case "nome": { const alvo = apelidos.get(n.nome.toLowerCase()); if (!alvo) throw new NaoSei(); return escrever(alvo, ctx, forca) }
      case "titulo": {
        const chave = chaveDoNome(doRotulo(n.coluna, modo.unidades).nome), t = [ctx.tabela, ...tabelas].find((x) => x?.colunas.some((c) => chaveDoNome(c.nome) === chave))
        if (!t || (n.daLinha && t !== ctx.tabela)) throw new NaoSei()
        const c = t.colunas.find((x) => chaveDoNome(x.nome) === chave)!
        return n.daLinha ? nomeDeFormula(c.nome) : nomeDaColuna(t, c.c, ctx)
      }
      case "ref": { if (!n.faixa) return celula(n, ctx); const [unica, ...resto] = ctx.vetor ? intervalo(n, ctx) : []; if (!unica || resto.length) throw new NaoSei(); return unica }
      case "op": { const p = PESO[n.op]!, t = `${escrever(n.a, ctx, n.op === "^" ? 6 : p)} ${n.op} ${escrever(n.b, ctx, p + 1)}`; return p < forca ? `(${t})` : t }
      case "fn": return funcao(n, ctx, so)
    }
  }
  function funcao(n: Extract<No, { t: "fn" }>, ctx: Contexto, so: (x: No) => string): string {
    const { nome, args } = n, falso = (x: No | undefined) => x?.t === "vazio" || (x?.t === "log" && !x.v) || (x?.t === "num" && x.v === 0)
    if (nome === "VLOOKUP") {
      const { t, colunas } = quadro(args[1], ctx), k = args[2]
      const alvo = k?.t === "num" ? colunas[k.v - 1] : undefined
      if (!alvo) throw new NaoSei()
      if (falso(args[3])) return `procx(${so(args[0]!)}; ${nomeDaColuna(t, colunas[0]!.c, ctx)}; ${nomeDaColuna(t, alvo.c, ctx)})`
      if (colunas[0] !== t.colunas[0]) throw new NaoSei()
      return `procv(${so(args[0]!)}; ${nomeDeFormula(t.nome)}; ${t.colunas.indexOf(alvo) + 1}; verdadeiro)`
    }
    if (nome === "INDEX" && args.length === 3) { const { t, colunas } = quadro(args[0], ctx), k = args[2]!, alvo = k.t === "num" ? colunas[k.v - 1] : undefined; if (!alvo) throw new NaoSei(); return `índice(${nomeDaColuna(t, alvo.c, ctx)}; ${so(args[1]!)})` }
    if (nome === "MATCH" && !falso(args[2])) { if (args[2] && !(args[2].t === "num" && args[2].v === 1)) throw new NaoSei(); return `corresp(${so(args[0]!)}; ${intervaloDe(args[1]!, ctx)[0]}; 1)` }
    // A linha da tabela, no caderno, começa em 1; no Excel, é a da aba.
    if (nome === "ROW" && !args.length) return ctx.tabela ? `(linha() + ${ctx.tabela.de - 1})` : String(ctx.linha)
    const f = funcaoPeloNome(nome === "IFNA" ? "IFERROR" : nome)
    if (!f || ["procurar", "interpolar", "procv"].includes(f.id)) throw new NaoSei()
    const daqui = nome === "SUM" || nome === "SUMPRODUCT" ? { ...ctx, vetor: true } : ctx, escritos = (nome === "MATCH" ? args.slice(0, 2) : args).flatMap((a) => intervaloDe(a, daqui))
    // SOMA(B$2:B5) já é o acumulado: somar um valor só não muda nada.
    if (nome === "SUM" && escritos.length === 1 && escritos[0]!.startsWith("acumulado(")) return escritos[0]!
    if (escritos.length < f.args[0] || escritos.length > f.args[1]) throw new NaoSei()
    return `${f.nome}(${escritos.join("; ")})`
  }
  const intervaloDe = (a: No, ctx: Contexto): string[] => { const x = a.t === "nome" ? apelidos.get(a.nome.toLowerCase()) ?? a : a; return x.t === "ref" && x.faixa ? intervalo(x, ctx) : [escrever(x, ctx)] }
  const traduzir = (f: string, ctx: Contexto): string | null => { try { return escrever(lerFormula(f), ctx) } catch (e) { if (!(e instanceof NaoSei)) throw e; return null } }

  /** A fórmula usa outra linha da mesma coluna, direto ou por um nome da planilha. */
  const usaOutraLinha = (f: string, t: Tabela, c: number, linha: number): boolean => {
    const ver = (n: No): boolean => {
      if (n.t === "ref") return (n.aba ? daAba.get(n.aba) : t.aba) === t.aba && n.c <= c && n.c2 >= c && n.l2 >= t.de && n.l <= t.ate && !(n.l === linha && n.l2 === linha)
      if (n.t === "nome") { const alvo = apelidos.get(n.nome.toLowerCase()); return !!alvo && ver(alvo) }
      return n.t === "fn" ? n.args.some(ver) : n.t === "op" ? ver(n.a) || ver(n.b) : n.t === "neg" || n.t === "pct" ? ver(n.a) : false
    }
    try { return ver(lerFormula(f)) } catch { return false }
  }
  // Rótulo e valor lado a lado (nome | valor) parecem tabela, mas cada linha tem a conta dela, e uma usa a outra.
  tabelas = tabelas.filter((t) => t.colunas.every((c) => {
    const linhas = Array.from({ length: t.ate - t.de + 1 }, (_, k) => t.de + k).filter((l) => t.aba.em.get(lugar(l, c.c))?.f), formas = new Map<string, number>()
    for (const l of linhas) { const f = t.aba.em.get(lugar(l, c.c))!.f!.replace(/\$?([A-Z]{1,3})(\$?)(\d+)/g, (_, col: string, fixa: string, n: string) => (fixa ? `${col}$${n}` : `${col}[${Number(n) - l}]`)); formas.set(f, (formas.get(f) ?? 0) + 1) }
    if (!linhas.length || (linhas.length > 2 && Math.max(...formas.values()) * 2 >= linhas.length)) return true
    if (linhas.length > 2 && formas.size > Math.max(3, linhas.length / 2)) return false
    return !linhas.some((l) => usaOutraLinha(t.aba.em.get(lugar(l, c.c))!.f!, t, c.c, l))
  }))

  // ------------------------------------------------------------------------------- as contas soltas
  const usadas = new Set<string>()
  let semNome = 0
  for (const aba of abas) for (const x of aba.em.values()) if (x.f) { try { const ver = (n: No) => { if (n.t === "ref") for (let l = n.l; l <= Math.min(n.l2, n.l + 200); l++) for (let c = n.c; c <= Math.min(n.c2, n.c + 40); c++) usadas.add(`${n.aba ?? aba.nome}!${lugar(l, c)}`); else if (n.t === "nome") { const alvo = apelidos.get(n.nome.toLowerCase()); if (alvo) ver(alvo) } else if (n.t === "fn") n.args.forEach(ver); else if (n.t === "op") { ver(n.a); ver(n.b) } else if (n.t === "neg" || n.t === "pct") ver(n.a) }; ver(lerFormula(x.f)) } catch { /* fica como valor */ } }
  const nomesDeColuna = tabelas.flatMap((t) => t.colunas.map((c) => c.nome)), nomesDeConta: string[] = [...usados]
  for (const aba of abas) {
    for (const x of [...aba.em.values()].sort((a, b) => a.l - b.l || a.c - b.c)) {
      if (tabelaEm(aba, x.l, x.c) || (!x.f && typeof x.v !== "number") || (x.f && typeof x.v === "string" && !x.v)) continue
      if (tabelas.some((t) => t.aba === aba && x.l === t.de - 1 && t.colunas.some((c) => c.c === x.c))) continue
      let rotulo = "", unidadeAoLado: string | undefined
      for (let c = x.c - 1; c >= 0; c--) { const y = aba.em.get(lugar(x.l, c)); if (!y) continue; if (ehTexto(y)) rotulo = y.v; if (!x.f || rotulo) break }
      const depois = aba.em.get(lugar(x.l, x.c + 1)), dono = tabelas.find((t) => t.aba === aba && x.l > t.ate && x.l <= t.ate + 3 && t.colunas.some((c) => c.c === x.c)), acima = aba.em.get(lugar(x.l - 1, x.c))
      if (ehTexto(depois) && depois.v.length < 12) { const u = lerUnidade(depois.v); if (!u.rotulo && textoDaUnidade(u)) unidadeAoLado = textoDaUnidade(u) }
      if (!rotulo && ehTexto(acima)) rotulo = acima.v
      if (!rotulo && !x.f && !usadas.has(`${aba.nome}!${lugar(x.l, x.c)}`)) { semNome++; continue }
      // "Total" embaixo de várias colunas: o nome da coluna diz qual.
      const irmas = dono && dono.colunas.filter((c) => { const y = aba.em.get(lugar(x.l, c.c)); return !!y && (!!y.f || typeof y.v === "number") }).length > 1 ? dono.colunas.find((c) => c.c === x.c)!.nome : ""
      const lido = doRotulo(rotulo || endereco(x.l, x.c), modo.unidades), nome = nomeLivre(nomeDeConta([lido.nome || endereco(x.l, x.c), irmas].filter(Boolean).join(" ")) || endereco(x.l, x.c), [...nomesDeConta, ...nomesDeColuna]), pct = modo.porcento && ehPct(x), unidade = pct ? "%" : lido.unidade ?? (modo.unidades ? unidadeAoLado : undefined) ?? moedaDe(x) ?? (irmas ? dono?.colunas.find((c) => c.c === x.c)?.unidade : undefined)
      nomesDeConta.push(nome)
      soltas.set(x, { nome, aba, cel: x, pct, ...(unidade ? { unidade } : {}) })
    }
  }

  // ------------------------------------------------------------------------------------- traduzir tudo
  const noCaderno = (x: CelulaLida, pct: boolean): Celula => (x.v === null ? null : typeof x.v === "number" ? (x.d ? dataIso(x.v) : pct ? Number((x.v * 100).toPrecision(15)) : x.v) : x.v)
  const conferir: { onde: string; valor: (r: ReturnType<typeof calcular>) => number | null; excel: number }[] = []
  const prontas = tabelas.map((t): TabelaDoCaderno => {
    const idT = novoId(), n = t.ate - t.de + 1, linhas = Array.from({ length: n }, () => ({ id: novoId(), v: {} as Record<string, Celula> }))
    const colunas = t.colunas.map((c): ColunaDeTabela => {
      const id = novoId(), onde = `${t.nome}.${c.nome}`, celulas = Array.from({ length: n }, (_, k) => t.aba.em.get(lugar(t.de + k, c.c))), cheias = celulas.filter((x) => x && x.v !== null).length
      const escritas = celulas.map((x, k) => (x?.f ? traduzir(x.f, { aba: t.aba, tabela: t, linha: t.de + k, onde }) : undefined)), quantas = new Map<string, number>()
      for (const e of escritas) if (e) quantas.set(e, (quantas.get(e) ?? 0) + 1)
      const [comum, vezes] = [...quantas].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0]
      let formula = comum !== undefined && vezes >= Math.max(1, cheias / 2) ? comum : undefined
      const primeira = escritas[0]
      // A primeira linha de um saldo usa o valor de partida no lugar da linha de cima.
      if (formula?.includes("anterior(") && primeira && primeira !== formula) {
        const partes = formula.split(/anterior\([^()]+\)/), m = new RegExp(`^${partes.map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)")}$`).exec(primeira)
        if (m && new Set(m.slice(1)).size === 1) { const inicio = m[1]!; formula = formula.replace(/anterior\(([^()]+)\)/g, `anterior($1; ${inicio})`); escritas[0] = comum }
      }
      const digitadas: number[] = [], outras: number[] = []
      celulas.forEach((x, k) => {
        if (!x) return
        const igual = formula !== undefined && escritas[k] === comum
        if (!igual) {
          linhas[k]!.v[id] = noCaderno(x, c.pct)
          if (formula !== undefined && x.v !== null) (x.f ? outras : digitadas).push(k + 1)
          if (x.f && (formula === undefined || escritas[k] === null)) comoValor.push({ onde: `${onde}, ${endereco(t.de + k, c.c)}`, formula: `=${x.f}` })
        } else if (typeof x.v === "number") conferir.push({ onde: `${onde}, ${endereco(t.de + k, c.c)}`, excel: x.v, valor: (r) => { const y = r.tabelas.get(idT)!.colunas.get(id)!, v = y.valores[k]; return typeof v === "number" ? (y.u.pct ? v / 100 : v) : null } })
      })
      if (digitadas.length) problemas.push({ tipo: "digitado", onde, linhas: digitadas, dados: { quantas: digitadas.length } })
      if (outras.length) problemas.push({ tipo: "outra", onde, linhas: outras, dados: { quantas: outras.length } })
      return { id, nome: c.nome, ...(c.unidade ? { unidade: c.unidade } : {}), ...(formula ? { formula } : c.data ? { tipo: "data" as const } : {}) }
    })
    return { id: idT, tipo: "tabela", nome: t.nome, colunas, linhas }
  })
  const contas: LinhaDeConta[] = [], dados = [...soltas.values()].filter((s) => !s.cel.f && typeof s.cel.v === "number")
  for (const aba of abas) {
    const dela = [...soltas.values()].filter((s) => s.aba === aba)
    if (!dela.length) continue
    const titulo = [...aba.em.values()].find((x) => x.l <= 2 && ehTexto(x) && !tabelas.some((t) => t.aba === aba && x.l >= t.de - 1 && x.l <= t.ate) && !aba.em.get(lugar(x.l, x.c + 1)))
    contas.push({ id: novoId(), texto: `# ${titulo ? curto(String(titulo.v)) : aba.nome}` })
    for (const s of dela) {
      const { cel: x } = s, id = novoId(), v = noCaderno(x, s.pct), u = s.unidade ? ` ${s.unidade}` : "", valor = typeof v === "number" ? (/^(R\$|US\$|€|£|\$)/.test(s.unidade ?? "") ? s.unidade!.replace(/^(R\$|US\$|€|£|\$)/, (m) => `${m} ${v}`) : `${v}${u}`) : typeof v === "string" ? (x.d ? v : texto(v)) : v === null ? "0" : v ? "verdadeiro" : "falso"
      const formula = x.f ? traduzir(x.f, { aba, linha: x.l, onde: s.nome }) : null
      if (x.f && formula === null) comoValor.push({ onde: `${s.nome}, ${endereco(x.l, x.c)}`, formula: `=${x.f}` })
      contas.push({ id, texto: comporLinha({ nome: s.nome, expressao: formula ?? valor, ...(formula && s.unidade ? { em: s.unidade } : {}) }) })
      if (formula && typeof x.v === "number") conferir.push({ onde: `${s.nome}, ${endereco(x.l, x.c)}`, excel: x.v, valor: (r) => { const c = r.contas.get(id)!, n = numeroDe(c); return n === null ? null : c.u.pct ? n / 100 : n } })
    }
  }

  // Um número escrito na fórmula que é igual a um dado da planilha (ou 1 mais ele) devia ser o dado.
  const COMUNS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 24, 30, 60, 100, 360, 365, 1000])
  for (const [onde, f] of [...tabelas.flatMap((t) => t.colunas.map((c) => [`${t.nome}.${c.nome}`, t.aba.em.get(lugar(t.ate, c.c))?.f] as const)), ...[...soltas.values()].map((s) => [s.nome, s.cel.f] as const)]) {
    if (!f) continue
    const ver = (n: No) => {
      if (n.t === "num" && !COMUNS.has(n.v)) { const d = dados.find((s) => { const v = s.cel.v as number; return v !== 0 && v !== 1 && (n.v === v || (Math.abs(v) < 1 && (Math.abs(n.v - 1 - v) < 1e-12 || Math.abs(1 - n.v - v) < 1e-12))) }); if (d && !problemas.some((q) => q.tipo === "constante" && q.onde === onde)) problemas.push({ tipo: "constante", onde, linhas: [], dados: { valor: n.v, nome: d.nome } }) } else if (n.t === "fn") n.args.forEach(ver)
      else if (n.t === "op") { ver(n.a); ver(n.b) } else if (n.t === "neg" || n.t === "pct") ver(n.a)
    }
    try { ver(lerFormula(f)) } catch { /* já está entre as que ficaram como valor */ }
  }

  // "em R$" só fica onde a conta não dá a unidade sozinha.
  const semPedir = contas.map((l) => ({ ...l, texto: l.texto.replace(/ -> [^>]+$/, "") })), sozinhas = calcular(semPedir, prontas), pedidas = calcular(contas, prontas)
  const enxutas = contas.map((l, i) => { const a = sozinhas.contas.get(l.id), b = pedidas.contas.get(l.id); return a && b && !a.erro && !b.erro && textoDaUnidade(a.u) === textoDaUnidade(b.u) && a.valor === b.valor ? semPedir[i]! : l })

  // --------------------------------------------------------------------------- conferir com o Excel
  const r = calcular(enxutas, prontas), diferentes: Importada["diferentes"] = []
  for (const q of conferir) { const aqui = q.valor(r); if (aqui === null || Math.abs(aqui - q.excel) > 1e-9 * Math.max(1, Math.abs(q.excel))) diferentes.push({ onde: q.onde, aqui, excel: q.excel }) }
  return { contas: enxutas, tabelas: prontas, conferidas: conferir.length, iguais: conferir.length - diferentes.length, diferentes, problemas, comoValor, semNome }
}
