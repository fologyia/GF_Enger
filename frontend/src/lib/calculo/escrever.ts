/** Como um valor aparece: casas pelo tamanho do número, moeda antes, unidade depois, data e sim/não. */
import { pedacos, trocarEscrita, type Escrita } from "./ler"
import { textoDaUnidade, type Unidade } from "./unidades"
import { dataIso, Falha, type Tipo, type Valor } from "./valores"

export interface Escrito { /** "R$", antes do número. */ antes: string; numero: string; /** "mm", depois dele. */ depois: string }
const lingua = (escrita: Escrita) => (escrita === "en" ? "en" : "pt-BR")

/** Quantas casas um número pede: quatro algarismos que contam, e dinheiro sempre com centavos. */
export function casasDe(v: number, dinheiro = false): number {
  if (dinheiro) return 2
  const a = Math.abs(v)
  if (a === 0 || Number.isInteger(Number(a.toPrecision(12)))) return 0
  return a >= 100 ? 2 : Math.min(8, Math.max(2, 3 - Math.floor(Math.log10(a))))
}
const SOBRE = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"]
const sobrescrito = (n: number) => (n < 0 ? "⁻" : "") + [...String(Math.abs(n))].map((d) => SOBRE[Number(d)]!).join("")

/** Um número na língua da tela. Sem `casas`, mostra só as que contam; com elas, sempre todas. */
export function escreverNumero(v: number, escrita: Escrita, casas?: number, dinheiro = false): string {
  const limpo = Number(v.toPrecision(14)), a = Math.abs(limpo)
  if (casas === undefined && a !== 0 && (a >= 1e13 || a < 1e-5)) {
    const e = Math.floor(Math.log10(a))
    return `${(limpo / 10 ** e).toLocaleString(lingua(escrita), { maximumFractionDigits: 3 })} × 10${sobrescrito(e)}`
  }
  const n = casas ?? casasDe(limpo, dinheiro)
  const texto = limpo.toLocaleString(lingua(escrita), { minimumFractionDigits: casas !== undefined || dinheiro ? n : 0, maximumFractionDigits: n })
  return texto === "-0" ? "0" : texto.replace("-", "−")
}

export function escreverValor(v: Valor, u: Unidade, tipo: Tipo, escrita: Escrita, casas?: number): Escrito {
  if (v === null || v instanceof Falha) return { antes: "", numero: "", depois: "" }
  if (typeof v === "boolean") return { antes: "", numero: escrita === "en" ? (v ? "yes" : "no") : v ? "sim" : "não", depois: "" }
  if (typeof v === "string") return { antes: "", numero: v, depois: "" }
  if (tipo === "data") { const [a, m, d] = dataIso(v).split("-"); return { antes: "", numero: `${d}/${m}/${a}`, depois: "" } }
  const [moeda] = Object.entries(u.moeda).find(([, n]) => n === 1) ?? []
  if (!moeda) return { antes: "", numero: escreverNumero(v, escrita, casas), depois: textoDaUnidade(u) }
  const resto = textoDaUnidade({ ...u, rotulo: undefined, moeda: Object.fromEntries(Object.entries(u.moeda).filter(([m]) => m !== moeda)) })
  return { antes: moeda, numero: escreverNumero(v, escrita, casas, true), depois: resto.replace(/^1\//, "/") }
}
/** Casas iguais para vários números juntos, pelo tamanho mais comum entre eles. */
export function casasJuntas(valores: readonly (number | null)[], dinheiro = false): number {
  const ns = valores.filter((v): v is number => v !== null && v !== 0).map(Math.abs).sort((a, b) => a - b)
  if (dinheiro) return (ns.at(-1) ?? 0) >= 10_000 ? 0 : 2
  if (ns.every((v) => casasDe(v) === 0)) return 0
  const meio = ns[ns.length >> 1] ?? 1
  return meio >= 1000 ? 0 : meio >= 100 ? 1 : Math.min(3, casasDe(meio + 1e-9))
}
/** Só as casas que os números têm: 6, 10,2 e 7,4 pedem uma. Uma dízima pede as de `casasJuntas`. */
export function casasExatas(valores: readonly (number | null)[], dinheiro = false, mais = 5): number {
  if (dinheiro) return 2
  for (let casas = 0; casas <= mais; casas++) if (valores.every((v) => { const x = (v ?? 0) * 10 ** casas; return Math.abs(x - Math.round(x)) < 1e-6 * Math.max(1, Math.abs(x)) })) return casas
  return casasJuntas(valores)
}
/** Tudo numa linha só: "R$ 9,80/kg", "13,02 mm", "22/12/2026". */
export function emTexto(v: Valor, u: Unidade, tipo: Tipo, escrita: Escrita, casas?: number): string {
  const { antes, numero, depois } = escreverValor(v, u, tipo, escrita, casas)
  return `${antes ? `${antes} ` : ""}${numero}${depois ? (/^[/%°](?![CF])/.test(depois) ? depois : ` ${depois}`) : ""}`
}

/** A conta com os números no lugar dos nomes: "5 × 2,5 kN/m × (4 m)⁴ / (384 × 12 GPa × …)". */
export function comNumeros(neutra: string, valorDe: (nome: string) => string | null, escrita: Escrita): string {
  const texto = trocarEscrita(neutra, "neutra", escrita), partes = pedacos(texto, escrita)
  return partes.map((p, i) => {
    if (p.tipo !== "nome") return p.texto
    const valor = valorDe(p.texto)
    if (valor === null) return p.texto
    const elevado = partes.slice(i + 1).find((x) => x.tipo !== "espaco")?.texto === "^", negativo = valor.startsWith("−")
    return (elevado && /[ ×%°]/.test(valor)) || negativo ? `(${valor})` : valor
  }).join("")
}
