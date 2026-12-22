/**
 * Uma linha de conta, como se digita: `Vão = 4 m`, `q*L^2/8 em kN·m`, `# Título` ou um comentário. Ela fica
 * guardada numa escrita neutra (ponto nos decimais, funções em português), que serve às duas línguas.
 */
import { ErroDeFormula, lerFormula, nomeDeFormula, pedacos, trocarEscrita, type Escrita, type No } from "./ler"
import { semAcento } from "./texto"
import { lerUnidade } from "./unidades"

export type LinhaLida =
  | { tipo: "vazia" }
  | { tipo: "titulo"; texto: string }
  | { tipo: "texto"; texto: string }
  /** `em`: a unidade pedida para o resultado. */
  | { tipo: "conta"; nome?: string; expressao: string; em?: string }

export const NOME_ANTES = /^\s*([\p{L}_][\p{L}\p{Nd}_ .²³'’-]*?)\s*=(?!=)\s*([\s\S]*)$/u
const EM_UNIDADE = /^([\s\S]*?\S)\s*(?:\s(?:em|in|para|to)\s|->|→)\s*(\S+)\s*$/iu
const unidadeConhecida = (texto: string) => { const u = lerUnidade(texto); return !u.rotulo && (!!u.pct || Object.keys(u.reais).length + Object.keys(u.moeda).length > 0) }

/** A linha guardada, separada em nome, conta e unidade pedida. */
export function lerLinha(neutra: string): LinhaLida {
  const limpa = neutra.trim()
  if (!limpa) return { tipo: "vazia" }
  if (limpa.startsWith("#")) return { tipo: "titulo", texto: limpa.replace(/^#+\s*/, "") }
  if (limpa.startsWith("//")) return { tipo: "texto", texto: limpa.slice(2).trim() }
  const comNome = NOME_ANTES.exec(limpa), resto = comNome ? comNome[2]! : limpa, seta = resto.lastIndexOf("->")
  const em = seta < 0 ? "" : resto.slice(seta + 2).trim()
  return { tipo: "conta", ...(comNome ? { nome: comNome[1]! } : {}), expressao: (seta < 0 ? resto : resto.slice(0, seta)).trim(), ...(em ? { em } : {}) }
}

/** `Preço do aço * Massa`: um nome com espaços que já existe no caderno vale como um nome só. */
export function juntarNomes(texto: string, nomes: readonly string[]): string {
  let saida = texto.normalize("NFC")
  for (const nome of nomes.filter((n) => /\s/.test(n.trim())).sort((a, b) => b.length - a.length)) {
    const plano = semAcento(saida), palavras = semAcento(nome.trim()).split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    if (plano.length !== saida.length) return texto
    const achados = [...plano.matchAll(new RegExp(`(?<![\\p{L}\\p{Nd}_.])${palavras.join("\\s+")}(?![\\p{L}\\p{Nd}_])`, "gu"))]
    for (const m of achados.reverse()) saida = saida.slice(0, m.index) + nome.trim().split(".").map(nomeDeFormula).join(".") + saida.slice(m.index + m[0].length)
  }
  return saida
}

/** O que se digitou vira a linha guardada. O que não é conta (duas palavras sem sinal) vira comentário. */
export function guardarLinha(digitada: string, escrita: Escrita, nomes: readonly string[] = []): string {
  const limpa = digitada.trim()
  if (!limpa) return ""
  if (limpa.startsWith("#")) return `# ${limpa.replace(/^#+\s*/, "")}`
  if (limpa.startsWith("//") || limpa.startsWith("'")) return `// ${limpa.replace(/^(\/\/|')\s*/, "")}`
  const comNome = NOME_ANTES.exec(limpa)
  let resto = juntarNomes(comNome ? comNome[2]! : limpa, nomes), em = ""
  const pedida = EM_UNIDADE.exec(resto)
  if (pedida && unidadeConhecida(pedida[2]!)) { resto = pedida[1]!; em = ` -> ${pedida[2]!}` }
  const nome = comNome ? `${comNome[1]!.trim()} = ` : ""
  try {
    const neutra = trocarEscrita(resto, escrita, "neutra")
    lerFormula(neutra)
    return `${nome}${neutra}${em}`
  } catch (e) {
    if (!comNome && e instanceof ErroDeFormula && !/[+*/^=<>×÷]/.test(limpa) && /\p{L}{2,}\s+\p{L}/u.test(limpa)) return `// ${limpa}`
    // Ainda não fecha: fica como foi digitada, e a tela mostra o erro.
    try { return `${nome}${trocarEscrita(resto, escrita, "neutra")}${em}` } catch { return `${nome}${resto}${em}` }
  }
}

/** A fórmula de uma coluna: só a conta, sem nome nem unidade pedida. */
export function guardarFormula(digitada: string, escrita: Escrita, nomes: readonly string[] = []): string {
  const limpa = juntarNomes(digitada.trim().replace(/^=\s*/, ""), nomes)
  try { return trocarEscrita(limpa, escrita, "neutra") } catch { return limpa }
}

/** A linha guardada, como se digita na língua da tela. */
export function mostrarLinha(neutra: string, escrita: Escrita): string {
  const l = lerLinha(neutra)
  if (l.tipo === "vazia") return ""
  if (l.tipo !== "conta") return `${l.tipo === "titulo" ? "#" : "//"} ${l.texto}`
  return `${l.nome ? `${l.nome} = ` : ""}${mostrarExpressao(l.expressao, escrita)}${l.em ? ` ${escrita === "en" ? "in" : "em"} ${l.em}` : ""}`
}
export function mostrarExpressao(neutra: string, escrita: Escrita): string {
  try { return trocarEscrita(neutra, "neutra", escrita) } catch { return neutra }
}

/** Troca um pedaço da linha guardada, sem mexer no resto. */
export function comporLinha({ nome, expressao, em }: { nome?: string; expressao: string; em?: string }): string {
  return `${nome ? `${nome} = ` : ""}${expressao}${em ? ` -> ${em}` : ""}`
}

/** Troca o número de um dado sem mexer na unidade nem no nome: `Aço = R$ 9.8/kg` → `Aço = R$ 10/kg`. */
export function trocarNumero(texto: string, v: number, unidade: string): string {
  const l = lerLinha(texto)
  if (l.tipo !== "conta") return texto
  const novo = String(Number(v.toPrecision(10)))
  let expressao = `${novo}${unidade ? ` ${unidade}` : ""}`
  try {
    const partes = pedacos(l.expressao), numeros = partes.filter((p) => p.tipo === "num")
    if (numeros.length === 1 && !novo.includes("e")) expressao = partes.filter((p) => !(p.tipo === "op" && p.texto === "-")).map((p) => (p.tipo === "num" ? novo : p.texto)).join("")
  } catch { /* não era um número só: escreve de novo */ }
  return comporLinha({ ...l, expressao })
}

/** O número escrito sozinho (com sinal e unidade): a linha é um dado, e não uma conta. */
export function numeroSozinho(no: No): { v: number; unidade: boolean } | null {
  if (no.t === "num") return { v: no.v, unidade: !!no.u }
  if (no.t === "neg" && no.a.t === "num") return { v: -no.a.v, unidade: !!no.a.u }
  return null
}
export { nomeDeFormula }
