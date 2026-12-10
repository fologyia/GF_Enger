/**
 * Vigas e eixos: o modelo da barra reta (posições em m, forças em kN), as mudanças que a prancheta e
 * o inspetor fazem nele, o encaixe na grade e nos pontos que já existem e a leitura dos diagramas
 * num x qualquer (com os saltos de carga concentrada).
 */
import { vinculoDoCampo, type VinculoDeVariavel } from "@/lib/variaveis"
import type { components } from "@/types/api"

export type ModeloDaViga = components["schemas"]["ModeloDaViga"]
export type ApoioDaViga = components["schemas"]["ApoioDaViga"]
export type RotulaDaViga = components["schemas"]["RotulaDaViga"]
export type CargaDaViga = components["schemas"]["CargaDaViga"]
export type SecaoDaViga = components["schemas"]["SecaoDaViga"]
export type MaterialDaViga = components["schemas"]["MaterialDaViga"]
export type CombinacaoDaViga = components["schemas"]["CombinacaoDaViga"]
export type ResultadoDaViga = components["schemas"]["ResultadoDaViga"]
export type DiagramasDaViga = components["schemas"]["DiagramasDaViga"]
export type TipoDeApoio = NonNullable<ApoioDaViga["tipo"]>
export type TipoDeCarga = CargaDaViga["tipo"]
export type TipoDeSecao = NonNullable<SecaoDaViga["tipo"]>

export const FORMATO_DA_VIGA = "gbenger-studio/viga/v1"

export const APOIOS: { tipo: TipoDeApoio; nome: string; dica: string }[] = [
  { tipo: "pino", nome: "Pino", dica: "Segura na vertical e na horizontal; deixa girar." },
  { tipo: "rolete", nome: "Rolete", dica: "Segura só na vertical; deixa girar e correr." },
  { tipo: "engaste", nome: "Engaste", dica: "Segura tudo: deslocamento e giro." },
  { tipo: "deslizante", nome: "Deslizante", dica: "Engaste deslizante: trava o giro e o axial e deixa a vertical livre." },
  { tipo: "trava_axial", nome: "Trava axial", dica: "Segura só na horizontal (o axial)." },
  { tipo: "mola", nome: "Mola", dica: "Apoio elástico: rigidez kv (N/mm) e/ou kr (N·mm/rad)." },
]

export interface DefinicaoDeCarga {
  tipo: TipoDeCarga
  nome: string
  unidade: string
  prefixo: string
  padrao: number
  trecho: boolean
  /** O que o sinal quer dizer: [positivo, negativo]. */
  sentidos: [string, string]
  dica: string
}

export const CARGAS: DefinicaoDeCarga[] = [
  { tipo: "forca", nome: "Força", unidade: "kN", prefixo: "P", padrao: -10, trecho: false, sentidos: ["↑ para cima", "↓ para baixo"],
    dica: "Clique onde ela age e digite o valor." },
  { tipo: "distribuida", nome: "Distribuída", unidade: "kN/m", prefixo: "q", padrao: -5, trecho: true, sentidos: ["↑ para cima", "↓ para baixo"],
    dica: "Dois cliques: do começo ao fim do trecho." },
  { tipo: "momento", nome: "Momento", unidade: "kN·m", prefixo: "M", padrao: 5, trecho: false, sentidos: ["↺ anti-horário", "↻ horário"],
    dica: "Clique onde ele age e digite o valor (anti-horário +)." },
  { tipo: "axial", nome: "Axial", unidade: "kN", prefixo: "N", padrao: 10, trecho: false, sentidos: ["→ para +x", "← para −x"],
    dica: "Ao longo da barra; na ponta direita, + traciona." },
  { tipo: "axial_distribuida", nome: "Axial distribuída", unidade: "kN/m", prefixo: "n", padrao: 1, trecho: true, sentidos: ["→ para +x", "← para −x"],
    dica: "Dois cliques: do começo ao fim do trecho." },
  { tipo: "torque", nome: "Torque", unidade: "kN·m", prefixo: "T", padrao: 1, trecho: false, sentidos: ["+x (regra da mão direita)", "−x"],
    dica: "Torção em torno do eixo da barra (eixos)." },
]
export const DEFINICAO_DA_CARGA = Object.fromEntries(CARGAS.map((c) => [c.tipo, c])) as Record<TipoDeCarga, DefinicaoDeCarga>
export const NOME_DO_APOIO = Object.fromEntries(APOIOS.map((a) => [a.tipo, a.nome])) as Record<TipoDeApoio, string>

export const SECOES: { tipo: TipoDeSecao; nome: string; medidas: string[]; padrao: number[] }[] = [
  { tipo: "retangular", nome: "Retangular", medidas: ["Base b", "Altura h"], padrao: [100, 200] },
  { tipo: "circular", nome: "Circular maciça", medidas: ["Diâmetro d"], padrao: [60] },
  { tipo: "tubo", nome: "Tubo circular", medidas: ["Diâmetro externo", "Diâmetro interno"], padrao: [60.3, 54.3] },
  { tipo: "tubo_retangular", nome: "Tubo retangular", medidas: ["Largura B", "Altura H", "Espessura t"], padrao: [100, 200, 6] },
  { tipo: "perfil_i", nome: "Perfil I soldado", medidas: ["Altura h", "Largura da mesa", "Espessura da alma", "Espessura da mesa"], padrao: [300, 150, 8, 12] },
  { tipo: "perfil", nome: "Perfil do catálogo", medidas: [], padrao: [] },
]

/** A barra de partida: biapoiada de 6 m com 10 kN/m para baixo em todo o vão. */
export function modeloInicial(): ModeloDaViga {
  return {
    nome: "Viga", L_m: 6, secao: { tipo: "retangular", medidas: [100, 200], perfil: "", eixo: "x", linha: "" },
    material: { tipo: "pronto", nome: "aco", linha: "" },
    apoios: [{ id: "A", tipo: "pino", x_m: 0 }, { id: "B", tipo: "rolete", x_m: 6 }],
    rotulas: [],
    cargas: [{ id: "q1", tipo: "distribuida", x_m: 0, x2_m: 6, valor: -10, caso: "" }],
    combinacoes: [], peso_proprio: false, segunda_ordem: false, limite_flecha: 350,
  }
}

const apoios = (m: ModeloDaViga) => m.apoios ?? []
const rotulas = (m: ModeloDaViga) => m.rotulas ?? []
const cargas = (m: ModeloDaViga) => m.cargas ?? []

/** Id livre: apoios A, B, C…; rótulas R1, R2…; cargas pelo prefixo do tipo (P1, q1, M1…). */
export function novoId(m: ModeloDaViga, prefixo: string): string {
  const usados = new Set([...apoios(m), ...rotulas(m), ...cargas(m)].map((x) => x.id))
  if (prefixo === "") {
    for (let k = 0; ; k++) {
      const id = String.fromCharCode(65 + (k % 26)) + (k >= 26 ? String(Math.floor(k / 26)) : "")
      if (!usados.has(id)) return id
    }
  }
  for (let k = 1; ; k++) if (!usados.has(`${prefixo}${k}`)) return `${prefixo}${k}`
}

export type Item =
  | { tipo: "apoio"; item: ApoioDaViga }
  | { tipo: "rotula"; item: RotulaDaViga }
  | { tipo: "carga"; item: CargaDaViga }

export function itemDe(m: ModeloDaViga, id: string | null): Item | null {
  if (!id) return null
  const a = apoios(m).find((x) => x.id === id)
  if (a) return { tipo: "apoio", item: a }
  const r = rotulas(m).find((x) => x.id === id)
  if (r) return { tipo: "rotula", item: r }
  const c = cargas(m).find((x) => x.id === id)
  return c ? { tipo: "carga", item: c } : null
}

export function semItem(m: ModeloDaViga, id: string): ModeloDaViga {
  return {
    ...m, apoios: apoios(m).filter((x) => x.id !== id), rotulas: rotulas(m).filter((x) => x.id !== id),
    cargas: cargas(m).filter((x) => x.id !== id),
  }
}

export function trocarApoio(m: ModeloDaViga, id: string, parcial: Partial<ApoioDaViga>): ModeloDaViga {
  return { ...m, apoios: apoios(m).map((x) => (x.id === id ? { ...x, ...parcial } : x)) }
}
export function trocarRotula(m: ModeloDaViga, id: string, parcial: Partial<RotulaDaViga>): ModeloDaViga {
  return { ...m, rotulas: rotulas(m).map((x) => (x.id === id ? { ...x, ...parcial } : x)) }
}
export function trocarCarga(m: ModeloDaViga, id: string, parcial: Partial<CargaDaViga>): ModeloDaViga {
  return { ...m, cargas: cargas(m).map((x) => (x.id === id ? { ...x, ...parcial } : x)) }
}

/** Move um item inteiro em x (a distribuída leva o trecho junto), sem sair da barra. */
export function moverItem(m: ModeloDaViga, id: string, x: number): ModeloDaViga {
  const achado = itemDe(m, id)
  if (!achado) return m
  const L = m.L_m ?? 6
  if (achado.tipo === "apoio") return trocarApoio(m, id, { x_m: limitar(x, 0, L) })
  if (achado.tipo === "rotula") return trocarRotula(m, id, { x_m: limitar(x, 0, L) })
  const c = achado.item
  if (c.x2_m == null) return trocarCarga(m, id, { x_m: limitar(x, 0, L) })
  const largura = c.x2_m - c.x_m
  const inicio = limitar(x, Math.max(0, -largura), Math.min(L, L - largura))
  return trocarCarga(m, id, { x_m: redondo(inicio), x2_m: redondo(inicio + largura) })
}

/** Novo comprimento: o que estava na ponta direita acompanha a ponta; o resto fica onde está. */
export function comComprimento(m: ModeloDaViga, L: number): ModeloDaViga {
  const antigo = m.L_m ?? 6
  const naPonta = (x: number | null | undefined) => x != null && Math.abs(x - antigo) < 1e-9
  return {
    ...m, L_m: L,
    apoios: apoios(m).map((a) => (naPonta(a.x_m) ? { ...a, x_m: L } : a)),
    rotulas: rotulas(m).map((r) => (naPonta(r.x_m) ? { ...r, x_m: L } : r)),
    cargas: cargas(m).map((c) => ({ ...c, x_m: naPonta(c.x_m) ? L : c.x_m, x2_m: naPonta(c.x2_m) ? L : c.x2_m })),
  }
}

export const limitar = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)
export const redondo = (v: number) => Math.round(v * 1e9) / 1e9

/** Passo da grade "redondo" para a barra (≈ L/60): 6 m → 0,1 m; 1,2 m → 0,02 m. */
export function passoDaGrade(L: number): number {
  const alvo = L / 60
  const base = 10 ** Math.floor(Math.log10(alvo))
  const passo = [1, 2, 2.5, 5, 10].map((k) => k * base).find((p) => p >= alvo * 0.999) ?? base * 10
  return redondo(passo)
}

/** As abscissas em que vale encaixar: as pontas, os apoios, as rótulas e as cargas. */
export function pontosDeEncaixe(m: ModeloDaViga, ignorar?: string | null): number[] {
  const xs = [0, m.L_m ?? 6]
  for (const a of apoios(m)) if (a.id !== ignorar) xs.push(a.x_m)
  for (const r of rotulas(m)) if (r.id !== ignorar) xs.push(r.x_m)
  for (const c of cargas(m)) {
    if (c.id === ignorar) continue
    xs.push(c.x_m)
    if (c.x2_m != null) xs.push(c.x2_m)
  }
  return xs
}

/** x encaixado: num ponto existente a menos de ``tolerancia`` (m), senão na grade (Alt: livre). */
export function encaixar(x: number, m: ModeloDaViga, tolerancia: number, livre = false, ignorar?: string | null): { x: number; ponto: boolean } {
  const L = m.L_m ?? 6
  const dentro = limitar(x, 0, L)
  if (livre) return { x: redondo(Math.round(dentro * 1000) / 1000), ponto: false }
  let melhor: number | null = null
  for (const p of pontosDeEncaixe(m, ignorar)) if (Math.abs(p - dentro) <= tolerancia && (melhor == null || Math.abs(p - dentro) < Math.abs(melhor - dentro))) melhor = p
  if (melhor != null) return { x: melhor, ponto: true }
  const passo = passoDaGrade(L)
  return { x: redondo(limitar(Math.round(dentro / passo) * passo, 0, L)), ponto: false }
}

export type SerieDoDiagrama = Exclude<keyof DiagramasDaViga, "x_m">

/**
 * O valor de uma série em x. Entre amostras, reta; num salto (dois pontos no mesmo x), o lado de
 * maior módulo, que é o que interessa numa consulta.
 */
export function valorEm(d: DiagramasDaViga, serie: SerieDoDiagrama, x: number): number | null {
  return valorNaSerie(d.x_m, d[serie], x)
}

export function valorNaSerie(xs: number[], ys: number[], x: number): number | null {
  if (!xs.length) return null
  if (x <= xs[0]!) return ys[0]!
  if (x >= xs[xs.length - 1]!) return ys[ys.length - 1]!
  let a = 0, b = xs.length - 1
  while (b - a > 1) {
    const k = (a + b) >> 1
    if (xs[k]! <= x) a = k
    else b = k
  }
  const iguais = [a, b].filter((k) => Math.abs(xs[k]! - x) < 1e-12)
  if (iguais.length) {
    let k0 = iguais[0]!, k1 = iguais[iguais.length - 1]!
    while (k0 > 0 && Math.abs(xs[k0 - 1]! - x) < 1e-12) k0--
    while (k1 < xs.length - 1 && Math.abs(xs[k1 + 1]! - x) < 1e-12) k1++
    let melhor = ys[k0]!
    for (let k = k0; k <= k1; k++) if (Math.abs(ys[k]!) > Math.abs(melhor)) melhor = ys[k]!
    return melhor
  }
  const t = (x - xs[a]!) / (xs[b]! - xs[a]!)
  return ys[a]! + (ys[b]! - ys[a]!) * t
}

/** Número para a tela: 4 algarismos significativos, vírgula decimal, sem "-0". */
export function fmt(v: number | null | undefined, algarismos = 4): string {
  if (v == null || !Number.isFinite(v)) return "—"
  const limpo = Math.abs(v) < 1e-9 ? 0 : v
  const texto = Math.abs(limpo) >= 1e6 || (Math.abs(limpo) < 1e-3 && limpo !== 0)
    ? limpo.toExponential(2)
    : String(Number(limpo.toPrecision(algarismos)))
  return texto.replace(".", ",")
}

/** Os casos que as cargas usam (vazio = Permanente), na ordem em que aparecem. */
export function casosDoModelo(m: ModeloDaViga): string[] {
  const casos: string[] = []
  for (const c of cargas(m)) {
    const caso = (c.caso ?? "").trim() || "Permanente"
    if (!casos.includes(caso)) casos.push(caso)
  }
  return casos
}

// ---------------------------------------------------------------- variáveis do projeto

/** Os campos que recebem variável: o valor (e o valor no fim do trecho) de cada carga. */
export function campoDaChave(m: ModeloDaViga, chave: string): { valor: number | null; unidade: string } | null {
  const k = chave.lastIndexOf(":")
  const c = cargas(m).find((x) => x.id === chave.slice(0, k))
  if (!c) return null
  const unidade = DEFINICAO_DA_CARGA[c.tipo].unidade
  if (chave.slice(k + 1) === "valor") return { valor: c.valor, unidade }
  if (chave.slice(k + 1) === "valor2" && c.x2_m != null) return { valor: c.valor2 ?? c.valor, unidade }
  return null
}

export function gravarNaChave(m: ModeloDaViga, chave: string, valor: number): ModeloDaViga {
  const k = chave.lastIndexOf(":")
  const id = chave.slice(0, k), campo = chave.slice(k + 1)
  if (campo === "valor") return trocarCarga(m, id, { valor })
  if (campo === "valor2") return trocarCarga(m, id, { valor2: valor })
  return m
}

/** Só os vínculos cujo campo ainda tem o número que veio da variável. */
export function vinculosQueValem(m: ModeloDaViga, vinculos: Record<string, VinculoDeVariavel>): Record<string, VinculoDeVariavel> {
  return Object.fromEntries(Object.entries(vinculos).filter(([chave, v]) => {
    const campo = campoDaChave(m, chave)
    return !!campo && !!vinculoDoCampo(v, campo.valor, campo.unidade)
  }))
}
