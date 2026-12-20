/**
 * O campo na peça, pronto para o three.js: arranjos do servidor, rampa de cores e busca do nó mais próximo.
 * A cor vai por textura: a placa interpola o valor, e não a cor, e trocar a escala não refaz a malha.
 */
import { DataTexture, LinearFilter, NearestFilter, RGBAFormat, SRGBColorSpace } from "three"

import type { components } from "@/types/api"

export type CampoDoServidor = components["schemas"]["CampoNaPeca"]
export type Paleta = "sequencial" | "invertida" | "solidworks" | "divergente" | "regime"

type Cor = readonly [number, number, number]

export const PALETAS: Record<Paleta, readonly Cor[]> = {
  sequencial: [[255, 246, 205], [253, 208, 112], [249, 148, 66], [226, 80, 46], [166, 24, 48], [92, 10, 40]],
  invertida: [[92, 10, 40], [166, 24, 48], [226, 80, 46], [249, 148, 66], [253, 208, 112], [255, 246, 205]],
  solidworks: [[0, 0, 255], [0, 170, 255], [0, 255, 170], [85, 255, 0], [255, 255, 0], [255, 128, 0], [255, 0, 0]],
  // Classes, e não rampa: sempre elástico, acomodou, escoa nos dois sentidos, soma deformação.
  regime: [[221, 227, 234], [47, 127, 193], [242, 163, 58], [166, 24, 48]],
  // Diferença entre rodadas: azul onde caiu, vermelho onde subiu, cinza claro no zero.
  divergente: [[16, 78, 139], [96, 154, 203], [222, 225, 229], [226, 120, 88], [150, 24, 36]],
}
const SEM_DADO: Cor = [168, 177, 188]
const APAGADO: Cor = [205, 211, 219]

export interface Escala {
  minimo: number
  maximo: number
  paleta: Paleta
  /** Só o que passa do limite fica colorido; no FOS, o que fica abaixo dele. */
  realce?: { limite: number; abaixo: boolean }
}

export function corDe(valor: number, e: Escala): Cor {
  if (!Number.isFinite(valor)) return SEM_DADO
  if (e.realce && (e.realce.abaixo ? valor >= e.realce.limite : valor <= e.realce.limite)) return APAGADO
  const cores = PALETAS[e.paleta]
  if (e.paleta === "regime") return cores[Math.max(0, Math.min(3, Math.round(valor)))]!
  const t = Math.max(0, Math.min(1, (valor - e.minimo) / Math.max(e.maximo - e.minimo, 1e-12))) * (cores.length - 1)
  const i = Math.min(Math.floor(t), cores.length - 2)
  const a = cores[i]!, b = cores[i + 1]!
  return [0, 1, 2].map((k) => Math.round(a[k]! + (b[k]! - a[k]!) * (t - i))) as unknown as Cor
}

const LARGURA = 1024

/** Duas linhas: a rampa e o cinza de "sem dado". A opacidade de cada uma decide o que esta malha mostra. */
export function texturaDaRampa(e: Escala, comDado: boolean, semDado: boolean): DataTexture {
  const pixels = new Uint8Array(LARGURA * 2 * 4)
  for (let i = 0; i < LARGURA; i++) {
    const cor = corDe(e.minimo + (e.maximo - e.minimo) * (i + 0.5) / LARGURA, e)
    pixels.set([...cor, comDado ? 255 : 0], i * 4)
    pixels.set([...SEM_DADO, semDado ? 255 : 0], (LARGURA + i) * 4)
  }
  const textura = new DataTexture(pixels, LARGURA, 2, RGBAFormat)
  textura.colorSpace = SRGBColorSpace
  textura.magFilter = e.realce || e.paleta === "regime" ? NearestFilter : LinearFilter
  textura.minFilter = NearestFilter
  textura.needsUpdate = true
  return textura
}

function bytes(base64: string): ArrayBuffer {
  const texto = atob(base64)
  const saida = new Uint8Array(texto.length)
  for (let i = 0; i < texto.length; i++) saida[i] = texto.charCodeAt(i)
  return saida.buffer
}

const reais = (b: string) => new Float32Array(bytes(b))
const inteiros = (b: string) => new Uint32Array(bytes(b))

export interface CampoAberto {
  bruto: CampoDoServidor
  vertices: Float32Array
  triangulos: Uint32Array
  valores: Float32Array
  /** Valor do vértice sem dado trocado pelo do vizinho, para a fronteira não puxar a cor para o zero. */
  valoresCheios: Float32Array
  faces: Uint32Array
  contorno: Float32Array
  pontos: Float32Array
  pontosValor: Float32Array
  pontosId: Uint32Array
  pontosFace: Uint32Array
  /** Deslocamento em mm (x, y, z) de cada vértice, ponto do contorno e nó; vazio quando a etapa não tem UX, UY e UZ. */
  deslocamento: Float32Array
  contornoDeslocamento: Float32Array
  pontosDeslocamento: Float32Array
}

export function abrirCampo(bruto: CampoDoServidor): CampoAberto {
  const triangulos = inteiros(bruto.triangulos), valores = reais(bruto.valores)
  return {
    bruto, triangulos, valores, valoresCheios: completar(valores, triangulos),
    vertices: reais(bruto.vertices), faces: inteiros(bruto.faces), contorno: reais(bruto.contorno),
    pontos: reais(bruto.pontos), pontosValor: reais(bruto.pontos_valor), pontosId: inteiros(bruto.pontos_id),
    pontosFace: inteiros(bruto.pontos_face),
    deslocamento: reais(bruto.deslocamento), contornoDeslocamento: reais(bruto.contorno_deslocamento), pontosDeslocamento: reais(bruto.pontos_deslocamento),
  }
}

export function completar(valores: Float32Array, triangulos: Uint32Array): Float32Array {
  const cheios = valores.slice()
  for (let i = 0; i < triangulos.length; i += 3) {
    const tres = [triangulos[i]!, triangulos[i + 1]!, triangulos[i + 2]!]
    const bom = tres.find((v) => Number.isFinite(valores[v]))
    if (bom === undefined) continue
    for (const v of tres) if (!Number.isFinite(cheios[v])) cheios[v] = valores[bom]!
  }
  for (let i = 0; i < cheios.length; i++) if (!Number.isFinite(cheios[i])) cheios[i] = 0
  return cheios
}

/** Posições com o deslocamento ampliado; sem deslocamento, as originais. */
export function deslocar(posicoes: Float32Array, deslocamento: Float32Array, vezes: number, saida = new Float32Array(posicoes.length)) {
  const move = vezes !== 0 && deslocamento.length === posicoes.length
  for (let i = 0; i < posicoes.length; i++) saida[i] = posicoes[i]! + (move ? vezes * deslocamento[i]! : 0)
  return saida
}

/** Ampliação redonda (1, 2 ou 5 × 10ⁿ) que leva o maior deslocamento a perto de 8 % da peça. */
export function ampliacaoBoa(maximo: number | null | undefined, tamanho: number): number {
  if (!maximo || maximo <= 0 || tamanho <= 0) return 1
  const alvo = 0.08 * tamanho / maximo, potencia = 10 ** Math.floor(Math.log10(alvo))
  return (alvo >= 5 * potencia ? 5 : alvo >= 2 * potencia ? 2 : 1) * potencia
}

/** Índice do ponto mais próximo de (x, y, z), até `alcance`; -1 se nenhum. */
export function pontoPerto(c: { pontos: Float32Array }, x: number, y: number, z: number, alcance: number): number {
  let melhor = -1, menor = alcance * alcance
  for (let i = 0, j = 0; j < c.pontos.length; i++, j += 3) {
    const dx = c.pontos[j]! - x, dy = c.pontos[j + 1]! - y, dz = c.pontos[j + 2]! - z
    const d = dx * dx + dy * dy + dz * dz
    if (d < menor) { menor = d; melhor = i }
  }
  return melhor
}

export function faceDoPonto(c: CampoAberto, i: number): { face: string; faceId: string } {
  const face = c.bruto.faces_dos_pontos[c.pontosFace[i] ?? -1]
  return { face: face?.nome ?? "", faceId: face?.id ?? "" }
}
