import { describe, expect, it } from "vitest"

import { useEstacao } from "@/stores/workspace"

describe("estação guardada", () => {
  const migrar = useEstacao.persist.getOptions().migrate!

  it("leva a ferramenta antiga das Fórmulas de artigos ao módulo Fórmulas", async () => {
    const antes = { modulo: "ferramenta:calculo/formulas_de_artigos" }
    expect(await migrar(antes, 2)).toMatchObject({ modulo: "ferramenta:formulas/formulas_de_artigos" })
  })

  it("leva os Resultados do SolidWorks à Análise de peças, com as vezes em que foi usado", async () => {
    const antes = { modulo: "ferramenta:analises/resultados_solidworks", usos: { "ferramenta:analises/resultados_solidworks": 7, "ferramenta:analises/fadiga": 2 } }
    expect(await migrar(antes, 3)).toMatchObject({
      modulo: "ferramenta:pecas/resultados_solidworks", usos: { "ferramenta:pecas/resultados_solidworks": 7, "ferramenta:analises/fadiga": 2 },
    })
  })

  it("mantém as outras vistas", async () => {
    expect(await migrar({ modulo: "ferramenta:calculo/analise_sobre_desenho" }, 2))
      .toMatchObject({ modulo: "ferramenta:calculo/analise_sobre_desenho" })
    expect(await migrar({ modulo: "beam" }, 1)).toMatchObject({ modulo: "assembly" })
  })
})
