import { describe, expect, test } from "vitest"

import { lerPlanilha, numeroDaCelula } from "@/modules/formula-studio/lib/planilha"

describe("colagem de casos de carga", () => {
  test("preserva células vazias e nomes com aspas, tabulação ou quebra de linha", () => {
    expect(lerPlanilha('"Partida ""a""\tfria"\t1,5\t\r\n"Regime\ninicial"\t\t0\r\n')).toEqual([
      ['Partida "a"\tfria', "1,5", ""],
      ["Regime\ninicial", "", "0"],
    ])
    expect(lerPlanilha('A\r\n""')).toEqual([["A"], [""]])
    expect(() => lerPlanilha('"Partida\t1')).toThrow(/aspas/)
  })

  test("distingue número localizado, zero e herança", () => {
    expect(numeroDaCelula("1.234,56")).toBe(1234.56)
    expect(numeroDaCelula("0")).toBe(0)
    expect(numeroDaCelula(" -1,5e2 ")).toBe(-150)
    expect(numeroDaCelula("")).toBeNull()
    expect(() => numeroDaCelula("1,234.56")).toThrow(/número/)
  })
})
