/**
 * Conjunto desenhado (v2): peças como barras ligadas por nós, apoios e cargas. Tudo em N, mm, rad;
 * a tela mostra kN, kN·m e mm. As operações devolvem um pórtico novo (o rascunho é imutável).
 */
import type { components } from "@/types/api"

/**
 * De onde se mede uma posição na peça: do início (nó i), do fim (nó j), do meio (d com sinal, + para
 * o fim) ou em porcentagem do comprimento. Com a âncora, a carga (ou o nó) fica "a tanta distância
 * daquele lugar" quando a peça muda de tamanho. Só o desenho usa: a conta recebe o s já resolvido.
 */
export type DeOnde = "inicio" | "fim" | "meio" | "proporcao"
export interface Ancora { de: DeOnde; d: number }
/** Nó preso no meio de uma peça (ligação em T): acompanha a peça quando ela muda. */
export interface AncoraNaPeca extends Ancora { peca: string }

export type No = components["schemas"]["No"] & { sobre?: AncoraNaPeca | null }
export type Peca = components["schemas"]["Peca"]
export type Apoio = components["schemas"]["Apoio"]
export type Forca = components["schemas"]["Forca"] & { ancora?: Ancora | null }
export type Momento = components["schemas"]["Momento"] & { ancora?: Ancora | null }
export type Distribuida = components["schemas"]["Distribuida"] & { ancora_a?: Ancora | null; ancora_b?: Ancora | null }
export type Torque = components["schemas"]["Torque"] & { ancora?: Ancora | null }
export type Carga = Forca | Momento | Distribuida | Torque
/** Apoio ao longo de um trecho da peça: base elástica contínua (k em N/mm por mm de peça). */
export type ApoioDistribuido = components["schemas"]["ApoioDistribuido"]
export type ReacaoDistribuida = components["schemas"]["ReacaoDistribuida"]
/**
 * O pórtico do desenho: o do servidor, com as âncoras (que o servidor ignora). Os documentos gravados
 * antes do apoio distribuído não têm a lista dele: por isso o `?? []` em cada leitura.
 */
export type Portico = Omit<components["schemas"]["Portico"], "nos" | "cargas"> & { nos: No[]; cargas: Carga[] }
export type SecaoDaPeca = components["schemas"]["SecaoDaPeca"]
export type ResultadoDoPortico = components["schemas"]["ResultadoDoPortico"]
export type ResultadoDaPeca = components["schemas"]["ResultadoDaPeca"]
export type ResultadoDoCaso = components["schemas"]["ResultadoDoCaso"]

export type ComplementoDaSecao = components["schemas"]["ComplementoDaSecao"]

/**
 * A seção digitada: mexer em A, I ou W solta a peça do catálogo e do documento de seção, e o que veio de lá (o
 * outro eixo, o cortante, a torção) deixa de valer. Na que já era digitada, o resto continua.
 */
export function secaoDigitada(s: SecaoDaPeca | null | undefined, parcial: Partial<SecaoDaPeca>): SecaoDaPeca {
  return {
    nome: "manual", area_mm2: 1000, inercia_mm4: 1e6, modulo_resistente_mm3: null, ...s,
    complemento: s?.origem === "manual" ? s.complemento : null, ...parcial, origem: "manual", documento: null, versao: null,
  }
}

/** Um dado a mais da seção digitado: o resto do que ela já traz fica. */
export const comComplemento = (s: SecaoDaPeca | null | undefined, parcial: Partial<ComplementoDaSecao>): SecaoDaPeca =>
  secaoDigitada(s, { complemento: { assimetria_mm: 0, tipo: "outra", eixos_girados: false, ...s?.complemento, ...parcial } })

/** A área de cisalhamento da seção: a informada ou a do desenho, A_v = I·t/Q. */
export function areaDeCisalhamento(s: SecaoDaPeca | null | undefined): number | null {
  const x = s?.complemento
  if (!s || !x) return null
  if (x.momento_estatico_mm3 && x.espessura_mm) return (s.inercia_mm4 * x.espessura_mm) / x.momento_estatico_mm3
  return x.area_cisalhamento_mm2 ?? null
}

export const FORMATO_V2 = "gbenger-studio/conjunto/v2"
export const GRADE_MM = 50

/** O que a estrutura traz por omissão além do desenho (combinações, peso próprio, 2ª ordem, L/n). */
export const OPCOES_PADRAO = { combinacoes: [], peso_proprio: false, segunda_ordem: false, limite_flecha: 350 } as const

export const porticoVazio = (): Portico => ({ formato: FORMATO_V2, nos: [], pecas: [], apoios: [], apoios_distribuidos: [], cargas: [], casos: ["C1"], ...OPCOES_PADRAO, combinacoes: [] })

export const NOME_DO_APOIO: Record<Apoio["tipo"], string> = {
  engaste: "Engaste", pino: "Pino (articulado)", rolete: "Rolete", mola: "Mola", deslizante: "Engaste deslizante",
}
export const NOME_DA_LIGACAO: Record<No["ligacao"] & string, string> = {
  rigida: "Rígida", pino: "Pino", parafuso: "Parafuso (rígida)", solda: "Solda (rígida)",
}
export function novoId(prefixo: string, usados: Iterable<string>): string {
  const ja = new Set(usados)
  let n = 1
  while (ja.has(`${prefixo}${n}`)) n++
  return `${prefixo}${n}`
}

export const todosOsIds = (p: Portico) => [
  ...(p.nos ?? []).map((x) => x.id), ...(p.pecas ?? []).map((x) => x.id),
  ...(p.apoios ?? []).map((x) => x.id), ...(p.apoios_distribuidos ?? []).map((x) => x.id), ...(p.cargas ?? []).map((x) => x.id),
]

export const noPorId = (p: Portico, id: string) => (p.nos ?? []).find((n) => n.id === id)

export function comprimento(p: Portico, peca: Peca): number {
  const a = noPorId(p, peca.no_i)!, b = noPorId(p, peca.no_j)!
  return Math.hypot(b.x - a.x, b.y - a.y)
}

/** Ponto e direção a uma distância s (mm) do início da peça. */
export function pontoNaPeca(p: Portico, peca: Peca, s: number): { x: number; y: number; c: number; sn: number } {
  const a = noPorId(p, peca.no_i)!, b = noPorId(p, peca.no_j)!
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const c = (b.x - a.x) / l, sn = (b.y - a.y) / l
  return { x: a.x + c * s, y: a.y + sn * s, c, sn }
}

/** Projeção de um ponto sobre a peça: s ao longo e distância fora. */
export function projetar(p: Portico, peca: Peca, x: number, y: number): { s: number; fora: number } {
  const { x: x0, y: y0, c, sn } = pontoNaPeca(p, peca, 0)
  const dx = x - x0, dy = y - y0
  const s = Math.min(Math.max(dx * c + dy * sn, 0), comprimento(p, peca))
  const px = x0 + c * s, py = y0 + sn * s
  return { s, fora: Math.hypot(x - px, y - py) }
}

export const naGrade = (v: number, grade = GRADE_MM) => Math.round(v / grade) * grade

/** O nó mais perto dentro da tolerância (mm). */
export function noPerto(p: Portico, x: number, y: number, tol: number): No | undefined {
  let melhor: No | undefined, d = tol
  for (const n of p.nos ?? []) {
    const dn = Math.hypot(n.x - x, n.y - y)
    if (dn <= d) { melhor = n; d = dn }
  }
  return melhor
}

export function pecaPerto(p: Portico, x: number, y: number, tol: number): { peca: Peca; s: number } | undefined {
  let melhor: { peca: Peca; s: number } | undefined, d = tol
  for (const peca of p.pecas ?? []) {
    const pr = projetar(p, peca, x, y)
    if (pr.fora <= d) { melhor = { peca, s: pr.s }; d = pr.fora }
  }
  return melhor
}

/** Usa o nó que já está ali ou cria um. */
export function garantirNo(p: Portico, x: number, y: number, tol: number): [Portico, string] {
  const ja = noPerto(p, x, y, tol)
  if (ja) return [p, ja.id]
  const id = novoId("N", todosOsIds(p))
  return [{ ...p, nos: [...(p.nos ?? []), { id, x, y, ligacao: "rigida" }] }, id]
}

export function adicionarPeca(p: Portico, a: { x: number; y: number }, b: { x: number; y: number }, tol: number): [Portico, string | null] {
  if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return [p, null]
  let q = p, i: string, j: string
  ;[q, i] = garantirNo(q, a.x, a.y, tol)
  ;[q, j] = garantirNo(q, b.x, b.y, tol)
  if (i === j) return [p, null]
  const id = novoId("P", todosOsIds(q))
  const n = (q.pecas ?? []).length + 1
  return [{ ...q, pecas: [...(q.pecas ?? []), { id, nome: `Peça ${n}`, no_i: i, no_j: j, secao: null, modulo_elasticidade_MPa: 200000, articulada_i: false, articulada_j: false }] }, id]
}

export function adicionarApoio(p: Portico, no: string, tipo: Apoio["tipo"]): [Portico, string] {
  const resto = (p.apoios ?? []).filter((a) => a.no !== no)  // um apoio por nó: o novo troca o antigo
  const id = novoId("A", todosOsIds(p))
  const apoio: Apoio = { id, no, tipo, angulo_graus: 0, kx_N_mm: 0, ky_N_mm: tipo === "mola" ? 1000 : 0, kr_Nmm_rad: 0 }
  return [{ ...p, apoios: [...resto, apoio] }, id]
}

/** A rigidez com que o apoio distribuído nasce (N/mm por mm): uma base bem firme, para trocar pela de verdade. */
export const K_DA_BASE = 1000

export function adicionarApoioDistribuido(p: Portico, peca: string, a: number, b: number | null): [Portico, string] {
  const id = novoId("D", todosOsIds(p))
  const apoio: ApoioDistribuido = { id, peca, a, b, rigido: false, desliza: false, k_N_mm2: K_DA_BASE, kt_N_mm2: K_DA_BASE, largura_mm: null }
  return [{ ...p, apoios_distribuidos: [...(p.apoios_distribuidos ?? []), apoio] }, id]
}

/** Muda a rigidez da base; a de ao longo da peça vai junto enquanto as duas são iguais. */
export function comRigidez(ad: ApoioDistribuido, k: number): Partial<ApoioDistribuido> {
  return ad.kt_N_mm2 === ad.k_N_mm2 ? { k_N_mm2: k, kt_N_mm2: k } : { k_N_mm2: k }
}

/** O trecho do apoio na peça, dentro dela (mm do início). */
export function trechoDoApoio(p: Portico, ad: ApoioDistribuido): { peca: Peca; a: number; b: number } | null {
  const peca = (p.pecas ?? []).find((x) => x.id === ad.peca)
  if (!peca || !noPorId(p, peca.no_i) || !noPorId(p, peca.no_j)) return null
  const l = comprimento(p, peca)
  return { peca, a: Math.min(Math.max(ad.a ?? 0, 0), l), b: Math.min(Math.max(ad.b ?? l, 0), l) }
}

/** O passo ao longo da peça ao arrastar o trecho de um apoio, mm. */
const PASSO_DO_TRECHO = 10

/** A posição na peça com encaixe: as pontas, os nós e as cargas dela; senão, de 10 em 10 mm. */
function encaixarNaPeca(p: Portico, peca: Peca, s: number, tol: number): number {
  const l = comprimento(p, peca)
  const nos = (p.nos ?? []).map((n) => projetar(p, peca, n.x, n.y)).filter((q) => q.fora < 0.01).map((q) => q.s)
  const cargas = (p.cargas ?? []).filter((c) => c.peca === peca.id)
    .flatMap((c) => (c.tipo === "distribuida" ? [c.a ?? 0, c.b ?? l] : [c.s ?? 0]))
  const perto = [0, l, ...nos, ...cargas].reduce((m, x) => (Math.abs(x - s) < Math.abs(m - s) ? x : m), Infinity)
  return Math.abs(perto - s) <= tol ? perto : Math.min(l, Math.max(0, naGrade(s, PASSO_DO_TRECHO)))
}

/** O trecho do apoio com uma ponta, ou ele inteiro ("meio", pego em s0), levado para a posição s da peça. */
export function arrastarTrecho(
  p: Portico, ad: ApoioDistribuido, parte: "a" | "b" | "meio", s: number, s0: number, tol: number,
): Pick<ApoioDistribuido, "a" | "b"> | null {
  const t = trechoDoApoio(p, ad)
  if (!t) return null
  const l = comprimento(p, t.peca)
  let a = Math.min(t.a, t.b), b = Math.max(t.a, t.b)
  const menor = Math.min(PASSO_DO_TRECHO, b - a)
  if (parte === "meio") {
    const largura = b - a, para = a + s - s0
    a = Math.max(0, Math.min(l - largura, l - (para + largura) < tol ? l - largura : encaixarNaPeca(p, t.peca, para, tol)))
    b = a + largura
  } else if (parte === "a") a = Math.min(b - menor, encaixarNaPeca(p, t.peca, s, tol))
  else b = Math.max(a + menor, encaixarNaPeca(p, t.peca, s, tol))
  return { a, b: l - b < 1e-6 ? null : b }
}

/** O pórtico sem o nó e sem as peças dele, e os nós das outras pontas delas. */
export function semONo(p: Portico, id: string): [Portico, No[]] {
  const dele = (x: Peca) => x.no_i === id || x.no_j === id
  const vizinhos = (p.pecas ?? []).filter(dele).map((x) => noPorId(p, x.no_i === id ? x.no_j : x.no_i)).filter((n): n is No => !!n)
  return [{ ...p, nos: (p.nos ?? []).filter((n) => n.id !== id), pecas: (p.pecas ?? []).filter((x) => !dele(x)) }, vizinhos]
}

/**
 * Para que lado da peça se desenha a base, na tela (y para baixo): embaixo dela ou, na vertical, à
 * direita. É só o desenho (a base segura nos dois sentidos) e o mesmo lado do memorial.
 */
export function ladoDaBase(c: number, sn: number): { x: number; y: number } {
  const positivo = c > 1e-9 || (Math.abs(c) <= 1e-9 && sn > 0)
  return positivo ? { x: sn, y: c } : { x: -sn, y: -c }
}

export function adicionarCarga(p: Portico, carga: Omit<Forca, "id"> | Omit<Momento, "id"> | Omit<Distribuida, "id"> | Omit<Torque, "id">): [Portico, string] {
  const id = novoId(carga.tipo === "forca" ? "F" : carga.tipo === "momento" ? "M" : carga.tipo === "torque" ? "T" : "q", todosOsIds(p))
  return [{ ...p, cargas: [...(p.cargas ?? []), { ...carga, id } as Carga] }, id]
}

export function moverNo(p: Portico, id: string, x: number, y: number): Portico {
  return { ...p, nos: (p.nos ?? []).map((n) => (n.id === id ? { ...n, x, y } : n)) }
}

export function trocar<T extends { id: string }>(p: Portico, chave: "nos" | "pecas" | "apoios" | "apoios_distribuidos" | "cargas", id: string, parcial: Partial<T>): Portico {
  return { ...p, [chave]: ((p[chave] ?? []) as unknown as T[]).map((x) => (x.id === id ? { ...x, ...parcial } : x)) }
}

/** Remove e leva junto o que dependia: nó leva peças, apoios e cargas; peça leva suas cargas, seus apoios distribuídos e nós soltos. */
export function remover(p: Portico, id: string): Portico {
  let q: Portico = p
  const ehNo = (p.nos ?? []).some((n) => n.id === id)
  const ehPeca = (p.pecas ?? []).some((x) => x.id === id)
  if (ehNo) {
    const pecas = (q.pecas ?? []).filter((x) => x.no_i === id || x.no_j === id).map((x) => x.id)
    for (const pc of pecas) q = remover(q, pc)
    q = { ...q, nos: (q.nos ?? []).filter((n) => n.id !== id), apoios: (q.apoios ?? []).filter((a) => a.no !== id),
      cargas: (q.cargas ?? []).filter((c) => !("no" in c) || c.no !== id) }
    return q
  }
  if (ehPeca) {
    const peca = p.pecas!.find((x) => x.id === id)!
    q = { ...q, pecas: (q.pecas ?? []).filter((x) => x.id !== id), cargas: (q.cargas ?? []).filter((c) => c.peca !== id),
      apoios_distribuidos: (q.apoios_distribuidos ?? []).filter((a) => a.peca !== id) }
    for (const nid of [peca.no_i, peca.no_j]) {
      const usado = (q.pecas ?? []).some((x) => x.no_i === nid || x.no_j === nid)
      if (!usado) q = { ...q, nos: (q.nos ?? []).filter((n) => n.id !== nid), apoios: (q.apoios ?? []).filter((a) => a.no !== nid),
        cargas: (q.cargas ?? []).filter((c) => !("no" in c) || c.no !== nid) }
    }
    return q
  }
  return { ...q, apoios: (q.apoios ?? []).filter((a) => a.id !== id),
    apoios_distribuidos: (q.apoios_distribuidos ?? []).filter((a) => a.id !== id), cargas: (q.cargas ?? []).filter((c) => c.id !== id) }
}

/** Onde a carga está (para desenhar e para a seta). */
export function pontoDaCarga(p: Portico, c: Forca | Momento): { x: number; y: number } | null {
  if (c.peca) {
    const peca = (p.pecas ?? []).find((x) => x.id === c.peca)
    return peca ? pontoNaPeca(p, peca, c.s ?? 0) : null
  }
  const n = c.no ? noPorId(p, c.no) : undefined
  return n ? { x: n.x, y: n.y } : null
}

// ------------------------------------------------------------------ ligações entre peças

/** Folga para "o nó está sobre a peça": a mesma ordem da do servidor (1e-3 mm). */
export const TOL_DA_LIGACAO = 1e-3

export interface PecaNoNo { peca: Peca; onde: "início" | "fim" | "meio"; s: number }

/** As peças que o nó liga: pelas pontas e pelo meio (nó sobre a peça, ligação em T). */
export function pecasDoNo(p: Portico, no: string): PecaNoNo[] {
  const n = noPorId(p, no)
  if (!n) return []
  const lista: PecaNoNo[] = []
  for (const peca of p.pecas ?? []) {
    if (peca.no_i === no) lista.push({ peca, onde: "início", s: 0 })
    else if (peca.no_j === no) lista.push({ peca, onde: "fim", s: comprimento(p, peca) })
    else {
      const { s, fora } = projetar(p, peca, n.x, n.y)
      if (fora <= TOL_DA_LIGACAO && s > TOL_DA_LIGACAO && s < comprimento(p, peca) - TOL_DA_LIGACAO) lista.push({ peca, onde: "meio", s })
    }
  }
  return lista
}

/** Nós que caem no meio de uma peça: ali a peça que chega fica ligada à que passa (em T). */
export function nosEmT(p: Portico): Set<string> {
  return new Set((p.nos ?? []).filter((n) => pecasDoNo(p, n.id).some((x) => x.onde === "meio")).map((n) => n.id))
}

// ------------------------------------------------------------------ casos de carga

export const casosDo = (p: Portico) => (p.casos?.length ? p.casos : ["C1"])

export function adicionarCaso(p: Portico): [Portico, string] {
  const casos = casosDo(p)
  let n = casos.length + 1
  while (casos.includes(`C${n}`)) n++
  return [{ ...p, casos: [...casos, `C${n}`] }, `C${n}`]
}

export function renomearCaso(p: Portico, antigo: string, novo: string): Portico {
  const nome = novo.trim()
  if (!nome || nome === antigo || casosDo(p).includes(nome)) return p
  return {
    ...p,
    casos: casosDo(p).map((c) => (c === antigo ? nome : c)),
    cargas: (p.cargas ?? []).map((c) => ((c.caso ?? "C1") === antigo ? { ...c, caso: nome } : c)),
  }
}

/** Tira o caso e as cargas dele; o último caso fica. */
export function removerCaso(p: Portico, caso: string): Portico {
  const casos = casosDo(p).filter((c) => c !== caso)
  if (!casos.length) return p
  return { ...p, casos, cargas: (p.cargas ?? []).filter((c) => (c.caso ?? "C1") !== caso) }
}

export const cargasDoCaso = (p: Portico, caso: string) => (p.cargas ?? []).filter((c) => (c.caso ?? "C1") === caso).length

// ------------------------------------------------------------------ modelos prontos

const ACO_E = 200000

function montarModelo(nos: [string, number, number][], pecas: [string, string, string, Partial<Peca>?][], apoios: [string, Apoio["tipo"]][], cargas: Carga[]): Portico {
  return {
    formato: FORMATO_V2, casos: ["C1"], ...OPCOES_PADRAO, combinacoes: [],
    nos: nos.map(([id, x, y]) => ({ id, x, y, ligacao: "rigida" })),
    pecas: pecas.map(([id, i, j, extra], k) => ({ id, nome: `Peça ${k + 1}`, no_i: i, no_j: j, secao: null, modulo_elasticidade_MPa: ACO_E, articulada_i: false, articulada_j: false, ...extra })),
    apoios: apoios.map(([no, tipo], k) => ({ id: `A${k + 1}`, no, tipo, angulo_graus: 0, kx_N_mm: 0, ky_N_mm: tipo === "mola" ? 1000 : 0, kr_Nmm_rad: 0 })),
    apoios_distribuidos: [], cargas,
  }
}

export const MODELOS_PRONTOS: { id: string; nome: string; dica: string; gerar: () => Portico }[] = [
  { id: "biapoiada", nome: "Viga biapoiada", dica: "2 m, pino e rolete, 10 kN no meio.",
    gerar: () => montarModelo([["N1", 0, 0], ["N2", 2000, 0]], [["P1", "N1", "N2"]], [["N1", "pino"], ["N2", "rolete"]],
      [{ id: "F1", tipo: "forca", peca: "P1", no: null, s: 1000, fx: 0, fy: -10000, direcao: "global", caso: "C1" }]) },
  { id: "balanco", nome: "Balanço", dica: "1,5 m engastado, 5 kN/m na peça toda.",
    gerar: () => montarModelo([["N1", 0, 0], ["N2", 1500, 0]], [["P1", "N1", "N2"]], [["N1", "engaste"]],
      [{ id: "q1", tipo: "distribuida", peca: "P1", a: 0, b: null, wi: -5, wf: null, direcao: "global", caso: "C1" }]) },
  { id: "mao-francesa", nome: "Mão francesa", dica: "Braço pinado na parede e escora articulada nas duas pontas, ligada no meio do braço.",
    gerar: () => montarModelo(
      [["N1", 0, 0], ["N2", 1500, 0], ["N3", 0, -1000], ["N4", 1000, 0]],
      [["P1", "N1", "N2", { nome: "Braço" }], ["P2", "N3", "N4", { nome: "Escora", articulada_i: true, articulada_j: true }]],
      [["N1", "pino"], ["N3", "pino"]],
      [{ id: "F1", tipo: "forca", no: "N2", peca: null, s: 0, fx: 0, fy: -10000, direcao: "global", caso: "C1" }]) },
  { id: "portico", nome: "Pórtico simples", dica: "Duas colunas de 2 m engastadas e viga de 3 m; 4 kN/m na viga e 2 kN de vento.",
    gerar: () => montarModelo(
      [["N1", 0, 0], ["N2", 0, 2000], ["N3", 3000, 2000], ["N4", 3000, 0]],
      [["P1", "N1", "N2", { nome: "Coluna esquerda" }], ["P2", "N2", "N3", { nome: "Viga" }], ["P3", "N4", "N3", { nome: "Coluna direita" }]],
      [["N1", "engaste"], ["N4", "engaste"]],
      [{ id: "q1", tipo: "distribuida", peca: "P2", a: 0, b: null, wi: -4, wf: null, direcao: "global", caso: "C1" },
        { id: "F1", tipo: "forca", no: "N2", peca: null, s: 0, fx: 2000, fy: 0, direcao: "global", caso: "C1" }]) },
]

// ------------------------------------------------------------------ números na tela

export const kN = (n: number) => fmt(n / 1000)
export const kNm = (nmm: number) => fmt(nmm / 1e6)
export function fmt(v: number, casas = 3): string {
  if (!Number.isFinite(v)) return "—"
  const a = Math.abs(v) < 1e-9 ? 0 : v
  return Number(a.toPrecision(casas + 1)).toLocaleString("pt-BR", { maximumFractionDigits: 3 })
}
