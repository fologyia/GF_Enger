/**
 * O caderno inteiro calculado: contas soltas e tabelas, em qualquer ordem. Quem depende espera por quem é
 * usado; uma coluna que olha a linha de cima (`anterior`) anda linha por linha; e quem dá volta em círculo
 * recebe o erro, sem parar o resto.
 */
import type { Ambiente, ColunaPronta, EscalarPronto, Pronta, TabelaPronta } from "./conta"
import { Montador, nomeDaUnidade } from "./conta"
import { chaveDoNome, ErroDeFormula, lerFormula, nomeDeFormula, percorrer, type Escrita, type No } from "./ler"
import { lerLinha, numeroSozinho } from "./linha"
import { descer, ehAngulo, ehPura, levarPara, lerUnidade, mesmaGrandeza, SEM_UNIDADE, semNada, unidadeDeMostrar, type Unidade } from "./unidades"
import { Falha, lerIso, numero, vazio, type Tipo, type Valor } from "./valores"

export type TipoDeColuna = "numero" | "texto" | "data" | "logico"
export type Celula = number | string | boolean | null
export type Total = "soma" | "media" | "maximo" | "minimo" | "contar" | "nenhum"
export interface LinhaDeConta { id: string; texto: string; casas?: number }
export interface ColunaDeTabela { id: string; nome: string; tipo?: TipoDeColuna; unidade?: string; casas?: number; formula?: string; total?: Total; largura?: number }
export interface LinhaDeTabela { id: string; v: Record<string, Celula> }
export interface TabelaDoCaderno { id: string; tipo: "tabela"; nome: string; colunas: ColunaDeTabela[]; linhas: LinhaDeTabela[] }

export interface Aviso { chave: string; dados: Record<string, string | number> }
export interface ContaCalculada {
  id: string
  nome?: string
  valor: Valor
  u: Unidade
  tipo: Tipo
  erro?: ErroDeFormula
  avisos: Aviso[]
  /** Um número escrito, que se pode variar num estudo. `25 °C em °F` já é conta. */
  dado: boolean
  /** As contas que esta usa, diretamente ou não. */
  usa: string[]
}
export interface ColunaCalculada { id: string; valores: Valor[]; u: Unidade; tipo: Tipo; erro?: ErroDeFormula; avisos: Aviso[]; /** Linhas com valor digitado por cima da fórmula. */ porCima: number[]; total: Valor }
export interface TabelaCalculada { id: string; n: number; colunas: Map<string, ColunaCalculada> }
export interface Resultado { contas: Map<string, ContaCalculada>; tabelas: Map<string, TabelaCalculada> }
export interface Opcoes {
  escrita?: Escrita
  /** Tabelas do programa (perfis, materiais), que toda fórmula enxerga. */
  doPrograma?: readonly TabelaPronta[]
  /** Dados trocados só nesta rodada, na unidade em que cada um aparece. */
  trocas?: ReadonlyMap<string, number>
  /** Calcula só estas contas, e o que elas usam. */
  so?: readonly string[]
}

type Alvo = ColunaPronta | EscalarPronto
interface Estado {
  alvo: Alvo
  tabela: TabelaPronta | null
  formula?: No
  pronta?: Pronta
  /** Monta a fórmula de novo: as somas e as buscas guardam o que já contaram. */
  montar?: () => Pronta
  ajustar: (v: Valor) => Valor
  /** Quanto a conta desceu de unidade (kN·m → N·m) para se ler bem. */
  degrau: number
  declarada?: string
  erro?: ErroDeFormula
  avisos: Aviso[]
  digitados?: (Celula | undefined)[]
  linhasVazias?: boolean[]
  /** Quem esta usa; `true` quando é só a linha de cima. */
  usa: Map<Alvo, boolean>
  indice: number
  baixo: number
  naPilha: boolean
}

const arvores = new Map<string, No | ErroDeFormula>()
/** A árvore da fórmula guardada; a mesma fórmula é lida uma vez só. */
export function arvoreDe(neutra: string): No {
  let a = arvores.get(neutra)
  if (!a) {
    try { a = lerFormula(neutra) } catch (e) { if (!(e instanceof ErroDeFormula)) throw e; a = e }
    if (arvores.size > 4000) arvores.clear()
    arvores.set(neutra, a)
  }
  if (a instanceof ErroDeFormula) throw a
  return a
}

/** A unidade em que o resultado aparece: a pedida, ou a natural dele. Pedir a errada é erro. */
function ajustarPara(pronta: Pronta, declarada: string | undefined, avisar: (a: Aviso) => void): { u: Unidade; ajustar: (v: Valor) => Valor } {
  const passar = (de: Unidade, para: Unidade) => { const f = levarPara(de, para); return (v: Valor): Valor => (typeof v === "number" ? f(v) : v) }
  if (declarada === undefined || pronta.tipo === "texto" || pronta.tipo === "logico") { const u = unidadeDeMostrar(pronta.u); return { u, ajustar: passar(pronta.u, u) } }
  const u = lerUnidade(declarada)
  // Um número sem unidade recebe a que se pediu; ângulo sem unidade também não muda de valor.
  if (ehPura(pronta.u) && (!ehPura(u) || (ehAngulo(u) && !ehAngulo(pronta.u)))) return { u, ajustar: (v) => (typeof v === "number" && pronta.u.pct ? v / 100 : v) }
  if (!mesmaGrandeza(pronta.u, u)) {
    if (semNada(u) || ehPura(u)) avisar({ chave: "unitDiffers", dados: { unidade: nomeDaUnidade(pronta.u), pedida: nomeDaUnidade(u) } })
    else throw new ErroDeFormula("units.asked", { unidade: nomeDaUnidade(pronta.u), pedida: nomeDaUnidade(u) })
    return { u: unidadeDeMostrar(pronta.u), ajustar: passar(pronta.u, unidadeDeMostrar(pronta.u)) }
  }
  return { u: semNada(u) ? pronta.u : { ...u, moeda: Object.keys(u.moeda).length ? u.moeda : pronta.u.moeda }, ajustar: passar(pronta.u, u) }
}

const tipoDasCelulas = (valores: readonly (Celula | undefined)[]): Tipo => {
  const v = valores.find((x) => x !== null && x !== undefined && x !== "")
  return typeof v === "number" ? "numero" : typeof v === "boolean" ? "logico" : typeof v === "string" ? (lerIso(v) === null ? "texto" : "data") : "numero"
}
const daCelula = (v: Celula | undefined, tipo: Tipo): Valor => (v === undefined || v === "" ? null : tipo === "data" && typeof v === "string" ? lerIso(v) ?? v : v)

const TOTAIS: Record<Exclude<Total, "nenhum">, (ns: number[]) => Valor> = {
  soma: (ns) => ns.reduce((a, b) => a + b, 0), media: (ns) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null), maximo: (ns) => (ns.length ? Math.max(...ns) : null),
  minimo: (ns) => (ns.length ? Math.min(...ns) : null), contar: (ns) => ns.length,
}
/** kg/m, R$/kg e %: somar não quer dizer nada, a não ser que se peça. */
export const porUnidade = (u: Unidade) => !!u.pct || [...Object.values(u.reais), ...Object.values(u.moeda)].some((n) => n < 0)
/** O total de uma coluna. Um erro na coluna vai para o total: soma incompleta não passa calada. */
export function totalDaColuna(valores: readonly Valor[], total: Total): Valor {
  if (total === "nenhum") return null
  const falha = valores.find((v) => v instanceof Falha)
  if (falha) return falha
  return TOTAIS[total](total === "contar" ? valores.filter((v) => !vazio(v)).map(() => 0) : valores.filter((v): v is number => typeof v === "number"))
}

export const calcular = (contas: readonly LinhaDeConta[], tabelas: readonly TabelaDoCaderno[], opcoes: Opcoes = {}): Resultado => montar(contas, tabelas, opcoes).resultado()

/**
 * Para um estudo: monta tudo uma vez e refaz só o que depende dos dados que variam. As unidades são as da
 * primeira conta, e `com` devolve o número de cada conta pedida. Cem vezes mais rápido que calcular de novo.
 */
export function variar(contas: readonly LinhaDeConta[], tabelas: readonly TabelaDoCaderno[], opcoes: Opcoes, pedidas: readonly string[], dados: readonly string[]) {
  const m = montar(contas, tabelas, { ...opcoes, so: pedidas }), base = m.resultado().contas
  return { base, com: m.variando(pedidas, dados) }
}

function montar(contas: readonly LinhaDeConta[], tabelasDoCaderno: readonly TabelaDoCaderno[], opcoes: Opcoes) {
  const { escrita = "pt-BR", so } = opcoes
  let trocas = opcoes.trocas, refazendo = false
  const tabelas = new Map<string, TabelaPronta>((opcoes.doPrograma ?? []).map((t) => [t.chave, t]))
  const estados = new Map<Alvo, Estado>(), porId = new Map<string, Estado>()
  const novo = (alvo: Alvo, tabela: TabelaPronta | null): Estado => {
    const e: Estado = { alvo, tabela, avisos: [], usa: new Map(), ajustar: (v) => v, degrau: 1, indice: -1, baixo: -1, naPilha: false }
    estados.set(alvo, e)
    return e
  }
  const lerNo = (e: Estado, neutra: string) => { try { e.formula = arvoreDe(neutra) } catch (erro) { if (!(erro instanceof ErroDeFormula)) throw erro; e.erro = erro } }

  // As tabelas do caderno, com as colunas digitadas já em valores.
  const calculadas = tabelasDoCaderno.map((t) => {
    const n = t.linhas.length, digitadas = t.colunas.filter((c) => !c.formula)
    const linhasVazias = digitadas.length ? t.linhas.map((l) => digitadas.every((c) => l.v[c.id] === null || l.v[c.id] === undefined || l.v[c.id] === "")) : undefined
    const pronta: TabelaPronta = { id: t.id, nome: nomeDeFormula(t.nome), chave: chaveDoNome(t.nome), n, colunas: [], porChave: new Map() }
    const deles = t.colunas.map((c) => {
      const celulas = t.linhas.map((l) => l.v[c.id]), tipo: Tipo = c.formula ? "qualquer" : c.tipo ?? tipoDasCelulas(celulas)
      const alvo: ColunaPronta = { id: c.id, nome: nomeDeFormula(c.nome), chave: chaveDoNome(c.nome), u: lerUnidade(c.unidade ?? ""), tipo, valores: c.formula ? new Array<Valor>(n).fill(null) : celulas.map((v) => daCelula(v, tipo)), sabida: !c.formula || !!c.unidade }
      const e = novo(alvo, pronta)
      if (c.formula) {
        e.declarada = c.unidade?.trim() ? c.unidade : undefined
        e.digitados = celulas
        e.linhasVazias = linhasVazias
        lerNo(e, c.formula)
      }
      pronta.colunas.push(alvo)
      // Nome repetido: fica a primeira, e a segunda diz por quê.
      if (alvo.chave && !pronta.porChave.has(alvo.chave)) pronta.porChave.set(alvo.chave, alvo)
      else if (alvo.chave) e.erro ??= new ErroDeFormula("repeated", { nome: c.nome })
      return { c, alvo, e }
    })
    if (pronta.chave && !tabelas.has(pronta.chave)) tabelas.set(pronta.chave, pronta)
    return { t, pronta, deles }
  })

  const escalares = new Map<string, EscalarPronto>()
  let anterior: EscalarPronto | undefined
  const linhas = contas.flatMap((l) => {
    const lida = lerLinha(l.texto)
    if (lida.tipo !== "conta") return []
    const alvo: EscalarPronto = { id: l.id, nome: lida.nome ? nomeDeFormula(lida.nome) : "", chave: lida.nome ? chaveDoNome(lida.nome) : "", u: SEM_UNIDADE, tipo: "numero", valor: null, sabida: false }
    const e = novo(alvo, null), deCima = anterior
    e.declarada = lida.em
    lerNo(e, lida.expressao)
    if (alvo.chave) {
      if (escalares.has(alvo.chave)) e.erro ??= new ErroDeFormula("repeated", { nome: lida.nome! })
      else escalares.set(alvo.chave, alvo)
    }
    porId.set(l.id, e)
    anterior = alvo
    return [{ l, lida, alvo, e, deCima }]
  })
  const deCima = new Map(linhas.map((x) => [x.alvo as Alvo, x.deCima]))

  let contador = 0
  const pilha: Estado[] = [], grupos: Estado[][] = []
  function visitar(e: Estado) {
    e.indice = e.baixo = contador++
    e.naPilha = true
    pilha.push(e)
    const { alvo } = e
    const depende = (outro: Alvo, soDaLinhaDeCima = false) => {
      const o = estados.get(outro)
      if (!o) return // tabela do programa: já vem pronta
      e.usa.set(outro, (e.usa.get(outro) ?? true) && soDaLinhaDeCima)
      if (o.indice < 0) { visitar(o); e.baixo = Math.min(e.baixo, o.baixo) } else if (o.naPilha) e.baixo = Math.min(e.baixo, o.indice)
    }
    if (e.formula && !e.erro) {
      const amb: Ambiente = {
        tabela: e.tabela, tabelas, escrita, depende,
        escalar: (chave) => (chave === "resp" || chave === "ans" ? deCima.get(alvo) ?? escalares.get(chave) : escalares.get(chave)),
        avisar: (chave, dados = {}) => { if (!e.avisos.some((a) => a.chave === chave)) e.avisos.push({ chave, dados }) },
      }
      try {
        const formula = e.formula
        e.montar = () => new Montador(amb).montar(formula)
        e.pronta = e.montar()
        if (e.pronta.por) throw new ErroDeFormula("wholeColumn", { nome: e.pronta.por.nome })
        // O dado fica na unidade em que foi escrito: 15 mg/kg não vira 0,000015.
        const { u, ajustar } = e.declarada === undefined && numeroSozinho(e.formula) ? { u: e.pronta.u, ajustar: (v: Valor) => v } : ajustarPara(e.pronta, e.declarada, (a) => e.avisos.push(a))
        alvo.u = u
        alvo.tipo = e.pronta.tipo
        alvo.sabida = true
        e.ajustar = ajustar
      } catch (erro) {
        if (!(erro instanceof ErroDeFormula)) throw erro
        e.erro = erro
      }
    }
    if (e.baixo !== e.indice) return
    const juntos: Estado[] = []
    for (;;) { const s = pilha.pop()!; s.naPilha = false; juntos.push(s); if (s === e) break }
    grupos.push(juntos.reverse())
    avaliar(juntos)
  }

  const comErro = (e: Estado) => {
    const falha = new Falha("dependency", { nome: e.alvo.nome })
    if ("valor" in e.alvo) e.alvo.valor = falha
    else if (e.formula || e.erro?.chave !== "repeated") e.alvo.valores.fill(falha)
  }
  function linhaDaColuna(e: Estado, i: number): Valor {
    const digitado = e.digitados?.[i]
    if (digitado !== undefined && digitado !== null && digitado !== "") return daCelula(digitado, e.alvo.tipo === "data" ? "data" : "qualquer")
    if (e.linhasVazias?.[i]) return null
    const v = e.ajustar(e.pronta!.f(i, 0))
    if (v instanceof Falha && !v.onde) v.onde = { nome: `${e.tabela!.nome}.${e.alvo.nome}`, linha: i + 1 }
    return typeof v === "number" && !Number.isFinite(v) ? new Falha("number") : v
  }
  function escalar(e: Estado, alvo: EscalarPronto, pronta: Pronta) {
    const trocado = trocas?.get(alvo.id)
    if (trocado !== undefined) { alvo.valor = trocado; return }
    const v = e.ajustar(pronta.f(0, 0))
    alvo.valor = typeof v === "number" ? (Number.isFinite(v) ? v * e.degrau : new Falha("number")) : v
    if (refazendo) return
    // Só a conta desce de unidade; o dado fica na que foi escrita.
    const menor = typeof v === "number" && e.declarada === undefined && e.formula && !numeroSozinho(e.formula) ? descer(alvo.u, v) : null
    if (menor) { alvo.u = menor.u; e.degrau = menor.k; alvo.valor = (v as number) * menor.k }
  }
  function avaliar(juntos: Estado[]) {
    const [unico] = juntos, emCirculo = juntos.length > 1 || unico!.usa.has(unico!.alvo)
    if (!emCirculo) {
      const e = unico!
      if (e.erro) comErro(e)
      else if (!e.pronta) return
      else if ("valor" in e.alvo) escalar(e, e.alvo, e.pronta)
      else for (let i = 0; i < e.tabela!.n; i++) e.alvo.valores[i] = linhaDaColuna(e, i)
      return
    }
    // Um círculo só fecha dentro de uma tabela, quando alguém nele olha a linha de cima.
    const dentro = new Set(juntos.map((e) => e.alvo)), ordem: Estado[] = [], feitos = new Set<Estado>(), abertos = new Set<Estado>()
    const seguir = (e: Estado): boolean => {
      if (feitos.has(e)) return true
      if (abertos.has(e)) return false
      abertos.add(e)
      for (const [outro, soDeCima] of e.usa) if (!soDeCima && dentro.has(outro) && !seguir(estados.get(outro)!)) return false
      feitos.add(e)
      ordem.push(e)
      return true
    }
    const fecha = juntos.every((e) => e.tabela && e.tabela === unico!.tabela && !e.erro && e.pronta) && juntos.every(seguir)
    if (!fecha) {
      const nomes = juntos.map((e) => e.alvo.nome).filter(Boolean).slice(0, 4).join(" → ")
      for (const e of juntos) { e.erro ??= new ErroDeFormula("circular", { nomes }); comErro(e) }
      return
    }
    for (let i = 0; i < unico!.tabela!.n; i++) for (const e of ordem) (e.alvo as ColunaPronta).valores[i] = linhaDaColuna(e, i)
  }

  for (const e of so ? so.flatMap((id) => porId.get(id) ?? []) : estados.values()) if (e.indice < 0) visitar(e)

  function variando(pedidas: readonly string[], dados: readonly string[]) {
    const mexidos = new Set<Alvo>(dados.flatMap((id) => porId.get(id)?.alvo ?? []))
    // Os grupos já estão na ordem de quem é usado: um passe acha todos os que dependem dos dados.
    const refazer = grupos.filter((g) => {
      const sim = g.some((e) => mexidos.has(e.alvo) || [...e.usa.keys()].some((a) => mexidos.has(a)))
      if (sim) for (const e of g) mexidos.add(e.alvo)
      return sim
    })
    const comMemoria = new Set(refazer.flat().filter((e) => { let sim = false; if (e.formula) percorrer(e.formula, (x) => { sim ||= x.t === "fn" }); return sim }))
    const alvos = pedidas.map((id) => porId.get(id))
    return (valores: readonly number[]): (number | null)[] => {
      trocas = new Map(dados.map((id, i) => [id, valores[i]!]))
      refazendo = true
      for (const g of refazer) {
        for (const e of g) {
          if (!("valor" in e.alvo)) e.alvo.indice = e.alvo.ordem = undefined
          if (comMemoria.has(e) && e.pronta) e.pronta = e.montar!()
        }
        avaliar(g)
      }
      return alvos.map((e) => (e && !e.erro && "valor" in e.alvo ? numeroDe(e.alvo) : null))
    }
  }

  /** Tudo o que uma conta usa, até os dados do começo. */
  const usadas = (e: Estado) => {
    const ids = new Set<string>(), ver = (x: Estado) => { for (const outro of x.usa.keys()) { const o = estados.get(outro)!; if (ids.has(outro.id)) continue; ids.add(outro.id); ver(o) } }
    ver(e)
    return [...ids]
  }
  return { resultado, variando }

  function resultado(): Resultado {
    const doResultado = new Map<string, ContaCalculada>()
    for (const { l, lida, alvo, e } of linhas) {
      if (so && e.indice < 0) continue
      doResultado.set(l.id, { id: l.id, ...(lida.nome ? { nome: lida.nome } : {}), valor: alvo.valor, u: alvo.u, tipo: alvo.tipo, ...(e.erro ? { erro: e.erro } : {}), avisos: e.avisos, dado: !!e.formula && e.declarada === undefined && !!numeroSozinho(e.formula), usa: usadas(e) })
    }
    return { contas: doResultado, tabelas: new Map(calculadas.map(({ t, pronta, deles }) => [t.id, { id: t.id, n: pronta.n, colunas: new Map(deles.map(({ c, alvo, e }) => {
      const porCima = c.formula ? (e.digitados ?? []).flatMap((v, i) => (v !== undefined && v !== null && v !== "" ? [i] : [])) : []
      const numerica = alvo.tipo === "numero" || (alvo.tipo === "qualquer" && alvo.valores.some((v) => typeof v === "number"))
      return [c.id, { id: c.id, valores: alvo.valores, u: alvo.u, tipo: alvo.tipo, ...(e.erro ? { erro: e.erro } : {}), avisos: e.avisos, porCima, total: totalDaColuna(alvo.valores, c.total ?? (numerica && !porUnidade(alvo.u) ? "soma" : "nenhum")) }] as const
    })) }])) }
  }
}

/** O número da conta, quando é um: para o gráfico e para comparar antes e depois. */
export const numeroDe = (c: Pick<ContaCalculada, "valor"> | undefined): number | null => { const v = c?.valor; if (typeof v !== "number") return null; const n = numero(v); return typeof n === "number" ? n : null }

/** Os nomes que uma conta pode usar: os das outras contas, das tabelas e das colunas delas. */
export const nomesDe = (contas: readonly LinhaDeConta[], tabelas: readonly TabelaDoCaderno[]): string[] => [
  ...contas.flatMap((l) => { const lida = lerLinha(l.texto); return lida.tipo === "conta" && lida.nome ? [lida.nome] : [] }),
  ...tabelas.flatMap((t) => [t.nome, ...t.colunas.flatMap((c) => [`${t.nome}.${c.nome}`, c.nome])]),
]
