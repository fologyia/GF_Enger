/**
 * Estudos sobre um caderno: a matriz de um resultado enquanto um ou dois dados variam, o que mais pesa nele
 * e quanto um dado precisa ser para chegar aonde se quer. Tudo refaz a conta de verdade, sem aproximar.
 */
import { numeroDe, variar, type LinhaDeConta, type Opcoes, type Resultado, type TabelaDoCaderno } from "./caderno"
import { resolver } from "./prontas/dinheiro"
import { levarPara, lerUnidade, mesmaGrandeza, textoDaUnidade, type Unidade } from "./unidades"
import type { Tipo } from "./valores"

export interface Variacao { /** A conta que é um dado. */ conta: string; de: number; ate: number; passos: number; /** A unidade em que `de` e `ate` foram escritos. */ un: string }
export interface Limite { sentido: "max" | "min"; /** Uma conta na escrita guardada: `L / 300`, `150 MPa`. */ valor: string }
export interface Estudo { id: string; tipo: "estudo"; /** O resultado que se vê. */ resultado: string; linhas: Variacao; colunas?: Variacao; limite?: Limite; vista?: "matriz" | "grafico" }

export interface Matriz {
  linhas: number[]
  /** Um só, `null`, quando varia um dado. */
  colunas: (number | null)[]
  valores: (number | null)[][]
  /** Se cada célula respeita o limite. */
  passa: (boolean | null)[][]
  limites: (number | null)[][]
  u: Unidade
  tipo: Tipo
  menor: number | null
  maior: number | null
  /** Onde está o caderno agora, quando os valores dele estão na matriz. */
  agora: [linha: number, coluna: number] | null
  erroDoLimite?: string
}
export interface Fonte { contas: readonly LinhaDeConta[]; tabelas: readonly TabelaDoCaderno[]; opcoes?: Opcoes; base: Resultado }

const LIMITE = "\u0000limite"
export const MAIS_PASSOS = 41
const semUnidade = (u: Unidade) => !Object.keys(u.reais).length && !u.pct

/** Os valores de uma variação, na unidade em que o dado aparece. */
export function valoresDe(v: Variacao, base: Resultado): number[] {
  const dado = base.contas.get(v.conta), passos = Math.min(MAIS_PASSOS, Math.max(1, Math.round(v.passos)))
  const u = lerUnidade(v.un), levar = dado && mesmaGrandeza(u, dado.u) ? levarPara(u, dado.u) : (x: number) => x
  return Array.from({ length: passos }, (_, i) => Number(levar(passos === 1 ? v.de : v.de + ((v.ate - v.de) * i) / (passos - 1)).toPrecision(12)))
}
const perto = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-12)

type Pedido = Pick<Estudo, "resultado" | "linhas" | "colunas" | "limite">
/** A conta do estudo pronta para repetir: o resultado e o limite dele, na mesma unidade, em cada ponto. */
function preparar(e: Pedido, { contas, tabelas, opcoes, base }: Fonte) {
  const alvo = base.contas.get(e.resultado)
  if (!alvo) return null
  const texto = e.limite?.valor.trim(), comLimite = texto ? [...contas, { id: LIMITE, texto }] : contas
  const m = variar(comLimite, tabelas, opcoes ?? {}, texto ? [e.resultado, LIMITE] : [e.resultado], [e.linhas.conta, ...(e.colunas ? [e.colunas.conta] : [])])
  const limite = m.base.get(LIMITE)
  // Um limite sem unidade está na do resultado: "≤ 15" para uma flecha em mm são 15 mm.
  const solto = !!limite && semUnidade(limite.u), combina = !!limite && (solto || mesmaGrandeza(limite.u, alvo.u))
  const levar = limite && combina && !solto ? levarPara(limite.u, alvo.u) : (x: number) => x
  const erroDoLimite = limite?.erro?.chave ?? (limite && !combina ? "units.compare" : undefined)
  const em = (l: number, c: number | null): { v: number | null; teto: number | null; passa: boolean | null } => {
    const [v = null, bruto = null] = m.com(c === null ? [l] : [l, c]), teto = bruto === null || erroDoLimite ? null : levar(bruto)
    return { v, teto, passa: v === null || teto === null ? null : e.limite!.sentido === "max" ? v <= teto * (1 + 1e-12) : v >= teto * (1 - 1e-12) }
  }
  return { alvo, em, erroDoLimite }
}

export function matrizDe(e: Pedido, fonte: Fonte): Matriz | null {
  const { base } = fonte, p = preparar(e, fonte)
  if (!p) return null
  const { alvo, em, erroDoLimite } = p, linhas = valoresDe(e.linhas, base), colunas: (number | null)[] = e.colunas ? valoresDe(e.colunas, base) : [null]
  const celulas = linhas.map((l) => colunas.map((c) => em(l, c)))
  const numeros = celulas.flat().flatMap((c) => (c.v === null ? [] : [c.v]))
  const daLinha = numeroDe(base.contas.get(e.linhas.conta)), daColuna = e.colunas ? numeroDe(base.contas.get(e.colunas.conta)) : null
  const [i, j] = [linhas.findIndex((x) => daLinha !== null && perto(x, daLinha)), e.colunas ? colunas.findIndex((x) => x !== null && daColuna !== null && perto(x, daColuna)) : 0]
  return { linhas, colunas, valores: celulas.map((l) => l.map((c) => c.v)), passa: celulas.map((l) => l.map((c) => c.passa)), limites: celulas.map((l) => l.map((c) => c.teto)), u: alvo.u, tipo: alvo.tipo,
    menor: numeros.length ? numeros.reduce((a, b) => Math.min(a, b)) : null, maior: numeros.length ? numeros.reduce((a, b) => Math.max(a, b)) : null, agora: i >= 0 && j >= 0 ? [i, j] : null, ...(erroDoLimite ? { erroDoLimite } : {}) }
}

export interface Curva { /** O valor do outro dado, `null` quando só um varia. */ coluna: number | null; valores: (number | null)[] }
export interface Curvas { x: number[]; curvas: Curva[]; /** O limite em cada `x`; mais de um quando ele muda com o outro dado. */ limites: (number | null)[][] }
/** As mesmas contas em pontos bem juntos, uma curva para cada coluna escolhida. */
export function curvasDe(e: Pedido, colunas: readonly (number | null)[], fonte: Fonte, pontos = 61): Curvas | null {
  const p = preparar(e, fonte)
  if (!p) return null
  const de = valoresDe({ ...e.linhas, passos: 2 }, fonte.base), [a, b] = [de[0]!, de[1] ?? de[0]!]
  const x = [...new Set([...Array.from({ length: pontos }, (_, i) => a + ((b - a) * i) / (pontos - 1)), ...valoresDe(e.linhas, fonte.base)])].sort((m, n) => m - n)
  const porCurva = colunas.map((c) => x.map((v) => p.em(v, c)))
  const limites = porCurva.map((c) => c.map((q) => q.teto)).filter((l, i, todos) => l.some((v) => v !== null) && !todos.slice(0, i).some((o) => o.every((v, k) => v === l[k] || (v !== null && l[k] !== null && perto(v, l[k]!)))))
  return { x, curvas: porCurva.map((c, i) => ({ coluna: colunas[i]!, valores: c.map((q) => q.v) })), limites }
}

/** Um passo redondo perto de `x`: 1, 2, 2,5 ou 5 vezes uma potência de dez. */
export function passoRedondo(x: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.abs(x) || 1)), m = Math.abs(x) / p
  return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * p
}
/** Uma faixa em volta do valor de agora, em passos redondos e sempre passando por ele. */
export function faixaEmVolta(valor: number, passos = 7, inteiro = false): { de: number; ate: number; passos: number } {
  if (valor === 0) return { de: 0, ate: passos - 1, passos }
  const arrumar = (x: number) => Number(x.toPrecision(10))
  let lado = Math.floor((passos - 1) / 2), passo = Math.max(passoRedondo((Math.abs(valor) * 0.5) / lado), inteiro ? 1 : 0)
  // Prazo em meses anda de ano em ano.
  if (inteiro && valor % 12 === 0 && valor >= 24 && passo >= 5 && passo <= 20) passo = 12
  // Comprimento, preço e quantidade não ficam negativos nem zero.
  if (valor > 0) while (lado > 0 && valor - lado * passo <= passo * 1e-9) lado--
  return { de: arrumar(valor - lado * passo), ate: arrumar(valor + (passos - 1 - lado) * passo), passos }
}

export interface Peso { conta: string; nome: string; /** Quanto o resultado muda, em %, com o dado 1% maior. */ peso: number }
/** Os dados que mais mexem num resultado, do maior para o menor. */
export function oQueMaisPesa(resultado: string, { contas, tabelas, opcoes, base }: Fonte): Peso[] {
  const alvo = base.contas.get(resultado), agora = numeroDe(alvo)
  if (!alvo || agora === null || agora === 0) return []
  return alvo.usa.flatMap((id): Peso[] => {
    const dado = base.contas.get(id), v = numeroDe(dado)
    if (!dado?.dado || !dado.nome || !v || dado.tipo !== "numero") return []
    const { com } = variar(contas, tabelas, opcoes ?? {}, [resultado], [id])
    const [mais = null] = com([v * 1.01]), [menos = null] = com([v * 0.99]), a = mais ?? agora, b = menos ?? agora, meio = mais !== null && menos !== null ? 2 : 1
    const peso = ((a - b) / agora / meio) * 100
    return Math.abs(peso) < 1e-9 ? [] : [{ conta: id, nome: dado.nome, peso }]
  }).sort((a, b) => Math.abs(b.peso) - Math.abs(a.peso))
}

/** O estudo que um clique monta: os dois dados que mais pesam, em volta de onde estão. */
export function estudoSugerido(id: string, resultado: string, fonte: Fonte): Estudo | null {
  const variar = (p: Peso, passos: number): Variacao => {
    const d = fonte.base.contas.get(p.conta)!, v = numeroDe(d)!
    return { conta: p.conta, ...faixaEmVolta(v, passos, contagem(d.u) && Number.isInteger(v)), un: textoDaUnidade(d.u) }
  }
  const [um, dois] = oQueMaisPesa(resultado, fonte)
  return um ? { id, tipo: "estudo", resultado, linhas: variar(um, 9), ...(dois ? { colunas: variar(dois, 7) } : {}) } : null
}
const contagem = (u: Unidade) => !Object.keys(u.reais).length && !Object.keys(u.moeda).length && !u.pct

/** Quanto o dado precisa ser para o resultado chegar em `meta` (na unidade em que o resultado aparece). */
export function quantoPrecisaSer(resultado: string, dado: string, meta: number, { contas, tabelas, opcoes, base }: Fonte): number | null {
  const v = numeroDe(base.contas.get(dado))
  if (!base.contas.get(resultado) || v === null) return null
  const { com } = variar(contas, tabelas, opcoes ?? {}, [resultado], [dado]), f = (x: number) => { const [n = null] = com([x]); return n === null ? Number.NaN : n - meta }
  const grande = Math.max(Math.abs(v) * 1000, 1), escala = Math.max(Math.abs(meta), 1e-9)
  const positivo = resolver((x) => f(x) / escala, v || 1, 0, grande), x = positivo ?? resolver((y) => f(y) / escala, v || -1, -grande, grande)
  return x !== null && Math.abs(f(x)) <= 1e-6 * escala ? Number(x.toPrecision(10)) : null
}
