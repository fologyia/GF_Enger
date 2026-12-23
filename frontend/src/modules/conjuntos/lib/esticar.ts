/**
 * A cota paramétrica: mudar uma medida leva junto o resto do desenho, como o "esticar" de um CAD.
 *
 * O corte é em x e em y separados, como numa planta: quando a ponta que anda está à direita do ponto
 * parado, tudo o que está na linha dela ou além (à direita) anda o mesmo Δx; acima, tudo o que está na
 * linha dela ou acima anda o mesmo Δy. Assim colunas continuam em pé, vigas continuam deitadas e o
 * lado de lá da estrutura vem inteiro. Quatro jeitos de mudar uma medida:
 *
 * - a peça inteira (`esticarPeca`): o início fica parado e o fim, com o que está além dele, anda ao
 *   longo da peça. As cargas presas a um lugar ("do fim", "do meio", "em %") seguem a âncora;
 * - um trecho da peça entre cargas (`esticarTrecho`): o trecho muda e o que vem depois dele na peça
 *   (cargas, nós em T) e além do fim anda junto, como numa cota em cadeia;
 * - a distância entre duas linhas de nós (`esticarEixo`): a linha de cima (ou da direita) e tudo o
 *   que está além dela anda;
 * - o total de uma linha de cotas dos eixos (`escalarEixo`): todas as distâncias crescem na mesma
 *   proporção.
 *
 * As cargas sem âncora numa peça guardam o lugar no mundo (a que estava além do corte anda junto) e os
 * nós em T voltam para cima da peça em que estão presos. No fim passa por `ajustarParametros` e recusa
 * o que juntaria dois nós ou zeraria uma peça.
 */
import { ajustarParametros, ancoraDoS, sDaAncora } from "./parametrico"
import { comprimento, noPorId, pontoNaPeca, type Ancora, type ApoioDistribuido, type Carga, type No, type Peca, type Portico } from "./portico"

/** Folga para "está na linha da ponta" e para dois nós no mesmo lugar (mm). */
const TOL = 0.5

const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const limitar = (s: number, l: number) => Math.min(Math.max(s, 0), l)

type Ponto = { x: number; y: number }
/** Para onde vai cada ponto do mundo. */
type Campo = (x: number, y: number) => Ponto

export type Esticado = Portico | { erro: string }

/** Como a cota muda o desenho (o que a prancheta guarda em cada cota). */
export type EdicaoDaCota =
  | { tipo: "peca"; peca: string }
  | { tipo: "trecho"; peca: string; s0: number; s1: number }
  | { tipo: "eixo"; eixo: "x" | "y"; v0: number; v1: number; total: boolean }

/** O corte de uma ponta que anda (dx, dy) a partir de um ponto parado: o campo do "esticar". */
function campoDoCorte(parado: Ponto, ponta: Ponto, dx: number, dy: number): Campo {
  const sx = Math.abs(ponta.x - parado.x) > TOL ? Math.sign(ponta.x - parado.x) : 0
  const sy = Math.abs(ponta.y - parado.y) > TOL ? Math.sign(ponta.y - parado.y) : 0
  return (x, y) => ({
    x: sx && (x - ponta.x) * sx >= -TOL ? x + dx : x,
    y: sy && (y - ponta.y) * sy >= -TOL ? y + dy : y,
  })
}

/** O s de um ponto do mundo projetado na peça (no pórtico novo), dentro dela. */
function sNoNovo(p: Portico, pc: Peca, q: Ponto): number {
  const a = noPorId(p, pc.no_i)!, b = noPorId(p, pc.no_j)!
  const l = Math.hypot(b.x - a.x, b.y - a.y)
  if (l < 1e-9) return 0
  return r6(limitar(((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l, l))
}

/**
 * Leva o campo para o desenho: os nós andam (os de `fixos` vão para o lugar dado), os nós em T voltam
 * para cima da peça deles e as posições sem âncora das cargas nas peças guardam o lugar no mundo.
 */
function aplicarCampo(p: Portico, campo: Campo, fixos: ReadonlyMap<string, Ponto> = new Map()): Portico {
  const nos = (p.nos ?? []).map((n): No => {
    const q = fixos.get(n.id) ?? campo(n.x, n.y)
    return Math.abs(q.x - n.x) > 1e-9 || Math.abs(q.y - n.y) > 1e-9 ? { ...n, x: r6(q.x), y: r6(q.y) } : n
  })
  let novo: Portico = { ...p, nos }
  const pecas = new Map((p.pecas ?? []).map((pc) => [pc.id, pc]))
  // O nó em T fica exatamente sobre a peça em que está preso (a ligação só vale em cima da linha).
  novo = {
    ...novo,
    nos: novo.nos.map((n) => {
      const pc = n.sobre ? pecas.get(n.sobre.peca) : undefined
      if (!pc || pc.no_i === n.id || pc.no_j === n.id || !noPorId(novo, pc.no_i) || !noPorId(novo, pc.no_j)) return n
      const s = sNoNovo(novo, pc, n)
      const q = pontoNaPeca(novo, pc, s)
      return Math.hypot(q.x - n.x, q.y - n.y) > 1e-6 ? { ...n, x: r6(q.x), y: r6(q.y) } : n
    }),
  }
  const mover = (pc: Peca, s: number) => {
    const w = pontoNaPeca(p, pc, s)
    return sNoNovo(novo, pc, campo(w.x, w.y))
  }
  const cargas = (p.cargas ?? []).map((c): Carga => {
    const pc = c.peca ? pecas.get(c.peca) : undefined
    if (!pc || !noPorId(p, pc.no_i) || !noPorId(p, pc.no_j)) return c
    if (c.tipo === "distribuida") {
      const a = c.ancora_a ? c.a : mover(pc, c.a ?? 0)
      const b = c.ancora_b || c.b == null ? c.b : mover(pc, c.b)
      return a === c.a && b === c.b ? c : { ...c, a, b }
    }
    if (c.ancora) return c
    const s = mover(pc, c.s ?? 0)
    return Math.abs(s - (c.s ?? 0)) > 1e-9 ? ({ ...c, s } as Carga) : c
  })
  // O apoio distribuído não tem âncora: as pontas do trecho guardam o lugar no mundo, como as cargas.
  const bases = p.apoios_distribuidos?.map((d): ApoioDistribuido => {
    const pc = pecas.get(d.peca)
    if (!pc || !noPorId(p, pc.no_i) || !noPorId(p, pc.no_j)) return d
    const a = mover(pc, d.a ?? 0), b = d.b == null ? d.b : mover(pc, d.b)
    return a === d.a && b === d.b ? d : { ...d, a, b }
  })
  return { ...novo, cargas, ...(bases && { apoios_distribuidos: bases }) }
}

/** Dois nós no mesmo lugar ou peça sem comprimento: o desenho não fecha. */
function conferir(antes: Portico, novo: Portico): Esticado {
  const ajustado = ajustarParametros(antes, novo)
  const nos = ajustado.nos ?? []
  for (let i = 0; i < nos.length; i++) {
    for (let j = i + 1; j < nos.length; j++) {
      if (Math.hypot(nos[i]!.x - nos[j]!.x, nos[i]!.y - nos[j]!.y) < TOL) return { erro: "Não mudou: um nó cairia em cima de outro." }
    }
  }
  for (const pc of ajustado.pecas ?? []) {
    if (noPorId(ajustado, pc.no_i) && noPorId(ajustado, pc.no_j) && comprimento(ajustado, pc) < 1) return { erro: "Não mudou: uma peça ficaria sem comprimento." }
  }
  return ajustado
}

const pecaDe = (p: Portico, id: string) => (p.pecas ?? []).find((x) => x.id === id)

/** A peça com o comprimento `novo` (mm): o início parado; o fim e o que está além dele andam ao longo da peça. */
export function esticarPeca(p: Portico, pecaId: string, novo: number): Esticado {
  const pc = pecaDe(p, pecaId)
  const a = pc && noPorId(p, pc.no_i), b = pc && noPorId(p, pc.no_j)
  if (!pc || !a || !b) return { erro: "A peça não está mais no desenho." }
  if (!(novo > 0)) return { erro: "A medida tem de ser maior que zero." }
  const l = Math.hypot(b.x - a.x, b.y - a.y)
  if (l < 1e-9) return { erro: "A peça não tem comprimento." }
  if (Math.abs(novo - l) < 1e-9) return p
  const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l
  const dx = (novo - l) * ux, dy = (novo - l) * uy
  const fim = { x: a.x + novo * ux, y: a.y + novo * uy }
  return conferir(p, aplicarCampo(p, campoDoCorte(a, b, dx, dy), new Map([[b.id, fim]])))
}

/** Uma posição na peça (s, a ou b) andando `delta` se está no fim do trecho ou depois dele; a âncora acompanha. */
function andar(v: number, s1: number, delta: number) {
  return v >= s1 - TOL ? v + delta : v
}

/**
 * O trecho [s0, s1] da peça com o tamanho `novo`: o que vem depois dele na peça anda junto (e a peça
 * cresce ou encolhe o mesmo tanto); o que vem antes fica onde está.
 */
export function esticarTrecho(p: Portico, pecaId: string, s0: number, s1: number, novo: number): Esticado {
  const pc = pecaDe(p, pecaId)
  const a = pc && noPorId(p, pc.no_i), b = pc && noPorId(p, pc.no_j)
  if (!pc || !a || !b) return { erro: "A peça não está mais no desenho." }
  if (!(novo > 0)) return { erro: "A medida tem de ser maior que zero." }
  const delta = novo - (s1 - s0)
  if (Math.abs(delta) < 1e-9) return p
  const l = comprimento(p, pc), l2 = l + delta
  if (l < 1e-9) return { erro: "A peça não tem comprimento." }
  if (!(l2 > 0)) return { erro: "A medida tem de ser maior que zero." }
  const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l
  // O corte passa no fim do trecho: dali em diante (na peça e no resto do desenho) anda junto.
  const w0 = pontoNaPeca(p, pc, s0), w1 = pontoNaPeca(p, pc, s1)
  const campo = campoDoCorte(w0, w1, delta * ux, delta * uy)
  let q = aplicarCampo(p, campo, new Map([[b.id, { x: a.x + l2 * ux, y: a.y + l2 * uy }]]))
  // Na própria peça manda a cadeia, também para o que tem âncora: antes do trecho fica, depois anda delta.
  const ancora = (x: Ancora | null | undefined, v: number): Ancora | null | undefined => (x ? ancoraDoS(x.de, r6(v), l2) : x)
  const cargas = (q.cargas ?? []).map((c): Carga => {
    const antes = (p.cargas ?? []).find((x) => x.id === c.id)
    if (c.peca !== pecaId || !antes || antes.peca !== pecaId) return c
    if (antes.tipo === "distribuida") {
      const ia = andar(antes.a ?? 0, s1, delta), ib = antes.b == null ? null : andar(antes.b, s1, delta)
      return { ...antes, a: r6(ia), b: ib == null ? null : r6(ib), ancora_a: ancora(antes.ancora_a, ia), ancora_b: ib == null ? antes.ancora_b : ancora(antes.ancora_b, ib) }
    }
    const s = andar(antes.s ?? 0, s1, delta)
    return { ...antes, s: r6(s), ancora: ancora(antes.ancora, s) } as Carga
  })
  const bases = q.apoios_distribuidos?.map((d): ApoioDistribuido => {
    const antes = p.apoios_distribuidos?.find((x) => x.id === d.id)
    if (d.peca !== pecaId || antes?.peca !== pecaId) return d
    return { ...antes, a: r6(andar(antes.a ?? 0, s1, delta)), b: antes.b == null ? null : r6(andar(antes.b, s1, delta)) }
  })
  q = { ...q, cargas, ...(bases && { apoios_distribuidos: bases }) }
  const nos = (q.nos ?? []).map((n): No => {
    const antes = noPorId(p, n.id)
    if (n.sobre?.peca !== pecaId || antes?.sobre?.peca !== pecaId) return n
    const s = limitar(andar(sDaAncora(antes.sobre, l), s1, delta), l2)
    const pt = pontoNaPeca(q, pc, s)
    return { ...n, x: r6(pt.x), y: r6(pt.y), sobre: { peca: pecaId, ...ancoraDoS(antes.sobre.de, r6(s), l2) } }
  })
  return conferir(p, { ...q, nos })
}

/** A distância entre as linhas v0 e v1 (v1 > v0) vira `novo`: a linha v1 e tudo além dela andam. */
export function esticarEixo(p: Portico, eixo: "x" | "y", v0: number, v1: number, novo: number): Esticado {
  if (!(novo > 0)) return { erro: "A medida tem de ser maior que zero." }
  const delta = novo - (v1 - v0)
  if (Math.abs(delta) < 1e-9) return p
  const campo: Campo = eixo === "x"
    ? (x, y) => ({ x: x >= v1 - TOL ? x + delta : x, y })
    : (x, y) => ({ x, y: y >= v1 - TOL ? y + delta : y })
  return conferir(p, aplicarCampo(p, campo))
}

/** O total de v0 a v1 vira `novo`: todas as distâncias entre as linhas crescem na mesma proporção. */
export function escalarEixo(p: Portico, eixo: "x" | "y", v0: number, v1: number, novo: number): Esticado {
  if (!(novo > 0)) return { erro: "A medida tem de ser maior que zero." }
  if (v1 - v0 < 1e-9) return { erro: "Não há distância para mudar." }
  const k = novo / (v1 - v0)
  if (Math.abs(k - 1) < 1e-12) return p
  const campo: Campo = eixo === "x"
    ? (x, y) => ({ x: x >= v0 - TOL ? v0 + (x - v0) * k : x, y })
    : (x, y) => ({ x, y: y >= v0 - TOL ? v0 + (y - v0) * k : y })
  return conferir(p, aplicarCampo(p, campo))
}

/** Aplica o número digitado numa cota. */
export function aplicarCota(p: Portico, edicao: EdicaoDaCota, novo: number): Esticado {
  if (edicao.tipo === "peca") return esticarPeca(p, edicao.peca, novo)
  if (edicao.tipo === "trecho") return esticarTrecho(p, edicao.peca, edicao.s0, edicao.s1, novo)
  return edicao.total ? escalarEixo(p, edicao.eixo, edicao.v0, edicao.v1, novo) : esticarEixo(p, edicao.eixo, edicao.v0, edicao.v1, novo)
}
