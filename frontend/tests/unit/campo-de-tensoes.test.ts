import { describe, expect, it } from "vitest"

import { bilinear, celula, cor, lerCampo, tensaoEm, type CampoDeTensoes } from "@/modules/secao/lib/campo"

function b64(valores: number[]): string {
  const bytes = new Uint8Array(new Float32Array(valores).buffer)
  return btoa(String.fromCharCode(...bytes))
}

/** Grade 3×3 (2×2 células) de 0 a 20 mm; o nó do canto (20, 20) fica sem valor. */
function campo(): CampoDeTensoes {
  const xs = [0, 10, 20], ys = [0, 10, 20]
  const no = (f: (x: number, y: number) => number) =>
    xs.flatMap((x) => ys.map((y) => (x === 20 && y === 20 ? NaN : f(x, y))))
  return {
    caixa: [0, 0, 20, 20], xs, ys,
    tau_x: b64(no((x) => x)), tau_y: b64(no(() => 0)), mises: b64(no((x, y) => x + y)),
    sigma: { a: 5, b: 1, c: 0, xc: 10, yc: 10 },
    sigma_max: 15, sigma_min: -5, tau_max: 18, mises_max: 30,
    ponto_tau: null, ponto_mises: null, linha_neutra: null,
    partes: [{ tipo: "poligono", x: 0, y: 0, r: 0, furo: false, pontos: [[0, 0], [20, 0], [20, 20], [0, 20]] }],
  }
}

describe("campo de tensões da seção", () => {
  it("acha a célula pela busca binária e diz -1 fora da grade", () => {
    expect(celula([0, 10, 20], 0)).toBe(0)
    expect(celula([0, 10, 20], 9.99)).toBe(0)
    expect(celula([0, 10, 20], 10)).toBe(1)
    expect(celula([0, 10, 20], 20)).toBe(1)
    expect(celula([0, 10, 20], -0.1)).toBe(-1)
    expect(celula([0, 10, 20], 20.1)).toBe(-1)
  })

  it("interpola bilinear e é exata para campo linear", () => {
    const c = lerCampo(campo())
    expect(bilinear(c, c.mises, 0, 0, 3, 4)).toBeCloseTo(7, 5)
    expect(bilinear(c, c.mises, 0, 1, 2.5, 17.5)).toBeCloseTo(20, 5)
    // no nó, o valor do nó
    expect(bilinear(c, c.mises, 1, 0, 10, 0)).toBeCloseTo(10, 5)
  })

  it("refaz os pesos quando falta um nó da célula", () => {
    const c = lerCampo(campo())
    const v = bilinear(c, c.mises, 1, 1, 15, 15)! // três nós: (10,10)=20, (20,10)=30, (10,20)=30
    expect(v).toBeGreaterThan(20)
    expect(v).toBeLessThan(30)
  })

  it("σ é o plano exato e τ tem o teto do mapa", () => {
    const c = lerCampo(campo())
    const t = tensaoEm(c, 12, 3)!
    expect(t.sigma).toBeCloseTo(7, 6)
    expect(t.tau).toBeCloseTo(12, 5)
    expect(tensaoEm(c, 25, 3)).toBeNull()
  })

  it("cores: branco no zero, tração quente, compressão fria", () => {
    const c = campo()
    expect(cor("sigma", 0, c)).toEqual([255, 255, 255])
    const [r, , b] = cor("sigma", 15, c)
    expect(r).toBeGreaterThan(b)
    const [r2, , b2] = cor("sigma", -15, c)
    expect(b2).toBeGreaterThan(r2)
    expect(cor("mises", 30, c)).toEqual([194, 65, 93])
  })
})
