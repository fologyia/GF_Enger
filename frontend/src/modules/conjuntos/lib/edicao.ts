/**
 * Edição de vários itens de uma vez: seleção por janela, mover, copiar, espelhar e trocar um campo
 * em todos. Funções puras sobre o pórtico (mm, N, y para cima); cada uma devolve um pórtico novo.
 *
 * Espelhar reflete também as cargas presas ao que foi espelhado: a força global ganha o sinal da
 * componente refletida, o momento e o torque (pseudovetores) trocam de sinal, e o que é dado nos eixos
 * da peça troca a componente perpendicular, porque a reflexão inverte o lado "esquerdo" da peça.
 */
import {
  casosDo, comprimento, novoId, pecasDoNo, pontoDaCarga, pontoNaPeca, todosOsIds, trechoDoApoio, type Apoio, type ApoioDistribuido, type Carga,
  type No, type Peca, type Portico,
} from "./portico"

export interface Caixa { x0: number; y0: number; x1: number; y1: number }

export function caixaDe(a: { x: number; y: number }, b: { x: number; y: number }): Caixa {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }
}

const dentro = (c: Caixa, x: number, y: number) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1

/** O segmento encosta na caixa? (uma ponta dentro, ou cruza alguma aresta). */
export function segmentoToca(c: Caixa, ax: number, ay: number, bx: number, by: number): boolean {
  if (dentro(c, ax, ay) || dentro(c, bx, by)) return true
  const cruza = (x1: number, y1: number, x2: number, y2: number) => {
    const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
    return o(ax, ay, bx, by, x1, y1) !== o(ax, ay, bx, by, x2, y2) && o(x1, y1, x2, y2, ax, ay) !== o(x1, y1, x2, y2, bx, by)
  }
  return cruza(c.x0, c.y0, c.x1, c.y0) || cruza(c.x1, c.y0, c.x1, c.y1) || cruza(c.x1, c.y1, c.x0, c.y1) || cruza(c.x0, c.y1, c.x0, c.y0)
}

/** O ponto onde a carga é desenhada (a distribuída, no meio do trecho). */
function pontoDoDesenhoDaCarga(p: Portico, c: Carga): { x: number; y: number } | null {
  if (c.tipo === "forca" || c.tipo === "momento") return pontoDaCarga(p, c)
  const peca = (p.pecas ?? []).find((x) => x.id === c.peca)
  if (!peca) return null
  const s = c.tipo === "torque" ? (c.s ?? 0) : ((c.a ?? 0) + (c.b ?? comprimento(p, peca))) / 2
  return pontoNaPeca(p, peca, s)
}

/**
 * O que a janela pega. `cruzando = false` (da esquerda para a direita): só o que está inteiro dentro.
 * `cruzando = true` (da direita para a esquerda): também as peças que a janela só toca.
 */
export function selecionarNaJanela(p: Portico, caixa: Caixa, cruzando: boolean): string[] {
  const ids: string[] = []
  const nos = new Map((p.nos ?? []).map((n) => [n.id, n]))
  for (const n of p.nos ?? []) if (dentro(caixa, n.x, n.y)) ids.push(n.id)
  for (const pc of p.pecas ?? []) {
    const a = nos.get(pc.no_i), b = nos.get(pc.no_j)
    if (!a || !b) continue
    const inteira = dentro(caixa, a.x, a.y) && dentro(caixa, b.x, b.y)
    if (inteira || (cruzando && segmentoToca(caixa, a.x, a.y, b.x, b.y))) ids.push(pc.id)
  }
  for (const ap of p.apoios ?? []) {
    const n = nos.get(ap.no)
    if (n && dentro(caixa, n.x, n.y)) ids.push(ap.id)
  }
  for (const ad of p.apoios_distribuidos ?? []) {
    const t = trechoDoApoio(p, ad)
    if (!t) continue
    const pt = pontoNaPeca(p, t.peca, (t.a + t.b) / 2)
    if (dentro(caixa, pt.x, pt.y)) ids.push(ad.id)
  }
  for (const c of p.cargas ?? []) {
    const pt = pontoDoDesenhoDaCarga(p, c)
    if (pt && dentro(caixa, pt.x, pt.y)) ids.push(c.id)
  }
  return ids
}

export function tudo(p: Portico): string[] {
  return todosOsIds(p)
}

/**
 * A estrutura ligada a uma peça (o duplo clique): as peças que se tocam por nós, nas pontas ou em T, com
 * os nós, os apoios e as cargas delas. Com tudo escolhido, arrastar move a estrutura inteira.
 */
export function estruturaLigada(p: Portico, pecaId: string): string[] {
  if (!(p.pecas ?? []).some((x) => x.id === pecaId)) return []
  const porNo = new Map<string, string[]>()
  const nosDaPeca = new Map<string, string[]>()
  for (const n of p.nos ?? []) {
    const ligadas = pecasDoNo(p, n.id).map((x) => x.peca.id)
    porNo.set(n.id, ligadas)
    for (const pc of ligadas) nosDaPeca.set(pc, [...(nosDaPeca.get(pc) ?? []), n.id])
  }
  const pecas = new Set([pecaId]), nos = new Set<string>()
  const fila = [pecaId]
  while (fila.length) {
    for (const no of nosDaPeca.get(fila.pop()!) ?? []) {
      if (nos.has(no)) continue
      nos.add(no)
      for (const outra of porNo.get(no) ?? []) if (!pecas.has(outra)) { pecas.add(outra); fila.push(outra) }
    }
  }
  const ids = [...pecas, ...nos]
  for (const a of p.apoios ?? []) if (nos.has(a.no)) ids.push(a.id)
  for (const a of p.apoios_distribuidos ?? []) if (pecas.has(a.peca)) ids.push(a.id)
  for (const c of p.cargas ?? []) {
    const no = c.tipo === "forca" || c.tipo === "momento" ? c.no : null
    if ((c.peca && pecas.has(c.peca)) || (no && nos.has(no))) ids.push(c.id)
  }
  return ids
}

/** Quantos itens de cada tipo, para a barra da seleção. */
export function contar(p: Portico, ids: readonly string[]) {
  const s = new Set(ids)
  const n = (xs: { id: string }[] | undefined) => (xs ?? []).filter((x) => s.has(x.id)).length
  return { nos: n(p.nos), pecas: n(p.pecas), apoios: n(p.apoios), bases: n(p.apoios_distribuidos), cargas: n(p.cargas) }
}

/** Os nós que andam junto: os escolhidos, as pontas das peças e os nós dos apoios escolhidos. */
export function nosDaSelecao(p: Portico, ids: readonly string[]): Set<string> {
  const s = new Set(ids)
  const nos = new Set<string>()
  for (const n of p.nos ?? []) if (s.has(n.id)) nos.add(n.id)
  for (const pc of p.pecas ?? []) if (s.has(pc.id)) { nos.add(pc.no_i); nos.add(pc.no_j) }
  for (const a of p.apoios ?? []) if (s.has(a.id)) nos.add(a.no)
  return nos
}

/** Mover por (dx, dy). Uma peça com só uma ponta escolhida estica: a outra ponta fica. */
export function moverSelecao(p: Portico, ids: readonly string[], dx: number, dy: number): Portico {
  const nos = nosDaSelecao(p, ids)
  if (!nos.size || (dx === 0 && dy === 0)) return p
  return { ...p, nos: (p.nos ?? []).map((n) => (nos.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n)) }
}

/** Mover faria algum nó parado ficar em cima de outro (a menos de 1 mm)? */
export function colidiria(p: Portico, ids: readonly string[], dx: number, dy: number): boolean {
  const mov = nosDaSelecao(p, ids)
  const parados = (p.nos ?? []).filter((n) => !mov.has(n.id))
  return (p.nos ?? []).some((n) => mov.has(n.id) && parados.some((q) => Math.hypot(q.x - (n.x + dx), q.y - (n.y + dy)) < 1))
}

/**
 * Copia o escolhido, deslocado de (dx, dy). Leva as peças com suas pontas, os apoios escolhidos e as
 * cargas e os apoios distribuídos escolhidos cujo alvo (nó ou peça) também foi copiado. Devolve o pórtico e os ids novos.
 */
export function duplicarSelecao(p: Portico, ids: readonly string[], dx: number, dy: number): [Portico, string[]] {
  const s = new Set(ids)
  const usados = todosOsIds(p)
  const novo = (prefixo: string) => { const id = novoId(prefixo, usados); usados.push(id); return id }
  const pecas = (p.pecas ?? []).filter((x) => s.has(x.id))
  const nosPorId = new Map((p.nos ?? []).map((n) => [n.id, n]))
  const queroNos = new Set<string>()
  for (const pc of pecas) { queroNos.add(pc.no_i); queroNos.add(pc.no_j) }
  const apoios = (p.apoios ?? []).filter((a) => s.has(a.id) && nosPorId.has(a.no))
  for (const a of apoios) queroNos.add(a.no)
  const cargasDeNo = (p.cargas ?? []).filter((c) => s.has(c.id) && (c.tipo === "forca" || c.tipo === "momento") && c.no && nosPorId.has(c.no))
  for (const c of cargasDeNo) queroNos.add((c as { no: string }).no)

  const mapaNo = new Map<string, string>(), mapaPeca = new Map<string, string>()
  const nos: No[] = [], novas: string[] = []
  for (const id of queroNos) {
    const n = nosPorId.get(id)!
    const nid = novo("N")
    mapaNo.set(id, nid)
    nos.push({ ...n, id: nid, x: n.x + dx, y: n.y + dy })
    novas.push(nid)
  }
  const novasPecas: Peca[] = pecas.map((pc) => {
    const id = novo("P")
    mapaPeca.set(pc.id, id)
    novas.push(id)
    return { ...pc, id, nome: `${pc.nome || pc.id} (cópia)`, no_i: mapaNo.get(pc.no_i)!, no_j: mapaNo.get(pc.no_j)! }
  })
  const novosApoios: Apoio[] = apoios.map((a) => { const id = novo("A"); novas.push(id); return { ...a, id, no: mapaNo.get(a.no)! } })
  const novasBases: ApoioDistribuido[] = []
  for (const a of p.apoios_distribuidos ?? []) {
    if (!s.has(a.id) || !mapaPeca.has(a.peca)) continue
    const id = novo("D"); novas.push(id)
    novasBases.push({ ...a, id, peca: mapaPeca.get(a.peca)! })
  }
  const novasCargas: Carga[] = []
  for (const c of p.cargas ?? []) {
    if (!s.has(c.id)) continue
    const prefixo = c.tipo === "forca" ? "F" : c.tipo === "momento" ? "M" : c.tipo === "torque" ? "T" : "q"
    if ((c.tipo === "forca" || c.tipo === "momento") && c.no) {
      if (!mapaNo.has(c.no)) continue
      const id = novo(prefixo); novas.push(id)
      novasCargas.push({ ...c, id, no: mapaNo.get(c.no)! })
    } else if (c.peca && mapaPeca.has(c.peca)) {
      const id = novo(prefixo); novas.push(id)
      novasCargas.push({ ...c, id, peca: mapaPeca.get(c.peca)! } as Carga)
    }
  }
  if (!novas.length) return [p, []]
  return [{
    ...p, nos: [...(p.nos ?? []), ...nos], pecas: [...(p.pecas ?? []), ...novasPecas],
    apoios: [...(p.apoios ?? []), ...novosApoios], apoios_distribuidos: [...(p.apoios_distribuidos ?? []), ...novasBases], cargas: [...(p.cargas ?? []), ...novasCargas],
  }, novas]
}

const giro = (g: number) => { let a = ((g + 180) % 360 + 360) % 360 - 180; if (a === -180) a = 180; return Math.round(a * 1e6) / 1e6 }

/**
 * Espelha o escolhido. `"vertical"`: em volta de uma linha vertical (x troca de lado); `"horizontal"`:
 * em volta de uma linha horizontal (y troca de lado). A linha passa pelo centro da seleção. O apoio
 * distribuído vai com a peça: o trecho dele é medido nela, e a base segura nos dois sentidos.
 */
export function espelharSelecao(p: Portico, ids: readonly string[], eixo: "vertical" | "horizontal"): Portico {
  const nos = nosDaSelecao(p, ids)
  if (!nos.size) return p
  const alvo = (p.nos ?? []).filter((n) => nos.has(n.id))
  const flipX = eixo === "vertical"
  const c = flipX ? (Math.min(...alvo.map((n) => n.x)) + Math.max(...alvo.map((n) => n.x))) / 2
    : (Math.min(...alvo.map((n) => n.y)) + Math.max(...alvo.map((n) => n.y))) / 2
  const pecasEsp = new Set((p.pecas ?? []).filter((x) => nos.has(x.no_i) && nos.has(x.no_j)).map((x) => x.id))
  const nova = (v: number) => 2 * c - v
  const troca = (v: number | null | undefined) => (v == null ? v : -v)
  const refletida = (k: Carga): Carga => {
    if (k.tipo === "momento") return { ...k, mz: -k.mz }
    if (k.tipo === "torque") return { ...k, t: -k.t }
    if (k.tipo === "forca") {
      const exc = k.excentricidade_mm ? { excentricidade_mm: -k.excentricidade_mm } : {}
      if (k.direcao === "local") return { ...k, fy: -k.fy, ...exc }
      return { ...k, fx: flipX ? -k.fx : k.fx, fy: flipX ? k.fy : -k.fy, ...exc }
    }
    if (k.direcao === "axial") return k
    if (k.direcao === "local" || !flipX) return { ...k, wi: -k.wi, wf: troca(k.wf) }
    return k
  }
  return {
    ...p,
    nos: (p.nos ?? []).map((n) => (nos.has(n.id) ? (flipX ? { ...n, x: nova(n.x) } : { ...n, y: nova(n.y) }) : n)),
    apoios: (p.apoios ?? []).map((a) => (nos.has(a.no) ? { ...a, angulo_graus: giro(flipX ? -a.angulo_graus : 180 - a.angulo_graus) } : a)),
    cargas: (p.cargas ?? []).map((k) => {
      const alvoDaCarga = k.tipo === "forca" || k.tipo === "momento" ? (k.peca ? pecasEsp.has(k.peca) : !!k.no && nos.has(k.no)) : pecasEsp.has(k.peca)
      return alvoDaCarga ? refletida(k) : k
    }),
  }
}

// ------------------------------------------------------------------ trocar um campo em todos

/** Tipo de apoio em todos os apoios escolhidos (a mola ganha uma rigidez se não tinha). */
export function apoiosComTipo(p: Portico, ids: readonly string[], tipo: Apoio["tipo"]): Portico {
  const s = new Set(ids)
  return { ...p, apoios: (p.apoios ?? []).map((a) => (s.has(a.id) ? { ...a, tipo, ky_N_mm: tipo === "mola" && !a.ky_N_mm ? 1000 : a.ky_N_mm } : a)) }
}

/** Caso de carga em todas as cargas escolhidas. */
export function cargasNoCaso(p: Portico, ids: readonly string[], caso: string): Portico {
  const s = new Set(ids)
  if (!casosDo(p).includes(caso)) return p
  return { ...p, cargas: (p.cargas ?? []).map((c) => (s.has(c.id) ? ({ ...c, caso } as Carga) : c)) }
}

/** Módulo de elasticidade (MPa) em todas as peças escolhidas. */
export function pecasComModulo(p: Portico, ids: readonly string[], mpa: number): Portico {
  const s = new Set(ids)
  return { ...p, pecas: (p.pecas ?? []).map((x) => (s.has(x.id) ? { ...x, modulo_elasticidade_MPa: mpa } : x)) }
}

/** Rígida ou pino em todos os nós escolhidos (e nos nós das peças escolhidas). */
export function nosComLigacao(p: Portico, ids: readonly string[], ligacao: "rigida" | "pino"): Portico {
  const nos = nosDaSelecao(p, ids)
  return { ...p, nos: (p.nos ?? []).map((n) => (nos.has(n.id) ? { ...n, ligacao } : n)) }
}

/** As duas pontas articuladas (ou presas) em todas as peças escolhidas. */
export function pecasComPontas(p: Portico, ids: readonly string[], articulada: boolean): Portico {
  const s = new Set(ids)
  return { ...p, pecas: (p.pecas ?? []).map((x) => (s.has(x.id) ? { ...x, articulada_i: articulada, articulada_j: articulada } : x)) }
}
