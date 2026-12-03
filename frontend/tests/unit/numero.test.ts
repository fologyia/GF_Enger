/**
 * Os casos de `tests/test_editor_numerico_js.py` do original (fologyia/engenering@7d2e5b2),
 * agora contra a leitura portada para TypeScript.
 */
import { describe, expect, it } from "vitest"

import { lerValorDigitado, passoDoValor, vizinhos } from "@/lib/numero"

const ler = (texto: string, atual = 100, unidade = "mm") => lerValorDigitado(texto, atual, unidade)

describe("vizinhos da série", () => {
  const serie = [3.0, 4.75, 5.0, 6.3, 8.0, 9.5, 12.5, 16.0, 25.0]
  it.each([
    [7.0, [5.0, 6.3, 8.0, 9.5]],
    [8.0, [5.0, 6.3, 8.0, 9.5, 12.5]],
    [1.0, [3.0, 4.75]],
    [100.0, [16.0, 25.0]],
    [3.0, [3.0, 4.75, 5.0]],
  ])("%s", (valor, esperado) => {
    expect(vizinhos(serie, valor)).toEqual(esperado)
  })
})

describe("número e conta", () => {
  it.each([
    ["150", 150.0],
    ["1,5", 1.5],
    ["1.5", 1.5],
    ["1.200,5", 1200.5],
    ["300/2", 150.0],
    ["2*150+10", 310.0],
    ["(100+50)/3", 50.0],
    ["2x150", 300.0],
    ["-20", -20.0],
  ])("%s", (texto, esperado) => {
    expect(ler(texto).valor).toBeCloseTo(esperado, 9)
  })
})

describe("unidade digitada converte para a do campo", () => {
  it.each([
    ["1,5 m", "mm", 1500.0],
    ["2 pol", "mm", 50.8],
    ['2"', "mm", 50.8],
    ["10 cm", "mm", 100.0],
    ["3000 mm", "m", 3.0],
    ["5 kN", "N", 5000.0],
    ["500 N", "kN", 0.5],
    ["100 kgf", "kN", 0.980665],
    ["2 tf", "kN", 19.6133],
    ["10 bar", "MPa", 1.0],
    ["1500 N·mm", "N·m", 1.5],
    ["2 kN.m", "N·m", 2000.0],
    ["300/2 mm", "mm", 150.0],
    ["2 cm²", "mm²", 200.0],
  ])("%s em %s", (texto, unidade, esperado) => {
    expect(ler(texto, 100, unidade).valor).toBeCloseTo(esperado, 6)
  })
})

describe("valor relativo parte do atual", () => {
  it.each([
    ["+10", 110.0],
    ["*1,5", 150.0],
    ["/4", 25.0],
    ["+5 cm", 150.0],
  ])("%s", (texto, esperado) => {
    expect(ler(texto, 100).valor).toBeCloseTo(esperado, 9)
  })
})

describe("digitação ruim vira motivo e não número", () => {
  it.each([
    ["", "mm", "Digite"],
    ["abc", "mm", "não combina"],
    ["5 kN", "mm", "não combina"],
    ["5 mm", "", "não tem unidade"],
    ["3+", "mm", "Não entendi"],
    ["(2", "mm", "Não entendi"],
    ["1/0", "mm", "Não entendi"],
    ["/0", "mm", "dividir por zero"],
  ])("%j em %s", (texto, unidade, trecho) => {
    const lido = ler(texto, 100, unidade)
    expect(lido.valor).toBeUndefined()
    expect(lido.erro).toContain(trecho)
  })
})

it("texto do usuário não é executado", () => {
  expect(ler("process.exit(1)").erro).toBeDefined()
})

describe("passo das setas", () => {
  it.each([
    [150.0, 5.0, 5.0],
    [150.0, null, 10.0],
    [3.5, null, 0.1],
    [0.0, null, 0.1],
  ])("%s com passo %s", (valor, passo, esperado) => {
    expect(passoDoValor(valor, passo)).toBeCloseTo(esperado, 12)
  })
})
