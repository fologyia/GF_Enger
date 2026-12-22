/** Texto: juntar, cortar e formatar. */
import type { Montagem } from "../conta"
import { textoDe } from "../conta"
import { lerNumero, type Escrita } from "../ler"
import { semAcento } from "../texto"
import { SEM_UNIDADE } from "../unidades"
import { Falha, numero, partesDaData, type Tipo, type Valor } from "../valores"

/** Uma conta sobre textos e números, com os textos já escritos como na tela. */
const conta = (tipo: Tipo, fazer: (textos: string[], valores: Valor[], escrita: Escrita) => Valor): Montagem => (args, m) => {
  const prontas = args.map((a) => m.montar(a)), { escrita } = m.amb
  return { u: SEM_UNIDADE, tipo, por: prontas.find((p) => p.por)?.por, linha: prontas.some((p) => p.linha), f: (i, j) => {
    const valores: Valor[] = []
    for (const p of prontas) { const v = p.f(i, j); if (v instanceof Falha) return v; valores.push(v) }
    return fazer(valores.map((v) => textoDe(v, escrita)), valores, escrita)
  } }
}
const inteiro = (v: Valor | undefined, padrao: number) => { const n = v === undefined ? padrao : numero(v); return n instanceof Falha ? padrao : Math.max(0, Math.trunc(n)) }

const MESES: Record<string, string[]> = {
  "pt-BR": ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
}
/** Os formatos do Excel que se usam: "0,00", "#.##0,00", "0%", "dd/mm/aaaa", "mmm/aa". */
export function formatar(v: Valor, formato: string, escrita: Escrita): Valor {
  const lingua = escrita === "en" ? "en" : "pt-BR"
  if (/[dma]{2}|yy/i.test(formato) && !/[0#]/.test(formato)) {
    const n = numero(v)
    if (n instanceof Falha) return n
    const [a, m, d] = partesDaData(n), mes = MESES[lingua]![m - 1]!
    return formato.replace(/d+|m+|[ay]+/gi, (p) => {
      const c = p[0]!.toLowerCase()
      if (c === "d") return p.length > 1 ? String(d).padStart(2, "0") : String(d)
      if (c === "m") return p.length > 3 ? mes : p.length === 3 ? mes.slice(0, 3) : p.length === 2 ? String(m).padStart(2, "0") : String(m)
      return p.length > 2 ? String(a) : String(a % 100).padStart(2, "0")
    })
  }
  const n = numero(v)
  if (n instanceof Falha) return typeof v === "string" ? v : n
  const molde = /[#0][#0.,]*/.exec(formato)?.[0]
  if (!molde) return formato
  const decimais = /[.,](0+)$/.exec(molde)?.[1]!.length ?? 0, grupo = /#[.,]##0/.test(molde), pct = formato.includes("%")
  const casas = /[.,]0{3}$/.test(molde) && grupo && !/[.,].*[.,]/.test(molde.replace(/#[.,]##0/, "")) && molde.endsWith("##0") ? 0 : decimais
  return formato.replace(molde, (pct ? n * 100 : n).toLocaleString(lingua, { minimumFractionDigits: casas, maximumFractionDigits: casas, useGrouping: grupo }))
}

export const TEXTOS: Record<string, Montagem> = {
  concatenar: conta("texto", (t) => t.join("")),
  texto: conta("texto", (t, v, escrita) => formatar(v[0]!, t[1]!, escrita)),
  valor: conta("numero", (t, _, escrita) => lerNumero(t[0]!.replace(/^(R\$|US\$|€|£|\$)\s*/, ""), escrita === "neutra" ? "pt-BR" : escrita) ?? new Falha("text", { texto: t[0]! })),
  esquerda: conta("texto", (t, v) => t[0]!.slice(0, inteiro(v[1], 1))),
  direita: conta("texto", (t, v) => { const n = inteiro(v[1], 1); return n ? t[0]!.slice(-n) : "" }),
  "ext.texto": conta("texto", (t, v) => t[0]!.substr(Math.max(0, inteiro(v[1], 1) - 1), inteiro(v[2], 0))),
  "num.caract": conta("numero", (t) => t[0]!.length),
  maiuscula: conta("texto", (t) => t[0]!.toLocaleUpperCase("pt-BR")),
  minuscula: conta("texto", (t) => t[0]!.toLocaleLowerCase("pt-BR")),
  arrumar: conta("texto", (t) => t[0]!.trim().replace(/\s+/g, " ")),
  localizar: conta("numero", (t, v) => { const n = semAcento(t[1]!).indexOf(semAcento(t[0]!), Math.max(0, inteiro(v[2], 1) - 1)); return n < 0 ? new Falha("notInText", { texto: t[0]! }) : n + 1 }),
  substituir: conta("texto", (t) => t[0]!.replaceAll(t[1]!, t[2]!)),
}
