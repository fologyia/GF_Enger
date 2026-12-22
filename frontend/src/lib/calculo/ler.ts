/**
 * A fórmula escrita vira uma árvore. Aceita as funções com os nomes do Excel em português e em inglês, o
 * ponto e vírgula entre os argumentos, vírgula ou ponto nos decimais, unidade depois do número (`500 kg`),
 * moeda antes dele (`R$ 9,80/kg`) e data (`22/12/2026`). Sem `eval`: só conhece números, textos, nomes,
 * operadores e a lista de funções.
 */
import { funcaoPeloNome, nomeDaFuncao } from "./funcoes"
import { semAcento } from "./texto"
import { CONTAGENS, converter, ehPura, lerUnidade, mesmaGrandeza, MOEDAS, type Unidade } from "./unidades"
import { dataIso, lerData } from "./valores"

export type Operador = "+" | "-" | "*" | "/" | "^" | "&" | "=" | "<>" | "<" | ">" | "<=" | ">="
export type No =
  | { t: "num"; v: number; u?: Unidade }
  | { t: "txt"; v: string }
  | { t: "log"; v: boolean }
  | { t: "data"; v: number }
  | { t: "nome"; nome: string; de: number; ate: number }
  /** `Peças.Custo`: a coluna inteira de uma tabela. */
  | { t: "col"; tabela: string; coluna: string; de: number; ate: number }
  | { t: "fn"; nome: string; args: No[]; de: number }
  /** `entre`: escrita entre parênteses. */
  | { t: "op"; op: Operador; a: No; b: No; entre?: true }
  | { t: "neg"; a: No }

/** Um pedaço do texto, para colorir, renomear e reescrever sem perder os espaços de quem digitou. */
export interface Pedaco {
  tipo: "num" | "txt" | "data" | "nome" | "fn" | "op" | "unidade" | "moeda" | "espaco"
  texto: string
  de: number
}

export class ErroDeFormula extends Error {
  constructor(readonly chave: string, readonly dados: Record<string, string | number> = {}, readonly onde?: number) { super(chave) }
}

const LOGICOS: Record<string, boolean> = { sim: true, verdadeiro: true, true: true, yes: true, nao: false, falso: false, false: false, no: false }
const NOME = /^[\p{L}_][\p{L}\p{Nd}_]*(?:\.[\p{L}_][\p{L}\p{Nd}_]*)*/u
const TROCAS: Record<string, string> = { "×": "*", "·": "*", "÷": "/", "−": "-", "–": "-", "≤": "<=", "≥": ">=", "≠": "<>" }

/** `L²`, da tecla do teclado, é `L^2`. */
export const ALTOS: Record<string, number> = { "²": 2, "³": 3, "⁴": 4 }

/** Como os números e os nomes de função estão escritos. A fórmula guardada é `neutra`: ponto nos decimais. */
export type Escrita = "neutra" | "pt-BR" | "en"

/**
 * Um número como se digita: "1.250,50", "1250,5", "1250.5". Com três casas depois de um ponto só, o ponto
 * é de milhar ("1.250" é mil duzentos e cinquenta), a não ser depois de zero ("0.125").
 */
export function lerNumero(texto: string, escrita: Escrita = "pt-BR"): number | null {
  const limpo = texto.trim().replace(/[\s\u00a0\u202f]/g, "").replace(/^[−–]/, "-")
  if (escrita === "neutra") return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(limpo) ? Number(limpo) : null
  const m = /^([+-]?)(\d[\d.,]*|[.,]\d+)(?:[eE]([+-]?\d+))?$/.exec(limpo)
  if (!m) return null
  const corpo = m[2]!
  const [milhar, decimal] = escrita === "en" ? [",", "."] : [".", ","]
  const agrupado = new RegExp(`^[1-9]\\d{0,2}(?:\\${milhar}\\d{3})+(?:\\${decimal}\\d+)?$`)
  let plano: string
  if (agrupado.test(corpo)) plano = corpo.replaceAll(milhar, "").replace(decimal, ".")
  else if (/^\d*[.,]?\d*$/.test(corpo)) plano = corpo.replace(",", ".")
  else return null
  const valor = Number(`${m[1]}${plano}${m[3] ? `e${m[3]}` : ""}`)
  return Number.isFinite(valor) ? valor : null
}

/** Em português a vírgula é dos decimais; em inglês e na fórmula guardada, ela separa os argumentos. */
const NUMERO: Record<Escrita, RegExp> = {
  "pt-BR": /^(?:\d[\d.,]*\d|\d|[.,]\d+)(?:[eE][+-]?\d+)?/,
  en: /^(?:[1-9]\d{0,2}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/,
  neutra: /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/,
}
const DATA = /^(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})(?!\d)/
const MOEDA = new RegExp(`^(?:${MOEDAS.map((m) => m.replaceAll("$", "\\$")).join("|")})(?=\\s*\\d)`)
const ATOMO = String.raw`(?:R\$|US\$|€|£|°[CF]?|[\p{L}µ]+)(?:[²³⁴]|\^-?\d|[234](?![\d.,]))?`
const DEPOIS = new RegExp(String.raw`^(\s*)((?:%(?:\s+a\.[am]\.)?)|${ATOMO}(?:[/·](?:${ATOMO}|\(${ATOMO}(?:·${ATOMO})*\)))*)`, "u")
const POR = new RegExp(String.raw`^\s*\/\s*${ATOMO}(?:·${ATOMO})*`, "u")
/** A unidade colada ao número ou depois de um espaço: `500 kg`, `30°`, `5%`, `45 dias`, `9,80 R$/kg`. */
function unidadeDepois(texto: string): string {
  const m = DEPOIS.exec(texto)
  if (!m || /^\s*\(/.test(texto.slice(m[0].length)) || /^[\p{L}\p{Nd}_.]/u.test(texto.slice(m[0].length))) return ""
  const u = lerUnidade(m[2]!)
  // Nome que não é unidade nem contagem conhecida é uma variável: "2 vaos" é falta de operador.
  if (u.rotulo && !u.pct && !(m[2]!.match(/[\p{L}°µ$€£]+/gu) ?? []).every((p) => CONTAGENS.has(p.toLocaleLowerCase("pt-BR")) || !lerUnidade(p).rotulo)) return ""
  return m[0]
}
/** Depois de "R$ 9,80", o "/kg" é da unidade, e não uma divisão. */
function porDepois(texto: string): string {
  const m = POR.exec(texto)
  if (!m || /^[\p{L}\p{Nd}_.(]/u.test(texto.slice(m[0].length))) return ""
  const nomes = m[0].match(/[\p{L}°µ]+/gu) ?? []
  return nomes.every((p) => CONTAGENS.has(p.toLocaleLowerCase("pt-BR")) || !lerUnidade(p).rotulo) ? m[0] : ""
}

/** Separa o texto em pedaços, sem jogar nada fora: juntar todos devolve o texto. */
export function pedacos(texto: string, escrita: Escrita = "neutra"): Pedaco[] {
  const saida: Pedaco[] = []
  let i = 0
  const por = (tipo: Pedaco["tipo"], quanto: number) => { saida.push({ tipo, texto: texto.slice(i, i + quanto), de: i }); i += quanto }
  while (i < texto.length) {
    const resto = texto.slice(i)
    const espaco = /^\s+/.exec(resto)
    if (espaco) { por("espaco", espaco[0].length); continue }
    const data = DATA.exec(resto)
    if (data && (lerData(data[0]) !== null)) { por("data", data[0].length); continue }
    const moeda = MOEDA.exec(resto)
    if (moeda) { por("moeda", moeda[0].length); continue }
    const numero = NUMERO[escrita].exec(resto)
    if (numero) {
      const comMoeda = saida.findLast((p) => p.tipo !== "espaco")?.tipo === "moeda"
      let achado = numero[0]
      // "2,3,4" não é número nenhum: fica o começo que for, e o resto vira separador.
      while (achado.length > 1 && lerNumero(achado, escrita) === null) achado = achado.slice(0, -1).replace(/[.,]$/, "")
      por("num", achado.length)
      const unidade = comMoeda ? porDepois(texto.slice(i)) : unidadeDepois(texto.slice(i))
      if (unidade) {
        const antes = unidade.length - unidade.trimStart().length
        if (antes) por("espaco", antes)
        por("unidade", unidade.trimStart().length)
      }
      continue
    }
    if (resto[0] === '"') {
      const fecha = /^"(?:[^"]|"")*"/.exec(resto)
      if (!fecha) throw new ErroDeFormula("quote", {}, i)
      por("txt", fecha[0].length)
      continue
    }
    if (resto[0] === "π") { por("nome", 1); continue }
    const nome = NOME.exec(resto)
    if (nome) {
      por(/^\s*\(/.test(resto.slice(nome[0].length)) ? "fn" : "nome", nome[0].length)
      continue
    }
    const operador = /^(?:<=|>=|<>|[-+*/^&=<>();,%×·÷−–≤≥≠²³⁴])/.exec(resto)
    if (!operador) throw new ErroDeFormula("character", { texto: resto[0]! }, i)
    por("op", operador[0].length)
  }
  return saida
}

export function lerFormula(texto: string, escrita: Escrita = "neutra"): No {
  const inicio = /^\s*=/.exec(texto)?.[0].length ?? 0
  const fichas = pedacos(texto.slice(inicio), escrita).filter((p) => p.tipo !== "espaco").map((p) => ({ ...p, de: p.de + inicio }))
  let i = 0
  const sinal = (): string | undefined => {
    const p = fichas[i]
    return p?.tipo === "op" ? TROCAS[p.texto] ?? p.texto : undefined
  }
  const fim = texto.length
  const onde = () => fichas[i]?.de ?? fim

  const primario = (): No => {
    const p = fichas[i++]
    if (!p) throw new ErroDeFormula("unfinished", {}, fim)
    if (p.tipo === "moeda") {
      const numero = primario(), por = fichas[i - 1]
      if (numero.t !== "num") throw new ErroDeFormula("unexpected", { texto: p.texto }, p.de)
      return { t: "num", v: numero.v, u: lerUnidade(p.texto + (por?.tipo === "unidade" ? por.texto.replace(/\s/g, "") : "")) }
    }
    if (p.tipo === "num") {
      const v = lerNumero(p.texto, escrita)!, u = fichas[i]
      if (u?.tipo !== "unidade") return { t: "num", v }
      i++
      const unidade = lerUnidade(u.texto)
      let total = v
      // "2 h 30 min" e "1 kg 200 g" são um número só, na primeira unidade.
      for (let [n, m] = [fichas[i], fichas[i + 1]]; n?.tipo === "num" && m?.tipo === "unidade"; [n, m] = [fichas[i], fichas[i + 1]]) {
        const outra = lerUnidade(m.texto)
        if (ehPura(unidade) || !mesmaGrandeza(unidade, outra)) break
        total += lerNumero(n.texto, escrita)! * converter(outra, unidade)
        i += 2
      }
      return { t: "num", v: total, u: unidade }
    }
    if (p.tipo === "data") return { t: "data", v: lerData(p.texto)! }
    if (p.tipo === "txt") return { t: "txt", v: p.texto.slice(1, -1).replaceAll('""', '"') }
    if (p.tipo === "fn") {
      const funcao = funcaoPeloNome(p.texto)
      if (!funcao) throw new ErroDeFormula("function", { nome: p.texto }, p.de)
      i++ // o parêntese
      const args: No[] = []
      if (sinal() === ")") i++
      else for (;;) {
        args.push(comparar())
        const s = sinal()
        if (s !== ";" && s !== "," && s !== ")") throw new ErroDeFormula(fichas[i] ? "separator" : "parenthesis", { nome: p.texto }, onde())
        i++
        if (s === ")") break
      }
      const [minimo, maximo] = funcao.args
      if (args.length < minimo || args.length > maximo) throw new ErroDeFormula("arguments", { nome: p.texto, uso: funcao.uso }, p.de)
      return { t: "fn", nome: funcao.id, args, de: p.de }
    }
    if (p.tipo === "nome") {
      if (p.texto === "π") return { t: "fn", nome: "pi", args: [], de: p.de }
      const logico = LOGICOS[semAcento(p.texto)]
      if (logico !== undefined) return { t: "log", v: logico }
      const [tabela, coluna, ...resto] = p.texto.split(".")
      if (resto.length) throw new ErroDeFormula("name", { nome: p.texto }, p.de)
      return coluna ? { t: "col", tabela: tabela!, coluna, de: p.de, ate: p.de + p.texto.length }
        : { t: "nome", nome: p.texto, de: p.de, ate: p.de + p.texto.length }
    }
    if (p.texto === "(") {
      const dentro = comparar()
      if (sinal() !== ")") throw new ErroDeFormula("parenthesis", {}, onde())
      i++
      return dentro.t === "op" ? { ...dentro, entre: true } : dentro
    }
    throw new ErroDeFormula("unexpected", { texto: p.texto }, p.de)
  }
  const porcento = (): No => {
    let a = primario()
    while (sinal() === "%") { i++; a = { t: "op", op: "/", a, b: { t: "num", v: 100 } } }
    return a
  }
  const potencia = (): No => {
    let base = porcento()
    for (let alto = ALTOS[sinal() ?? ""]; alto; alto = ALTOS[sinal() ?? ""]) { i++; base = { t: "op", op: "^", a: base, b: { t: "num", v: alto } } }
    if (sinal() !== "^") return base
    i++
    return { t: "op", op: "^", a: base, b: unario() }
  }
  const unario = (): No => {
    const s = sinal()
    if (s === "-") { i++; return { t: "neg", a: unario() } }
    if (s === "+") { i++; return unario() }
    return potencia()
  }
  const nivel = (ops: readonly string[], abaixo: () => No) => (): No => {
    let a = abaixo()
    for (let s = sinal(); s && ops.includes(s); s = sinal()) { i++; a = { t: "op", op: s as Operador, a, b: abaixo() } }
    return a
  }
  const produto = nivel(["*", "/"], unario)
  const soma = nivel(["+", "-"], produto)
  const juntar = nivel(["&"], soma)
  function comparar(): No { return nivel(["=", "<>", "<", ">", "<=", ">="], juntar)() }

  if (!fichas.length) throw new ErroDeFormula("empty")
  const arvore = comparar()
  const sobra = fichas[i]
  if (sobra) throw new ErroDeFormula(sobra.texto === ")" ? "extraParenthesis" : "operator", { texto: sobra.texto }, sobra.de)
  return arvore
}

/** Passa por todos os nós, de cima para baixo. */
export function percorrer(no: No, visitar: (no: No) => void) {
  visitar(no)
  if (no.t === "fn") no.args.forEach((a) => percorrer(a, visitar))
  else if (no.t === "op") { percorrer(no.a, visitar); percorrer(no.b, visitar) } else if (no.t === "neg") percorrer(no.a, visitar)
}

/** O nome de um dado, uma coluna ou uma tabela como se escreve na fórmula: "Preço do aço" → `Preço_do_aço`. */
export function nomeDeFormula(nome: string): string {
  const limpo = nome.trim().replace(/[²]/g, "2").replace(/[³]/g, "3").replace(/[^\p{L}\p{Nd}]+/gu, "_").replace(/^_+|_+$/g, "")
  return /^\p{Nd}/u.test(limpo) ? `_${limpo}` : limpo
}
/**
 * Dois nomes são o mesmo sem ligar para maiúscula, acento e espaço: `Preço do aço` e `preco_do_aco`. Letra
 * de fórmula é a exceção: `d` e `D`, `F_t` e `f_t` são coisas diferentes numa conta.
 */
export function chaveDoNome(nome: string): string {
  const n = nomeDeFormula(nome)
  return /^\p{L}(?:[_\p{Nd}]|$)/u.test(n) ? n[0]! + semAcento(n.slice(1)) : semAcento(n)
}

/** A mesma fórmula noutra escrita: `1.05` ↔ `1,05`, `soma` ↔ `sum`, `*` ↔ `×`. Os espaços ficam arrumados. */
export function trocarEscrita(texto: string, de: Escrita, para: Escrita): string {
  const inicio = /^\s*=\s*/.exec(texto)?.[0].length ?? 0
  const fichas = pedacos(texto.slice(inicio), de).filter((p) => p.tipo !== "espaco")
  let saida = ""
  fichas.forEach((p, i) => {
    const antes = fichas[i - 1]
    // Dois nomes, ou um número e um nome, sem sinal entre eles: o espaço fica, e quem lê vê o que falta.
    if (antes && antes.tipo !== "op" && antes.tipo !== "moeda" && p.tipo !== "op" && p.tipo !== "unidade") saida += " "
    const op = p.tipo === "op" ? TROCAS[p.texto] ?? p.texto : ""
    // O sinal logo depois de outro operador, de "(" ou de ";" é de negativo: fica junto do número.
    const deSinal = (op === "-" || op === "+") && (!antes || (antes.tipo === "op" && ![")", "%"].includes(antes.texto)))
    if (p.tipo === "num") saida += escreverNumero(lerNumero(p.texto, de)!, para)
    else if (p.tipo === "data") saida += escreverData(lerData(p.texto)!, para)
    else if (p.tipo === "moeda") saida += `${p.texto} `
    else if (p.tipo === "fn") saida += nomeDaFuncao(funcaoPeloNome(p.texto)?.id ?? p.texto, para === "en")
    else if (p.tipo === "unidade") saida += antes?.tipo === "num" && !/^(?:%|°(?![CF])|\/)/.test(p.texto) ? ` ${p.texto}` : p.texto
    else if (!op) saida += p.texto
    else if (ALTOS[op]) saida += `^${ALTOS[op]}`
    else if (deSinal || "()%^".includes(op)) saida += op
    else if (op === ";" || op === ",") saida += "; "
    else saida += ` ${para === "neutra" ? op : SIMBOLOS[op] ?? op} `
  })
  return saida
}
const SIMBOLOS: Record<string, string> = { "*": "×", "<=": "≤", ">=": "≥", "<>": "≠" }
const escreverNumero = (v: number, escrita: Escrita) => (escrita === "pt-BR" ? String(v).replace(".", ",") : String(v))
function escreverData(v: number, escrita: Escrita): string {
  const iso = dataIso(v), [a, m, d] = iso.split("-")
  return escrita === "neutra" ? iso : `${d}/${m}/${a}`
}

/** Troca um nome por outro na fórmula guardada (mudou o nome da coluna, do dado ou da tabela). */
export function renomearNaFormula(texto: string, trocar: (nome: string, tabela: string | null) => string | null): string {
  return pedacos(texto).map((p) => {
    if (p.tipo !== "nome") return p.texto
    const [a, b] = p.texto.split(".")
    if (b === undefined) return trocar(a!, null) ?? p.texto
    return `${trocar(a!, null) ?? a}.${trocar(b, a!) ?? b}`
  }).join("")
}
