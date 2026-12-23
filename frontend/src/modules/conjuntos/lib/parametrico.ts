/**
 * O desenho paramétrico de Estruturas: posições presas "a tanta distância de tal lugar" e a repetição
 * de um pedaço do desenho N vezes.
 *
 * Âncora: a carga numa peça (e o nó ligado no meio de uma peça, em T) guarda de onde se mede (início,
 * fim, meio ou % do comprimento) e a distância. Quando a peça muda de tamanho (arrastando um nó, pela
 * medida digitada ou por uma variável do projeto), `ajustarParametros` refaz o s de cada carga e a
 * posição de cada nó preso; quando é a própria carga ou o nó que se move, a distância acompanha.
 *
 * Repetição: `repetirSelecao` copia peças (com nós, apoios e cargas) ou só cargas ao longo da peça,
 * N vezes, com um passo. Nós que caem em cima de outros se juntam (vigas contínuas, treliças).
 */
import { lerConta, nomesDaConta, textoDoValor, type VinculoDeVariavel } from "@/lib/variaveis"

import {
  comprimento, novoId, noPorId, pecasDoNo, todosOsIds, type Ancora, type AncoraNaPeca, type Carga, type DeOnde, type Distribuida,
  type No, type Peca, type Portico,
} from "./portico"

export const NOME_DE_ONDE: Record<DeOnde, string> = {
  inicio: "do início", fim: "do fim", meio: "do meio", proporcao: "em % do comprimento",
}
export const unidadeDaAncora = (de: DeOnde) => (de === "proporcao" ? "%" : "mm")

const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const limitar = (s: number, l: number) => Math.min(Math.max(s, 0), l)

/** O s (mm a partir do início) que a âncora dá numa peça de comprimento l. */
export function sDaAncora(a: Ancora, l: number): number {
  const s = a.de === "inicio" ? a.d : a.de === "fim" ? l - a.d : a.de === "meio" ? l / 2 + a.d : (l * a.d) / 100
  return r6(limitar(s, l))
}

/** A âncora (medida de `de`) que põe a carga no s de agora. */
export function ancoraDoS(de: DeOnde, s: number, l: number): Ancora {
  const d = de === "inicio" ? s : de === "fim" ? l - s : de === "meio" ? s - l / 2 : l > 0 ? (100 * s) / l : 0
  return { de, d: r6(d) }
}

const mesma = (a?: Ancora | null, b?: Ancora | null) =>
  (!a && !b) || (!!a && !!b && a.de === b.de && Math.abs(a.d - b.d) < 1e-9)

/** Folga para o nó continuar "sobre a peça" depois de arrastado (mm). */
const TOL_PRESO = 0.5

type Ponto = { x: number; y: number }

function pontasDe(nos: ReadonlyMap<string, Ponto>, peca: Peca): [Ponto, Ponto] | null {
  const a = nos.get(peca.no_i), b = nos.get(peca.no_j)
  return a && b ? [a, b] : null
}

const mudou = (u: [Ponto, Ponto] | null, v: [Ponto, Ponto] | null) =>
  !u || !v || Math.abs(u[0].x - v[0].x) > 1e-9 || Math.abs(u[0].y - v[0].y) > 1e-9 || Math.abs(u[1].x - v[1].x) > 1e-9 || Math.abs(u[1].y - v[1].y) > 1e-9

/**
 * Depois de uma mudança (`antes` → `novo`): os nós em T ganham a âncora que falta, os nós presos
 * acompanham a peça e as cargas presas refazem o s (ou a distância, se foi a carga que andou).
 * Sem `antes` só confere o que está gravado.
 */
export function ajustarParametros(antes: Portico | null | undefined, novo: Portico): Portico {
  return ajustarCargas(antes, ajustarNos(antes, novo))
}

function ajustarNos(antes: Portico | null | undefined, novo: Portico): Portico {
  const pecas = new Map((novo.pecas ?? []).map((pc) => [pc.id, pc]))
  const nosAntes = new Map((antes?.nos ?? []).map((n) => [n.id, n]))
  const pecasAntes = new Map((antes?.pecas ?? []).map((pc) => [pc.id, pc]))
  const atuais = new Map<string, No>((novo.nos ?? []).map((n) => [n.id, n]))
  let alterado = false
  const trocar = (n: No) => { atuais.set(n.id, n); alterado = true }

  // O nó que caiu no meio de uma peça (ligação em T) fica preso a ela, medido do início.
  for (const n of novo.nos ?? []) {
    if (n.sobre) continue
    const meio = pecasDoNo(novo, n.id).find((x) => x.onde === "meio")
    if (meio) trocar({ ...n, sobre: { peca: meio.peca.id, ...ancoraDoS("inicio", meio.s, comprimento(novo, meio.peca)) } })
  }

  // Das peças de base para os nós que dependem delas (um nó preso a uma peça que pende de outro nó preso).
  const ordem: string[] = []
  const visto = new Set<string>()
  const visitar = (id: string, pilha: Set<string>) => {
    if (visto.has(id) || pilha.has(id)) return
    const sobre = atuais.get(id)?.sobre
    const pc = sobre ? pecas.get(sobre.peca) : undefined
    if (pc) {
      pilha.add(id)
      visitar(pc.no_i, pilha)
      visitar(pc.no_j, pilha)
      pilha.delete(id)
    }
    visto.add(id)
    ordem.push(id)
  }
  for (const n of novo.nos ?? []) visitar(n.id, new Set())

  for (const id of ordem) {
    const n = atuais.get(id)!
    const sobre = n.sobre
    if (!sobre) continue
    const pc = pecas.get(sobre.peca)
    const pontas = pc && pc.no_i !== id && pc.no_j !== id ? pontasDe(atuais, pc) : null
    if (!pc || !pontas) { trocar({ ...n, sobre: null }); continue }
    const [a, b] = pontas
    const l = Math.hypot(b.x - a.x, b.y - a.y)
    if (l < 1e-9) continue
    const n0 = nosAntes.get(id)
    const andouSozinho = !!n0 && (Math.abs(n0.x - n.x) > 1e-9 || Math.abs(n0.y - n.y) > 1e-9)
    if (andouSozinho) {
      // O nó foi movido: se ainda está sobre a peça, a distância acompanha; fora dela, solta.
      const c = (b.x - a.x) / l, sn = (b.y - a.y) / l
      const s = (n.x - a.x) * c + (n.y - a.y) * sn
      const fora = Math.abs(-(n.x - a.x) * sn + (n.y - a.y) * c)
      if (fora <= TOL_PRESO && s > 1e-6 && s < l - 1e-6) {
        const nova: AncoraNaPeca = { peca: pc.id, ...ancoraDoS(sobre.de, s, l) }
        if (!mesma(nova, sobre)) trocar({ ...n, sobre: nova })
      } else trocar({ ...n, sobre: null })
      continue
    }
    const pecaAntes = pecasAntes.get(pc.id)
    const antesDela = pecaAntes ? pontasDe(nosAntes, pecaAntes) : null
    if (!n0 || mudou(antesDela, pontas) || !mesma(n0.sobre, sobre) || n0.sobre?.peca !== sobre.peca) {
      const s = sDaAncora(sobre, l)
      const x = r6(a.x + ((b.x - a.x) / l) * s), y = r6(a.y + ((b.y - a.y) / l) * s)
      if (Math.abs(x - n.x) > 1e-9 || Math.abs(y - n.y) > 1e-9) trocar({ ...n, x, y })
    }
  }
  return alterado ? { ...novo, nos: (novo.nos ?? []).map((n) => atuais.get(n.id) ?? n) } : novo
}

function ajustarCargas(antes: Portico | null | undefined, p: Portico): Portico {
  const cargasAntes = new Map((antes?.cargas ?? []).map((c) => [c.id, c]))
  const pecas = new Map((p.pecas ?? []).map((pc) => [pc.id, pc]))
  const pecasAntes = new Map((antes?.pecas ?? []).map((pc) => [pc.id, pc]))
  const comprimentoAntes = (id: string) => {
    const pc = pecasAntes.get(id)
    return antes && pc && noPorId(antes, pc.no_i) && noPorId(antes, pc.no_j) ? comprimento(antes, pc) : null
  }
  let alterado = false
  /** Um campo de posição (s, a ou b) com a âncora dele. */
  const posicao = (valor: number, ancora: Ancora, l: number, valorAntes: number | null, ancoraAntes: Ancora | null | undefined, l0: number | null) => {
    if (valorAntes === null || l0 === null || !mesma(ancoraAntes, ancora) || Math.abs(l - l0) > 1e-9) {
      const s = sDaAncora(ancora, l)
      return Math.abs(s - valor) > 1e-9 ? { valor: s, ancora } : null
    }
    if (Math.abs(valorAntes - valor) > 1e-9) {
      const nova = ancoraDoS(ancora.de, limitar(valor, l), l)
      return mesma(nova, ancora) ? null : { valor, ancora: nova }
    }
    return null
  }
  const cargas = (p.cargas ?? []).map((c): Carga => {
    if (!c.peca) return c
    const pc = pecas.get(c.peca)
    if (!pc || !noPorId(p, pc.no_i) || !noPorId(p, pc.no_j)) return c
    const l = comprimento(p, pc)
    const c0 = cargasAntes.get(c.id)
    const l0 = c0 && c0.peca === c.peca ? comprimentoAntes(c.peca) : null
    if (c.tipo === "distribuida") {
      const d0 = c0?.tipo === "distribuida" ? c0 : null
      let q: Distribuida = c
      if (q.ancora_a) {
        const r = posicao(q.a ?? 0, q.ancora_a, l, d0 ? d0.a ?? 0 : null, d0?.ancora_a, l0)
        if (r) q = { ...q, a: r.valor, ancora_a: r.ancora }
      }
      if (q.ancora_b && q.b == null) q = { ...q, ancora_b: null }
      else if (q.ancora_b) {
        const r = posicao(q.b ?? l, q.ancora_b, l, d0 ? d0.b ?? l0 : null, d0?.ancora_b, l0)
        if (r) q = { ...q, b: r.valor, ancora_b: r.ancora }
      }
      if (q !== c) alterado = true
      return q
    }
    if (!c.ancora) return c
    const antiga = c0 && c0.tipo !== "distribuida" ? c0 : null
    const r = posicao(c.s ?? 0, c.ancora, l, antiga ? antiga.s ?? 0 : null, antiga?.ancora, l0)
    if (!r) return c
    alterado = true
    return { ...c, s: r.valor, ancora: r.ancora }
  })
  return alterado ? { ...p, cargas } : p
}

// ------------------------------------------------------------------ repetir

export type Direcao = "direita" | "esquerda" | "cima" | "baixo" | "fim" | "inicio"
export const NOME_DA_DIRECAO: Record<Direcao, string> = {
  direita: "para a direita", esquerda: "para a esquerda", cima: "para cima", baixo: "para baixo",
  fim: "para o fim da peça", inicio: "para o início da peça",
}
export const SETA_DA_DIRECAO: Record<Direcao, string> = { direita: "→", esquerda: "←", cima: "↑", baixo: "↓", fim: "→ fim", inicio: "← início" }

export interface Padrao { vezes: number; passo: string | null; direcao: Direcao | null }

const PALAVRAS_DA_DIRECAO: [RegExp, Direcao][] = [
  [/para o fim( da peça)?|ao fim/, "fim"], [/para o in[ií]cio( da peça)?|ao in[ií]cio/, "inicio"],
  [/→|(para a |à |a )?direita/, "direita"], [/←|(para a |à |a )?esquerda/, "esquerda"],
  [/↑|para cima|acima|(?<![a-z])cima/, "cima"], [/↓|para baixo|abaixo|(?<![a-z])baixo/, "baixo"],
]

/**
 * "3", "3x", "3 vezes", "3 vezes a cada 2000", "3x 2 m →", "4 vezes a cada =vao para cima": quantas
 * cópias, o passo (texto, para a conta) e a direção. O que falta fica null (o painel completa).
 */
export function lerPadrao(texto: string): Padrao | { erro: string } {
  let resto = texto.trim().toLowerCase()
  if (!resto) return { erro: "Digite quantas vezes: 3, 3x ou 3 vezes." }
  let direcao: Direcao | null = null
  for (const [re, d] of PALAVRAS_DA_DIRECAO) {
    if (re.test(resto)) { direcao = d; resto = resto.replace(re, " ").trim(); break }
  }
  const m = /^(\d+)\s*(?:x|×|vezes|vez|c[oó]pias?)?(?![\p{L}\d])\s*(.*)$/u.exec(resto)
  if (!m) return { erro: "Comece pelo número de vezes: 3, 3x ou 3 vezes." }
  const vezes = Number(m[1])
  if (vezes < 1) return { erro: "Repita ao menos 1 vez." }
  if (vezes > 200) return { erro: "Até 200 vezes de uma vez." }
  const passo = m[2]!.replace(/^(?:,|;|:|a cada|cada|com passo( de)?|passo( de)?|de|com|espaçad[oa]s?( de)?)\s*/, "").trim()
  return { vezes, passo: passo || null, direcao }
}

/** O passo tem variável do projeto ("=vao", "vao/2")? Então as cópias ficam ligadas a ela. */
export function contaComVariavel(texto: string | null): string | null {
  if (!texto) return null
  const t = texto.trim().replace(/^=\s*/, "")
  try {
    return nomesDaConta(lerConta(t)).size ? t : null
  } catch {
    return null
  }
}

/** Só cargas sobre peças: a repetição anda ao longo da peça. */
export function soCargasNaPeca(p: Portico, ids: readonly string[]): boolean {
  const s = new Set(ids)
  const cargas = (p.cargas ?? []).filter((c) => s.has(c.id))
  return cargas.length > 0 && cargas.length === s.size && cargas.every((c) => !!c.peca)
}

/** Passo natural: a largura (ou a altura) do que se escolheu, para as cópias ficarem lado a lado. */
export function passoNatural(p: Portico, ids: readonly string[], direcao: Direcao): number | null {
  const s = new Set(ids)
  const nos = new Set<string>()
  for (const pc of p.pecas ?? []) if (s.has(pc.id)) { nos.add(pc.no_i); nos.add(pc.no_j) }
  for (const n of p.nos ?? []) if (s.has(n.id)) nos.add(n.id)
  const pts = (p.nos ?? []).filter((n) => nos.has(n.id))
  if (!pts.length) return null
  const vals = direcao === "cima" || direcao === "baixo" ? pts.map((n) => n.y) : pts.map((n) => n.x)
  const ext = Math.max(...vals) - Math.min(...vals)
  return ext > 1e-6 ? r6(ext) : null
}

export interface Repeticao {
  portico: Portico
  /** Os itens novos (para a seleção e a prévia). */
  novos: string[]
  /** Por cópia (k = 1…n): o id original → o id que ficou no lugar (novo ou o que já estava lá). */
  mapas: Map<string, string>[]
}

const TOL_DE_JUNTAR = 0.5 // mm

/**
 * Repete o escolhido `vezes` vezes, a cada `passo` mm na `direcao`. Peças vão com os nós (os que caem
 * sobre um nó existente se juntam a ele), os apoios (onde ainda não há apoio), as bases e as cargas delas.
 * Só cargas numa peça: andam ao longo da peça e param no fim dela.
 */
export function repetirSelecao(p: Portico, ids: readonly string[], vezes: number, passo: number, direcao: Direcao): Repeticao {
  if (soCargasNaPeca(p, ids)) return repetirCargas(p, ids, vezes, direcao === "inicio" || direcao === "esquerda" || direcao === "baixo" ? -passo : passo)
  const [ux, uy] = direcao === "esquerda" ? [-1, 0] : direcao === "cima" ? [0, 1] : direcao === "baixo" ? [0, -1] : [1, 0]
  const s = new Set(ids)
  const usados = todosOsIds(p)
  const novoDe = (prefixo: string) => { const id = novoId(prefixo, usados); usados.push(id); return id }
  const pecasEscolhidas = (p.pecas ?? []).filter((x) => s.has(x.id))
  const nosPorId = new Map((p.nos ?? []).map((n) => [n.id, n]))
  const queroNos = new Set<string>()
  for (const pc of pecasEscolhidas) { queroNos.add(pc.no_i); queroNos.add(pc.no_j) }
  for (const n of p.nos ?? []) if (s.has(n.id)) queroNos.add(n.id)
  for (const a of p.apoios ?? []) if (s.has(a.id)) queroNos.add(a.no)
  for (const c of p.cargas ?? []) if (s.has(c.id) && (c.tipo === "forca" || c.tipo === "momento") && c.no) queroNos.add(c.no)

  const nos = [...(p.nos ?? [])], pecas = [...(p.pecas ?? [])], apoios = [...(p.apoios ?? [])], cargas = [...(p.cargas ?? [])]
  const bases = [...(p.apoios_distribuidos ?? [])]
  const novos: string[] = [], mapas: Map<string, string>[] = []
  for (let k = 1; k <= vezes; k++) {
    const mapa = new Map<string, string>()
    const criados = new Set<string>()
    for (const id of queroNos) {
      const n = nosPorId.get(id)!
      const x = r6(n.x + ux * passo * k), y = r6(n.y + uy * passo * k)
      const ja = nos.find((q) => Math.hypot(q.x - x, q.y - y) <= TOL_DE_JUNTAR)
      if (ja) { mapa.set(id, ja.id); continue }
      const nid = novoDe("N")
      const { sobre: _sobre, ...resto } = n
      nos.push({ ...resto, id: nid, x, y })
      mapa.set(id, nid); criados.add(nid); novos.push(nid)
    }
    for (const pc of pecasEscolhidas) {
      const i = mapa.get(pc.no_i)!, j = mapa.get(pc.no_j)!
      const ja = pecas.find((q) => (q.no_i === i && q.no_j === j) || (q.no_i === j && q.no_j === i))
      if (ja) { mapa.set(pc.id, ja.id); continue }
      const id = novoDe("P")
      pecas.push({ ...pc, id, nome: `${pc.nome || pc.id} (${k + 1})`, no_i: i, no_j: j })
      mapa.set(pc.id, id); criados.add(id); novos.push(id)
    }
    for (const a of p.apoios ?? []) {
      if (!s.has(a.id) && !(queroNos.has(a.no) && pecasEscolhidas.length)) continue
      const no = mapa.get(a.no)
      if (!no || apoios.some((x) => x.no === no)) continue  // o apoio que já está no nó fica
      const id = novoDe("A")
      apoios.push({ ...a, id, no })
      mapa.set(a.id, id); novos.push(id)
    }
    for (const a of p.apoios_distribuidos ?? []) {
      const peca = mapa.get(a.peca)
      if (!peca || !criados.has(peca)) continue  // vai com a peça copiada
      const id = novoDe("D")
      bases.push({ ...a, id, peca })
      mapa.set(a.id, id); novos.push(id)
    }
    for (const c of p.cargas ?? []) {
      if (!s.has(c.id) && !(c.peca && s.has(c.peca))) continue
      const prefixo = c.tipo === "forca" ? "F" : c.tipo === "momento" ? "M" : c.tipo === "torque" ? "T" : "q"
      if ((c.tipo === "forca" || c.tipo === "momento") && c.no) {
        const no = mapa.get(c.no)
        if (!no || !criados.has(no)) continue  // num nó que já existia, não soma carga em cima
        const id = novoDe(prefixo)
        cargas.push({ ...c, id, no })
        mapa.set(c.id, id); novos.push(id)
      } else if (c.peca) {
        const peca = mapa.get(c.peca)
        if (!peca || !criados.has(peca)) continue
        const id = novoDe(prefixo)
        cargas.push({ ...c, id, peca } as Carga)
        mapa.set(c.id, id); novos.push(id)
      }
    }
    mapas.push(mapa)
  }
  return { portico: { ...p, nos, pecas, apoios, apoios_distribuidos: bases, cargas }, novos, mapas }
}

function repetirCargas(p: Portico, ids: readonly string[], vezes: number, passo: number): Repeticao {
  const s = new Set(ids)
  const usados = todosOsIds(p)
  const novoDe = (prefixo: string) => { const id = novoId(prefixo, usados); usados.push(id); return id }
  const cargas = [...(p.cargas ?? [])]
  const novos: string[] = [], mapas: Map<string, string>[] = []
  const anda = (a: Ancora | null | undefined, delta: number, l: number): Ancora | null | undefined => {
    if (!a) return a
    if (a.de === "fim") return { de: "fim", d: r6(a.d - delta) }
    if (a.de === "proporcao") return { de: "proporcao", d: r6(a.d + (l > 0 ? (100 * delta) / l : 0)) }
    return { de: a.de, d: r6(a.d + delta) }
  }
  for (let k = 1; k <= vezes; k++) {
    const mapa = new Map<string, string>()
    for (const c of p.cargas ?? []) {
      if (!s.has(c.id) || !c.peca) continue
      const pc = (p.pecas ?? []).find((x) => x.id === c.peca)
      if (!pc) continue
      const l = comprimento(p, pc), delta = passo * k
      const prefixo = c.tipo === "forca" ? "F" : c.tipo === "momento" ? "M" : c.tipo === "torque" ? "T" : "q"
      if (c.tipo === "distribuida") {
        const a = (c.a ?? 0) + delta, b = (c.b ?? l) + delta
        if (a < -1e-6 || b > l + 1e-6) continue
        const id = novoDe(prefixo)
        cargas.push({ ...c, id, a: r6(a), b: Math.abs(b - l) < 1e-6 ? null : r6(b), ancora_a: anda(c.ancora_a, delta, l), ancora_b: anda(c.ancora_b, delta, l) })
        mapa.set(c.id, id); novos.push(id)
      } else {
        const sNovo = (c.s ?? 0) + delta
        if (sNovo < -1e-6 || sNovo > l + 1e-6) continue
        const id = novoDe(prefixo)
        // A cópia fica medida de onde o original é medido (sem âncora: do início).
        cargas.push({ ...c, id, s: r6(limitar(sNovo, l)), ancora: anda(c.ancora ?? { de: "inicio", d: c.s ?? 0 }, delta, l) } as Carga)
        mapa.set(c.id, id); novos.push(id)
      }
    }
    mapas.push(mapa)
  }
  return { portico: { ...p, cargas }, novos, mapas }
}

/**
 * Os vínculos com as variáveis que as cópias levam: os do original (a mesma conta no item novo) e,
 * com o passo numa variável (E), a posição de cada cópia como "original + k·E", para que mudar a
 * variável mova as cópias. A ponta de uma peça copiada cujo comprimento (ou inclinação) é variável
 * segue a peça e não ganha conta de posição: as duas regras brigariam. As posições vêm antes das
 * medidas das peças, que é a ordem em que o "Atualizar" aplica. `fazer` refaz a conta com as
 * variáveis de agora (null se não fecha).
 */
export function vinculosDasCopias(
  original: Portico, ids: readonly string[], rep: Repeticao, vinculos: Readonly<Record<string, VinculoDeVariavel>>,
  passoComVariavel: string | null, direcao: Direcao,
  fazer: (expressao: string, unidade: string, rotulo: string) => VinculoDeVariavel | null,
): Record<string, VinculoDeVariavel> {
  const posicoes: Record<string, VinculoDeVariavel> = {}, copias: Record<string, VinculoDeVariavel> = {}
  const novos = new Set(rep.novos)
  const sinal = direcao === "esquerda" || direcao === "baixo" || direcao === "inicio" ? "-" : "+"
  const eixo = direcao === "cima" || direcao === "baixo" ? "y" : "x"
  const soCargas = soCargasNaPeca(original, ids)
  const pecasNovas = new Map((rep.portico.pecas ?? []).map((pc) => [pc.id, pc]))
  // As pontas que seguem uma peça copiada com medida variável (em qualquer cópia).
  const seguem = new Set<string>()
  for (const mapa of rep.mapas) {
    for (const [id, novo] of mapa) {
      const pc = pecasNovas.get(novo)
      if (pc && novos.has(novo) && (vinculos[`${id}:comprimento`] || vinculos[`${id}:inclinacao`])) seguem.add(pc.no_j)
    }
  }
  rep.mapas.forEach((mapa, i) => {
    const k = i + 1
    for (const [chave, v] of Object.entries(vinculos)) {
      const j = chave.lastIndexOf(":")
      const id = chave.slice(0, j), campo = chave.slice(j + 1)
      const novo = mapa.get(id)
      if (!novo || !novos.has(novo)) continue
      if (passoComVariavel && ((!soCargas && campo === eixo) || (soCargas && campo === "distancia"))) continue
      copias[`${novo}:${campo}`] = { ...v, rotulo: v.rotulo.replace(id, novo) }
    }
    if (!passoComVariavel) return
    const passo = `${k === 1 ? "" : `${k}*`}(${passoComVariavel})`
    if (!soCargas) {
      for (const [id, novo] of mapa) {
        const n = noPorId(original, id)
        // O nó novo de uma cópia anterior que esta reaproveita já está ligado (com a conta mais curta).
        if (!n || !novos.has(novo) || seguem.has(novo) || posicoes[`${novo}:${eixo}`]) continue
        const base = vinculos[`${id}:${eixo}`]?.expressao
        const inicio = base ? `(${base})` : `${textoDoValor(n[eixo])} mm`
        const feito = fazer(`${inicio} ${sinal} ${passo}`, "mm", `Nó ${novo}: ${eixo}`)
        if (feito) posicoes[`${novo}:${eixo}`] = feito
      }
    } else {
      for (const [id, novo] of mapa) {
        const c = (original.cargas ?? []).find((x) => x.id === id)
        if (!c || c.tipo === "distribuida") continue
        const ancora = c.ancora ?? { de: "inicio" as const, d: c.s ?? 0 }
        if (ancora.de === "proporcao") continue
        const base = vinculos[`${id}:distancia`]?.expressao
        const inicio = base ? `(${base})` : `${textoDoValor(ancora.d)} mm`
        const s = ancora.de === "fim" ? (sinal === "+" ? "-" : "+") : sinal
        const feito = fazer(`${inicio} ${s} ${passo}`, "mm", `Carga ${novo}: distância`)
        if (feito) posicoes[`${novo}:distancia`] = feito
      }
    }
  })
  return { ...posicoes, ...copias }
}
