/**
 * A conta na forma bonita: a fração com um em cima e o outro embaixo, o expoente que sobe, a raiz que cobre.
 *
 * Por baixo continua o mesmo texto que se digitaria no Excel, e cada pedaço do desenho sabe de que letras
 * veio. Assim `a/(b+c)` digitado e a fração montada pelos botões dão o mesmo texto e a mesma conta, e os
 * parênteses que a fração já mostra somem do desenho. O que ainda não fecha também se desenha: é o que se
 * vê enquanto a conta está sendo escrita.
 */
import { funcaoPeloNome } from "./funcoes"
import { ALTOS, ErroDeFormula, pedacos, type Escrita, type Pedaco } from "./ler"
import { NOME_ANTES } from "./linha"

export type Estilo = "num" | "letra" | "indice" | "nome" | "rotulo" | "unidade" | "alto" | "op" | "sinal" | "separa" | "fn" | "texto" | "titulo" | "solto" | "espaco"
export interface Letra { t: "letra"; de: number; ate: number; mostra: string; estilo: Estilo; /** O nome inteiro de que a letra faz parte. */ nome?: string }
export interface Fracao { t: "fracao"; de: number; ate: number; cima: Fila; baixo: Fila }
export interface Expoente { t: "expoente"; de: number; ate: number; dentro: Fila }
export interface Raiz { t: "raiz"; de: number; ate: number; dentro: Fila }
/** Parênteses; `barra` são os do módulo, |x|, e os `ocultos` têm só uma fração dentro, que já se lê sem eles. */
export interface Grupo { t: "grupo"; de: number; ate: number; dentro: Fila; fechado: boolean; barra?: boolean; funcao?: boolean; oculto?: boolean }
export type Estrutura = Fracao | Expoente | Raiz | Grupo
export type Peca = Letra | Estrutura
export type Papel = "linha" | "cima" | "baixo" | "expoente" | "dentro"
/** Uma sequência de peças lado a lado: a linha, o que está em cima, o que está embaixo, o expoente… */
export interface Fila {
  id: number
  papel: Papel
  de: number
  ate: number
  pecas: Peca[]
  /** Sem parênteses no texto (`a/b`, `x^2`): um sinal digitado no fim dela sai dela, como no Excel. */
  leve: boolean
  /** Quantas estruturas há por fora. */
  fundo: number
  peca?: Estrutura
  dona?: Fila
}
export interface Bonita { texto: string; linha: Fila; filas: Fila[]; /** Onde a conta acaba, antes de "em mm". */ fim: number }

type Ficha = Omit<Pedaco, "tipo"> & { tipo: Pedaco["tipo"] | "solto"; ate: number }

const VEZES = new Set(["*", "×", "·"]), DIVIDIR = new Set(["/", "÷"]), SINAIS = new Set(["-", "−", "–", "+"])
const GLIFOS: Record<string, string> = { "-": "−", "–": "−", "<=": "≤", ">=": "≥", "<>": "≠" }
/** Um título ou um comentário: letras, sem conta. */
export const soTexto = (texto: string) => /^\s*(?:#|\/\/|')/.test(texto)
const SUFIXO = /(?:\s(?:em|in|para|to)\s+|\s*(?:->|→)\s*)\S*$/iu

/** Os pedaços do texto, sem parar no que não se entende: a letra estranha vira um pedaço solto. */
function fichasDe(texto: string, escrita: Escrita, desloca: number): Ficha[] {
  try {
    return pedacos(texto, escrita).map((p) => ({ ...p, de: p.de + desloca, ate: p.de + desloca + p.texto.length }))
  } catch (e) {
    if (!(e instanceof ErroDeFormula) || e.onde === undefined) throw e
    const k = e.onde, aspas = e.chave === "quote", solto = aspas ? texto.slice(k) : [...texto.slice(k)][0]!
    return [...fichasDe(texto.slice(0, k), escrita, desloca), { tipo: aspas ? "txt" : "solto", texto: solto, de: k + desloca, ate: k + desloca + solto.length },
      ...fichasDe(texto.slice(k + solto.length), escrita, desloca + k + solto.length)]
  }
}

const letras = (texto: string, de: number, estilo: Estilo | ((c: string, i: number) => Estilo), nome?: string): Letra[] => {
  let onde = de
  return [...texto].map((c, i) => { const l: Letra = { t: "letra", de: onde, ate: onde + c.length, mostra: c, estilo: typeof estilo === "string" ? estilo : estilo(c, i), ...(nome ? { nome } : {}) }; onde = l.ate; return l })
}
/** `sigma` e `tau_adm` aparecem com a letra grega. Só as que ninguém usa como palavra. */
const GREGAS: Record<string, string> = {
  alfa: "α", alpha: "α", beta: "β", gama: "γ", gamma: "γ", delta: "δ", epsilon: "ε", eta: "η", teta: "θ", theta: "θ", lambda: "λ", mu: "μ", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", psi: "ψ", omega: "ω", Delta: "Δ", Sigma: "Σ", Phi: "Φ", Omega: "Ω",
}
export function letraGrega(nome: string): [letra: string, escrita: string, resto: string] | null {
  const m = /^(\p{L}+?)(_.*|\p{Nd}.*)?$/u.exec(nome), letra = m && Object.hasOwn(GREGAS, m[1]!) ? GREGAS[m[1]!] : undefined
  return letra ? [letra, m![1]!, m![2] ?? ""] : null
}
/** `q`, `h1` e `F_t` são letras de fórmula: a primeira em itálico, o resto embaixo. As palavras ficam retas. */
export const deUmaLetra = (nome: string) => /^\p{L}(?:[_\p{Nd}]|$)/u.test(nome)
function doNome(texto: string, de: number, comum: Estilo): Letra[] {
  if (/^(?:pi|π)$/i.test(texto)) return [{ t: "letra", de, ate: de + texto.length, mostra: "π", estilo: "letra", nome: texto }]
  const grega = letraGrega(texto)
  if (grega) return [{ t: "letra", de, ate: de + grega[1].length, mostra: grega[0], estilo: "letra", nome: texto }, ...letras(grega[2], de + grega[1].length, "indice", texto).map((l) => (l.mostra === "_" ? { ...l, mostra: "" } : l))]
  if (!deUmaLetra(texto) || texto.includes(".") || /\s/.test(texto)) return letras(texto, de, comum, texto).map((l) => (l.mostra === "_" ? { ...l, mostra: "\u2002" } : l))
  return letras(texto, de, (_, i) => (i ? "indice" : "letra"), texto).map((l) => (l.mostra === "_" ? { ...l, mostra: "" } : l))
}
/** `m2`, `m^2` e `m²` aparecem iguais: o dois no alto. */
const daUnidade = (f: Pick<Ficha, "texto" | "de">): Letra[] =>
  letras(f.texto, f.de, (c, i) => (/[\d-]/.test(c) && i > 0 && /[\p{L}^\d-]/u.test(f.texto[i - 1]!) ? "alto" : "unidade")).map((l) => (l.mostra === "^" ? { ...l, mostra: "" } : l))

const fila = (papel: Papel, pecas: Peca[], de: number, ate: number, leve: boolean): Fila => ({ id: 0, papel, de, ate, pecas, leve, fundo: 0 })

/** O texto virado desenho. `escrevendo`: onde o cursor está, para a data pela metade não virar fração. */
export function montarBonita(texto: string, escrita: Escrita, escrevendo?: number): Bonita {
  if (soTexto(texto)) return numerar(texto, fila("linha", letras(texto, 0, /^\s*#/.test(texto) ? "titulo" : "texto"), 0, texto.length, false), texto.length)
  const comNome = NOME_ANTES.exec(texto), inicio = comNome ? texto.length - comNome[2]!.length : 0
  const antes: Peca[] = []
  if (comNome) {
    const nome = comNome[1]!, de = texto.indexOf(nome), igual = texto.indexOf("=")
    antes.push(...doNome(nome, de, "rotulo"), { t: "letra", de: igual, ate: igual + 1, mostra: "=", estilo: "op" })
  }
  const resto = texto.slice(inicio), sufixo = SUFIXO.exec(resto), meio = sufixo && sufixo.index > 0 ? resto.slice(0, sufixo.index) : resto, fim = inicio + meio.length
  const depois: Peca[] = []
  if (meio !== resto) {
    const m = /^(\s*)(\S+)(\s*)(\S*)$/.exec(resto.slice(meio.length))!, palavra = fim + m[1]!.length, unidade = palavra + m[2]!.length + m[3]!.length
    const vao = (de: number, ate: number): Letra[] => (ate > de ? [{ t: "letra", de, ate, mostra: "\u2005", estilo: "espaco" }] : [])
    depois.push(...vao(fim, palavra), { t: "letra", de: palavra, ate: palavra + m[2]!.length, mostra: m[2]!.startsWith("-") ? "→" : m[2]!, estilo: "texto" }, ...vao(palavra + m[2]!.length, unidade), ...daUnidade({ texto: m[4]!, de: unidade }))
  }
  return numerar(texto, fila("linha", [...antes, ...lerPecas(meio, escrita, inicio, escrevendo), ...depois], 0, texto.length, false), fim)
}

const DATA_PELA_METADE = /(?:^|[^\d/])(\d{1,2}\/\d{1,2}\/\d{0,3})$/
function lerPecas(texto: string, escrita: Escrita, desloca: number, escrevendo?: number): Peca[] {
  const fim = desloca + texto.length, ateAqui = escrevendo === undefined ? "" : texto.slice(0, Math.max(0, escrevendo - desloca))
  const metade = DATA_PELA_METADE.exec(ateAqui)?.[1]
  let fichas: Ficha[]
  if (metade) {
    const de = ateAqui.length - metade.length
    fichas = [...fichasDe(texto.slice(0, de), escrita, desloca), { tipo: "data", texto: metade, de: desloca + de, ate: desloca + de + metade.length }, ...fichasDe(texto.slice(ateAqui.length), escrita, desloca + ateAqui.length)]
  } else fichas = fichasDe(texto, escrita, desloca)
  let i = 0
  const op = (k: number) => { const f = fichas[k]; return f?.tipo === "op" ? f.texto : undefined }
  const semEspaco = (k: number, passo: 1 | -1) => { while (fichas[k]?.tipo === "espaco") k += passo; return k }
  const pular = () => { i = semEspaco(i, 1) }
  const comecaFator = (k: number) => { const f = fichas[k]; return !!f && (f.tipo !== "op" ? f.tipo !== "espaco" && f.tipo !== "solto" && f.tipo !== "unidade" : f.texto === "(") }
  const ehSinal = (k: number) => SINAIS.has(op(k) ?? "")
  /** Depois de um número, de um nome ou de ")", o menos é de tirar; antes, é do número. */
  const depoisDeValor = (k: number) => { const f = fichas[semEspaco(k - 1, -1)]; return !!f && (f.tipo !== "op" || [")", "%", "²", "³", "⁴"].includes(f.texto)) }
  const glifo = (k: number): Letra => {
    const f = fichas[k]!, vezes = VEZES.has(f.texto), numeros = vezes && ["num", "unidade"].includes(fichas[semEspaco(k - 1, -1)]?.tipo ?? "") && ["num", "moeda"].includes(fichas[semEspaco(k + 1, 1)]?.tipo ?? "")
    return { t: "letra", de: f.de, ate: f.ate, mostra: vezes ? (numeros ? "×" : "·") : GLIFOS[f.texto] ?? f.texto, estilo: f.tipo === "solto" ? "solto" : f.texto === ";" || f.texto === "," ? "separa" : f.texto === "%" || f.texto === ")" || (SINAIS.has(f.texto) && !depoisDeValor(k)) ? "sinal" : "op" }
  }
  const espaco = (k: number): Letra => ({ t: "letra", de: fichas[k]!.de, ate: fichas[k]!.ate, mostra: "\u2009", estilo: "espaco" })

  const grupo = (de: number): Grupo => {
    const abre = fichas[i++]!, pecas = linha(true), fecha = fichas[i]
    if (fecha) i++
    const ate = fecha ? fecha.de : fim
    return { t: "grupo", de, ate: fecha?.ate ?? fim, fechado: !!fecha, dentro: fila("dentro", pecas, abre.ate, ate, false) }
  }
  /** O que fica numa parte da fração ou no expoente: os parênteses em volta de tudo não aparecem. */
  const parte = (pecas: Peca[], papel: Papel, vazia: number): { f: Fila; ate: number } => {
    const [p] = pecas
    if (!p) return { f: fila(papel, [], vazia, vazia, true), ate: vazia }
    if (pecas.length === 1 && p.t === "grupo" && !p.barra) return { f: { ...p.dentro, papel }, ate: p.ate }
    const ate = pecas.at(-1)!.ate
    return { f: fila(papel, soFracao(pecas), p.de, ate, true), ate }
  }

  function valor(): Peca[] {
    const f = fichas[i]
    if (!f) return []
    if (f.tipo === "op") return [grupo(f.de)]
    i++
    if (f.tipo === "fn") {
      const id = funcaoPeloNome(f.texto)?.id
      pular()
      const g = grupo(f.de)
      if (id === "raiz") return [{ t: "raiz", de: f.de, ate: g.ate, dentro: g.dentro }]
      return id === "abs" ? [{ ...g, barra: true }] : [...letras(f.texto, f.de, "fn", f.texto), { ...g, de: g.dentro.de - 1, funcao: true }]
    }
    if (f.tipo === "moeda" || f.tipo === "num") {
      const saida: Peca[] = f.tipo === "moeda" ? letras(f.texto, f.de, "unidade") : letras(f.texto, f.de, "num")
      // "R$ 9,80/kg", "12 GPa" e "2 h 30 min" são um valor só.
      for (;;) {
        const k = semEspaco(i, 1), n = fichas[k], ultimo = fichas[i - 1]!.tipo
        const segue = n && (n.tipo === "unidade" || (n.tipo === "num" && (ultimo === "moeda" || (ultimo === "unidade" && fichas[semEspaco(k + 1, 1)]?.tipo === "unidade"))))
        if (!segue) return saida
        if (k > i) saida.push(espaco(i))
        saida.push(...(n.tipo === "unidade" ? daUnidade(n) : letras(n.texto, n.de, "num")))
        i = k + 1
      }
    }
    return f.tipo === "nome" ? doNome(f.texto, f.de, "nome") : letras(f.texto, f.de, f.tipo === "data" ? "num" : "texto")
  }
  /** Um valor com o que se prende a ele: o sinal antes, a porcentagem e o expoente depois. */
  function fator(): Peca[] {
    const pecas: Peca[] = []
    while (ehSinal(i)) { pecas.push({ ...glifo(i), estilo: "sinal" }); i++; pular() }
    if (!comecaFator(i)) return pecas
    pecas.push(...valor())
    while (op(i) === "%" || ALTOS[op(i) ?? ""]) { pecas.push(ALTOS[op(i)!] ? { ...glifo(i), mostra: String(ALTOS[op(i)!]), estilo: "alto" } : glifo(i)); i++ }
    const k = semEspaco(i, 1)
    if (op(k) !== "^") return pecas
    const chapeu = fichas[k]!
    i = k + 1
    const segue = semEspaco(i, 1), tem = comecaFator(segue) || ehSinal(segue)
    if (tem) i = segue
    const { f, ate } = parte(tem ? fator() : [], "expoente", chapeu.ate)
    pecas.push({ t: "expoente", de: chapeu.de, ate, dentro: f })
    return pecas
  }
  /** Valores multiplicados e divididos, da esquerda para a direita: o que vem antes da barra vai todo para cima. */
  function termo(): Peca[] {
    const sinais: Peca[] = []
    while (ehSinal(i)) { sinais.push({ ...glifo(i), estilo: "sinal" }); i++; pular() }
    let atual = comecaFator(i) ? fator() : []
    for (;;) {
      const k = semEspaco(i, 1), sinal = op(k)
      if (sinal && VEZES.has(sinal) && atual.length) {
        atual.push(glifo(k))
        i = k + 1
        const segue = semEspaco(i, 1)
        if (!comecaFator(segue) && !ehSinal(segue)) return [...sinais, ...atual]
        i = segue
        atual.push(...fator())
      } else if (sinal && DIVIDIR.has(sinal)) {
        const barra = fichas[k]!, cima = parte(atual, "cima", barra.de), de = atual[0]?.de ?? barra.de
        i = k + 1
        const segue = semEspaco(i, 1), tem = comecaFator(segue) || ehSinal(segue)
        if (tem) i = segue
        const baixo = parte(tem ? fator() : [], "baixo", barra.ate)
        atual = [{ t: "fracao", de, ate: baixo.ate, cima: cima.f, baixo: baixo.f }]
      } else return [...sinais, ...atual]
    }
  }
  function linha(dentro: boolean): Peca[] {
    const pecas: Peca[] = []
    while (i < fichas.length) {
      if (dentro && op(i) === ")") break
      if (fichas[i]!.tipo === "espaco") {
        const [a, b] = [fichas[i - 1], fichas[i + 1]]
        // O espaço em volta de um sinal já é do sinal.
        if (a && b && a.tipo !== "op" && b.tipo !== "op") pecas.push(espaco(i))
        i++
      } else if (comecaFator(i) || (ehSinal(i) && !depoisDeValor(i)) || DIVIDIR.has(op(i) ?? "")) pecas.push(...termo())
      else if (fichas[i]!.tipo === "unidade") pecas.push(...daUnidade(fichas[i++]!))
      else pecas.push(glifo(i++))
    }
    return soFracao(pecas)
  }
  return linha(false)
}
/** `5 * (a/b)`: a fração sozinha entre parênteses já se lê sem eles. */
const soFracao = (pecas: Peca[]): Peca[] => pecas.map((p, k) =>
  (p.t === "grupo" && p.fechado && !p.barra && !p.funcao && p.dentro.pecas.length === 1 && p.dentro.pecas[0]!.t === "fracao" && pecas[k + 1]?.t !== "expoente" ? { ...p, oculto: true } : p))

/** Ainda há um lugar vazio na conta: embaixo da barra, no expoente, dentro da raiz. */
export const faltaPreencher = (texto: string, escrita: Escrita) => montarBonita(texto, escrita).filas.some((f) => f.papel !== "linha" && !f.pecas.length && !(f.peca?.t === "grupo" && f.peca.funcao))

export const filasDa = (p: Peca): Fila[] => (p.t === "letra" ? [] : p.t === "fracao" ? [p.cima, p.baixo] : [p.dentro])
function numerar(texto: string, linha: Fila, fim: number): Bonita {
  const filas: Fila[] = []
  const passar = (f: Fila, fundo: number, dona?: Fila, peca?: Estrutura) => {
    f.id = filas.length
    f.fundo = fundo
    if (dona) f.dona = dona
    if (peca) f.peca = peca
    filas.push(f)
    for (const p of f.pecas) if (p.t !== "letra") for (const d of filasDa(p)) passar(d, fundo + 1, f, p)
  }
  passar(linha, 0)
  return { texto, linha, filas, fim }
}

// ------------------------------------------------------------------------------------------ o cursor

/** O cursor: onde ele está no texto e em que parte do desenho, quando o mesmo lugar do texto é de mais de uma. */
export interface Caneta {
  texto: string
  de: number
  ate: number
  /** 0 é a parte mais de dentro; 1, a de fora dela… */
  nivel: number
  /** Chegou aqui digitando: um sinal sai da fração, como no Excel. Chegando pelas setas ou pelo clique, fica nela. */
  digitando: boolean
  /** A raiz acabou de se abrir sozinha: o "(" que vem por hábito não conta. */
  engolir?: boolean
}
export const canetaEm = (texto: string, onde = texto.length, nivel = 0): Caneta => ({ texto, de: onde, ate: onde, nivel, digitando: false })

const paradas = (f: Fila) => new Set([f.de, f.ate, ...f.pecas.flatMap((p) => [p.de, p.ate])])
/** As partes em que o cursor pode estar neste lugar do texto, da mais de dentro para a de fora. */
export const filasEm = (b: Bonita, onde: number): Fila[] => b.filas.filter((f) => paradas(f).has(onde)).sort((x, y) => y.fundo - x.fundo)
/** Um lugar entre um parêntese escondido e a barra não existe no desenho: vai para o vizinho. */
export function arrumarLugar(b: Bonita, onde: number, passo: 1 | -1): number {
  let k = Math.min(Math.max(onde, 0), b.texto.length)
  while (k > 0 && k < b.texto.length && !filasEm(b, k).length) k += passo
  return k
}
export function filaDaCaneta(b: Bonita, c: Pick<Caneta, "de" | "nivel">): Fila {
  const onde = filasEm(b, arrumarLugar(b, c.de, 1))
  return onde[Math.min(c.nivel, onde.length - 1)] ?? b.linha
}
/** Aponta para um lugar de uma parte certa. */
export function irPara(b: Bonita, f: Fila, onde: number): Caneta {
  return { texto: b.texto, de: onde, ate: onde, nivel: Math.max(0, filasEm(b, onde).findIndex((x) => x.id === f.id)), digitando: false }
}
const anterior = (f: Fila, onde: number) => f.pecas.findLast((p) => p.ate <= onde)
const seguinte = (f: Fila, onde: number) => f.pecas.find((p) => p.de >= onde)
/** A primeira e a última parte de uma estrutura, entrando direto pelos parênteses que não aparecem. */
const primeiraDe = (p: Estrutura): Fila => (p.t === "fracao" ? p.cima : p.t === "grupo" && p.oculto ? primeiraDe(p.dentro.pecas[0] as Estrutura) : p.dentro)
const ultimaDe = (p: Estrutura): Fila => (p.t === "fracao" ? p.baixo : p.t === "grupo" && p.oculto ? ultimaDe(p.dentro.pecas[0] as Estrutura) : p.dentro)
/** Para fora de uma parte, do lado pedido. */
function fora(b: Bonita, f: Fila, lado: "de" | "ate"): Caneta {
  let { peca, dona } = f
  while (dona?.dona && dona.peca?.t === "grupo" && dona.peca.oculto) ({ peca, dona } = dona)
  return irPara(b, dona!, peca![lado])
}

export type Direcao = "esquerda" | "direita" | "cima" | "baixo" | "proxima" | "volta"
/** Um passo do cursor pelo desenho. `null` quando não há para onde ir nesta linha. */
export function andar(c: Caneta, para: Direcao, escrita: Escrita): Caneta | null {
  const b = montarBonita(c.texto, escrita, c.digitando ? c.de : undefined), f = filaDaCaneta(b, c), onde = arrumarLugar(b, c.de, 1), { peca, dona } = f
  if (para === "direita") {
    const p = seguinte(f, onde)
    if (p) return p.t === "letra" ? irPara(b, f, p.ate) : irPara(b, primeiraDe(p), primeiraDe(p).de)
    if (!peca || !dona) return null
    return peca.t === "fracao" && f.papel === "cima" ? irPara(b, peca.baixo, peca.baixo.de) : fora(b, f, "ate")
  }
  if (para === "esquerda") {
    const p = anterior(f, onde)
    if (p) return p.t === "letra" ? irPara(b, f, p.de) : irPara(b, ultimaDe(p), ultimaDe(p).ate)
    if (!peca || !dona) return null
    return peca.t === "fracao" && f.papel === "baixo" ? irPara(b, peca.cima, peca.cima.ate) : fora(b, f, "de")
  }
  if (para === "proxima" || para === "volta") {
    if (!peca || !dona) return null
    if (peca.t === "fracao" && f.papel === (para === "proxima" ? "cima" : "baixo")) return para === "proxima" ? irPara(b, peca.baixo, peca.baixo.ate) : irPara(b, peca.cima, peca.cima.ate)
    return fora(b, f, para === "proxima" ? "ate" : "de")
  }
  // Para cima e para baixo: a outra parte da fração em que se está, ou a estrutura encostada no cursor.
  for (let x: Fila | undefined = f; x; x = x.dona) {
    if (x.peca?.t === "fracao" && x.papel === (para === "cima" ? "baixo" : "cima")) { const alvo = para === "cima" ? x.peca.cima : x.peca.baixo; return irPara(b, alvo, alvo.ate) }
    if (x.peca?.t === "expoente" && para === "baixo") return irPara(b, x.dona!, x.peca.de)
  }
  const [a, s] = [anterior(f, onde), seguinte(f, onde)], junto = a && a.t !== "letra" && a.ate === onde ? a : s && s.t !== "letra" && s.de === onde ? s : null
  const colada = junto?.t === "grupo" && junto.oculto ? (junto.dentro.pecas[0] as Estrutura) : junto
  if (colada?.t === "fracao") { const alvo = para === "cima" ? colada.cima : colada.baixo; return irPara(b, alvo, junto === a ? alvo.ate : alvo.de) }
  if (colada?.t === "expoente" && para === "cima") return irPara(b, colada.dentro, colada === a ? colada.dentro.ate : colada.dentro.de)
  return null
}

/** A seleção sempre pega peças inteiras de uma mesma parte: metade de uma fração não se copia nem se apaga. */
export function arrumarSelecao(b: Bonita, x: number, y: number): [number, number] {
  const [de, ate] = [Math.min(x, y), Math.max(x, y)]
  if (de === ate) return [de, ate]
  const f = b.filas.filter((q) => q.de <= de && q.ate >= ate).sort((p, q) => q.fundo - p.fundo)[0] ?? b.linha
  const pegas = f.pecas.filter((p) => p.ate > de && p.de < ate)
  return pegas.length ? [Math.min(de, pegas[0]!.de), Math.max(ate, pegas.at(-1)!.ate)] : [de, ate]
}

// ------------------------------------------------------------------------------------------ escrever

const SAEM = /[-+*×·−/÷=<>;&]/
const estrutura = (p: Peca | undefined): p is Estrutura => !!p && p.t !== "letra"
const vazia = (f: Fila) => !f.pecas.length
/** Um valor pronto (número, nome, fração, parênteses): o que se escreve colado nele multiplica. */
const ehValor = (p: Peca | undefined) => !!p && (p.t !== "letra" || !["op", "sinal", "separa", "texto", "espaco", "rotulo", "solto"].includes(p.estilo) || p.mostra === "%")
const novo = (texto: string, onde: number, extra: Partial<Caneta> = {}): Caneta => ({ texto, de: onde, ate: onde, nivel: 0, digitando: true, ...extra })
/** Quem foi até uma parte sem parênteses para pôr um sinal nela quer ficar nela: os parênteses entram no texto. */
const fechar = (texto: string, f: Fila) => `${texto.slice(0, f.de)}(${texto.slice(f.de, f.ate)})${texto.slice(f.ate)}`

/** O que se digitou ou colou, no lugar do que estava selecionado. */
export function digitar(c: Caneta, texto: string, escrita: Escrita): Caneta {
  const [antes, depois] = [c.texto.slice(0, c.de), c.texto.slice(c.ate)], pegado = c.texto.slice(c.de, c.ate)
  if (soTexto(c.texto)) return novo(antes + texto + depois, antes.length + texto.length)
  if (pegado) {
    if (texto === "/" || texto === "^") return novo(`${antes}(${pegado})${texto}()${depois}`, antes.length + pegado.length + 4)
    if (texto === "(") return novo(`${antes}(${pegado})${depois}`, antes.length + pegado.length + 2)
    c = { ...c, texto: antes + depois, ate: c.de }
  }
  const varios = [...texto]
  // Duas de uma vez é a tecla de acento (^ e 2); mais do que isso foi colado.
  return varios.length > 2 ? colar(c, texto, escrita) : varios.reduce((x, letra) => umaLetra(x, letra, escrita), c)
}
function colar(c: Caneta, texto: string, escrita: Escrita): Caneta {
  const b = montarBonita(c.texto, escrita), f = filaDaCaneta(b, c), dentro = f.leve && !c.digitando && SAEM.test(texto)
  const base = dentro ? fechar(c.texto, f) : c.texto, onde = c.de + (dentro ? 1 : 0), limpo = texto.replace(/\s*\r?\n\s*/g, " ")
  return novo(base.slice(0, onde) + limpo + base.slice(onde), onde + limpo.length)
}

function umaLetra(c: Caneta, letra: string, escrita: Escrita): Caneta {
  const { texto } = c, b = montarBonita(texto, escrita, c.digitando ? c.de : undefined), f = filaDaCaneta(b, c), onde = arrumarLugar(b, c.de, 1)
  const por = (o: string, cursor = o.length, extra: Partial<Caneta> = {}) => novo(texto.slice(0, onde) + o + texto.slice(onde), onde + cursor, extra)
  if (soTexto(texto + letra) || onde > b.fim || (b.linha.pecas.some((p) => p.t === "letra" && p.estilo === "rotulo") && onde <= texto.indexOf("="))) return por(letra)
  if (f.leve && !c.digitando && SAEM.test(letra) && !(vazia(f) && SINAIS.has(letra)) && !(f.papel === "cima" && VEZES.has(letra))) {
    return umaLetra({ ...c, texto: fechar(texto, f), de: onde + 1, ate: onde + 1, nivel: 0 }, letra, escrita)
  }
  const a = anterior(f, onde), s = seguinte(f, onde), colada = a?.ate === onde ? a : undefined
  if (letra === ")") {
    let g: Fila | undefined = f
    while (g && (g.leve || g.papel === "linha")) g = g.dona
    if (!g) return c
    if (texto[g.ate] !== ")") return por(")")
    // No fim, só passa por cima do que já está lá; no meio, o parêntese vem fechar aqui.
    return texto.slice(onde, g.ate).trim() ? novo(`${texto.slice(0, onde)})${texto.slice(onde, g.ate)}${texto.slice(g.ate + 1)}`, onde + 1) : novo(texto, g.ate + 1)
  }
  if (letra === "(") {
    if (c.engolir) return { ...c, engolir: false }
    const vezes = ehValor(colada) && !(colada?.t === "letra" && ["letra", "indice", "nome", "fn"].includes(colada.estilo)) ? "*" : ""
    if (s && s.de === onde && (s.t !== "letra" || !["op", "sinal", "separa"].includes(s.estilo)) && !vezes) {
      const fim = Math.min(f.ate, f.papel === "linha" ? b.fim : f.ate)
      return novo(`${texto.slice(0, onde)}(${texto.slice(onde, fim)})${texto.slice(fim)}`, onde + 1, { digitando: false })
    }
    return por(`${vezes}()`, vezes.length + 1)
  }
  if (letra === "/" || letra === "÷") return s ? por("/()", 2) : por("/")
  if (letra === "^") return s ? por("^()", 2) : por("^")
  if (letra === "*" && texto[onde - 1] === "*") return novo(`${texto.slice(0, onde - 1)}^${s ? "()" : ""}${texto.slice(onde)}`, onde + (s ? 1 : 0))
  if (letra === "√") { const nome = `${ehValor(colada) ? "*" : ""}${escrita === "en" ? "sqrt" : "raiz"}(`; return por(`${nome})`, nome.length) }
  if (/[\p{L}\p{Nd}_"π]/u.test(letra)) {
    // Encostado numa fração, numa raiz ou num parêntese, o que se escreve multiplica.
    const vezes = estrutura(colada) ? "*" : ""
    if (/\p{Nd}/u.test(letra) && s && s.de === onde && estrutura(s) && !vezes) return por(`${letra}*`, 1)
    const depois = por(vezes + letra), palavra = /(?:^|[^\p{L}\p{Nd}_.])([\p{L}_][\p{L}\p{Nd}_.]*)$/u.exec(depois.texto.slice(0, depois.de))
    // "raiz" inteiro, no lugar de um valor, já abre a raiz.
    if (palavra && /^(?:raiz|sqrt)$/i.test(palavra[1]!) && !/^[\p{L}\p{Nd}_.(]/u.test(depois.texto.slice(depois.de)) && !/[\p{L}\p{Nd})"]\s+$/u.test(depois.texto.slice(0, depois.de - palavra[1]!.length))) {
      return novo(`${depois.texto.slice(0, depois.de)}()${depois.texto.slice(depois.de)}`, depois.de + 1, { engolir: true })
    }
    return depois
  }
  return por(letra)
}

/** A tecla de apagar: o que está antes do cursor (ou depois, com Delete). */
export function apagar(c: Caneta, lado: "antes" | "depois", escrita: Escrita): Caneta {
  const { texto } = c
  if (c.de !== c.ate) return novo(texto.slice(0, c.de) + texto.slice(c.ate), c.de)
  const b = montarBonita(texto, escrita, c.digitando ? c.de : undefined), f = filaDaCaneta(b, c), onde = arrumarLugar(b, c.de, 1), { peca, dona } = f
  const p = lado === "antes" ? anterior(f, onde) : seguinte(f, onde)
  if (p?.t === "letra") return { ...novo(texto.slice(0, p.de) + texto.slice(p.ate), p.de), digitando: c.digitando }
  // Encostado numa estrutura, entra nela: dali se apaga letra por letra.
  if (p) return lado === "antes" ? irPara(b, ultimaDe(p), ultimaDe(p).ate) : irPara(b, primeiraDe(p), primeiraDe(p).de)
  if (!peca || !dona) return c
  if (lado === "depois") return vazia(f) ? desfazer(c, b, f) : andar({ ...c, digitando: false }, "direita", escrita) ?? c
  return desfazer(c, b, f)
}
/** Apagar no começo de uma parte: a vazia desaparece, a raiz e os parênteses soltam o que têm dentro. */
function desfazer(c: Caneta, b: Bonita, f: Fila): Caneta {
  const { texto } = c, { peca, dona } = f
  if (!peca || !dona) return c
  const sem = (de: number, ate: number, onde = de) => novo(texto.slice(0, de) + texto.slice(ate), onde, { digitando: false })
  if (peca.t === "fracao") {
    if (f.papel === "baixo") return vazia(f) ? sem(peca.cima.leve ? peca.cima.ate : peca.cima.ate + 1, peca.ate) : irPara(b, peca.cima, peca.cima.ate)
    const inteira = dona.peca?.t === "grupo" && dona.peca.oculto ? dona.peca : peca
    return vazia(peca.cima) && vazia(peca.baixo) ? sem(inteira.de, inteira.ate) : fora(b, f, "de")
  }
  if (peca.t === "expoente") return vazia(f) ? sem(peca.de, peca.ate) : irPara(b, dona, peca.de)
  if (vazia(f)) return sem(peca.de, peca.ate)
  // A raiz de uma soma, sem a raiz, continua sendo a soma inteira: ficam os parênteses.
  const some = peca.t === "grupo" && !peca.barra, dentro = texto.slice(f.de, f.ate), fica = !some && SAEM.test(dentro)
  return novo(texto.slice(0, peca.de) + (fica ? `(${dentro})` : dentro) + texto.slice(peca.ate), peca.de + (fica ? 1 : 0), { digitando: false })
}

export type Modelo = "fracao" | "quadrado" | "expoente" | "raiz" | "parenteses" | "modulo"
/** Os botões: põem a forma com o cursor onde se escreve. Com algo selecionado, ela o envolve. */
export function porModelo(c: Caneta, modelo: Modelo, escrita: Escrita): Caneta {
  if (soTexto(c.texto)) return c
  const raiz = escrita === "en" ? "sqrt" : "raiz", pegado = c.texto.slice(c.de, c.ate), antes = c.texto.slice(0, c.de), depois = c.texto.slice(c.ate)
  if (pegado) {
    const simples = /^[\p{L}\p{Nd}_.,]+$/u.test(pegado) ? pegado : `(${pegado})`
    const [texto, onde] = ({
      fracao: [`(${pegado})/()`, pegado.length + 4], quadrado: [`${simples}^2`, simples.length + 2], expoente: [`${simples}^()`, simples.length + 2],
      raiz: [`${raiz}(${pegado})`, raiz.length + pegado.length + 2], parenteses: [`(${pegado})`, pegado.length + 2], modulo: [`abs(${pegado})`, pegado.length + 5],
    } satisfies Record<Modelo, [string, number]>)[modelo]
    return novo(antes + texto + depois, antes.length + onde, { nivel: modelo === "quadrado" ? 1 : 0, digitando: false })
  }
  const b = montarBonita(c.texto, escrita, c.digitando ? c.de : undefined)
  let { texto } = c, f = filaDaCaneta(b, c), onde = arrumarLugar(b, c.de, 1)
  const a = anterior(f, onde), valorAntes = !!a && a.ate === onde && ehValor(a), eleva = modelo === "quadrado" || modelo === "expoente"
  // Quem clica no botão com o cursor numa parte sem parênteses quer a forma dentro dela.
  if (f.leve && !vazia(f) && !(valorAntes && eleva)) { texto = fechar(texto, f); onde += 1; f = filaDaCaneta(montarBonita(texto, escrita), { de: onde, nivel: 0 }) }
  const s = seguinte(f, onde), segue = s?.de === onde && ehValor(s) ? "*" : ""
  const por = (o: string, cursor: number, extra: Partial<Caneta> = {}) => novo(texto.slice(0, onde) + o + texto.slice(onde), onde + cursor, { digitando: false, ...extra })
  const vezes = valorAntes ? "*" : ""
  switch (modelo) {
    case "fracao":
      // Com um valor antes, ele vai para cima; com um sinal, a fração nasce vazia ao lado dele.
      if (valorAntes) return por("/()", 2)
      return a?.t === "letra" && ["·", "×"].includes(a.mostra) ? por(`(()/())${segue}`, 2) : por(`()/()${segue}`, 1)
    case "quadrado": return valorAntes ? por("^2", 2, { nivel: 1, digitando: c.digitando }) : por(`()^2${segue}`, 1)
    case "expoente": return valorAntes ? por("^()", 2) : por(`()^()${segue}`, 1)
    case "raiz": return por(`${vezes}${raiz}()${segue}`, vezes.length + raiz.length + 1)
    case "parenteses": return por(`${vezes}()${segue}`, vezes.length + 1)
    case "modulo": return por(`${vezes}abs()${segue}`, vezes.length + 4)
  }
}
/** Põe um texto pronto (um nome, uma função, um símbolo) no lugar do cursor; "()" deixa o cursor dentro. */
export function inserir(c: Caneta, texto: string, escrita: Escrita, desde = c.de): Caneta {
  const base = { ...c, texto: c.texto.slice(0, desde) + c.texto.slice(c.ate), de: desde, ate: desde }, b = montarBonita(base.texto, escrita), f = filaDaCaneta(b, base), a = anterior(f, desde)
  const vezes = a && a.ate === desde && /^[\p{L}\p{Nd}_π(]/u.test(texto) && (a.t !== "letra" || ["num", "letra", "indice", "nome", "unidade", "alto"].includes(a.estilo)) ? "*" : "", todo = vezes + texto
  return novo(base.texto.slice(0, desde) + todo + base.texto.slice(desde), desde + todo.length - (texto.endsWith("()") ? 1 : 0))
}
