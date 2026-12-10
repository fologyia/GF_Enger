/**
 * Conjuntos mecânicos (Adendo A, P2): conversão entre o contrato `gbenger-studio/conjunto/v1` e as
 * tabelas editáveis da tela, geometria do esquema 2D e textos das reações.
 *
 * As tabelas editam só o que a P2 resolve (posições no plano, interfaces, forças e casos). O que a
 * tabela não mostra (modelos, regiões, critérios, referenciais) é preservado pelo id da linha.
 */
import type { components } from "@/types/api"

export type Conjunto = components["schemas"]["Conjunto"]
type Instancia = components["schemas"]["Instancia"]
type Interface = components["schemas"]["Interface"]
type Fonte = components["schemas"]["Fonte"]
type Parametro = components["schemas"]["Parametro"]
type Grau = components["schemas"]["GrauDeLiberdade"]
type TipoDeInterface = components["schemas"]["TipoDeInterface"]
type Criterio = components["schemas"]["Criterio"]
export type TipoDeSolicitacao = components["schemas"]["TipoDeSolicitacao"]
export type Reacao = components["schemas"]["Reacao"]

export const FORMATO = "gbenger-studio/conjunto/v1" as const
export const TIPOS_DE_INTERFACE: Record<TipoDeInterface, string> = {
  rigida: "Rígida",
  articulacao: "Articulação",
  apoio_simples: "Apoio simples",
  engaste: "Engaste",
  rolamento: "Rolamento",
  mola_linear: "Mola linear",
  mola_rotacional: "Mola rotacional",
  solda: "Solda",
  parafuso: "Parafuso",
}
export const TIPOS_DE_SOLICITACAO: Record<TipoDeSolicitacao, string> = {
  forca_na_interface: "Força numa interface",
  momento_na_interface: "Momento numa interface",
  momento_maximo: "Momento máximo na peça",
}
const DIMENSAO_DA_SOLICITACAO: Record<TipoDeSolicitacao, string> = {
  forca_na_interface: "forca", momento_na_interface: "momento", momento_maximo: "momento",
}
const GRAUS: Grau[] = ["ux", "uy", "uz", "rx", "ry", "rz"]
const TODOS: Grau[] = [...GRAUS]

export function conjuntoVazio(): Conjunto {
  return {
    formato: FORMATO, id: "conjunto", nome: "Conjunto", revisao: 1, referenciais: [], instancias: [],
    interfaces: [], fontes: [], casos: [], parametros: [], criterios: [],
  }
}

/** Erro de leitura de uma célula: a tabela mostra o texto e não grava. */
export class ErroDaTabela extends Error {}

function numero(texto: string, onde: string): number {
  const n = Number(texto.trim().replace(",", "."))
  if (texto.trim() === "" || !Number.isFinite(n)) throw new ErroDaTabela(`${onde}: "${texto}" não é um número.`)
  return n
}

const fmt = (n: number) => String(n).replace(".", ",")

// ---------------------------------------------------------------- linhas das tabelas

export interface LinhaDeComponente { id: string; nome: string; portas: string }
export interface LinhaDeInterface { id: string; tipo: TipoDeInterface; a: string; b: string; graus: string; rigidez: string }
export interface LinhaDeFonte { id: string; instancia: string; x: string; y: string; fx: string; fy: string; unidade: string; multiplicador: string }
export interface LinhaDeCaso { id: string; nome: string; parcelas: string }
export interface LinhaDeParametro { id: string; incognita: boolean; valor: string }
export interface LinhaDeCriterio {
  id: string; instancia: string; condicao: string; solicitacao: TipoDeSolicitacao; interface: string; limite: string; unidade: string
}

export const linhasDeComponentes = (c: Conjunto): LinhaDeComponente[] =>
  c.instancias.map((i) => ({
    id: i.id, nome: i.nome,
    portas: i.portas.map((p) => `${p.id}=${fmt(p.ponto.coordenadas[0])};${fmt(p.ponto.coordenadas[1])}`).join(" "),
  }))

export const linhasDeInterfaces = (c: Conjunto): LinhaDeInterface[] =>
  c.interfaces.map((i) => ({
    id: i.id, tipo: i.tipo, a: `${i.a.instancia}.${i.a.porta}`, b: i.b ? `${i.b.instancia}.${i.b.porta}` : "solo",
    graus: i.transferidos ? GRAUS.filter((g) => i.transferidos!.includes(g)).join(" ") : "padrão",
    rigidez: i.rigidez ? `${fmt(i.rigidez.valor)} ${i.rigidez.unidade}` : "",
  }))

export const linhasDeFontes = (c: Conjunto): LinhaDeFonte[] =>
  c.fontes.map((f) => ({
    id: f.id, instancia: f.instancia, x: fmt(f.ponto.coordenadas[0]), y: fmt(f.ponto.coordenadas[1]),
    fx: fmt(f.vetor.componentes[0]), fy: fmt(f.vetor.componentes[1]), unidade: f.vetor.unidade,
    multiplicador: f.variavel ?? "",
  }))

export const linhasDeCasos = (c: Conjunto): LinhaDeCaso[] =>
  c.casos.map((k) => ({
    id: k.id, nome: k.nome,
    parcelas: k.parcelas.map((p) => ((p.fator ?? 1) === 1 ? p.fonte : `${fmt(p.fator)}×${p.fonte}`)).join(", "),
  }))

export const linhasDeParametros = (c: Conjunto): LinhaDeParametro[] =>
  c.parametros.map((p) => ({ id: p.id, incognita: p.incognita, valor: p.valor ? fmt(p.valor.valor) : "" }))

export const linhasDeCriterios = (c: Conjunto): LinhaDeCriterio[] =>
  c.criterios.map((k) => ({
    id: k.id, instancia: k.instancia, condicao: k.condicao,
    solicitacao: k.solicitacao?.tipo ?? "forca_na_interface", interface: k.solicitacao?.interface ?? "",
    limite: k.limite ? fmt(k.limite.valor) : "", unidade: k.limite?.unidade ?? "kN",
  }))

// ---------------------------------------------------------------- de volta ao contrato

function idValido(id: string, onde: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(id)) throw new ErroDaTabela(`${onde}: "${id}" não serve de id (letras, números, _ . -).`)
  return id
}

function nova(c: Conjunto, parcial: Partial<Conjunto>): Conjunto {
  return { ...c, ...parcial, revisao: c.revisao + 1 }
}

export function aplicarComponentes(c: Conjunto, linhas: LinhaDeComponente[]): Conjunto {
  const antigas = new Map(c.instancias.map((i) => [i.id, i]))
  const instancias = linhas.map((l, k): Instancia => {
    const id = idValido(l.id.trim(), `Componente ${k + 1}`)
    const portasAntigas = new Map((antigas.get(id)?.portas ?? []).map((p) => [p.id, p]))
    const portas = l.portas.split(/\s+/).filter(Boolean).map((texto) => {
      const m = /^([^=]+)=([^;]+);(.+)$/.exec(texto)
      if (!m) throw new ErroDaTabela(`${id}: escreva cada porta como nome=x;y (mm), não "${texto}".`)
      const porta = idValido(m[1]!, id)
      return {
        id: porta, graus: portasAntigas.get(porta)?.graus ?? TODOS,
        ponto: { coordenadas: [numero(m[2]!, `${id}.${porta} x`), numero(m[3]!, `${id}.${porta} y`), 0] as [number, number, number], referencial: "global" },
      }
    })
    const antiga = antigas.get(id)
    return {
      referencial: "global", parametros: [], regioes: [], modelos: [], ...antiga,
      id, nome: l.nome.trim() || id, portas, esquema: antiga?.esquema ?? [k * 160, 0],
    }
  })
  return nova(c, { instancias })
}

function lado(texto: string, onde: string): { instancia: string; porta: string } {
  const [instancia, porta, ...resto] = texto.trim().split(".")
  if (!instancia || !porta || resto.length) throw new ErroDaTabela(`${onde}: escreva o lado como componente.porta, não "${texto}".`)
  return { instancia, porta }
}

/** "200 kN/mm" numa mola; vazio nas outras interfaces. */
function rigidez(l: LinhaDeInterface, id: string): Interface["rigidez"] {
  const dimensao = l.tipo === "mola_linear" ? "rigidez" : l.tipo === "mola_rotacional" ? "rigidez_rotacional" : null
  const texto = (l.rigidez ?? "").trim()
  if (!dimensao) return null
  const m = /^([-+\d.,eE]+)\s*(.*)$/.exec(texto)
  if (!m) throw new ErroDaTabela(`${id}: uma mola precisa da rigidez, como "200 kN/mm" ou "50 kN·m/rad".`)
  const unidade = m[2]!.trim() || (dimensao === "rigidez" ? "kN/mm" : "kN·m/rad")
  return { valor: numero(m[1]!, `${id} rigidez`), unidade, dimensao }
}

export function aplicarInterfaces(c: Conjunto, linhas: LinhaDeInterface[]): Conjunto {
  const antigas = new Map(c.interfaces.map((i) => [i.id, i]))
  const interfaces = linhas.map((l, k): Interface => {
    const id = idValido(l.id.trim(), `Interface ${k + 1}`)
    const graus = l.graus.trim().toLowerCase()
    let transferidos: Grau[] | null = null
    if (graus && graus !== "padrão" && graus !== "padrao") {
      transferidos = graus.split(/[\s,]+/).map((g) => {
        if (!GRAUS.includes(g as Grau)) throw new ErroDaTabela(`${id}: "${g}" não é grau (ux uy uz rx ry rz).`)
        return g as Grau
      })
    }
    const b = l.b.trim().toLowerCase() === "solo" || !l.b.trim() ? null : lado(l.b, id)
    return { referencial: "global", ...antigas.get(id), id, tipo: l.tipo, a: lado(l.a, id), b, transferidos, rigidez: rigidez(l, id) }
  })
  return nova(c, { interfaces })
}

export function aplicarFontes(c: Conjunto, linhas: LinhaDeFonte[]): Conjunto {
  const antigas = new Map(c.fontes.map((f) => [f.id, f]))
  const fontes = linhas.map((l, k): Fonte => {
    const id = idValido(l.id.trim(), `Fonte ${k + 1}`)
    const antiga = antigas.get(id)
    return {
      tipo: "forca", regime: "", procedencia: "", ...antiga, id, instancia: l.instancia.trim(),
      ponto: { coordenadas: [numero(l.x, `${id} x`), numero(l.y, `${id} y`), 0], referencial: "global" },
      vetor: {
        componentes: [numero(l.fx, `${id} Fx`), numero(l.fy, `${id} Fy`), 0],
        unidade: l.unidade, dimensao: "forca", referencial: "global",
      },
      variavel: l.multiplicador.trim() || null,
    }
  })
  return nova(c, { fontes })
}

export function aplicarCasos(c: Conjunto, linhas: LinhaDeCaso[]): Conjunto {
  const antigos = new Map(c.casos.map((k) => [k.id, k]))
  const casos = linhas.map((l, n) => {
    const id = idValido(l.id.trim(), `Caso ${n + 1}`)
    const parcelas = l.parcelas.split(/;|,(?=\s|\D)/).map((s) => s.trim()).filter(Boolean).map((texto) => {
      const m = /^(?:([^×*x]+)\s*[×*x]\s*)?([A-Za-z_][A-Za-z0-9_.-]*)$/.exec(texto)
      if (!m) throw new ErroDaTabela(`${id}: escreva cada parcela como fonte ou fator×fonte, não "${texto}".`)
      return { fonte: m[2]!, fator: m[1] ? numero(m[1], `${id} fator`) : 1 }
    })
    return { regime: "", fase: "", ...antigos.get(id), id, nome: l.nome.trim() || id, parcelas }
  })
  return nova(c, { casos })
}

export function aplicarParametros(c: Conjunto, linhas: LinhaDeParametro[]): Conjunto {
  const antigos = new Map(c.parametros.map((p) => [p.id, p]))
  const parametros = linhas.map((l, k): Parametro => {
    const id = idValido(l.id.trim(), `Parâmetro ${k + 1}`)
    const valor = l.valor.trim() ? { valor: numero(l.valor, id), unidade: "", dimensao: "puro" } : null
    return { escopo: "global", dimensao: "puro", origem: "", ...antigos.get(id), id, incognita: l.incognita, valor }
  })
  return nova(c, { parametros })
}

/** Cada linha é um critério U = S/R: o que mede (S), onde e o limite R. */
export function aplicarCriterios(c: Conjunto, linhas: LinhaDeCriterio[]): Conjunto {
  const antigos = new Map(c.criterios.map((k) => [k.id, k]))
  const criterios = linhas.map((l, n): Criterio => {
    const id = idValido(l.id.trim(), `Critério ${n + 1}`)
    const precisaInterface = l.solicitacao !== "momento_maximo"
    if (precisaInterface && !l.interface.trim()) throw new ErroDaTabela(`${id}: diga por qual interface passa a força ou o momento.`)
    const valor = numero(l.limite, `${id} limite`)
    if (valor <= 0) throw new ErroDaTabela(`${id}: o limite R tem que ser positivo.`)
    const antigo = antigos.get(id)
    return {
      ...antigo, id, instancia: l.instancia.trim(), condicao: l.condicao.trim() || id,
      // O modelo do subfluxo só fica se a peça é a mesma.
      modelo: antigo?.instancia === l.instancia.trim() ? (antigo.modelo ?? null) : null,
      solicitacao: { tipo: l.solicitacao, interface: precisaInterface ? l.interface.trim() : null },
      limite: { valor, unidade: l.unidade, dimensao: DIMENSAO_DA_SOLICITACAO[l.solicitacao] },
    }
  })
  return nova(c, { criterios })
}

// ---------------------------------------------------------------- o que pede conta

/** A chave do modelo sem a posição das caixas: mover no esquema não pede `/solve`. */
export function assinatura(c: Conjunto): string {
  return JSON.stringify({ ...c, revisao: 0, instancias: c.instancias.map((i) => ({ ...i, esquema: null })) })
}

// ---------------------------------------------------------------- esquema

export const CAIXA = { largura: 120, altura: 40 }
export interface Caixa { id: string; nome: string; x: number; y: number }
export interface Ligacao { id: string; tipo: TipoDeInterface; x1: number; y1: number; x2: number; y2: number; solo: boolean }
/** Direção da força na tela (y para baixo), unitária. */
export interface Seta { id: string; instancia: string; ux: number; uy: number; desloc: number }
export interface Geometria { caixas: Caixa[]; ligacoes: Ligacao[]; setas: Seta[]; largura: number; altura: number; escala: [number, number] }

/**
 * Caixas nas posições `esquema` (y para cima), cabendo em ~720×420 px. Cada eixo tem a sua escala,
 * que só reduz; mover uma caixa grava a posição dividida pela mesma escala.
 */
export function geometria(c: Conjunto): Geometria {
  const pos = c.instancias.map((i, k) => (i.esquema ?? [k * 160, 0]) as [number, number])
  const xs = pos.map((p) => p[0])
  const ys = pos.map((p) => p[1])
  const vaoX = Math.max(...xs, 0) - Math.min(...xs, 0)
  const vaoY = Math.max(...ys, 0) - Math.min(...ys, 0)
  const escala: [number, number] = [Math.min(1, 600 / (vaoX || 1)), Math.min(1, 300 / (vaoY || 1))]
  const margem = 80
  const x0 = Math.min(...xs, Infinity)
  const y1 = Math.max(...ys, -Infinity)
  const caixas = c.instancias.map((inst, k) => ({
    id: inst.id, nome: inst.nome,
    x: margem + (pos[k]![0] - x0) * escala[0], y: margem + (y1 - pos[k]![1]) * escala[1],
  }))
  const centro = new Map(caixas.map((cx) => [cx.id, cx]))
  const ligacoes = c.interfaces.flatMap((itf): Ligacao[] => {
    const a = centro.get(itf.a.instancia)
    if (!a) return []
    const b = itf.b ? centro.get(itf.b.instancia) : undefined
    if (itf.b && !b) return []
    return [{
      id: itf.id, tipo: itf.tipo, solo: !b, x1: a.x, y1: a.y,
      x2: b ? b.x : a.x, y2: b ? b.y : a.y + CAIXA.altura / 2 + 36,
    }]
  })
  const visiveis = c.fontes.filter((f) => centro.has(f.instancia) && Math.hypot(f.vetor.componentes[0], f.vetor.componentes[1]))
  // Várias forças na mesma peça se espalham ao longo da borda, na ordem de x do ponto.
  const setas = visiveis.map((f): Seta => {
    const [fx, fy] = f.vetor.componentes
    const norma = Math.hypot(fx, fy)
    const irmas = visiveis.filter((g) => g.instancia === f.instancia)
      .sort((p, q) => p.ponto.coordenadas[0] - q.ponto.coordenadas[0])
    const desloc = (irmas.indexOf(f) - (irmas.length - 1) / 2) * 34
    return { id: f.id, instancia: f.instancia, ux: fx / norma, uy: -fy / norma, desloc }
  })
  const largura = Math.max(...caixas.map((cx) => cx.x), 0) + margem + CAIXA.largura / 2
  const altura = Math.max(...caixas.map((cx) => cx.y), 0) + margem + 60
  return { caixas, ligacoes, setas, largura, altura, escala }
}

// ---------------------------------------------------------------- reações

const numeroBr = (n: number) => new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 5 }).format(n)

/** Valor da reação na unidade da tela (kN, kN·m), com o termo em cada parâmetro variável. */
export function textoDaReacao(r: Reacao): string {
  const [fator, unidade] = r.unidade === "N·mm" ? [1e-6, "kN·m"] : [1e-3, "kN"]
  if (r.valor !== null && r.valor !== undefined) return `${numeroBr(r.valor * fator)} ${unidade}`
  const termos = Object.entries(r.coeficientes ?? {}).filter(([, v]) => v !== 0)
    .map(([p, v]) => `${numeroBr(v * fator)}${p === "lambda" ? "λ" : `·${p}`}`)
  const partes = [...(r.fixo !== 0 || !termos.length ? [numeroBr(r.fixo * fator)] : []), ...termos]
  return `${partes.join(" + ").replace("+ -", "− ")} ${unidade}`
}

/** Deslocamento em mm (ou rad no giro), com o termo em cada parâmetro variável. */
export function textoDoDeslocamento(d: components["schemas"]["Deslocamento"]): string {
  const unidade = d.unidade
  if (d.valor !== null && d.valor !== undefined) return `${numeroBr(d.valor)} ${unidade}`
  const termos = Object.entries(d.coeficientes ?? {}).filter(([, v]) => v !== 0)
    .map(([p, v]) => `${numeroBr(v)}${p === "lambda" ? "λ" : `·${p}`}`)
  const partes = [...(d.fixo !== 0 || !termos.length ? [numeroBr(d.fixo)] : []), ...termos]
  return `${partes.join(" + ").replace("+ -", "− ")} ${unidade}`
}
