import { describe, expect, it } from "vitest"

import {
  campoDaChave, casosDoModelo, comComprimento, encaixar, fmt, gravarNaChave, modeloInicial, moverItem, novoId, passoDaGrade,
  semItem, valorNaSerie, vinculosQueValem, type ModeloDaViga,
} from "@/modules/vigas/lib/viga"

const base = (): ModeloDaViga => ({
  ...modeloInicial(),
  cargas: [
    { id: "q1", tipo: "distribuida", x_m: 0, x2_m: 6, valor: -10, caso: "" },
    { id: "P1", tipo: "forca", x_m: 2, valor: -5, caso: "Sobrecarga" },
  ],
})

describe("ids da barra", () => {
  it("apoios por letra e cargas pelo prefixo, sem repetir", () => {
    expect(novoId(base(), "")).toBe("C")
    expect(novoId(base(), "P")).toBe("P2")
    expect(novoId(base(), "R")).toBe("R1")
    expect(novoId(semItem(base(), "A"), "")).toBe("A")
  })
})

describe("grade e encaixe", () => {
  it("passo redondo perto de L/60", () => {
    expect(passoDaGrade(6)).toBe(0.1)
    expect(passoDaGrade(1.2)).toBe(0.02)
    expect(passoDaGrade(10)).toBe(0.2)
    expect(passoDaGrade(0.5)).toBeCloseTo(0.01)
  })
  it("encaixa no ponto que existe, senão na grade, e Alt deixa livre", () => {
    const m = base()
    expect(encaixar(2.03, m, 0.05)).toEqual({ x: 2, ponto: true })
    expect(encaixar(3.04, m, 0.01)).toEqual({ x: 3, ponto: false })
    expect(encaixar(3.0437, m, 0.01, true)).toEqual({ x: 3.044, ponto: false })
    expect(encaixar(9, m, 0.01).x).toBe(6)
    // O próprio item não puxa: P1 sai de 2 m sem grudar nele.
    expect(encaixar(2.03, m, 0.05, false, "P1")).toEqual({ x: 2, ponto: false })
  })
})

describe("mudanças no desenho", () => {
  it("a distribuída anda inteira e não sai da barra", () => {
    const m = { ...base(), cargas: [{ id: "q1", tipo: "distribuida" as const, x_m: 1, x2_m: 3, valor: -1, caso: "" }] }
    expect(moverItem(m, "q1", 2).cargas![0]).toMatchObject({ x_m: 2, x2_m: 4 })
    expect(moverItem(m, "q1", 5.5).cargas![0]).toMatchObject({ x_m: 4, x2_m: 6 })
    expect(moverItem(m, "q1", -1).cargas![0]).toMatchObject({ x_m: 0, x2_m: 2 })
  })
  it("o novo comprimento leva o que estava na ponta direita", () => {
    const m = comComprimento(base(), 8)
    expect(m.L_m).toBe(8)
    expect(m.apoios!.find((a) => a.id === "B")!.x_m).toBe(8)
    expect(m.cargas!.find((c) => c.id === "q1")).toMatchObject({ x_m: 0, x2_m: 8 })
    expect(m.cargas!.find((c) => c.id === "P1")!.x_m).toBe(2)
  })
  it("casos na ordem em que aparecem, vazio é Permanente", () => {
    expect(casosDoModelo(base())).toEqual(["Permanente", "Sobrecarga"])
  })
})

describe("leitura dos diagramas", () => {
  const xs = [0, 1, 2, 2, 3]
  const ys = [0, 10, 10, -20, -20]
  it("reta entre amostras e, no salto, o lado de maior módulo", () => {
    expect(valorNaSerie(xs, ys, 0.5)).toBe(5)
    expect(valorNaSerie(xs, ys, 2)).toBe(-20)
    expect(valorNaSerie(xs, ys, 2.5)).toBe(-20)
    expect(valorNaSerie(xs, ys, -1)).toBe(0)
    expect(valorNaSerie(xs, ys, 9)).toBe(-20)
    expect(valorNaSerie([], [], 1)).toBeNull()
  })
  it("número em pt-BR, sem -0 nem ruído", () => {
    expect(fmt(37.5)).toBe("37,5")
    expect(fmt(-1e-14)).toBe("0")
    expect(fmt(2.4999999)).toBe("2,5")
    expect(fmt(1234567)).toBe("1,23e+6")
    expect(fmt(null)).toBe("—")
  })
})

describe("variáveis nas cargas", () => {
  it("o valor e o valor no fim do trecho recebem variável; força pontual não tem fim", () => {
    const m = base()
    expect(campoDaChave(m, "q1:valor")).toEqual({ valor: -10, unidade: "kN/m" })
    expect(campoDaChave(m, "q1:valor2")).toEqual({ valor: -10, unidade: "kN/m" })
    expect(campoDaChave(m, "P1:valor2")).toBeNull()
    expect(campoDaChave(m, "X:valor")).toBeNull()
    expect(gravarNaChave(m, "P1:valor", -7).cargas!.find((c) => c.id === "P1")!.valor).toBe(-7)
  })
  it("só guarda o vínculo de campo que ainda tem o número da variável", () => {
    const vinculo = { expressao: "-F", usa: { F: 5000 }, valor_base: -5000, valor: -5, unidade: "kN", rotulo: "Força P1: valor" }
    const m = base()
    expect(Object.keys(vinculosQueValem(m, { "P1:valor": vinculo }))).toEqual(["P1:valor"])
    expect(Object.keys(vinculosQueValem(gravarNaChave(m, "P1:valor", -6), { "P1:valor": vinculo }))).toEqual([])
    expect(Object.keys(vinculosQueValem(semItem(m, "P1"), { "P1:valor": vinculo }))).toEqual([])
  })
})
