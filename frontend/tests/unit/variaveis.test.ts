import { describe, expect, it } from "vitest"

import {
  avaliarTabela, calcular, conteudoDasVariaveis, lerComVariaveis, situacaoDoVinculo, textoDaGrandeza, unidadeDoCampo, vinculoDoCampo,
} from "@/lib/variaveis"

const tabela = (linhas: [string, string, string?][]) =>
  avaliarTabela(linhas.map(([nome, expressao, unidade = ""]) => ({ nome, expressao, unidade })))

describe("conta com grandeza", () => {
  it("lê número com vírgula, unidade, porcentagem e fração", () => {
    expect(calcular("10 kN").v).toBe(10000)
    expect(calcular("2,5 kN·m").v).toBe(2.5e6)
    expect(calcular("25%").v).toBeCloseTo(0.25)
    expect(calcular("1/4").v).toBe(0.25)
    expect(calcular("10 kN/m").d).toEqual([1, -1, 0])
    expect(calcular("10 kN / 4").v).toBe(2500)
    expect(calcular("200 mm²").d).toEqual([0, 2, 0])
    expect(calcular("2^3").v).toBe(8)
    expect(calcular("-(1 + 2) * 3").v).toBe(-9)
  })

  it("confere a grandeza", () => {
    expect(() => calcular("10 kN + 2")).toThrow(/somar força com número.*2 kN/)
    expect(() => calcular("10 kN + 5 mm")).toThrow(/força com comprimento/)
    expect(calcular("10 kN * 300 mm").d).toEqual([1, 1, 0])
    expect(calcular("10 kN / 100 mm²").d).toEqual([1, -2, 0])
    expect(calcular("raiz(400 mm²)").v).toBe(20)
    expect(() => calcular("raiz(10 kN)")).toThrow(/raiz/)
  })

  it("seno pede ângulo com unidade", () => {
    expect(calcular("sen(30°)").v).toBeCloseTo(0.5)
    expect(calcular("cos(0,5236 rad)").v).toBeCloseTo(0.866, 3)
    expect(() => calcular("sin(30)")).toThrow(/30°/)
    expect(textoDaGrandeza(calcular("atan(1)"))).toBe("45°")
    expect(calcular("max(1 kN; 500 N)").v).toBe(1000)
  })

  it("explica o que falta", () => {
    expect(() => calcular("25% F")).toThrow(/Falta um operador antes de "F"/)
    expect(() => calcular("(1 + 2")).toThrow(/parêntese/)
    expect(() => calcular("")).toThrow(/Escreva/)
  })
})

describe("tabela de variáveis", () => {
  it("o exemplo do pedido: o pino recebe 25 % da força, o braço o resto", () => {
    const { linhas, valores } = tabela([
      ["F", "10", "kN"], ["F_pino", "25% * F"], ["F_braco", "F - F_pino", "kN"], ["M_braco", "F_braco * 300 mm"], ["quarto", "F/4", "N"],
    ])
    expect(linhas.map((l) => l.erro)).toEqual([null, null, null, null, null])
    expect(valores.get("F_pino")!.v).toBe(2500)
    expect(textoDaGrandeza(valores.get("F_pino")!)).toBe("2,5 kN")
    expect(textoDaGrandeza(valores.get("M_braco")!)).toBe("2,25 kN·m")
    expect(textoDaGrandeza(valores.get("quarto")!, "N")).toBe("2500 N")
  })

  it("ordem não importa; ciclo, nome repetido e unidade errada ficam na linha", () => {
    const { linhas } = tabela([["B", "A * 2"], ["A", "3 kN"], ["C", "D"], ["D", "C"], ["A", "1"], ["E", "5 mm", "kN"]])
    expect(linhas[0]!.erro).toMatch(/A/)
    expect(linhas[2]!.erro).toMatch(/Ciclo: C → D → C/)
    expect(linhas[3]!.erro).toMatch(/Ciclo/)
    expect(linhas[4]!.erro).toMatch(/mais de uma variável A/)
    expect(linhas[5]!.erro).toMatch(/comprimento.*kN.*força/)
  })

  it("quem usa uma variável com erro também mostra", () => {
    const { linhas } = tabela([["A", "1 kN + 2"], ["B", "A / 2"], ["C", "X"]])
    expect(linhas[1]!.erro).toBe("Usa A, que tem erro.")
    expect(linhas[2]!.erro).toBe("Não há variável X.")
  })

  it("grava o valor na base para o servidor conferir", () => {
    const c = conteudoDasVariaveis([{ nome: "F", expressao: "10", unidade: "kN" }])
    expect(c.variaveis[0]).toMatchObject({ valor_base: 10000, dimensao: [1, 0, 0], erro: null })
  })
})

describe("campo com =variável", () => {
  const { valores } = tabela([["F", "10", "kN"], ["F_pino", "F/4"], ["L", "1,2 m"], ["ang", "30", "°"]])

  it("leva o valor na unidade do campo e guarda o vínculo", () => {
    const l = lerComVariaveis("=F_pino", valores, "kN", "Intensidade")
    expect(l.valor).toBe(2.5)
    expect(l.vinculo).toMatchObject({ expressao: "F_pino", usa: { F_pino: 2500 }, valor_base: 2500 })
    expect(lerComVariaveis("=F_pino", valores, "N", "x").valor).toBe(2500)
    expect(lerComVariaveis("=F*L", valores, "kN·m", "M").valor).toBe(12)
    expect(lerComVariaveis("=ang", valores, "°", "Ângulo").valor).toBeCloseTo(30)
  })

  it("recusa a grandeza errada e o nome que não há", () => {
    expect(lerComVariaveis("=F", valores, "mm", "x").erro).toMatch(/força.*comprimento/)
    expect(lerComVariaveis("=G", valores, "kN", "x").erro).toMatch(/Não há variável G/)
    expect(lerComVariaveis("=F", valores, "°C", "x").erro).toMatch(/não recebe variável/)
    expect(lerComVariaveis("=10", valores, "kN", "x")).toEqual({ valor: 10, vinculo: null })
  })

  it("fica desatualizado quando a variável muda, e quebrado quando some", () => {
    const vinculo = lerComVariaveis("=F_pino", valores, "kN", "x").vinculo!
    expect(situacaoDoVinculo(vinculo, valores).situacao).toBe("em dia")
    const mudou = tabela([["F", "12", "kN"], ["F_pino", "F/4"]]).valores
    const s = situacaoDoVinculo(vinculo, mudou)
    expect(s.situacao).toBe("desatualizado")
    expect(s.nova!.valor).toBe(3)
    expect(situacaoDoVinculo(vinculo, tabela([["F", "12", "kN"]]).valores).situacao).toBe("quebrado")
  })

  it("o vínculo vale só para o número que está no campo, em qualquer unidade da tela", () => {
    const vinculo = lerComVariaveis("=F_pino", valores, "kN", "x").vinculo!
    expect(vinculoDoCampo(vinculo, 2.5, "kN")).toBe(vinculo)
    expect(vinculoDoCampo(vinculo, 2500, "N")).toBe(vinculo)
    expect(vinculoDoCampo(vinculo, 3, "kN")).toBeNull()
  })

  it("lê as unidades dos campos do Montador e do conjunto", () => {
    for (const [u, fator] of [["kN·m", 1e6], ["N/mm²", 1], ["kN/m", 1], ["cm⁴", 1e4], ["m³/s", 1e9], ["kN·m/rad", 1e6], ["rpm", (2 * Math.PI) / 60], ["", 1]] as const) {
      expect(unidadeDoCampo(u)?.fator).toBeCloseTo(fator)
    }
  })
})
