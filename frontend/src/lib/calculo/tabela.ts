/**
 * O que se faz com uma tabela: ler uma célula como se digita, colar do Excel, copiar de volta, ordenar e
 * trocar nomes sem quebrar quem os usa. Tudo devolve uma tabela nova; a de antes fica para o desfazer.
 */
import { lerPlanilha } from "@/modules/formula-studio/lib/planilha"

import { porUnidade, type Celula, type ColunaCalculada, type ColunaDeTabela, type LinhaDeConta, type LinhaDeTabela, type TabelaDoCaderno, type TipoDeColuna } from "./caderno"
import { escreverNumero } from "./escrever"
import { chaveDoNome, lerNumero, nomeDeFormula, renomearNaFormula, type Escrita } from "./ler"
import { comporLinha, lerLinha } from "./linha"
import { semAcento } from "./texto"
import { CONTAGENS, ehPura, levarPara, lerUnidade, mesmaGrandeza, MOEDAS, semNada, textoDaUnidade } from "./unidades"
import { comparar, dataIso, Falha, lerData, lerIso, type Valor } from "./valores"

export interface CelulaLida { valor: Celula; tipo: TipoDeColuna; /** A unidade escrita junto do número: "R$ 12,50", "6 m". */ unidade?: string }

const COM_MOEDA = new RegExp(`^([-−]?)\\s*(${MOEDAS.map((m) => m.replaceAll("$", "\\$")).join("|")})\\s*([-−]?[\\d.,]+)$`)
const COM_UNIDADE = /^([-−+]?[\d.,]+)\s*([\p{L}°µ%][^\s]*)$/u
const DATA = /^(?:\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})|\d{1,2}-\d{1,2}-\d{4}|\d{4}-\d{2}-\d{2})$/
const LOGICOS: Record<string, boolean> = { verdadeiro: true, falso: false, true: true, false: false, sim: true, nao: false, yes: true, no: false }

/** Uma célula como se digita: número, dinheiro, medida, porcentagem, data, sim ou não, texto. */
export function lerCelula(texto: string, escrita: Escrita, tipo?: TipoDeColuna): CelulaLida {
  const t = texto.replace(/[\u00a0\u202f]/g, " ").trim()
  if (!t || t === "-" || t === "—" || t === "–") return { valor: null, tipo: tipo ?? "numero" }
  if (tipo === "texto") return { valor: t, tipo }
  if (t.startsWith("'")) return { valor: t.slice(1), tipo: "texto" }
  const n = lerNumero(t, escrita)
  if (n !== null) return { valor: n, tipo: "numero" }
  const moeda = COM_MOEDA.exec(t), dinheiro = moeda && lerNumero(moeda[1]! + moeda[3]!, escrita)
  if (moeda && typeof dinheiro === "number") return { valor: dinheiro, tipo: "numero", unidade: moeda[2]! }
  const medida = COM_UNIDADE.exec(t), v = medida && lerNumero(medida[1]!, escrita)
  if (medida && typeof v === "number") { const u = lerUnidade(medida[2]!); if (!u.rotulo && !semNada(u)) return { valor: v, tipo: "numero", unidade: textoDaUnidade(u) } }
  // "3/4" é fração, e "1.2.10", número de item: data só com o ano e com barra ou traço.
  const data = DATA.test(t) ? lerData(t) : null
  if (data !== null) return { valor: dataIso(data), tipo: "data" }
  const logico = LOGICOS[semAcento(t)]
  if (logico !== undefined && (tipo === "logico" || /^(verdadeiro|falso|true|false)$/.test(semAcento(t)))) return { valor: logico, tipo: "logico" }
  return { valor: t, tipo: "texto" }
}

const doDia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
/** O valor guardado, como se edita: todas as casas, na língua da tela. */
export function paraEditar(v: Celula | undefined, escrita: Escrita): string {
  if (v === null || v === undefined) return ""
  if (typeof v === "number") return (escrita === "en" ? String(v) : String(v).replace(".", ","))
  if (typeof v === "boolean") return escrita === "en" ? (v ? "yes" : "no") : v ? "sim" : "não"
  return lerIso(v) === null ? v : doDia(v)
}
/** Um valor calculado, como se lê na célula. */
export function escreverCelula(v: Valor, coluna: Pick<ColunaCalculada, "tipo" | "u">, escrita: Escrita, casas?: number): string {
  if (v === null || v instanceof Falha) return ""
  if (typeof v === "number") return coluna.tipo === "data" ? doDia(dataIso(v)) : escreverNumero(v, escrita, casas, casas === undefined && Object.values(coluna.u.moeda).some((n) => n > 0))
  return typeof v === "boolean" ? paraEditar(v, escrita) : v
}

const vaziaEm = (t: TabelaDoCaderno, c: string) => t.linhas.every((l) => l.v[c] === null || l.v[c] === undefined || l.v[c] === "")
/** O número na unidade da coluna: "6 m" numa coluna em cm vira 600. */
function naUnidade(lida: CelulaLida, c: ColunaDeTabela): Celula {
  if (typeof lida.valor !== "number" || !lida.unidade || !c.unidade) return lida.valor
  const de = lerUnidade(lida.unidade), para = lerUnidade(c.unidade)
  return !ehPura(de) && mesmaGrandeza(de, para) ? Number(levarPara(de, para)(lida.valor).toPrecision(14)) : lida.valor
}
/** Uma coluna ainda sem unidade toma a do primeiro número que a traz. */
const comUnidade = (t: TabelaDoCaderno, id: string, lidas: readonly CelulaLida[]): ColunaDeTabela[] => {
  const unidade = lidas.find((l) => l.unidade)?.unidade, data = lidas.some((l) => l.tipo === "data")
  return t.colunas.map((c) => (c.id !== id || c.formula ? c : { ...c, ...(unidade && !c.unidade ? { unidade } : {}), ...(data && !c.tipo && vaziaEm(t, id) ? { tipo: "data" as const } : {}) }))
}

const linhaNova = (id: string): LinhaDeTabela => ({ id, v: {} })
const comLinhas = (t: TabelaDoCaderno, quantas: number, novoId: () => string) => (t.linhas.length >= quantas ? t.linhas : [...t.linhas, ...Array.from({ length: quantas - t.linhas.length }, () => linhaNova(novoId()))])

/** Escreve uma célula. Na linha depois da última, a tabela cresce. */
export function porCelula(t: TabelaDoCaderno, linha: number, coluna: string, texto: string, escrita: Escrita, novoId: () => string): TabelaDoCaderno {
  const c = t.colunas.find((x) => x.id === coluna)
  if (!c) return t
  const lida = lerCelula(texto, escrita, c.tipo), colunas = comUnidade(t, coluna, [lida]), valor = naUnidade(lida, colunas.find((x) => x.id === coluna)!)
  if (valor === null && linha >= t.linhas.length) return t
  if ((t.linhas[linha]?.v[coluna] ?? null) === valor) return t
  return { ...t, colunas, linhas: comLinhas(t, linha + 1, novoId).map((l, i) => (i === linha ? { ...l, v: { ...l.v, [coluna]: valor } } : l)) }
}

/** Cola o que veio do Excel a partir de uma célula. Faltando linha ou coluna, a tabela cresce. */
export function colar(t: TabelaDoCaderno, linhas: readonly number[], daColuna: number, texto: string, escrita: Escrita, novoId: () => string, nomeNovo: (n: number) => string): TabelaDoCaderno {
  const grade = lerPlanilha(texto.replace(/\r?\n$/, "")), largura = Math.max(...grade.map((l) => l.length))
  // Uma célula só, com várias escolhidas: vai em todas.
  const repetida = grade.length === 1 && largura === 1 && linhas.length > 1
  let colunas = [...t.colunas]
  while (colunas.length < daColuna + largura) colunas.push({ id: novoId(), nome: nomeNovo(colunas.length + 1) })
  const alvo = colunas.slice(daColuna, daColuna + largura), inicio = linhas[0] ?? t.linhas.length
  const lidas = alvo.map((c, j) => grade.map((l) => lerCelula(l[j] ?? "", escrita, c.tipo)))
  let base: TabelaDoCaderno = { ...t, colunas }
  alvo.forEach((c, j) => { base = { ...base, colunas: comUnidade(base, c.id, lidas[j]!) } })
  colunas = base.colunas
  const destinos = repetida ? linhas : grade.map((_, i) => inicio + i), todas = comLinhas(t, Math.max(...destinos) + 1, novoId).map((l) => ({ ...l, v: { ...l.v } }))
  destinos.forEach((onde, i) => alvo.forEach((c, j) => { todas[onde]!.v[c.id] = naUnidade(lidas[j]![repetida ? 0 : i]!, colunas.find((x) => x.id === c.id)!) }))
  return { ...base, linhas: todas }
}

/** "Comprimento (m)" → Comprimento, em m. O que não é unidade continua no nome. */
export function nomeEUnidade(titulo: string): { nome: string; unidade?: string } {
  const m = /^(.*?)\s*[([]([^()[\]]+)[)\]]\s*$/.exec(titulo.trim())
  if (!m?.[1]) return { nome: titulo.trim() }
  const u = lerUnidade(m[2]!), conta = CONTAGENS.has(m[2]!.trim().toLocaleLowerCase("pt-BR"))
  return u.rotulo && !u.pct && !conta ? { nome: titulo.trim() } : { nome: m[1], unidade: textoDaUnidade(u) }
}
export function nomeLivre(base: string, usados: readonly string[]): string {
  const chaves = new Set(usados.map(chaveDoNome))
  for (let n = 1; ; n++) { const nome = n === 1 ? base : `${base} ${n}`; if (!chaves.has(chaveDoNome(nome))) return nome }
}

/** Uma tabela a partir de células soltas (colagem ou planilha aberta): acha os títulos, os tipos e as unidades. */
export function tabelaDeCelulas(grade: readonly (readonly string[])[], nome: string, escrita: Escrita, novoId: () => string, nomeNovo: (n: number) => string): TabelaDoCaderno {
  const cheias = grade.filter((l) => l.some((c) => c.trim())), largura = Math.max(0, ...cheias.map((l) => l.findLastIndex((c) => c.trim()) + 1))
  const lidas = cheias.map((l) => Array.from({ length: largura }, (_, j) => lerCelula(l[j] ?? "", escrita)))
  const [primeira, ...resto] = lidas
  // É título quando a primeira linha é (quase) toda de texto e embaixo há outra coisa, ou quando nenhum título se repete.
  const titulos = !!primeira && resto.length > 0 && primeira.every((c) => c.valor === null || c.tipo === "texto") && primeira.filter((c) => c.valor !== null).length > largura / 2
    && (resto.some((l) => l.some((c) => c.valor !== null && c.tipo !== "texto")) || primeira.every((c, j) => c.valor === null || resto.every((l) => l[j]!.valor !== c.valor)))
  const corpo = titulos ? resto : lidas, usados: string[] = []
  const colunas = Array.from({ length: largura }, (_, j): ColunaDeTabela => {
    const escrito = titulos ? cheias[0]![j]!.trim().replace(/\s+/g, " ") : "", { nome: achado, unidade } = nomeEUnidade(escrito), nomeDela = nomeLivre(achado || nomeNovo(j + 1), usados)
    usados.push(nomeDela)
    const daColuna = corpo.map((l) => l[j]!).filter((c) => c.valor !== null), numeros = daColuna.filter((c) => c.tipo === "numero"), comum = unidade ?? numeros.find((c) => c.unidade)?.unidade
    // Código com letra no meio dos números: a coluna inteira é texto.
    const tipo: TipoDeColuna | undefined = daColuna.length && daColuna.every((c) => c.tipo === "data") ? "data" : numeros.length && numeros.length < daColuna.length && numeros.length < daColuna.length * 0.8 ? "texto" : undefined
    return { id: novoId(), nome: nomeDela, ...(tipo ? { tipo } : {}), ...(comum && tipo !== "texto" ? { unidade: comum } : {}) }
  })
  const linhas = corpo.map((l, i): LinhaDeTabela => ({ id: novoId(), v: Object.fromEntries(colunas.map((c, j) => [c.id, c.tipo === "texto" ? (cheias[i + (titulos ? 1 : 0)]![j] ?? "").trim() || null : naUnidade(l[j]!, c)])) }))
  return { id: novoId(), tipo: "tabela", nome, colunas, linhas }
}
/** Parece uma tabela copiada: mais de uma coluna, ou várias linhas de uma só. */
export const pareceTabela = (texto: string) => /\t/.test(texto) && /\S/.test(texto)

/** As células escolhidas, como o Excel as recebe: tabulação entre colunas, todas as casas dos números. */
export function copiar(t: TabelaDoCaderno, calculadas: ReadonlyMap<string, ColunaCalculada>, linhas: readonly number[], colunas: readonly ColunaDeTabela[], escrita: Escrita, titulos = false): string {
  const escrever = (v: Valor, c: ColunaCalculada | undefined) => {
    const texto = v === null || v instanceof Falha ? "" : typeof v === "number" ? (c?.tipo === "data" ? doDia(dataIso(v)) : paraEditar(Number(v.toPrecision(15)), escrita)) : paraEditar(v, escrita)
    return /["\t\n\r]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto
  }
  const corpo = linhas.filter((l) => l < t.linhas.length).map((l) => colunas.map((c) => { const k = calculadas.get(c.id); return escrever(k?.valores[l] ?? null, k) }).join("\t"))
  return [...(titulos ? [colunas.map((c) => (c.unidade ? `${c.nome} (${c.unidade})` : c.nome)).join("\t")] : []), ...corpo].join("\n")
}

/** As linhas na ordem dos valores de uma coluna. Vazio fica por último, como no Excel. */
export function ordenar(t: TabelaDoCaderno, valores: readonly Valor[], decrescente: boolean): TabelaDoCaderno {
  const semValor = (v: Valor | undefined) => v === null || v === undefined || v === "" || v instanceof Falha
  const ordem = t.linhas.map((l, i) => ({ l, v: valores[i] ?? null, i })).sort((a, b) => {
    if (semValor(a.v) || semValor(b.v)) return Number(semValor(a.v)) - Number(semValor(b.v)) || a.i - b.i
    return (decrescente ? -1 : 1) * comparar(a.v, b.v) || a.i - b.i
  })
  return { ...t, linhas: ordem.map((x) => x.l) }
}
/** As linhas que têm todas as palavras procuradas em alguma coluna. */
export function filtrar(t: TabelaDoCaderno, calculadas: ReadonlyMap<string, ColunaCalculada>, busca: string, escrita: Escrita): number[] {
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean), todas = t.linhas.map((_, i) => i)
  if (!palavras.length) return todas
  return todas.filter((i) => { const texto = semAcento(t.colunas.map((c) => { const k = calculadas.get(c.id); return k ? escreverCelula(k.valores[i] ?? null, k, escrita, c.casas) : "" }).join(" ")); return palavras.every((p) => texto.includes(p)) })
}

/** Uma tabela que soma outra por cada valor de uma coluna. As contas são `somase`: ela acompanha a de origem. */
export function resumirPor(t: TabelaDoCaderno, calculadas: ReadonlyMap<string, ColunaCalculada>, coluna: ColunaDeTabela, nome: string, quantos: string, novoId: () => string): TabelaDoCaderno {
  const vistos = new Map<string, Celula>(), tabela = nomeDeFormula(t.nome), chave = `${tabela}.${nomeDeFormula(coluna.nome)}`, grupo = novoId()
  for (const v of calculadas.get(coluna.id)?.valores ?? []) if (typeof v === "string" || typeof v === "boolean") { const k = semAcento(String(v)).trim(); if (k && !vistos.has(k)) vistos.set(k, v) }
  // Só o que faz sentido somar: preço por quilo e porcentagem ficam de fora.
  const somaveis = t.colunas.filter((c) => { const k = calculadas.get(c.id); return !!k && c.id !== coluna.id && k.tipo !== "data" && k.valores.some((v) => typeof v === "number") && !porUnidade(k.u) })
  return { id: novoId(), tipo: "tabela", nome, colunas: [{ id: grupo, nome: coluna.nome }, { id: novoId(), nome: quantos, formula: `cont.se(${chave}; ${nomeDeFormula(coluna.nome)})` },
    ...somaveis.map((c) => ({ id: novoId(), nome: c.nome, formula: `somase(${chave}; ${nomeDeFormula(coluna.nome)}; ${tabela}.${nomeDeFormula(c.nome)})` }))],
    linhas: [...vistos.values()].sort((a, b) => comparar(a, b)).map((v) => ({ id: novoId(), v: { [grupo]: v } })) }
}

// ------------------------------------------------------------------------------------------ nomes

interface Conteudo { contas: readonly LinhaDeConta[]; blocos: readonly { id: string; tipo: string }[] }
const naLinha = (l: LinhaDeConta, f: (expressao: string) => string): LinhaDeConta => {
  const lida = lerLinha(l.texto)
  if (lida.tipo !== "conta") return l
  try { const texto = comporLinha({ ...lida, expressao: f(lida.expressao) }); return texto === l.texto ? l : { ...l, texto } } catch { return l }
}
/** Troca um nome em todas as contas e fórmulas de coluna que o usam. */
function trocarNomes<T extends Conteudo>(c: T, trocar: (nome: string, tabela: string | null, dona: TabelaDoCaderno | null) => string | null): T {
  const seguro = (texto: string, dona: TabelaDoCaderno | null) => { try { return renomearNaFormula(texto, (n, t) => trocar(n, t, dona)) } catch { return texto } }
  return { ...c, contas: c.contas.map((l) => naLinha(l, (e) => seguro(e, null))),
    blocos: c.blocos.map((b) => { if (b.tipo !== "tabela") return b; const t = b as unknown as TabelaDoCaderno; return { ...t, colunas: t.colunas.map((x) => (x.formula ? { ...x, formula: seguro(x.formula, t) } : x)) } }) }
}
const mesmo = (a: string, b: string) => chaveDoNome(a) === chaveDoNome(b)

/** Um dado ou uma conta mudou de nome: quem o usa acompanha. */
export function renomearConta<T extends Conteudo>(c: T, antigo: string, novo: string): T {
  if (mesmo(antigo, novo) && nomeDeFormula(antigo) === nomeDeFormula(novo)) return c
  return trocarNomes(c, (nome, tabela, dona) => (tabela === null && mesmo(nome, antigo) && !dona?.colunas.some((x) => mesmo(x.nome, antigo)) ? nomeDeFormula(novo) : null))
}
export function renomearTabela<T extends Conteudo>(c: T, id: string, novo: string): T {
  const t = c.blocos.find((b) => b.id === id) as unknown as TabelaDoCaderno | undefined
  if (!t || !novo.trim()) return c
  const trocado = trocarNomes(c, (nome, tabela) => (tabela === null && mesmo(nome, t.nome) && !c.contas.some((l) => { const x = lerLinha(l.texto); return x.tipo === "conta" && !!x.nome && mesmo(x.nome, t.nome) }) ? nomeDeFormula(novo) : null))
  return { ...trocado, blocos: trocado.blocos.map((b) => (b.id === id ? { ...b, nome: novo.trim() } : b)) }
}
export function renomearColuna<T extends Conteudo>(c: T, id: string, coluna: string, novo: string): T {
  const t = c.blocos.find((b) => b.id === id) as unknown as TabelaDoCaderno | undefined, antiga = t?.colunas.find((x) => x.id === coluna)?.nome
  if (!t || antiga === undefined || !novo.trim()) return c
  const outras = (c.blocos.filter((b) => b.tipo === "tabela" && b.id !== id) as unknown as TabelaDoCaderno[]).some((o) => o.colunas.some((x) => mesmo(x.nome, antiga)))
  const comNome = c.contas.some((l) => { const x = lerLinha(l.texto); return x.tipo === "conta" && !!x.nome && mesmo(x.nome, antiga) })
  const trocado = trocarNomes(c, (nome, tabela, dona) => {
    if (!mesmo(nome, antiga)) return null
    // Sozinho, o nome é desta coluna dentro da própria tabela ou, fora dela, quando ninguém mais se chama assim.
    const dela = tabela === null ? dona?.id === id || (!dona && !outras && !comNome) : mesmo(tabela, t.nome)
    return dela ? nomeDeFormula(novo) : null
  })
  return { ...trocado, blocos: trocado.blocos.map((b) => (b.id === id ? { ...b, colunas: (b as unknown as TabelaDoCaderno).colunas.map((x) => (x.id === coluna ? { ...x, nome: novo.trim() } : x)) } : b)) }
}
