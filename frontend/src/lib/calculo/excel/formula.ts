/**
 * A fórmula do Excel que dá o mesmo número de uma conta do caderno. As unidades não vão para o Excel: onde o
 * caderno converte sozinho (t × R$/kg), a fórmula leva o fator escrito. O que não tem como escrever numa
 * fórmula (`NaoDa`) vai como valor, e quem baixa fica sabendo.
 *
 * No arquivo as funções têm o nome inglês, a vírgula separa os argumentos e a porcentagem é fração: 12% é 0,12.
 */
import { semAngulo, temPi } from "../conta"
import { chaveDoNome, type No } from "../ler"
import { converter, elevar, ehAngulo, ehPura, ehTempo, lerUnidade, levarPara, mesmaGrandeza, SEM_UNIDADE, semNada, unir, type Unidade } from "../unidades"
import { comparar, lerData, partesDaData, type Tipo, type Valor } from "../valores"

/** Esta conta não tem fórmula equivalente. */
export class NaoDa extends Error {}

export interface ColunaNaFolha { chave: string; letra: string; u: Unidade; tipo: Tipo; valores: readonly Valor[] }
export interface TabelaNaFolha { chave: string; /** `Peças!`, pronto para pôr antes do endereço. */ folha: string; n: number; colunas: readonly ColunaNaFolha[] }
export interface Lugares {
  escalar: (chave: string) => { ref: string; u: Unidade; tipo: Tipo } | undefined
  tabelas: ReadonlyMap<string, TabelaNaFolha>
  /** A tabela da fórmula. Os endereços dela saem com marcas, trocadas pelo número de cada linha. */
  propria?: TabelaNaFolha
  /** Na primeira linha não há linha de cima. */
  primeira?: boolean
}

interface Trecho {
  t: string
  /** A força do sinal de fora: quem tem menos do que se pede vai entre parênteses. */
  p: number
  u: Unidade
  tipo: Tipo
  literal?: boolean
  /** Uma coluna inteira, como endereço: `Peças!F2:F13`. */
  faixa?: boolean
  /** Depende da linha percorrida: só cabe dentro de uma soma. */
  por?: boolean
  /** Porcentagens seguidas são todas do mesmo valor: `48*(1-12%-9%)`. */
  cheio?: { base: string; soma: string }
}
const ATOMO = 9, AQUI = "\u0001", ACIMA = "\u0002"
/** Põe o número da linha no lugar das marcas. */
export const naLinha = (formula: string, linha: number) => formula.replaceAll(AQUI, String(linha)).replaceAll(ACIMA, String(linha - 1))

const semPct = (u: Unidade): Unidade => { const { pct: _, ...resto } = u; return resto }
const num = (v: number) => { const t = String(Number(v.toPrecision(15))); return v < 0 ? `(${t})` : t }
const par = (x: Trecho, p: number) => (x.p < p ? `(${x.t})` : x.t)
/** `x*1000` ou `x/1000`: o que se lê melhor. */
function vezes(x: Trecho, k: number): Trecho {
  if (k === 1) return x
  if (x.faixa) throw new NaoDa()
  const inverso = 1 / k
  return { ...x, literal: false, p: 4, t: Math.abs(k) < 1 && Math.abs(inverso - Math.round(inverso)) < 1e-9 * Math.abs(inverso) ? `${par(x, 4)}/${num(Math.round(inverso))}` : `${par(x, 4)}*${num(k)}` }
}
const f = (nome: string, args: readonly Trecho[], u: Unidade = SEM_UNIDADE, tipo: Tipo = "numero"): Trecho => {
  if (args.some((a) => a.por && !a.faixa)) throw new NaoDa()
  return { t: `${nome}(${args.map((a) => a.t).join(",")})`, p: ATOMO, u, tipo }
}

/** Os que têm o mesmo nome dos dois lados e só recebem e devolvem números puros, textos ou datas. */
const IGUAIS: Record<string, [nome: string, tipo: Tipo]> = {
  exp: ["EXP", "numero"], ln: ["LN", "numero"], log: ["LOG", "numero"], log10: ["LOG10", "numero"], sinal: ["SIGN", "numero"], ano: ["YEAR", "numero"], mes: ["MONTH", "numero"], dia: ["DAY", "numero"], "dia.da.semana": ["WEEKDAY", "numero"],
  fimmes: ["EOMONTH", "data"], datam: ["EDATE", "data"], data: ["DATE", "data"], datadif: ["DATEDIF", "numero"], diatrabalho: ["WORKDAY", "data"], diatrabalhototal: ["NETWORKDAYS", "numero"], texto: ["TEXT", "texto"], valor: ["VALUE", "numero"],
  esquerda: ["LEFT", "texto"], direita: ["RIGHT", "texto"], "ext.texto": ["MID", "texto"], "num.caract": ["LEN", "numero"], maiuscula: ["UPPER", "texto"], minuscula: ["LOWER", "texto"], arrumar: ["TRIM", "texto"], localizar: ["SEARCH", "numero"], substituir: ["SUBSTITUTE", "texto"],
  enum: ["ISNUMBER", "logico"], e: ["AND", "logico"], ou: ["OR", "logico"], nao: ["NOT", "logico"],
}
const SOMAS: Record<string, string> = { soma: "SUM", media: "AVERAGE", maximo: "MAX", minimo: "MIN", med: "MEDIAN", desvpad: "STDEV" }
const MESMA: Record<string, string> = { arred: "ROUND", "arredondar.para.cima": "ROUNDUP", "arredondar.para.baixo": "ROUNDDOWN", truncar: "TRUNC", int: "INT", abs: "ABS" }
const MULTIPLOS: Record<string, string> = { teto: "CEILING", arredmultb: "FLOOR", marred: "MROUND" }
/** Quantos argumentos são números puros antes dos valores em dinheiro, e o nome. */
const DINHEIRO: Record<string, [nome: string, puros: readonly number[]]> = { pgto: ["PMT", [0, 1, 4]], vp: ["PV", [0, 1, 4]], vf: ["FV", [0, 1, 4]], nper: ["NPER", [0, 4]], taxa: ["RATE", [0, 4, 5]], ipgto: ["IPMT", [0, 1, 2, 5]], ppgto: ["PPMT", [0, 1, 2, 5]] }
const COM_CRITERIO: Record<string, string> = { somase: "SUMIF", mediase: "AVERAGEIF", "cont.se": "COUNTIF", somases: "SUMIFS", mediases: "AVERAGEIFS", "cont.ses": "COUNTIFS", maximoses: "_xlfn.MAXIFS", minimoses: "_xlfn.MINIFS" }

const crescente = (vs: readonly Valor[]) => vs.every((v, i) => i === 0 || (v !== null && comparar(vs[i - 1]!, v) <= 0))

export class Escritor {
  constructor(private readonly l: Lugares) {}

  /** A fórmula, com o resultado já na unidade em que ele aparece. */
  formula(no: No, para: Unidade): string {
    const x = this.montar(no)
    if (x.por) throw new NaoDa()
    if (x.tipo !== "numero" && x.tipo !== "qualquer") return x.t
    const [a, b] = [semPct(x.u), semPct(para)]
    if (!mesmaGrandeza(a, b)) return x.t
    // °C para °F tem fator e soma.
    const levar = levarPara(a, b), zero = levar(0), k = Number((levar(1) - zero).toPrecision(14)), y = vezes({ ...x, u: b }, k)
    return zero === 0 ? y.t : `${par(y, 3)}${zero > 0 ? "+" : "-"}${num(Math.abs(zero))}`
  }

  private alinhar(a: Trecho, b: Trecho): [ka: number, kb: number, u: Unidade] {
    if (!!a.u.pct !== !!b.u.pct) return [1, 1, a.u.pct ? b.u : a.u]
    if (mesmaGrandeza(a.u, b.u)) return !ehPura(a.u) || (ehAngulo(a.u) && ehAngulo(b.u)) ? [1, converter(b.u, a.u), a.u] : [1, 1, semNada(a.u) ? b.u : a.u]
    return [1, 1, a.literal || semNada(a.u) ? b.u : a.u]
  }
  private faixa(t: TabelaNaFolha, c: ColunaNaFolha): Trecho {
    if (!t.n) throw new NaoDa()
    const onde = t === this.l.propria ? "" : t.folha
    return { t: `${onde}$${c.letra}$2:$${c.letra}$${t.n + 1}`, p: ATOMO, u: c.u, tipo: c.tipo, faixa: true, por: true }
  }
  private achar(no: No): [TabelaNaFolha, ColunaNaFolha] | null {
    if (no.t === "col") {
      const t = this.l.tabelas.get(chaveDoNome(no.tabela)), c = t?.colunas.find((x) => x.chave === chaveDoNome(no.coluna))
      return t && c ? [t, c] : null
    }
    if (no.t !== "nome") return null
    const chave = chaveDoNome(no.nome), donas = [...this.l.tabelas.values()].filter((t) => t.colunas.some((c) => c.chave === chave)), dona = this.l.propria?.colunas.some((c) => c.chave === chave) ? this.l.propria : donas.length === 1 ? donas[0]! : null
    return dona && [dona, dona.colunas.find((c) => c.chave === chave)!]
  }

  /** `inteira`: dentro de uma soma, o nome de uma coluna é a coluna toda. */
  montar(no: No, naSoma = false, inteira = false): Trecho {
    const seguir = (n: No) => this.montar(n, naSoma, inteira)
    switch (no.t) {
      case "num": return no.u?.pct ? { t: `${num(no.v)}%`, p: ATOMO, u: no.u, tipo: "numero" } : { t: num(no.v), p: ATOMO, u: no.u ?? SEM_UNIDADE, tipo: "numero", literal: !no.u }
      case "txt": return { t: `"${no.v.replaceAll('"', '""')}"`, p: ATOMO, u: SEM_UNIDADE, tipo: "texto", literal: true }
      case "log": return { t: no.v ? "TRUE" : "FALSE", p: ATOMO, u: SEM_UNIDADE, tipo: "logico", literal: true }
      case "data": { const [a, m, d] = partesDaData(no.v); return { t: `DATE(${a},${m},${d})`, p: ATOMO, u: SEM_UNIDADE, tipo: "data", literal: true } }
      case "col": { const achada = this.achar(no); if (!achada) throw new NaoDa(); return this.faixa(...achada) }
      case "nome": return this.nome(no, naSoma, inteira)
      case "neg": { const a = seguir(no.a); return { t: `-${par(a, 6)}`, p: 3.5, u: a.u, tipo: "numero", ...(a.por ? { por: true } : {}), ...(a.literal ? { literal: true } : {}) } }
      case "op": { const x = this.operacao(no, seguir); if (no.entre) delete x.cheio; return x }
      case "fn": return this.funcao(no, seguir)
    }
  }
  private nome(no: Extract<No, { t: "nome" }>, naSoma: boolean, inteira: boolean): Trecho {
    const chave = chaveDoNome(no.nome), { propria } = this.l, c = propria?.colunas.find((x) => x.chave === chave)
    if (propria && c) return naSoma && inteira ? this.faixa(propria, c) : { t: `${c.letra}${AQUI}`, p: ATOMO, u: c.u, tipo: c.tipo }
    const e = this.l.escalar(chave)
    if (e) return { t: e.ref, p: ATOMO, u: e.u, tipo: e.tipo }
    const achada = naSoma ? this.achar(no) : null
    if (achada) return this.faixa(...achada)
    if (chave === "pi" || no.nome === "π") return { t: "PI()", p: ATOMO, u: SEM_UNIDADE, tipo: "numero", literal: true }
    throw new NaoDa()
  }

  private operacao(no: Extract<No, { t: "op" }>, seguir: (n: No) => Trecho): Trecho {
    const a = seguir(no.a), b = seguir(no.b), por = a.por || b.por ? { por: true } : {}, literal = a.literal && b.literal ? { literal: true } : {}
    switch (no.op) {
      case "+": case "-": {
        if (b.u.pct && !a.u.pct) {
          const base = a.cheio?.base ?? par(a, 4), soma = `${a.cheio?.soma ?? "1"}${no.op}${par(b, 4)}`
          return { t: `${base}*(${soma})`, p: 4, u: a.u, tipo: "numero", cheio: { base, soma }, ...por }
        }
        if (a.tipo === "data" && b.tipo !== "data" && ehTempo(b.u)) {
          const k = converter(b.u, lerUnidade("dia")), x = `${par(a, 3)}${no.op}${par(vezes(b, k), 4)}`
          return { t: k === 1 ? x : `ROUND(${x},0)`, p: k === 1 ? 3 : ATOMO, u: SEM_UNIDADE, tipo: "data", ...por }
        }
        const [ka, kb, u] = this.alinhar(a, b), t = `${par(vezes(a, ka), 3)}${no.op}${par(vezes(b, kb), 4)}`
        if (a.tipo === "data" && b.tipo === "data") return { t, p: 3, u: lerUnidade("dias"), tipo: "numero", ...por }
        return { t, p: 3, u, tipo: a.tipo === "data" || (b.tipo === "data" && no.op === "+") ? "data" : "numero", ...por, ...literal }
      }
      case "*": case "/": {
        const divide = no.op === "/", { unidade, fator } = unir(semPct(a.u), semPct(b.u), divide ? -1 : 1), u = ehAngulo(unidade) && (temPi(no.a) || temPi(no.b)) ? semAngulo(unidade) : unidade
        return vezes({ t: `${par(a, 4)}${no.op}${par(b, divide ? 5 : 4)}`, p: 4, u, tipo: "numero", ...por, ...literal }, fator)
      }
      case "^": return this.elevar(a, b, no.b)
      case "&": return { t: `${par(a, 2)}&${par(b, 3)}`, p: 2, u: SEM_UNIDADE, tipo: "texto", ...por }
      default: {
        const [x, y] = [comoData(a, b), comoData(b, a)], [ka, kb] = this.alinhar(x, y)
        return { t: `${par(vezes(x, ka), 2)}${no.op}${par(vezes(y, kb), 2)}`, p: 1, u: SEM_UNIDADE, tipo: "logico", ...por }
      }
    }
  }
  private elevar(a: Trecho, b: Trecho, expoente: No): Trecho {
    let u: Unidade = SEM_UNIDADE, k = 1
    if (!ehPura(a.u)) {
      const nova = expoente.t === "num" ? elevar(a.u, expoente.v) : null
      if (!nova) throw new NaoDa()
      u = nova.unidade
      k = nova.fator
    }
    // No Excel o menos vem antes do expoente (-2^2 é 4) e as potências seguidas vão da esquerda para a direita.
    return vezes({ t: `${par(a, 6)}^${par(b, 6)}`, p: 5, u, tipo: "numero", ...(a.por || b.por ? { por: true } : {}) }, k)
  }

  /** O valor que se procura, na unidade da coluna em que se procura. */
  private paraProcurar(valor: Trecho, c: ColunaNaFolha): Trecho { return !ehPura(valor.u) && mesmaGrandeza(valor.u, c.u) ? vezes(valor, converter(valor.u, c.u)) : valor }
  private buscar(valor: Trecho, t: TabelaNaFolha, onde: ColunaNaFolha, coluna: ColunaNaFolha, faixa: boolean, senao?: Trecho): Trecho {
    if (faixa && !crescente(onde.valores)) throw new NaoDa()
    const x = `INDEX(${this.faixa(t, coluna).t},MATCH(${this.paraProcurar(valor, onde).t},${this.faixa(t, onde).t},${faixa ? 1 : 0}))`
    return { t: senao ? `IFERROR(${x},${senao.t})` : x, p: ATOMO, u: coluna.u, tipo: coluna.tipo }
  }
  private tabela(no: No): TabelaNaFolha { const t = this.l.tabelas.get(chaveDoNome(no.t === "nome" ? no.nome : no.t === "col" ? no.tabela : "")); if (!t) throw new NaoDa(); return t }
  private coluna(no: No, t: TabelaNaFolha): ColunaNaFolha {
    const nome = no.t === "nome" ? no.nome : no.t === "col" ? no.coluna : no.t === "txt" ? no.v : null, c = no.t === "num" ? t.colunas[Math.trunc(no.v) - 1] : t.colunas.find((x) => nome !== null && x.chave === chaveDoNome(nome))
    if (!c) throw new NaoDa()
    return c
  }

  private funcao(no: Extract<No, { t: "fn" }>, seguir: (n: No) => Trecho): Trecho {
    const { nome, args } = no, valor = (n: No) => this.montar(n), daSoma = (n: No, so = args.length === 1) => this.montar(n, true, so)
    if (nome in SOMAS) {
      const partes = args.map((a) => daSoma(a)), guia = partes.find((p) => !p.literal) ?? partes[0]!
      let { u } = guia
      const iguais = partes.map((p) => { if (p === guia) return p; const [, k, nova] = this.alinhar({ ...guia, u }, p); u = nova; return vezes(p, k) })
      // Soma de uma conta linha a linha (Qtd × Valor): no Excel é SOMARPRODUTO.
      if (nome === "soma" && iguais.length === 1 && iguais[0]!.por && !iguais[0]!.faixa) return { t: `SUMPRODUCT(${iguais[0]!.t})`, p: ATOMO, u, tipo: "numero" }
      return f(SOMAS[nome]!, iguais, u, guia.tipo === "data" ? "data" : "numero")
    }
    if (nome in MESMA) { const [x, n] = args.map(valor); return f(MESMA[nome]!, n ? [x!, n] : nome === "int" || nome === "abs" ? [x!] : [x!, { t: "0", p: ATOMO, u: SEM_UNIDADE, tipo: "numero" }], x!.u, x!.tipo === "data" ? "data" : "numero") }
    if (nome in MULTIPLOS) { const x = valor(args[0]!), m = args[1] ? valor(args[1]) : null; return f(MULTIPLOS[nome]!, [x, m ? vezes(m, this.alinhar(x, m)[1]) : { t: "1", p: ATOMO, u: SEM_UNIDADE, tipo: "numero" }], x.u) }
    if (nome in DINHEIRO) {
      const [ingles, puros] = DINHEIRO[nome]!, partes = args.map(valor), guia = partes.find((p, i) => !puros.includes(i) && !p.literal) ?? partes.find((_, i) => !puros.includes(i))
      return f(ingles, partes.map((p, i) => (puros.includes(i) || !guia || p === guia ? p : vezes(p, this.alinhar(guia, p)[1]))), nome === "taxa" ? lerUnidade("%") : nome === "nper" ? SEM_UNIDADE : guia?.u)
    }
    if (nome in COM_CRITERIO) {
      const comSoma = nome !== "cont.se" && nome !== "cont.ses", um = nome === "somase" || nome === "mediase" || nome === "cont.se"
      const pares = (um ? args.slice(0, 2) : comSoma ? args.slice(1) : args), alvo = !comSoma ? null : daSoma(um ? args[2] ?? args[0]! : args[0]!, true), partes: Trecho[] = []
      for (let i = 0; i < pares.length; i += 2) {
        const c = daSoma(pares[i]!, true), v = valor(pares[i + 1]!)
        partes.push(c, v.tipo !== "texto" && !ehPura(v.u) && mesmaGrandeza(v.u, c.u) ? vezes(v, converter(v.u, c.u)) : v)
        if (!c.faixa) throw new NaoDa()
      }
      if (alvo && !alvo.faixa) throw new NaoDa()
      return f(COM_CRITERIO[nome]!, um ? [...partes, ...(alvo ? [alvo] : [])] : [...(alvo ? [alvo] : []), ...partes], alvo?.u, alvo?.tipo === "data" ? "data" : "numero")
    }
    if (nome in IGUAIS) {
      const [ingles, tipo] = IGUAIS[nome]!, partes = args.map((a) => (["e", "ou"].includes(nome) || (nome.startsWith("diatrabalho") && a === args[2]) ? daSoma(a, nome !== "e" && nome !== "ou") : seguir(a)))
      return f(ingles, partes.map((p) => (tipo === "data" || ["ano", "mes", "dia", "dia.da.semana", "datadif", "diatrabalhototal"].includes(nome) ? textoData(p) : p)), nome === "diatrabalhototal" ? lerUnidade("dias") : SEM_UNIDADE, tipo)
    }
    const a = () => valor(args[0]!), b = () => valor(args[1]!)
    switch (nome) {
      case "cont.num": return f("COUNT", args.map((x) => daSoma(x)))
      case "cont.valores": return f("COUNTA", args.map((x) => daSoma(x)))
      case "contar.vazio": return f("COUNTBLANK", args.map((x) => daSoma(x)))
      case "maior": case "menor": { const c = daSoma(args[0]!, true); if (!c.faixa) throw new NaoDa(); return f(nome === "maior" ? "LARGE" : "SMALL", [c, b()], c.u, c.tipo) }
      case "mult": case "somarproduto": {
        const partes = args.map((x) => daSoma(x, nome === "somarproduto" || args.length === 1)), { u, fator } = partes.reduce((s, p) => { const j = unir(s.u, semPct(p.u), 1); return { u: j.unidade, fator: s.fator * j.fator } }, { u: SEM_UNIDADE, fator: 1 })
        return vezes(nome === "mult" ? f("PRODUCT", partes, u) : { t: `SUMPRODUCT(${partes.map((p) => p.t).join(",")})`, p: ATOMO, u, tipo: "numero" }, fator)
      }
      case "acumulado": { const [, c] = this.daqui(args[0]!); return { t: `SUM($${c.letra}$2:${c.letra}${AQUI})`, p: ATOMO, u: c.u, tipo: "numero" } }
      case "anterior": {
        const [, c] = this.daqui(args[0]!)
        if (!this.l.primeira) return { t: `${c.letra}${ACIMA}`, p: ATOMO, u: c.u, tipo: c.tipo }
        const inicio = args[1] ? valor(args[1]) : null
        return inicio ? { ...vezes(inicio, mesmaGrandeza(inicio.u, c.u) && !ehPura(c.u) ? converter(inicio.u, c.u) : 1), u: c.u } : { t: "0", p: ATOMO, u: c.u, tipo: c.tipo }
      }
      case "linha": return { t: "(ROW()-1)", p: ATOMO, u: SEM_UNIDADE, tipo: "numero" }
      case "se": {
        const c = seguir(args[0]!), x = seguir(args[1]!), y: Trecho = args[2] ? seguir(args[2]) : { t: '""', p: ATOMO, u: x.u, tipo: x.tipo, literal: true }, [ka, kb, u] = args[2] ? this.saidas(x, y) : [1, 1, x.u]
        return { t: `IF(${c.t},${vezes(x, ka).t},${vezes(y, kb).t})`, p: ATOMO, u, tipo: tipoDosDois(x, y), ...(c.por || x.por || y.por ? { por: true } : {}) }
      }
      case "ses": {
        const partes = args.map(valor), guia = partes.find((p, i) => i % 2 === 1 && p.tipo !== "texto" && !p.literal) ?? partes[1]!
        let t = "NA()"
        for (let i = partes.length - 2; i >= 0; i -= 2) t = `IF(${partes[i]!.t},${vezes(partes[i + 1]!, partes[i + 1] === guia || partes[i + 1]!.tipo === "texto" ? 1 : this.alinhar(guia, partes[i + 1]!)[1]).t},${t})`
        return { t, p: ATOMO, u: guia.u, tipo: guia.tipo }
      }
      case "seerro": { const [x, y] = [a(), b()], [ka, kb, u] = this.saidas(x, y); return f("IFERROR", [vezes(x, ka), vezes(y, kb)], u, tipoDosDois(x, y)) }
      case "ecel.vazia": { const x = seguir(args[0]!); return { t: `${par(x, 2)}=""`, p: 1, u: SEM_UNIDADE, tipo: "logico" } }
      case "procurar": case "interpolar": {
        const t = this.tabela(args[0]!), v = args[1]!, onde = (v.t === "nome" ? t.colunas.find((c) => c.chave === chaveDoNome(v.nome)) : undefined) ?? t.colunas[0]!, y = this.coluna(args[2]!, t)
        if (nome === "procurar") return this.buscar(valor(v), t, onde, y, false, args[3] && valor(args[3]))
        if (!crescente(onde.valores) || t.n < 2) throw new NaoDa()
        const x = this.paraProcurar(valor(v), onde), lugar = `MIN(MATCH(${x.t},${this.faixa(t, onde).t},1),${t.n - 1})-1`, par2 = (c: ColunaNaFolha) => `OFFSET(${t === this.l.propria ? "" : t.folha}$${c.letra}$2,${lugar},0,2)`
        // Fora da tabela o caderno não inventa: aqui também dá erro.
        return { t: `IF(${x.t}>MAX(${this.faixa(t, onde).t}),NA(),FORECAST(${x.t},${par2(y)},${par2(onde)}))`, p: ATOMO, u: y.u, tipo: y.tipo }
      }
      case "procv": {
        const t = this.tabela(args[1]!), onde = args[1]!.t === "col" ? this.coluna(args[1]!, t) : t.colunas[0]!, faixa = args[3]
        if (faixa && faixa.t !== "log" && faixa.t !== "num") throw new NaoDa()
        return this.buscar(a(), t, onde, this.coluna(args[2]!, t), !!faixa && !!faixa.v)
      }
      case "procx": { const [t, onde] = this.achar(args[1]!) ?? [], [, y] = this.achar(args[2]!) ?? []; if (!t || !onde || !y) throw new NaoDa(); return this.buscar(a(), t, onde, y, false, args[3] && valor(args[3])) }
      case "indice": { const c = daSoma(args[0]!, true); if (!c.faixa) throw new NaoDa(); return f("INDEX", [c, b()], c.u, c.tipo) }
      case "corresp": {
        const [t, c] = this.achar(args[1]!) ?? [], modo = args[2]
        if (!t || !c || (modo && modo.t !== "num")) throw new NaoDa()
        const faixa = modo?.t === "num" && modo.v === 1
        if (faixa && !crescente(c.valores)) throw new NaoDa()
        return { t: `MATCH(${this.paraProcurar(a(), c).t},${this.faixa(t, c).t},${faixa ? 1 : 0})`, p: ATOMO, u: SEM_UNIDADE, tipo: "numero" }
      }
      case "mod": { const [x, y] = [a(), b()], [ka, kb, u] = this.alinhar(x, y); return f("MOD", [vezes(x, ka), vezes(y, kb)], u) }
      case "raiz": { const x = a(), nova = ehPura(x.u) ? { unidade: SEM_UNIDADE, fator: 1 } : elevar(x.u, 0.5); if (!nova) throw new NaoDa(); return vezes(f("SQRT", [x], nova.unidade), nova.fator) }
      case "potencia": return this.elevar(a(), b(), args[1]!)
      case "pi": return { t: "PI()", p: ATOMO, u: SEM_UNIDADE, tipo: "numero", literal: true }
      case "sen": case "cos": case "tan": return f({ sen: "SIN", cos: "COS", tan: "TAN" }[nome], [emRadianos(a())])
      case "asen": case "acos": case "atan": return f({ asen: "ASIN", acos: "ACOS", atan: "ATAN" }[nome], [a()], lerUnidade("rad"))
      case "atan2": { const [x, y] = [a(), b()], [ka, kb] = this.alinhar(x, y); return f("ATAN2", [vezes(x, ka), vezes(y, kb)], lerUnidade("rad")) }
      case "radianos": { const x = a(); return { ...(ehAngulo(x.u) ? emRadianos(x) : f("RADIANS", [x])), u: lerUnidade("rad") } }
      case "graus": { const x = a(); return ehAngulo(x.u) ? { ...vezes(x, converter(x.u, lerUnidade("°"))), u: lerUnidade("°") } : f("DEGREES", [x], lerUnidade("°")) }
      case "vpl": { const partes = args.slice(1).map((x) => daSoma(x, args.length === 2)); return f("NPV", [a(), ...partes], partes[0]!.u) }
      case "tir": { const c = daSoma(args[0]!, true); if (!c.faixa) throw new NaoDa(); return f("IRR", [c, ...(args[1] ? [b()] : [])], lerUnidade("%")) }
      case "hoje": return { t: "TODAY()", p: ATOMO, u: SEM_UNIDADE, tipo: "data" }
      case "dias": { const [x, y] = [textoData(a()), textoData(b())]; return { t: `${par(x, 3)}-${par(y, 4)}`, p: 3, u: lerUnidade("dias"), tipo: "numero" } }
      case "concatenar": { const partes = args.map(valor); return { t: partes.map((p) => par(p, 3)).join("&"), p: partes.length > 1 ? 2 : partes[0]!.p, u: SEM_UNIDADE, tipo: "texto" } }
    }
    throw new NaoDa()
  }
  /** A coluna da própria tabela a que `anterior` e `acumulado` se referem. */
  private daqui(no: No): [TabelaNaFolha, ColunaNaFolha] { const achada = this.achar(no); if (!achada || achada[0] !== this.l.propria) throw new NaoDa(); return achada }
  private saidas(a: Trecho, b: Trecho): [ka: number, kb: number, u: Unidade] {
    const numero = (x: Trecho) => x.tipo === "numero" || x.tipo === "data" || x.tipo === "qualquer"
    return !numero(a) ? [1, 1, b.u] : !numero(b) ? [1, 1, a.u] : this.alinhar(a, b)
  }
}

const tipoDosDois = (a: Trecho, b: Trecho): Tipo => (a.tipo === b.tipo ? a.tipo : b.literal && b.tipo === "texto" ? a.tipo : a.literal && a.tipo === "texto" ? b.tipo : "qualquer")
function emRadianos(x: Trecho): Trecho {
  if (!ehAngulo(x.u)) return x
  const k = converter(x.u, lerUnidade("rad"))
  return k === 1 ? x : Math.abs(k - Math.PI / 180) < 1e-12 ? f("RADIANS", [x], lerUnidade("rad")) : vezes(x, k)
}
/** "22/12/2026" escrito entre aspas é uma data para as funções de data. */
function textoData(x: Trecho): Trecho {
  if (x.tipo !== "texto" || !x.literal) return x
  const n = lerData(x.t.slice(1, -1))
  if (n === null) return x
  const [a, m, d] = partesDaData(n)
  return { t: `DATE(${a},${m},${d})`, p: ATOMO, u: SEM_UNIDADE, tipo: "data" }
}
const comoData = (x: Trecho, outra: Trecho) => (outra.tipo === "data" ? textoData(x) : x)
