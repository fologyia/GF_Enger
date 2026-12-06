import { describe, expect, it } from "vitest"

import { caixaDoFundo, marcasNoFundoNovo } from "@/modules/analise-desenho/lib/fundo"

const imagem = (largura: number, altura: number) => ({ tipo: "imagem", nome: "a.png", imagem: "data:", largura, altura, curvas: [], medidas: [] }) as never
const dxf = (curvas: unknown[]) => ({ tipo: "dxf", nome: "a.dxf", curvas, medidas: [] }) as never
const marca = (x: number, y: number) => ({ id: "m", x, y })

describe("defeito 7: marcas ao trocar o fundo", () => {
  it("a caixa do DXF usa y para baixo, como o analise.js", () => {
    expect(caixaDoFundo(dxf([{ tipo: "linha", a: [0, 0], b: [100, 50] }]))).toEqual([0, -50, 100, 0])
  })
  it("entre dois fundos em mm as marcas não mudam", () => {
    const m = [marca(10, -20)]
    expect(marcasNoFundoNovo(m, dxf([{ tipo: "linha", a: [0, 0], b: [10, 10] }]), dxf([{ tipo: "linha", a: [0, 0], b: [500, 500] }]))).toBe(m)
  })
  it("da imagem para o DXF, a marca vai para o mesmo lugar relativo", () => {
    const m = marcasNoFundoNovo([marca(500, 250)], imagem(1000, 500), dxf([{ tipo: "linha", a: [0, 0], b: [200, 100] }]))[0]!
    expect(m.x).toBeCloseTo(100)
    expect(m.y).toBeCloseTo(-50)
  })
  it("outra imagem de outro tamanho mantém a proporção, centrada", () => {
    const m = marcasNoFundoNovo([marca(100, 100)], imagem(100, 100), imagem(400, 200))[0]!
    expect(m.x).toBeCloseTo(300)
    expect(m.y).toBeCloseTo(200)
  })
  it("sem fundo antes, nada muda", () => {
    const m = [marca(1, 2)]
    expect(marcasNoFundoNovo(m, null, imagem(10, 10))).toBe(m)
  })
})
