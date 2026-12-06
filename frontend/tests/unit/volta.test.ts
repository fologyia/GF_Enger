import { describe, expect, it } from "vitest"

import { marcaComOsNumeros } from "@/modules/formula-studio/lib/volta"

const marca = { id: "m1", alvo: "F", conferir: false, valores: { d: 20, t: 10 }, ligacoes: { d: "a" } }

describe("volta do Montador para a marca", () => {
  it("leva só as letras da marca e solta a ligação da letra que mudou", () => {
    const r = marcaComOsNumeros(marca, { valores: { d: 24, t: 10, x: 1 }, alvo: "F", adotado: null })
    expect(r.valores).toEqual({ d: 24, t: 10 })
    expect(r.ligacoes).toEqual({})
    expect(r.conferir).toBe(false)
  })
  it("com valor adotado, a marca confere esse valor", () => {
    const r = marcaComOsNumeros(marca, { valores: { d: 20, t: 10 }, alvo: "F", adotado: 25000 })
    expect(r.valores).toEqual({ d: 20, t: 10, F: 25000 })
    expect(r.ligacoes).toEqual({ d: "a" })
    expect(r.conferir).toBe(true)
  })
})
