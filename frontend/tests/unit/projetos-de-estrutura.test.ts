import { describe, expect, it } from "vitest"

import { nomeDaPeca, nomeLivre } from "@/modules/inicio/casas/ProjetosDeEstrutura"

const nome = (...arquivos: string[]) => nomeDaPeca(arquivos.map((name) => ({ name })))

describe("nome do projeto que nasce dos arquivos da macro", () => {
  it("é o da peça, sem o que a macro acrescenta", () => {
    expect(nome("mesa_metalon_esqueleto.csv", "mesa_metalon_lista_de_corte.csv")).toBe("Mesa metalon")
    expect(nome("mesa_metalon_lista_de_corte.csv")).toBe("Mesa metalon")
    expect(nome("ésse-01 rev B_ESQUELETO.CSV")).toBe("Ésse-01 rev B")
  })
  it("acha o da macro no meio dos outros e, sem ele, fica o do primeiro arquivo", () => {
    expect(nome("notas.txt", "TC-02_esqueleto.csv")).toBe("TC-02")
    expect(nome("plataforma.nova.csv")).toBe("Plataforma.nova")
    expect(nome("esqueleto.csv")).toBe("Esqueleto")
  })
  it("não repete o de outro projeto", () => {
    expect(nomeLivre("Mesa metalon", ["Mesa metalon"])).toBe("Mesa metalon (2)")
    expect(nomeLivre("Mesa metalon", ["Mesa metalon", "mesa_metalon (2)", "MESA METALON (3)"])).toBe("Mesa metalon (4)")
  })
})
