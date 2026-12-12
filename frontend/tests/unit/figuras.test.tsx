import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ALTURA, figuraDaPeca, LARGURA, type Valores, VARIANTES_COM_FIGURA } from "@/modules/analise-desenho/figuras"

const desenho = (id: string, valores?: Valores) => {
  const figura = figuraDaPeca(id, valores)
  if (!figura) throw new Error(`sem figura: ${id}`)
  return { figura, svg: renderToStaticMarkup(<svg>{figura.desenho}</svg>) }
}

// Valores fora do comum: zero, negativo, enorme, minúsculo. A figura precisa continuar inteira.
const EXTREMOS: Valores[] = [
  {},
  { b: 1e6, h: 1e-3, z_1: 1, z_2: 1e4, n_f: 99, d_f: 1e9, w_c: 1, n_b: 50, s_b: 1, e_b: 1e9, d_b: 1e9, N_a: 1e3, d_w: 1e9, D_m: 1, a_m: 1e9, L: 1, d_g: 1e9, d: 1e-9, t: 1e9, D_r: 1e9, r_e: 1e9, D_cubo: 1e9, h_s: 1e9, D_s: 1, M_x: 1e12, M_y: 0, n_pi: 0, n_s: 7 },
  { b: 0, h: -5, z_1: Number.NaN, a_m: 0, L: 0, M_x: 0, M_y: 1e9, t: 0, d: 0, n_b: 2, N_a: 1 },
]

describe("figuras das peças", () => {
  it("cada figura sai sem NaN e com as cotas dentro do desenho, com qualquer valor", () => {
    expect(VARIANTES_COM_FIGURA.length).toBeGreaterThanOrEqual(43)
    for (const id of VARIANTES_COM_FIGURA) {
      for (const valores of EXTREMOS) {
        const { figura, svg } = desenho(id, valores)
        expect(svg, id).not.toMatch(/NaN|Infinity/)
        for (const [chave, [x, y]] of Object.entries(figura.cotas)) {
          expect(Number.isFinite(x) && Number.isFinite(y), `${id} ${chave}`).toBe(true)
          expect(x, `${id} ${chave} x`).toBeGreaterThanOrEqual(0)
          expect(x, `${id} ${chave} x`).toBeLessThanOrEqual(LARGURA)
          expect(y, `${id} ${chave} y`).toBeGreaterThanOrEqual(8)
          expect(y, `${id} ${chave} y`).toBeLessThanOrEqual(ALTURA - 6)
        }
      }
    }
  })

  it("as cotas não mudam de letra com os valores: o campo não some enquanto se digita", () => {
    for (const id of VARIANTES_COM_FIGURA) {
      const chaves = Object.keys(desenho(id).figura.cotas).sort()
      for (const valores of EXTREMOS) expect(Object.keys(desenho(id, valores).figura.cotas).sort(), id).toEqual(chaves)
    }
  })

  it("as engrenagens têm os dentes de z_1 e z_2, e a coroa maior na razão deles", () => {
    const { figura, svg } = desenho("engrenagens", { z_1: 12, z_2: 30 })
    const contornos = [...svg.matchAll(/<path d="M([^"]+)Z"/g)].map((m) => m[1]!.split(" L").length)
    expect(contornos).toEqual([12 * 5, 30 * 5])
    const [x1] = figura.cotas.z_1!
    const [x2] = figura.cotas.z_2!
    // O centro de cada uma fica a r1 + r2 do outro, com r proporcional a z.
    const k = Math.min(196 / 42, 104 / 30)
    expect(x2 - x1).toBeCloseTo(k * 42, 6)
  })

  it("a seção, os furos, os parafusos e as espiras seguem os números", () => {
    const larga = desenho("barra-flexao", { b: 60, h: 20 }).svg
    const alta = desenho("barra-flexao", { b: 20, h: 60 }).svg
    const retangulo = (svg: string) => {
      const m = svg.match(/<rect x="[\d.]+" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"/)!
      return Number(m[1]) / Number(m[2])
    }
    expect(retangulo(larga)).toBeCloseTo(3, 6)
    expect(retangulo(alta)).toBeCloseTo(1 / 3, 6)

    const furos = (n: number) => (desenho("chapa-furo", { n_f: n }).svg.match(/<circle[^>]*fill-panel/g) ?? []).length
    expect(furos(1)).toBe(1)
    expect(furos(3)).toBe(3)

    const parafusos = (n: number) => (desenho("parafuso-excentrico", { n_b: n }).svg.match(/<circle[^>]*fill-accent-soft/g) ?? []).length
    expect(parafusos(5)).toBe(5)

    const espiras = (n: number) => {
      const svg = desenho("mola-compressao", { N_a: n }).svg
      const frente = svg.match(/<path d="([^"]+)"[^>]*class="stroke-accent"/)!
      return frente[1]!.split("M").length - 1
    }
    expect(espiras(5)).toBe(7) // as ativas e as duas das pontas
    expect(espiras(12)).toBe(14)
  })

  it("a carga do eixo fica no a_m/L, até o meio do vão", () => {
    const x = (a_m: number) => desenho("rolamento", { a_m, L: 1000 }).figura.cotas.F![0]
    expect(x(250)).toBeCloseTo(60 + 280 * 0.25 + 12, 6)
    expect(x(400)).toBeGreaterThan(x(250))
    expect(x(900)).toBeCloseTo(x(500), 6) // a_m é do mancal mais perto: passa do meio, fica no meio
  })
})
