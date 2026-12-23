/**
 * As unidades das contas. A unidade de verdade (kg, m, kN/m², °C, GB) é conferida e convertida; a moeda só
 * acompanha o número; a contagem (peças, meses) aparece ao lado dele e some na multiplicação. Por isso
 * `kg × R$/kg` dá R$, e `t × R$/kg` também, com o fator certo.
 *
 * O número anda sempre na unidade em que aparece: `6 m × 38,7 kg/m` é 6 × 38,7, como na calculadora, e só
 * converte quando as duas unidades são diferentes.
 */
import { UNIDADES } from "@/lib/variaveis"

/** Força, comprimento, tempo, temperatura e informação. Base: N, mm, s, K e byte; massa em t. */
type Dim = readonly [f: number, l: number, t: number, k: number, b: number]
const PURO: Dim = [0, 0, 0, 0, 0]
interface Definicao { fator: number; dim: Dim; angulo?: boolean; /** Zero da escala, em K (°C e °F). */ zero?: number }

const de = (fator: number, ...dim: number[]): Definicao => ({ fator, dim: [0, 1, 2, 3, 4].map((i) => dim[i] ?? 0) as unknown as Dim })
const FORCA = [1, 0, 0], COMPRIMENTO = [0, 1, 0], TEMPO = [0, 0, 1], AREA = [0, 2, 0], VOLUME = [0, 3, 0], PRESSAO = [1, -2, 0], ENERGIA = [1, 1, 0], POTENCIA = [1, 1, -1], MASSA = [1, -1, 2]
const TODAS: Record<string, Definicao> = {
  ...Object.fromEntries(Object.entries(UNIDADES).filter(([a]) => a !== "%").map(([a, [fator, dim, angulo]]) => [a, { ...de(fator, ...dim), ...(angulo ? { angulo } : {}) }])),
  nm: de(1e-6, ...COMPRIMENTO), mi: de(1_609_344, ...COMPRIMENTO), yd: de(914.4, ...COMPRIMENTO), ha: de(1e10, ...AREA), acre: de(4.046_856_422e9, ...AREA), alq: de(2.42e10, ...AREA),
  mL: de(1e3, ...VOLUME), ml: de(1e3, ...VOLUME), l: de(1e6, ...VOLUME), dL: de(1e5, ...VOLUME), gal: de(3.785_411_784e6, ...VOLUME),
  lb: de(4.535_923_7e-4, ...MASSA), oz: de(2.834_952_3e-5, ...MASSA), mg: de(1e-9, ...MASSA),
  ms: de(1e-3, ...TEMPO), dia: de(86_400, ...TEMPO), dias: de(86_400, ...TEMPO), semana: de(604_800, ...TEMPO), semanas: de(604_800, ...TEMPO), Hz: de(1, 0, 0, -1), kHz: de(1e3, 0, 0, -1), MHz: de(1e6, 0, 0, -1),
  atm: de(0.101_325, ...PRESSAO), mmHg: de(1.333_223_9e-4, ...PRESSAO), mca: de(9.806_65e-3, ...PRESSAO), mbar: de(1e-4, ...PRESSAO), hPa: de(1e-4, ...PRESSAO),
  Wh: de(3.6e6, ...ENERGIA), kWh: de(3.6e9, ...ENERGIA), MWh: de(3.6e12, ...ENERGIA), MJ: de(1e9, ...ENERGIA), GJ: de(1e12, ...ENERGIA), cal: de(4_186.8, ...ENERGIA), kcal: de(4.186_8e6, ...ENERGIA), BTU: de(1.055_055_85e6, ...ENERGIA),
  GW: de(1e12, ...POTENCIA), TR: de(3.516_852_8e6, ...POTENCIA), "BTU/h": de(293.071_07, ...POTENCIA),
  K: de(1, 0, 0, 0, 1), "°C": { ...de(1, 0, 0, 0, 1), zero: 273.15 }, "°F": { ...de(5 / 9, 0, 0, 0, 1), zero: 459.67 * (5 / 9) },
  B: de(1, 0, 0, 0, 0, 1), kB: de(1e3, 0, 0, 0, 0, 1), MB: de(1e6, 0, 0, 0, 0, 1), GB: de(1e9, 0, 0, 0, 0, 1), TB: de(1e12, 0, 0, 0, 0, 1), bit: de(0.125, 0, 0, 0, 0, 1), Mbit: de(1.25e5, 0, 0, 0, 0, 1), Gbit: de(1.25e8, 0, 0, 0, 0, 1),
}
export const MOEDAS = ["R$", "US$", "€", "£", "$"] as const
/** Contam coisas ou tempo de calendário: aparecem ao lado do número e somem na conta. */
export const CONTAGENS = new Set(["un", "und", "unid", "unidade", "unidades", "pç", "pçs", "pc", "peça", "peças", "vez", "vezes", "mês", "meses", "ano", "anos", "barra", "barras", "conjunto", "conjuntos", "cj", "lote", "lotes",
  "item", "itens", "pessoa", "pessoas", "viagem", "viagens", "caixa", "caixas", "saco", "sacos", "lata", "latas", "folha", "folhas", "parcela", "parcelas", "ponto", "pontos", "aluno", "alunos", "piece", "pieces", "pcs", "unit", "units", "month", "months",
  "year", "years", "people", "person", "box", "boxes", "item", "items", "times"])

/** Átomos com expoente: `{ kg: 1, m: -1 }`. */
type Atomos = Readonly<Record<string, number>>
export interface Unidade {
  reais: Atomos
  moeda: Atomos
  /** O texto quando há contagem ou nome que não é unidade: só acompanha o número. */
  rotulo?: string
  pct?: boolean
}
export const SEM_UNIDADE: Unidade = { reais: {}, moeda: {} }
export const PORCENTO: Unidade = { ...SEM_UNIDADE, pct: true }

const SOBRESCRITO: Record<string, number> = { "²": 2, "³": 3, "⁴": 4 }
const POTENCIAS: Record<number, string> = { 1: "", 2: "²", 3: "³", 4: "⁴" }
const ATOMOS = [...Object.keys(TODAS), ...MOEDAS].sort((a, b) => b.length - a.length)
const semZero = (a: Record<string, number>): Atomos => Object.fromEntries(Object.entries(a).filter(([, n]) => n !== 0))
const guardadas = new Map<string, Unidade>()

/** A unidade escrita numa coluna ou depois de um número. A que não se conhece vira só um nome. */
export function lerUnidade(texto: string): Unidade {
  const limpo = texto.trim()
  let pronta = guardadas.get(limpo)
  if (!pronta) guardadas.set(limpo, pronta = ler(limpo))
  return pronta
}
function ler(limpo: string): Unidade {
  if (!limpo || limpo === "—" || limpo === "-") return SEM_UNIDADE
  if (limpo.startsWith("%")) return limpo === "%" ? PORCENTO : { ...PORCENTO, rotulo: limpo }
  const reais: Record<string, number> = {}, moeda: Record<string, number> = {}, s = limpo.replace(/[()]/g, "")
  let i = 0, sinal = 1, nomes = 0
  while (i < s.length) {
    const resto = s.slice(i), nome = /^[\p{L}][\p{L}.]*/u.exec(resto)?.[0] ?? ""
    const atomo = ATOMOS.find((a) => resto.startsWith(a) && !/^\p{L}/u.test(resto.slice(a.length)))
    if (atomo) {
      i += atomo.length
      const potencia = /^(?:\^(-?\d)|([²³⁴])|([234])(?!\d))/.exec(s.slice(i))
      const n = potencia ? Number(potencia[1] ?? potencia[3] ?? SOBRESCRITO[potencia[2]!]) : 1
      i += potencia?.[0].length ?? 0
      const onde = (MOEDAS as readonly string[]).includes(atomo) ? moeda : reais
      onde[atomo] = (onde[atomo] ?? 0) + sinal * n
    } else if (nome) {
      i += nome.length
      nomes++
    } else return { ...SEM_UNIDADE, rotulo: limpo }
    if (i === s.length) break
    const separador = s[i]
    if (separador === "/") sinal = -1
    else if (separador !== "·" && separador !== "*" && separador !== "." && separador !== " ") return { ...SEM_UNIDADE, rotulo: limpo }
    if (++i === s.length) return { ...SEM_UNIDADE, rotulo: limpo }
  }
  return { reais: semZero(reais), moeda: semZero(moeda), ...(nomes ? { rotulo: limpo } : {}) }
}

const vezes = (d: Dim, n: number) => d.map((x) => x * n) as unknown as Dim
const mais = (a: Dim, b: Dim) => a.map((x, i) => x + b[i]!) as unknown as Dim
const igual = (a: Dim, b: Dim) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-9)

const dimensao = (u: Unidade): Dim => Object.entries(u.reais).reduce((d, [a, n]) => mais(d, vezes(TODAS[a]!.dim, n)), PURO)
const fatorDaBase = (u: Unidade): number => Object.entries(u.reais).reduce((f, [a, n]) => f * TODAS[a]!.fator ** n, u.pct ? 0.01 : 1)
export const mesmaGrandeza = (a: Unidade, b: Unidade) => igual(dimensao(a), dimensao(b))
export const ehPura = (u: Unidade) => igual(dimensao(u), PURO)
export const ehAngulo = (u: Unidade) => Object.keys(u.reais).some((a) => TODAS[a]!.angulo)
export const ehTempo = (u: Unidade) => igual(dimensao(u), [0, 0, 1, 0, 0])
/** Nada escrito: nem unidade, nem moeda, nem contagem. */
export const semNada = (u: Unidade) => !u.rotulo && !u.pct && !Object.keys(u.reais).length && !Object.keys(u.moeda).length

/** 0,001 em vez de 0,0010000000000000002: o fator é uma razão exata de unidades. */
function exato(k: number): number {
  const inteiro = Math.round(k)
  if (inteiro !== 0 && Math.abs(k - inteiro) < 1e-11 * Math.abs(k)) return inteiro
  const inverso = Math.round(1 / k)
  if (inverso !== 0 && Math.abs(1 / k - inverso) < 1e-11 * Math.abs(1 / k)) return 1 / inverso
  return Number(k.toPrecision(15))
}
/** Por quanto multiplicar um número em `de` para lê-lo em `para` (mesma grandeza). */
export const converter = (deUnidade: Unidade, para: Unidade): number => exato(fatorDaBase(deUnidade) / fatorDaBase(para))
/** Como `converter`, somando a diferença do zero quando é a temperatura do termômetro (°C, °F). */
export function levarPara(deUnidade: Unidade, para: Unidade): (v: number) => number {
  const k = converter(deUnidade, para), zero = (u: Unidade) => { const [a, n] = Object.entries(u.reais)[0] ?? []; return Object.keys(u.reais).length === 1 && n === 1 ? TODAS[a!]!.zero ?? 0 : 0 }
  const [z1, z2] = [zero(deUnidade), zero(para)]
  if (z1 === z2) return k === 1 ? (v) => v : (v) => v * k
  const f = fatorDaBase(para)
  return (v) => Number((v * k + (z1 - z2) / f).toPrecision(14))
}

/** A unidade do produto (`sinal` 1) ou do quociente (−1) e por quanto multiplicar a conta dos números. */
export function unir(a: Unidade, b: Unidade, sinal: 1 | -1): { unidade: Unidade; fator: number } {
  let fator = (a.pct ? 0.01 : 1) * (b.pct ? 0.01 ** sinal : 1)
  const reais: Record<string, number> = { ...a.reais }
  for (const [atomo, n] of Object.entries(b.reais)) {
    // mm com m, kN com N: fica a que já estava, e a outra se converte nela.
    const parente = atomo in reais ? atomo : Object.keys(reais).find((x) => igual(TODAS[x]!.dim, TODAS[atomo]!.dim) && !!TODAS[x]!.angulo === !!TODAS[atomo]!.angulo)
    if (parente && parente !== atomo) fator *= (TODAS[atomo]!.fator / TODAS[parente]!.fator) ** (sinal * n)
    reais[parente ?? atomo] = (reais[parente ?? atomo] ?? 0) + sinal * n
  }
  const moeda: Record<string, number> = { ...a.moeda }
  for (const [atomo, n] of Object.entries(b.moeda)) moeda[atomo] = (moeda[atomo] ?? 0) + sinal * n
  return { unidade: { reais: semZero(reais), moeda: semZero(moeda) }, fator: exato(fator) }
}

/** `m` ao quadrado, a raiz de `mm²`, e por quanto multiplicar o número. `null` quando não dá uma unidade inteira. */
export function elevar(u: Unidade, n: number): { unidade: Unidade; fator: number } | null {
  const inteiros = (a: Atomos) => Object.values(a).every((x) => Math.abs(x * n - Math.round(x * n)) < 1e-9)
  const potencia = (a: Atomos) => semZero(Object.fromEntries(Object.entries(a).map(([k, x]) => [k, Math.round(x * n)])))
  if (inteiros(u.reais) && inteiros(u.moeda)) return { unidade: { reais: potencia(u.reais), moeda: potencia(u.moeda) }, fator: 1 }
  // √(kN·m ÷ MPa ÷ mm) não tem expoente inteiro átomo por átomo, mas é uma área: sai em mm.
  const natural = naUnidadeNatural(u)
  if (!natural || !inteiros(natural.reais) || !inteiros(u.moeda)) return null
  return { unidade: { reais: potencia(natural.reais), moeda: potencia(u.moeda) }, fator: converter(u, natural) ** n }
}

export function textoDaUnidade(u: Unidade): string {
  if (u.rotulo) return u.rotulo
  if (u.pct) return "%"
  const pedacos = (a: Atomos, sinal: number) => Object.entries(a).filter(([, n]) => Math.sign(n) === sinal)
    .map(([k, n]) => k + (POTENCIAS[Math.abs(n)] ?? `^${Math.abs(n)}`))
  const cima = [...pedacos(u.moeda, 1), ...pedacos(u.reais, 1)], baixo = [...pedacos(u.moeda, -1), ...pedacos(u.reais, -1)]
  if (!cima.length && !baixo.length) return ""
  return (cima.join("·") || "1") + (baixo.length ? `/${baixo.length > 1 ? `(${baixo.join("·")})` : baixo[0]!}` : "")
}

/** A unidade mais natural de cada grandeza, para o resultado em que ninguém disse qual quer. */
const NATURAIS: readonly [Dim, string][] = ([
  [FORCA, "kN"], [COMPRIMENTO, "mm"], [ENERGIA, "kN·m"], [PRESSAO, "MPa"], [[1, -1], "kN/m"], [AREA, "mm²"], [VOLUME, "mm³"], [[0, 4], "mm⁴"], [TEMPO, "s"], [[0, 0, -1], "1/s"], [POTENCIA, "kW"], [MASSA, "kg"],
  [[0, 1, -1], "m/s"], [[0, 3, -1], "m³/h"], [[1, -1, 1], "kg/s"], [[1, -4, 2], "kg/m³"], [[0, 0, 0, 1], "K"], [[0, 0, 0, 0, 1], "MB"], [[0, 0, -1, 0, 1], "MB/s"],
] as [number[], string][]).map(([d, u]) => [de(1, ...d).dim, u])
/** As compostas que se leem bem do jeito que saíram; as outras aparecem na unidade natural da grandeza. */
const COMUNS = new Set(["kN·m", "N·m", "N·mm", "kgf·m", "tf·m", "kN/m", "N/mm", "N/m", "kgf/m", "tf/m", "kN/m²", "N/mm²", "N/m²", "kgf/cm²", "kgf/m²", "tf/m²", "kN/m³", "kg/m", "kg/m²", "g/m²",
  "kg/m³", "g/cm³", "g/L", "kg/L", "t/m³", "t/m", "m/s", "km/h", "m/min", "mm/s", "cm/s", "m/s²", "m³/h", "m³/s", "m³/dia", "L/min", "L/s", "L/h", "L/dia", "kg/h", "kg/s", "t/h", "t/dia", "kg/dia", "W/m²", "kW/m²", "km/L", "L/km", "kWh/m²", "kWh/dia",
  "MB/s", "GB/dia", "kJ/kg", "kJ/(kg·K)", "kJ/(kg·°C)", "W/(m·K)", "W/(m²·K)", "W/(m·°C)", "W/(m²·°C)", "J/(kg·K)", "1/s", "1/m", "1/°C", "1/K"])

function naUnidadeNatural(u: Unidade): Unidade | null {
  const d = dimensao(u), achada = NATURAIS.find(([x]) => igual(x, d))
  return achada ? { ...lerUnidade(achada[1]), moeda: u.moeda } : null
}
/** A unidade para mostrar um resultado que ninguém disse em qual quer. */
export function unidadeDeMostrar(u: Unidade): Unidade {
  const quantos = Object.keys(u.reais).length
  if (u.pct || !quantos) return u
  // `mm·m/m` sem dimensão e sem moeda é número puro; com ângulo, continua ângulo.
  if (ehPura(u) && !ehAngulo(u)) return { reais: {}, moeda: u.moeda }
  const so = textoDaUnidade({ reais: u.reais, moeda: {} })
  if (quantos === 1 && Math.abs(Object.values(u.reais)[0]!) <= 4) return u
  return COMUNS.has(so) || Object.keys(u.moeda).length ? u : naUnidadeNatural(u) ?? u
}
const MENORES: Record<string, string> = { "kN·m": "N·m", kN: "N", MPa: "kPa", kW: "W", kg: "g", "m³/h": "L/h", MB: "kB", "m/s": "mm/s" }
/** Carga por área fica em kN/m²; tensão, que passa de mil, é MPa. */
const MAIORES: Record<string, string> = { "kN/m²": "MPa", "N/m²": "kPa" }
/** Um resultado miúdo ou enorme muda de degrau: 0,08 kN·m vira 80 N·m, e 9.375 kN/m², 9,375 MPa. */
export function descer(u: Unidade, v: number): { u: Unidade; k: number } | null {
  const degraus = v === 0 || Object.keys(u.moeda).length || u.rotulo ? {} : Math.abs(v) < 0.5 ? MENORES : Math.abs(v) >= 1000 ? MAIORES : {}, menor = degraus[textoDaUnidade(u)]
  if (!menor) return null
  const nova = lerUnidade(menor)
  return { u: nova, k: converter(u, nova) }
}
/** As unidades em que se pode ler um resultado, para o menu dele. */
export function parentes(u: Unidade): string[] {
  const d = dimensao(u)
  if (u.pct || igual(d, PURO)) return u.pct || (semNada(u)) ? ["", "%"] : ehAngulo(u) ? ["°", "rad"] : []
  const simples = Object.entries(TODAS).filter(([a, x]) => igual(x.dim, d) && !["dias", "semanas", "grau", "graus", "um", "in", "l", "ml", "pe"].includes(a)).map(([a]) => a)
  const compostas = ["m²", "cm²", "mm²", "km²", "m³", "cm³", "mm³", "cm⁴", "mm⁴", "m⁴", ...COMUNS].filter((t) => igual(dimensao(lerUnidade(t)), d))
  return [...new Set([...simples, ...compostas])].filter((t) => igual(dimensao(lerUnidade(t)), d))
}
