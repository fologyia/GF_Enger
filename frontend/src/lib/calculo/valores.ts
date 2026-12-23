/** Os valores de uma célula e as contas miúdas sobre eles: erro, data, arredondamento, comparação e texto. */
import { semAcento } from "./texto"

/** Um erro que fica na célula e segue para quem depende dela. A chave é traduzida na tela. */
export class Falha {
  /** Onde nasceu: `Peças.Massa`, linha 5. */
  onde?: { nome: string; linha?: number }
  constructor(readonly chave: string, readonly dados: Record<string, string | number> = {}) {}
}
export type Valor = number | string | boolean | null | Falha
export type Tipo = "numero" | "texto" | "logico" | "data" | "qualquer"

export const vazio = (v: Valor) => v === null || v === ""

/** Como o Excel: vazio vale zero, sim vale 1, texto que é número conta como número. */
export function numero(v: Valor): number | Falha {
  if (typeof v === "number") return v
  if (v === null || v === "") return 0
  if (typeof v === "boolean") return v ? 1 : 0
  if (v instanceof Falha) return v
  const lido = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(v) ? Number(v) : NaN
  return Number.isNaN(lido) ? new Falha("text", { texto: v }) : lido
}

export function logico(v: Valor): boolean | Falha {
  if (typeof v === "boolean") return v
  if (typeof v === "number") return v !== 0
  if (v === null || v === "") return false
  return v instanceof Falha ? v : new Falha("text", { texto: v })
}

/** Arredonda como o Excel: o 5 sobe (2,675 vira 2,68), sem o erro do número binário. */
export function arredondar(x: number, casas = 0, modo: "perto" | "cima" | "baixo" = "perto"): number {
  if (!Number.isFinite(x) || x === 0) return x
  const mover = (v: number, n: number) => {
    const [m, e = "0"] = String(v).split("e")
    return Number(`${m}e${Number(e) + n}`)
  }
  const limpo = mover(Number(Math.abs(x).toPrecision(15)), casas)
  const inteiro = modo === "cima" ? Math.ceil(limpo) : modo === "baixo" ? Math.floor(limpo) : Math.floor(limpo + 0.5)
  return Math.sign(x) * mover(inteiro, -casas)
}
/** O maior múltiplo de `m` até `x` (ou o menor a partir dele), sem o erro do número binário. */
export function multiplo(x: number, m: number, modo: "perto" | "cima" | "baixo"): number {
  if (m === 0) return 0
  const n = Number((x / m).toPrecision(14))
  const k = modo === "cima" ? Math.ceil(n) : modo === "baixo" ? Math.floor(n) : Math.sign(n) * Math.floor(Math.abs(n) + 0.5)
  return Number((k * m).toPrecision(15))
}

const perto = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b))

/** −1, 0 ou 1. Texto não liga para maiúscula; número vem antes de texto, e texto antes de sim/não, como no Excel. */
export function comparar(a: Valor, b: Valor): number {
  if (vazio(a) && vazio(b)) return 0
  if (a === null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0
  if (b === null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0
  if (typeof a === "number" && typeof b === "number") return perto(a, b) ? 0 : a < b ? -1 : 1
  if (typeof a === "string" && typeof b === "string") return Math.sign(ORDEM.compare(a.trim(), b.trim()))
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b)
  const nivel = (v: Valor) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2)
  return Math.sign(nivel(a) - nivel(b))
}
/** Não liga para maiúscula; o acento conta. Número dentro do texto vale como número: P2 vem antes de P10. */
const ORDEM = new Intl.Collator("pt-BR", { sensitivity: "accent", numeric: true })

/** A chave de busca de um valor: "W310x38,7" e "w310X38,7 " são o mesmo; 2 e 2,0000000000001 também. */
export function chaveDoValor(v: Valor): string {
  if (typeof v === "number") return `n${Number(v.toPrecision(12))}`
  if (typeof v === "boolean") return `b${v}`
  if (v === null || v instanceof Falha) return "t"
  return `t${v.trim().toLocaleLowerCase("pt-BR")}`
}
/** Nos nomes do catálogo, espaço, × e ponto não mudam o perfil: "W 310 × 38.7" é W310x38,7. */
export const chaveDeCatalogo = (v: string) => `t${semAcento(v).replace(/\s+/g, "").replaceAll("×", "x").replaceAll(".", ",").replace(/[”″]/g, '"')}`

// --------------------------------------------------------------------------------------------- datas

const DIA_MS = 86_400_000
/** A data como número do Excel: dias desde 30/12/1899. */
export const serial = (ano: number, mes: number, dia: number) => Math.round(Date.UTC(ano, mes - 1, dia) / DIA_MS) + 25_569
export function partesDaData(n: number): [ano: number, mes: number, dia: number] {
  const d = new Date((Math.floor(n) - 25_569) * DIA_MS)
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]
}
export const hoje = (agora = new Date()) => serial(agora.getFullYear(), agora.getMonth() + 1, agora.getDate())
export const diaDaSemana = (n: number) => (((Math.floor(n) - 1) % 7) + 7) % 7 // 0 é domingo
const doisDigitos = (n: number) => String(n).padStart(2, "0")
export const dataIso = (n: number) => { const [a, m, d] = partesDaData(n); return `${String(a).padStart(4, "0")}-${doisDigitos(m)}-${doisDigitos(d)}` }
export function lerIso(texto: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto)
  return m ? serial(Number(m[1]), Number(m[2]), Number(m[3])) : null
}
/** "22/12/2026", "22/12/26", "22/12" (deste ano) e "2026-12-22". Em inglês, também dia antes do mês. */
export function lerData(texto: string, agora = new Date()): number | null {
  const limpo = texto.trim()
  const iso = lerIso(limpo)
  if (iso !== null) return iso
  const m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?$/.exec(limpo)
  // "10-2" e "1.5" são conta e número; sem o ano, só com barra.
  if (!m || (!m[3] && !limpo.includes("/"))) return null
  const dia = Number(m[1]), mes = Number(m[2])
  const ano = !m[3] ? agora.getFullYear() : m[3].length === 2 ? 2000 + Number(m[3]) - (Number(m[3]) >= 70 ? 100 : 0) : Number(m[3])
  const n = serial(ano, mes, dia)
  const [a, b, c] = partesDaData(n)
  return a === ano && b === mes && c === dia ? n : null
}
/** O mesmo dia, `meses` depois; 31 de janeiro mais um mês é 28 ou 29 de fevereiro. */
export function somarMeses(n: number, meses: number, fim = false): number {
  const [a, m, d] = partesDaData(n)
  const ultimo = serial(a, m + meses + 1, 0)
  return fim ? ultimo : Math.min(serial(a, m + meses, d), ultimo)
}
