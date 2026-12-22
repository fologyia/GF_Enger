/**
 * O caderno como uma planilha de verdade: uma aba com as contas, uma para cada tabela e uma para cada estudo.
 * As fórmulas continuam vivas no Excel. Cada célula leva também o valor já calculado, para quem abre no celular.
 */
import { arvoreDe, numeroDe, type LinhaDeConta, type Resultado, type TabelaDoCaderno, type Total } from "../caderno"
import { casasExatas } from "../escrever"
import { matrizDe, type Estudo, type Fonte } from "../estudo"
import { chaveDoNome, nomeDeFormula, type Escrita } from "../ler"
import { lerLinha, mostrarExpressao } from "../linha"
import { textoDaUnidade, type Unidade } from "../unidades"
import { Falha, lerIso, type Tipo, type Valor } from "../valores"
import { Escritor, NaoDa, naLinha, type ColunaNaFolha, type Lugares, type TabelaNaFolha } from "./formula"

export type Estilo = "titulo" | "secao" | "cabeca" | "nota" | "dado" | "conta" | "total" | "porCima"
export interface Celula { l: number; c: number; v?: number | string | boolean | null; /** Sem o "=" da frente. */ f?: string; /** O formato do número. */ n?: string; e?: Estilo }
export interface Folha { nome: string; larguras: number[]; celulas: Celula[]; /** As linhas do alto que ficam paradas. */ congelar?: number; filtro?: string; /** Os valores que ganham cor pelo tamanho. */ cores?: string }
export interface Planilha { nome: string; folhas: Folha[]; nomes: { nome: string; onde: string }[]; /** As contas que foram como valor, sem fórmula. */ semFormula: string[] }
export interface Rotulos { contas: string; nome: string; valor: string; unidade: string; conta: string; estudo: string; total: string }

const letraDe = (c: number): string => (c < 26 ? String.fromCharCode(65 + c) : letraDe(Math.floor(c / 26) - 1) + String.fromCharCode(65 + (c % 26)))
const limpa = (nome: string) => nome.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Aba"
function nomeDeAba(nome: string, usados: Set<string>): string {
  const base = limpa(nome)
  for (let n = 1; ; n++) { const fim = n === 1 ? "" : ` ${n}`, dela = base.slice(0, 31 - fim.length) + fim; if (!usados.has(dela.toLowerCase())) { usados.add(dela.toLowerCase()); return dela } }
}
const daAba = (nome: string) => `${/^[\p{L}_][\p{L}\p{Nd}_]*$/u.test(nome) && !/^[A-Za-z]{1,3}\d+$/.test(nome) ? nome : `'${nome.replaceAll("'", "''")}'`}!`
/**
 * O nome no Excel, ou `null`. O que parece endereço não serve, e um só estraga o arquivo inteiro: `L`, `C` e
 * `L1C1` são linha e coluna no Excel em português; `R`, `F` e `Z`, em outras línguas. Esses ganham um `_` na
 * frente (atrás, `R1_` também estraga). Conferido abrindo no Excel, nome por nome.
 */
function nomeNoExcel(nome: string): string | null {
  if (!/^[\p{L}_][\p{L}\p{Nd}_]*$/u.test(nome) || nome.length > 200) return null
  return /^(?:\p{L}|[a-z]{1,3}\d+|[a-z]\d*[a-z]\d*)$/iu.test(nome) ? `_${nome}` : nome
}

/** O formato do número no Excel, pela unidade e pelas casas. */
export function formatoDe(u: Unidade, tipo: Tipo, casas: number): string | undefined {
  if (tipo === "data") return "dd/mm/yyyy"
  if (tipo === "texto" || tipo === "logico") return undefined
  const decimais = casas > 0 ? `.${"0".repeat(Math.min(casas, 10))}` : ""
  if (u.pct) return `0${decimais}%`
  const [moeda] = Object.entries(u.moeda).find(([, n]) => n === 1) ?? []
  return moeda ? `"${moeda}" #,##0.${"0".repeat(Math.max(2, casas))}` : `#,##0${decimais}`
}
/** O valor como o Excel o guarda: porcentagem é fração, e data, o número do dia. */
const paraFolha = (v: Valor, u: Unidade): number | string | boolean | null => (v instanceof Falha ? null : typeof v === "number" ? (u.pct ? Number((v / 100).toPrecision(15)) : v) : v)
const FUNCOES_DO_TOTAL: Record<Exclude<Total, "nenhum">, string> = { soma: "SUM", media: "AVERAGE", maximo: "MAX", minimo: "MIN", contar: "COUNTA" }
const larguraDe = (textos: readonly string[], menor = 9, maior = 46) => Math.min(maior, Math.max(menor, ...textos.map((t) => t.length + 2)))
/** A unidade que aparece ao lado: a moeda já está no formato do número. */
const aoLado = (u: Unidade) => { if (u.pct) return ""; const [moeda] = Object.entries(u.moeda).find(([, n]) => n === 1) ?? []; return moeda ? textoDaUnidade({ ...u, rotulo: undefined, moeda: Object.fromEntries(Object.entries(u.moeda).filter(([m]) => m !== moeda)) } as Unidade).replace(/^1\//, "/") : textoDaUnidade(u) }

export function planilhaDoCaderno(nome: string, { contas, blocos }: { contas: readonly LinhaDeConta[]; blocos: readonly (Estudo | TabelaDoCaderno)[] }, base: Resultado, escrita: Escrita, rotulos: Rotulos): Planilha {
  const abas = new Set<string>(), tabelas = blocos.filter((b): b is TabelaDoCaderno => b.tipo === "tabela"), semFormula: string[] = []
  const daConta = nomeDeAba(rotulos.contas, abas), INICIO = 4
  // Onde cada nome mora: as contas na primeira aba, uma por linha; as colunas, nas abas das tabelas.
  const nomes: Planilha["nomes"] = [], usados = new Set<string>(), escalares = new Map<string, { local: string; fora: string; u: Unidade; tipo: Tipo }>()
  contas.forEach((l, i) => {
    const c = base.contas.get(l.id)
    if (!c?.nome) return
    const n = nomeDeFormula(c.nome), chave = chaveDoNome(c.nome), onde = `$B$${INICIO + i}`
    if (escalares.has(chave)) return
    const dela = nomeNoExcel(n), livre = dela !== null && !usados.has(dela.toLowerCase()) ? dela : null
    if (livre) { usados.add(livre.toLowerCase()); nomes.push({ nome: livre, onde: `${daAba(daConta)}${onde}` }) }
    escalares.set(chave, { local: livre ?? onde, fora: livre ?? `${daAba(daConta)}${onde}`, u: c.u, tipo: c.tipo })
  })
  const lugares = new Map<string, TabelaNaFolha>(), abaDa = new Map<string, string>()
  for (const t of tabelas) {
    const aba = nomeDeAba(t.nome, abas), feitas = base.tabelas.get(t.id)
    abaDa.set(t.id, aba)
    lugares.set(chaveDoNome(t.nome), { chave: chaveDoNome(t.nome), folha: daAba(aba), n: t.linhas.length, colunas: t.colunas.map((c, k): ColunaNaFolha => { const f = feitas?.colunas.get(c.id); return { chave: chaveDoNome(c.nome), letra: letraDe(k), u: f?.u ?? { reais: {}, moeda: {} }, tipo: f?.tipo ?? "numero", valores: f?.valores ?? [] } }) })
  }
  const lugaresDe = (propria?: TabelaNaFolha, primeira = false): Lugares => ({
    escalar: (chave) => { const e = escalares.get(chave); return e && { ref: propria ? e.fora : e.local, u: e.u, tipo: e.tipo } }, tabelas: lugares, ...(propria ? { propria } : {}), primeira })
  /** A fórmula, ou `null` quando não tem uma igual no Excel. */
  const formula = (neutra: string, u: Unidade, l: Lugares, quem: string): string | null => {
    try { const t = new Escritor(l).formula(arvoreDe(neutra), u); if (t.length > 8000) throw new NaoDa(); return t } catch (e) { if (!(e instanceof NaoDa) && !(e instanceof Error && e.name === "Error")) throw e; if (!semFormula.includes(quem)) semFormula.push(quem); return null }
  }

  // ---------------------------------------------------------------------------------------- as contas
  const celulas: Celula[] = [{ l: 1, c: 0, v: nome, e: "titulo" }, ...[rotulos.nome, rotulos.valor, rotulos.unidade, rotulos.conta].map((v, c): Celula => ({ l: 3, c, v, e: "cabeca" }))]
  contas.forEach((l, i) => {
    const lida = lerLinha(l.texto), linha = INICIO + i, c = base.contas.get(l.id)
    if (lida.tipo === "titulo" || lida.tipo === "texto") { celulas.push({ l: linha, c: 0, v: lida.texto, e: lida.tipo === "titulo" ? "secao" : "nota" }); return }
    if (lida.tipo === "vazia" || !c) return
    const quem = lida.nome ?? mostrarExpressao(lida.expressao, escrita), v = numeroDe(c), dado = c.dado
    if (lida.nome) celulas.push({ l: linha, c: 0, v: lida.nome, e: dado ? "dado" : "conta" })
    const n = formatoDe(c.u, c.tipo, l.casas ?? (v === null ? 0 : casasExatas([v], Object.keys(c.u.moeda).length > 0, 4)))
    const f = dado || c.erro ? null : formula(lida.expressao, c.u, { ...lugaresDe(), escalar: (chave) => (chave === "resp" || chave === "ans") && !escalares.has(chave) ? deCima(i) : lugaresDe().escalar(chave) }, quem)
    celulas.push({ l: linha, c: 1, v: paraFolha(c.valor, c.u), ...(f ? { f } : {}), ...(n ? { n } : {}), e: dado ? "dado" : "conta" })
    const ao = aoLado(c.u)
    if (ao) celulas.push({ l: linha, c: 2, v: ao })
    if (!dado) celulas.push({ l: linha, c: 3, v: mostrarExpressao(lida.expressao, escrita), e: "nota" })
  })
  /** `resp`: a conta logo acima. */
  function deCima(i: number) {
    for (let k = i - 1; k >= 0; k--) { const c = base.contas.get(contas[k]!.id); if (c) return { ref: `$B$${INICIO + k}`, u: c.u, tipo: c.tipo } }
    return undefined
  }
  const folhas: Folha[] = [{ nome: daConta, larguras: [larguraDe(celulas.filter((x) => x.c === 0 && x.l > 3).map((x) => String(x.v ?? "")), 14), 16, 10, larguraDe(celulas.filter((x) => x.c === 3).map((x) => String(x.v ?? "")), 24, 70)], celulas, congelar: 3 }]

  // --------------------------------------------------------------------------------------- as tabelas
  for (const t of tabelas) {
    const lugar = lugares.get(chaveDoNome(t.nome))!, feitas = base.tabelas.get(t.id), dela: Celula[] = [], n = t.linhas.length
    const larguras = t.colunas.map((c, k) => {
      const f = feitas?.colunas.get(c.id), u = f?.u ?? { reais: {}, moeda: {} }, unidade = aoLado(u), ns = (f?.valores ?? []).filter((v): v is number => typeof v === "number"), formato = formatoDe(u, f?.tipo ?? "numero", c.casas ?? casasExatas(ns.slice(0, 400), Object.values(u.moeda).some((x) => x > 0), 4))
      const titulo = unidade ? `${c.nome} (${unidade})` : c.nome
      dela.push({ l: 1, c: k, v: titulo, e: "cabeca" })
      const quem = `${t.nome}.${c.nome}`, daqui = f?.erro || !c.formula ? null : formula(c.formula, u, lugaresDe(lugar), quem), primeira = daqui === null ? null : formula(c.formula!, u, lugaresDe(lugar, true), quem)
      t.linhas.forEach((l, i) => {
        const digitado = l.v[c.id], temDigitado = digitado !== null && digitado !== undefined && digitado !== "", v = paraFolha(f?.valores[i] ?? null, u)
        if (c.formula && !temDigitado) {
          // Linha ainda em branco: sem fórmula, como no caderno.
          if (v === null && !(f?.valores[i] instanceof Falha)) return
          const texto = i ? daqui : primeira
          dela.push({ l: i + 2, c: k, v, ...(texto ? { f: naLinha(texto, i + 2) } : {}), ...(formato ? { n: formato } : {}), e: "conta" })
        } else if (temDigitado) dela.push({ l: i + 2, c: k, v: typeof digitado === "string" && f?.tipo === "data" ? lerIso(digitado) ?? digitado : v, ...(formato && typeof v !== "string" ? { n: formato } : {}), e: c.formula ? "porCima" : "dado" })
      })
      const total = c.total ?? (f && f.total !== null && ns.length ? "soma" : "nenhum")
      if (n && total !== "nenhum" && f && !(f.total instanceof Falha)) dela.push({ l: n + 2, c: k, v: paraFolha(f.total, total === "contar" ? { reais: {}, moeda: {} } : u), f: `${FUNCOES_DO_TOTAL[total]}(${lugar.colunas[k]!.letra}2:${lugar.colunas[k]!.letra}${n + 1})`, ...(formato && total !== "contar" ? { n: formato } : {}), e: "total" })
      return larguraDe([titulo, ...(f?.valores ?? []).slice(0, 200).map((v) => (typeof v === "number" ? v.toFixed(2) : String(v ?? "")))], 10)
    })
    folhas.push({ nome: abaDa.get(t.id)!, larguras, celulas: dela, congelar: 1, ...(n ? { filtro: `A1:${letraDe(t.colunas.length - 1)}${n + 1}` } : {}) })
  }

  // --------------------------------------------------------------------------------------- os estudos
  const fonte: Fonte = { contas, tabelas, opcoes: { escrita }, base }
  for (const e of blocos.filter((b): b is Estudo => b.tipo === "estudo")) {
    const m = matrizDe(e, fonte), alvo = base.contas.get(e.resultado), dl = base.contas.get(e.linhas.conta), dc = e.colunas && base.contas.get(e.colunas.conta)
    if (!m || !alvo || !dl) continue
    const com = (nomeDele: string | undefined, u: Unidade) => { const ao = textoDaUnidade(u); return `${nomeDele ?? ""}${ao ? ` (${ao})` : ""}` }, casas = casasExatas(m.valores.flat(), Object.keys(m.u.moeda).length > 0, 3), formato = formatoDe(m.u, m.tipo, casas)
    const dela: Celula[] = [{ l: 1, c: 0, v: `${com(alvo.nome, m.u)}${e.limite?.valor ? ` ${e.limite.sentido === "max" ? "≤" : "≥"} ${mostrarExpressao(e.limite.valor, escrita)}` : ""}`, e: "titulo" }, { l: 3, c: 0, v: `${com(dl.nome, dl.u)}${dc ? `  \\  ${com(dc.nome, dc.u)}` : ""}`, e: "cabeca" }]
    const doEixo = (v: number, u: Unidade, ns: readonly (number | null)[]): Partial<Celula> => { const f = formatoDe({ ...u, moeda: {} }, "numero", casasExatas(ns)); return { v: paraFolha(v, u), ...(f ? { n: f } : {}), e: "cabeca" } }
    m.colunas.forEach((c, j) => dela.push({ l: 3, c: j + 1, ...(c === null ? { v: com(alvo.nome, m.u), e: "cabeca" as const } : doEixo(c, dc!.u, m.colunas)) }))
    m.linhas.forEach((l, i) => { dela.push({ l: i + 4, c: 0, ...doEixo(l, dl.u, m.linhas) }); m.valores[i]!.forEach((v, j) => { if (v !== null) dela.push({ l: i + 4, c: j + 1, v: paraFolha(v, m.u), ...(formato ? { n: formato } : {}) }) }) })
    folhas.push({ nome: nomeDeAba(`${rotulos.estudo} ${alvo.nome ?? ""}`, abas), larguras: [larguraDe([String(dela[1]!.v)], 14, 34), ...m.colunas.map(() => 13)], celulas: dela, congelar: 3, cores: `B4:${letraDe(m.colunas.length)}${m.linhas.length + 3}` })
  }
  return { nome, folhas, nomes, semFormula }
}
