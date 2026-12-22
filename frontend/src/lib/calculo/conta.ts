/**
 * Monta a fórmula: a árvore vira uma função que devolve o valor de cada linha. Unidade, tipo e nomes são
 * resolvidos uma vez, na montagem; rodar 10 mil linhas é só chamar a função. Erro de escrita ou de unidade
 * para a fórmula inteira (`ErroDeFormula`); erro de um valor fica na célula dele (`Falha`).
 */
import { chaveDoNome, ErroDeFormula, percorrer, type Escrita, type No } from "./ler"
import { PRONTAS } from "./prontas"
import { converter, elevar, ehAngulo, ehPura, ehTempo, lerUnidade, mesmaGrandeza, SEM_UNIDADE, semNada, textoDaUnidade, unir, type Unidade } from "./unidades"
import { comparar, Falha, lerData, numero, type Tipo, type Valor } from "./valores"

export interface ColunaPronta {
  id: string
  nome: string
  chave: string
  u: Unidade
  tipo: Tipo
  valores: Valor[]
  /** A unidade já é certa: declarada, ou tirada da conta. Num ciclo com `anterior`, ainda não é. */
  sabida: boolean
  /** De uma tabela do programa: os nomes se procuram sem ligar para espaço, × e ponto. */
  catalogo?: boolean
  indice?: Map<string, number>
  ordem?: number[]
}
export interface TabelaPronta { id: string; nome: string; chave: string; n: number; colunas: ColunaPronta[]; porChave: Map<string, ColunaPronta> }
/** Um dado ou uma conta: um valor só. */
export interface EscalarPronto { id: string; nome: string; chave: string; u: Unidade; tipo: Tipo; valor: Valor; sabida: boolean }

export interface Ambiente {
  /** A tabela em que a fórmula está; `null` num dado ou numa conta. */
  tabela: TabelaPronta | null
  tabelas: ReadonlyMap<string, TabelaPronta>
  /** O dado ou a conta com este nome, como a fórmula o enxerga. */
  escalar(chave: string): EscalarPronto | undefined
  escrita: Escrita
  /** Chamado antes de usar o alvo: quem ordena as contas deixa a unidade dele pronta. */
  depende(alvo: ColunaPronta | EscalarPronto, soDaLinhaDeCima?: boolean): void
  avisar(chave: string, dados?: Record<string, string | number>): void
}

export type Rodar = (i: number, j: number) => Valor
export interface Pronta {
  /** `i` é a linha da fórmula; `j`, a linha percorrida dentro de soma(…) e das parecidas. */
  f: Rodar
  u: Unidade
  tipo: Tipo
  /** Só números escritos na fórmula: sem unidade, tomam a da outra parte da soma. */
  literal?: boolean
  /** A tabela que `j` percorre. */
  por?: TabelaPronta
  /** Muda de uma linha para outra da tabela da fórmula. */
  linha?: boolean
  /** O valor antes das porcentagens somadas a ele: em `100 − 10% − 5%`, as duas são dos 100. */
  cheio?: Rodar
}
export type Montagem = (args: No[], m: Montador, no: Extract<No, { t: "fn" }>) => Pronta

export const nomeDaUnidade = (u: Unidade) => textoDaUnidade(u) || "—"
export const vezes = (v: Valor, k: number): Valor => (k !== 1 && typeof v === "number" ? v * k : v)

export class Montador {
  constructor(readonly amb: Ambiente, private readonly emColuna = false, private readonly inteira = false) {}

  /** Um argumento que pode ser uma coluna. `inteira`: o nome de uma coluna da própria tabela é a coluna toda. */
  coluna(no: No, inteira = true): Pronta { return new Montador(this.amb, true, inteira).montar(no) }
  /** Um valor da linha, fora de qualquer coluna (o critério de somase, a posição de índice). */
  valor(no: No): Pronta { return this.emColuna && !this.inteira ? this.montar(no) : new Montador(this.amb).montar(no) }

  montar(no: No): Pronta {
    switch (no.t) {
      case "num": { const { v } = no; return { f: () => v, u: no.u ?? SEM_UNIDADE, tipo: "numero", literal: !no.u } }
      case "txt": { const { v } = no; return { f: () => v, u: SEM_UNIDADE, tipo: "texto", literal: true } }
      case "data": { const { v } = no; return { f: () => v, u: SEM_UNIDADE, tipo: "data", literal: true } }
      case "log": { const { v } = no; return { f: () => v, u: SEM_UNIDADE, tipo: "logico", literal: true } }
      case "nome": return this.nome(no)
      case "col": return this.colunaDeTabela(no)
      case "neg": {
        const { cheio: _, ...a } = this.montar(no.a)
        return { ...a, tipo: "numero", f: (i, j) => { const x = numero(a.f(i, j)); return x instanceof Falha ? x : -x } }
      }
      case "op": {
        const { cheio, ...pronta } = this.operacao(no)
        // Entre parênteses, a conta já está feita: `(100 − 10%) − 5%` tira 5% dos 90.
        return cheio && !no.entre ? { ...pronta, cheio } : pronta
      }
      case "fn": return PRONTAS[no.nome]!(no.args, this, no)
    }
  }

  private nome(no: Extract<No, { t: "nome" }>): Pronta {
    const { amb } = this, chave = chaveDoNome(no.nome)
    const propria = amb.tabela?.porChave.get(chave)
    if (propria) return this.inteira ? this.daColuna(amb.tabela!, propria) : this.daLinha(propria)
    const escalar = amb.escalar(chave)
    if (escalar) {
      amb.depende(escalar)
      return { f: () => escalar.valor, u: escalar.u, tipo: escalar.tipo }
    }
    const donas = [...amb.tabelas.values()].filter((t) => t.porChave.has(chave))
    if (this.emColuna && donas.length === 1) return this.daColuna(donas[0]!, donas[0]!.porChave.get(chave)!)
    const dona = donas[0]
    if (dona) {
      const nome = `${dona.nome}.${dona.porChave.get(chave)!.nome}`
      throw new ErroDeFormula(this.emColuna ? "ambiguous" : "columnOutside", { nome: no.nome, exemplo: nome }, no.de)
    }
    if (chave === "pi" || no.nome === "π") return { f: () => Math.PI, u: SEM_UNIDADE, tipo: "numero", literal: true }
    if (amb.tabelas.has(chave)) throw new ErroDeFormula("tableAlone", { nome: no.nome }, no.de)
    throw new ErroDeFormula("unknown", { nome: no.nome }, no.de)
  }

  private daLinha(coluna: ColunaPronta): Pronta {
    this.amb.depende(coluna)
    return { f: (i) => coluna.valores[i] ?? null, u: coluna.u, tipo: coluna.tipo, linha: true }
  }
  private daColuna(tabela: TabelaPronta, coluna: ColunaPronta): Pronta {
    this.amb.depende(coluna)
    return { f: (_, j) => coluna.valores[j] ?? null, u: coluna.u, tipo: coluna.tipo, por: tabela }
  }

  /** A tabela e a coluna de `Peças.Custo`. */
  achar(no: Extract<No, { t: "col" }>): [TabelaPronta, ColunaPronta] {
    const tabela = this.amb.tabelas.get(chaveDoNome(no.tabela))
    if (!tabela) throw new ErroDeFormula("table", { nome: no.tabela }, no.de)
    const coluna = tabela.porChave.get(chaveDoNome(no.coluna))
    if (!coluna) throw new ErroDeFormula("column", { nome: no.coluna, tabela: tabela.nome }, no.de)
    return [tabela, coluna]
  }
  private colunaDeTabela(no: Extract<No, { t: "col" }>): Pronta {
    const [tabela, coluna] = this.achar(no)
    if (!this.emColuna) {
      throw new ErroDeFormula(tabela === this.amb.tabela ? "wholeOwnColumn" : "wholeColumn", { nome: `${tabela.nome}.${coluna.nome}`, coluna: coluna.nome }, no.de)
    }
    return this.daColuna(tabela, coluna)
  }

  private operacao(no: Extract<No, { t: "op" }>): Pronta {
    const a = this.montar(no.a), b = this.montar(no.b)
    const comum = { literal: a.literal && b.literal, por: mesmaTabela(a, b), linha: a.linha || b.linha }
    switch (no.op) {
      case "+": case "-": return { ...comum, ...this.somar(no, a, b) }
      case "*": case "/": return { ...comum, ...multiplicar(no, a, b) }
      case "^": return { ...comum, ...potencia(a, b, no.b) }
      case "&": {
        const { escrita } = this.amb
        return { ...comum, u: SEM_UNIDADE, tipo: "texto", f: (i, j) => {
          const x = a.f(i, j), y = b.f(i, j)
          return x instanceof Falha ? x : y instanceof Falha ? y : textoDe(x, escrita) + textoDe(y, escrita)
        } }
      }
    }
    const [ka, kb] = this.alinhar(a, b, "compare")
    const x = comoData(a, b), y = comoData(b, a), passa = TESTES[no.op]
    return { ...comum, u: SEM_UNIDADE, tipo: "logico", f: (i, j) => {
      const v = x(i, j), w = y(i, j)
      return v instanceof Falha ? v : w instanceof Falha ? w : passa(comparar(vezes(v, ka), vezes(w, kb)))
    } }
  }

  private somar(no: Extract<No, { t: "op" }>, a: Pronta, b: Pronta): Pick<Pronta, "f" | "u" | "tipo" | "cheio"> {
    const sinal = no.op === "-" ? -1 : 1
    // "350 − 15%" é 15% a menos, como na calculadora; e "1 + 5%" continua 1,05.
    // Várias seguidas são todas do mesmo valor, como numa conta de preço: `1 − 12% − 9%` é 0,79.
    if (b.u.pct && !a.u.pct) {
      const { cheio } = a
      const f: Rodar = (i, j) => {
        const n = numero(a.f(i, j)), m = numero(b.f(i, j)), de = cheio ? numero(cheio(i, j)) : n
        return n instanceof Falha ? n : m instanceof Falha ? m : de instanceof Falha ? de : n + (de * sinal * m) / 100
      }
      return { f, u: a.u, tipo: "numero", cheio: cheio ?? a.f }
    }
    // Data mais um prazo: "22/12/2026 + 6 semanas" anda em dias.
    if (a.tipo === "data" && b.tipo !== "data" && ehTempo(b.u)) {
      const k = converter(b.u, lerUnidade("dia")) * sinal
      return { tipo: "data", u: SEM_UNIDADE, f: (i, j) => { const n = numero(a.f(i, j)), m = numero(b.f(i, j)); return n instanceof Falha ? n : m instanceof Falha ? m : Math.round(n + m * k) } }
    }
    const [ka, kb, u] = this.alinhar(a, b, "add")
    const k = kb * sinal
    const f: Rodar = (i, j) => {
      const x = a.f(i, j), y = b.f(i, j)
      if (typeof x === "number" && typeof y === "number") return x * ka + y * k
      const n = numero(x), m = numero(y)
      return n instanceof Falha ? n : m instanceof Falha ? m : n * ka + m * k
    }
    if (a.tipo === "data" && b.tipo === "data") return { f, u: lerUnidade("dias"), tipo: "numero" }
    return { f, u, tipo: a.tipo === "data" || (b.tipo === "data" && sinal > 0) ? "data" : "numero" }
  }

  /** Põe as duas partes na mesma unidade: por quanto multiplicar cada uma e a unidade que fica. */
  alinhar(a: Pronta, b: Pronta, conta: "add" | "compare" | "choose"): [ka: number, kb: number, u: Unidade] {
    if (!!a.u.pct !== !!b.u.pct) return a.u.pct ? [0.01, 1, b.u] : [1, 0.01, a.u]
    if (mesmaGrandeza(a.u, b.u)) {
      if (!ehPura(a.u) || (ehAngulo(a.u) && ehAngulo(b.u))) return [1, converter(b.u, a.u), a.u]
      return [1, 1, semNada(a.u) ? b.u : a.u]
    }
    // Um número escrito na conta toma a unidade do outro: Comprimento + 0,5 é meio metro.
    if (a.literal) return [1, 1, b.u]
    if (b.literal) return [1, 1, a.u]
    if (semNada(a.u) || semNada(b.u)) {
      const u = semNada(a.u) ? b.u : a.u
      this.amb.avisar("missingUnit", { unidade: nomeDaUnidade(u) })
      return [1, 1, u]
    }
    throw new ErroDeFormula(`units.${conta}`, { a: nomeDaUnidade(a.u), b: nomeDaUnidade(b.u) })
  }

  /** O valor como número sem unidade (taxa, expoente, quantidade): 5% vale 0,05. */
  puro(no: No, funcao: string): { f: (i: number, j: number) => number | Falha; pronta: Pronta } {
    const pronta = this.montar(no)
    if (!ehPura(pronta.u)) throw new ErroDeFormula("units.pure", { nome: funcao, unidade: nomeDaUnidade(pronta.u) })
    const k = pronta.u.pct ? 0.01 : 1
    return { pronta, f: (i, j) => { const x = numero(pronta.f(i, j)); return x instanceof Falha ? x : x * k } }
  }
}

const TESTES: Record<"=" | "<>" | "<" | ">" | "<=" | ">=", (c: number) => boolean> = {
  "=": (c) => c === 0, "<>": (c) => c !== 0, "<": (c) => c < 0, ">": (c) => c > 0, "<=": (c) => c <= 0, ">=": (c) => c >= 0,
}

export function mesmaTabela(...partes: Pronta[]): TabelaPronta | undefined {
  let por: TabelaPronta | undefined
  for (const p of partes) {
    if (!p.por) continue
    if (por && por !== p.por) throw new ErroDeFormula("twoTables", { a: por.nome, b: p.por.nome })
    por = p.por
  }
  return por
}

/** "01/01/2026" escrito ao lado de uma data é uma data, e não um texto. */
function comoData(p: Pronta, outra: Pronta): Rodar {
  if (outra.tipo !== "data" || p.tipo !== "texto" || !p.literal) return p.f
  const texto = p.f(0, 0)
  const data = typeof texto === "string" ? lerData(texto) : null
  return data === null ? p.f : () => data
}

export const temPi = (no: No) => { let achou = false; percorrer(no, (x) => { achou ||= (x.t === "fn" && x.nome === "pi") || (x.t === "nome" && /^(pi|π)$/i.test(x.nome)) }); return achou }
export const semAngulo = (u: Unidade): Unidade => ({ ...u, reais: Object.fromEntries(Object.entries(u.reais).filter(([x]) => x !== "rad" && x !== "°")) })

function multiplicar(no: Extract<No, { t: "op" }>, a: Pronta, b: Pronta): Pick<Pronta, "f" | "u" | "tipo"> {
  const divide = no.op === "/"
  const { unidade, fator: k } = unir(a.u, b.u, divide ? -1 : 1)
  // `asen(x) × 180 / pi()` já é a troca de radiano para grau escrita à mão: o que sai não é mais radiano.
  const u = ehAngulo(unidade) && (temPi(no.a) || temPi(no.b)) ? semAngulo(unidade) : unidade
  const conta = divide ? (x: number, y: number) => (y === 0 ? new Falha("div0") : (x / y) * k)
    : k === 1 ? (x: number, y: number) => x * y : (x: number, y: number) => x * y * k
  return { u, tipo: "numero", f: (i, j) => {
    const x = a.f(i, j), y = b.f(i, j)
    if (typeof x === "number" && typeof y === "number") return conta(x, y)
    const n = numero(x), m = numero(y)
    return n instanceof Falha ? n : m instanceof Falha ? m : conta(n, m)
  } }
}

export function potencia(a: Pronta, b: Pronta, expoente: No): Pick<Pronta, "f" | "u" | "tipo"> {
  if (!ehPura(b.u)) throw new ErroDeFormula("units.exponent", { unidade: nomeDaUnidade(b.u) })
  let u: Unidade = SEM_UNIDADE, k = 1
  if (!ehPura(a.u)) {
    const n = b.literal ? b.f(0, 0) : null
    const nova = typeof n === "number" ? elevar(a.u, n) : null
    if (!nova) throw new ErroDeFormula(expoente.t === "num" ? "units.power" : "units.powerNumber", { unidade: nomeDaUnidade(a.u) })
    u = nova.unidade
    k = nova.fator
  }
  const ka = a.u.pct ? 0.01 : 1, kb = b.u.pct ? 0.01 : 1
  return { u, tipo: "numero", f: (i, j) => {
    const x = numero(a.f(i, j)), y = numero(b.f(i, j))
    if (x instanceof Falha) return x
    if (y instanceof Falha) return y
    const v = (x * ka) ** (y * kb) * k
    return Number.isFinite(v) ? v : new Falha(x === 0 ? "div0" : "number")
  } }
}

/** Um valor dentro de um texto: `"Lote " & 2,5` → "Lote 2,5". */
export function textoDe(v: Valor, escrita: Escrita): string {
  if (v === null || v instanceof Falha) return ""
  if (typeof v === "boolean") return escrita === "en" ? (v ? "yes" : "no") : v ? "sim" : "não"
  if (typeof v === "string") return v
  const limpo = String(Number(v.toPrecision(15)))
  return escrita === "en" ? limpo : limpo.replace(".", ",")
}
