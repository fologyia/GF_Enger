import { describe, expect, it } from "vitest"

import { extremos, proximaEscala, texto, valorEm } from "@/modules/conjuntos/lib/diagramas"

describe("diagramas sobre as peças", () => {
  const pts = [{ s: 0 }, { s: 1000 }, { s: 3000 }]

  it("interpola o valor entre os pontos e segura nas pontas", () => {
    expect(valorEm(pts, [0, 10, 30], 500)).toBeCloseTo(5)
    expect(valorEm(pts, [0, 10, 30], 2000)).toBeCloseTo(20)
    expect(valorEm(pts, [0, 10, 30], -50)).toBe(0)
    expect(valorEm(pts, [0, 10, 30], 9000)).toBe(30)
  })

  it("acha o maior positivo e o menor negativo, sem ruído", () => {
    expect(extremos([0, 1, 2, 3], [0, 5, -2, 1e-6], 5)).toEqual([{ s: 1, v: 5 }, { s: 2, v: -2 }])
    // Só ruído frente ao maior da estrutura: nenhum rótulo.
    expect(extremos([0, 1], [1e-3, -1e-3], 1000)).toEqual([])
  })

  it("escreve na unidade da tela", () => {
    expect(texto("M", -5e6)).toBe("-5 kN·m")
    expect(texto("N", -21213.2)).toBe("-21,21 kN")
    expect(texto("flecha", 1.5)).toBe("1,5 mm")
  })

  it("a escala anda pelos passos e para nas pontas", () => {
    expect(proximaEscala(1, 1)).toBe(2)
    expect(proximaEscala(1, -1)).toBe(0.5)
    expect(proximaEscala(8, 1)).toBe(8)
    expect(proximaEscala(0.25, -1)).toBe(0.25)
  })
})
