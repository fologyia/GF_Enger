import { describe, expect, it } from "vitest"

import { useEstacao } from "@/stores/workspace"

describe("estação guardada", () => {
  const migrar = useEstacao.persist.getOptions().migrate!

  it("leva a ferramenta antiga das Fórmulas de artigos ao módulo Fórmulas", async () => {
    const antes = { modulo: "ferramenta:calculo/formulas_de_artigos" }
    expect(await migrar(antes, 2)).toMatchObject({ modulo: "ferramenta:formulas/formulas_de_artigos" })
  })

  it("mantém as outras vistas", async () => {
    expect(await migrar({ modulo: "ferramenta:calculo/analise_sobre_desenho" }, 2))
      .toMatchObject({ modulo: "ferramenta:calculo/analise_sobre_desenho" })
    expect(await migrar({ modulo: "beam" }, 1)).toMatchObject({ modulo: "assembly" })
  })
})
