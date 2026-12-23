/** Procurar numa tabela: pelo nome, por faixa ou entre duas linhas. */
import type { ColunaPronta, Montador, Montagem, Pronta, Rodar, TabelaPronta } from "../conta"
import { vezes } from "../conta"
import { chaveDoNome, ErroDeFormula, type No } from "../ler"
import { converter, ehPura, mesmaGrandeza, SEM_UNIDADE } from "../unidades"
import { chaveDeCatalogo, chaveDoValor, comparar, Falha, logico, numero, vazio, type Valor } from "../valores"

const chave = (v: Valor, c: ColunaPronta) => (c.catalogo && typeof v === "string" ? chaveDeCatalogo(v) : chaveDoValor(v))
/** A primeira linha com o valor igual. O índice é feito uma vez por coluna. */
function linhaIgual(v: Valor, c: ColunaPronta): number | undefined {
  if (!c.indice) {
    c.indice = new Map()
    c.valores.forEach((x, i) => { const k = chave(x, c); if (!vazio(x) && !c.indice!.has(k)) c.indice!.set(k, i) })
  }
  return c.indice.get(chave(v, c))
}
/** As linhas preenchidas em ordem crescente do valor. */
const emOrdem = (c: ColunaPronta) => (c.ordem ??= c.valores.map((_, i) => i).filter((i) => !vazio(c.valores[i] ?? null) && !(c.valores[i] instanceof Falha)).sort((a, b) => comparar(c.valores[a]!, c.valores[b]!)))
/** A posição, em `emOrdem`, da última linha que não passa do valor (−1 antes da primeira). */
function ateValor(v: Valor, c: ColunaPronta): number {
  const ordem = emOrdem(c)
  let a = 0, b = ordem.length
  while (a < b) { const meio = (a + b) >> 1; if (comparar(c.valores[ordem[meio]!]!, v) <= 0) a = meio + 1; else b = meio }
  return a - 1
}

function tabelaDe(no: No, m: Montador, funcao: string): TabelaPronta {
  const nome = no.t === "nome" ? no.nome : no.t === "col" ? no.tabela : null
  const t = nome === null ? undefined : m.amb.tabelas.get(chaveDoNome(nome))
  if (!t) throw new ErroDeFormula(nome === null ? "tableName" : "table", { nome: nome ?? funcao })
  return t
}
function colunaDe(no: No, t: TabelaPronta): ColunaPronta {
  if (no.t === "num") {
    const c = t.colunas[Math.trunc(no.v) - 1]
    if (c) return c
  }
  const nome = no.t === "nome" ? no.nome : no.t === "col" ? no.coluna : no.t === "txt" ? no.v : String(no.t === "num" ? no.v : "?")
  const c = t.porChave.get(chaveDoNome(nome))
  if (!c) throw new ErroDeFormula("column", { nome, tabela: t.nome })
  return c
}
/** O valor procurado, na unidade da coluna em que se procura. */
function naUnidadeDa(p: Pronta, c: ColunaPronta): Rodar {
  const k = !ehPura(p.u) && mesmaGrandeza(p.u, c.u) ? converter(p.u, c.u) : p.u.pct && !c.u.pct ? 0.01 : 1
  return (i, j) => vezes(p.f(i, j), k)
}

/** Traz `coluna` da linha de `t` em que `onde` tem o valor. Valor vazio não procura nada. */
function buscar(m: Montador, valor: Pronta, t: TabelaPronta, onde: ColunaPronta, coluna: ColunaPronta, faixa: (i: number, j: number) => boolean, senao?: Pronta): Pronta {
  m.amb.depende(onde)
  m.amb.depende(coluna)
  const ler = naUnidadeDa(valor, onde)
  return { u: coluna.u, tipo: coluna.tipo, por: valor.por, linha: valor.linha || senao?.linha, f: (i, j) => {
    const v = ler(i, j)
    if (v instanceof Falha) return v
    if (vazio(v)) return null
    const l = faixa(i, j) ? emOrdem(onde)[ateValor(v, onde)] : linhaIgual(v, onde)
    if (l !== undefined) return coluna.valores[l] ?? null
    return senao ? senao.f(i, j) : new Falha("notFound", { valor: typeof v === "string" ? v : String(v), tabela: t.nome })
  } }
}
const nunca = () => false

export const TABELAS: Record<string, Montagem> = {
  /** `procurar(Perfis; Perfil; Massa)`: na coluna que tem o nome do valor, ou na primeira. */
  procurar: ([tabela, valor, coluna, senao], m) => {
    const t = tabelaDe(tabela!, m, "procurar"), nome = valor!.t === "nome" ? t.porChave.get(chaveDoNome(valor!.nome)) : undefined
    const onde = nome ?? t.colunas[0]
    if (!onde) throw new ErroDeFormula("emptyTable", { nome: t.nome })
    return buscar(m, m.valor(valor!), t, onde, colunaDe(coluna!, t), nunca, senao && m.valor(senao))
  },
  /** Como no Excel, mas sem o quarto argumento procura o igual, e não a faixa. */
  procv: ([valor, tabela, coluna, faixa], m) => {
    const t = tabelaDe(tabela!, m, "procv"), onde = tabela!.t === "col" ? colunaDe(tabela!, t) : t.colunas[0]
    if (!onde) throw new ErroDeFormula("emptyTable", { nome: t.nome })
    const porFaixa = faixa && m.valor(faixa)
    return buscar(m, m.valor(valor!), t, onde, colunaDe(coluna!, t), porFaixa ? (i, j) => logico(porFaixa.f(i, j)) === true : nunca)
  },
  procx: ([valor, em, trazer, senao], m) => {
    if (em?.t !== "col" || trazer?.t !== "col") throw new ErroDeFormula("twoColumns", { nome: "procx" })
    const [t, onde] = m.achar(em), [t2, coluna] = m.achar(trazer)
    if (t !== t2) throw new ErroDeFormula("twoTables", { a: t.nome, b: t2.nome })
    return buscar(m, m.valor(valor!), t, onde, coluna, nunca, senao && m.valor(senao))
  },
  /** O valor entre as duas linhas vizinhas, em linha reta. Fora da tabela, não inventa. */
  interpolar: ([tabela, valor, coluna], m) => {
    const t = tabelaDe(tabela!, m, "interpolar"), p = m.valor(valor!), nome = valor!.t === "nome" ? t.porChave.get(chaveDoNome(valor!.nome)) : undefined
    const onde = nome ?? t.colunas[0], y = colunaDe(coluna!, t)
    if (!onde) throw new ErroDeFormula("emptyTable", { nome: t.nome })
    m.amb.depende(onde)
    m.amb.depende(y)
    const ler = naUnidadeDa(p, onde)
    return { u: y.u, tipo: y.tipo, por: p.por, linha: p.linha, f: (i, j) => {
      const v = ler(i, j)
      if (v instanceof Falha) return v
      if (vazio(v)) return null
      const n = numero(v), ordem = emOrdem(onde)
      if (n instanceof Falha) return n
      const k = ateValor(n, onde), a = ordem[k], b = ordem[k + 1]
      if (a === undefined || (b === undefined && comparar(onde.valores[a]!, n) !== 0)) return new Falha("outsideTable", { tabela: t.nome })
      const [x1, y1] = [numero(onde.valores[a]!), numero(y.valores[a] ?? null)]
      if (b === undefined || x1 === n) return y1
      const [x2, y2] = [numero(onde.valores[b]!), numero(y.valores[b] ?? null)]
      for (const e of [x1, y1, x2, y2]) if (e instanceof Falha) return e
      return (y1 as number) + (((y2 as number) - (y1 as number)) * (n - (x1 as number))) / ((x2 as number) - (x1 as number))
    } }
  },
  indice: ([coluna, pos], m) => {
    if (coluna?.t !== "col") throw new ErroDeFormula("needsColumn", {})
    const [t, c] = m.achar(coluna), p = m.valor(pos!)
    m.amb.depende(c)
    return { u: c.u, tipo: c.tipo, por: p.por, linha: p.linha, f: (i, j) => {
      const n = numero(p.f(i, j))
      if (n instanceof Falha) return n
      const l = Math.trunc(n)
      return l >= 1 && l <= t.n ? c.valores[l - 1] ?? null : new Falha("outsideTable", { tabela: t.nome })
    } }
  },
  corresp: ([valor, coluna, faixa], m) => {
    if (coluna?.t !== "col") throw new ErroDeFormula("needsColumn", {})
    const [t, c] = m.achar(coluna), p = m.valor(valor!), modo = faixa && m.valor(faixa)
    m.amb.depende(c)
    const ler = naUnidadeDa(p, c)
    return { u: SEM_UNIDADE, tipo: "numero", por: p.por, linha: p.linha, f: (i, j) => {
      const v = ler(i, j)
      if (v instanceof Falha) return v
      if (vazio(v)) return null
      const l = modo && numero(modo.f(i, j)) === 1 ? emOrdem(c)[ateValor(v, c)] : linhaIgual(v, c)
      return l === undefined ? new Falha("notFound", { valor: String(v), tabela: t.nome }) : l + 1
    } }
  },
}
