import { describe, expect, it } from "vitest"

import en from "@/idioma/en.json"
import pt from "@/idioma/pt-BR.json"

// Cada família de ajuda: o prefixo da ajuda, o do nome do campo e o mínimo de campos com ajuda.
const FAMILIAS = [
  { ajuda: "steel.h.", campo: "steel.f.", minimo: 850 },
  { ajuda: "loads.h.", campo: "loads.field.", minimo: 130 },
  { ajuda: "help.", campo: "", minimo: 60 },
]

const ajudas = (dic: Record<string, string>, prefixo: string) => Object.keys(dic).filter((k) => k.startsWith(prefixo))

describe.each(FAMILIAS)("ajuda dos campos ($ajuda)", ({ ajuda, campo, minimo }) => {
  it("existe nos dois idiomas, para os mesmos campos", () => {
    expect(ajudas(pt, ajuda).length).toBeGreaterThan(minimo)
    expect(ajudas(en, ajuda).sort()).toEqual(ajudas(pt, ajuda).sort())
  })

  it("cada ajuda é de um campo que existe e tem texto nos dois idiomas", () => {
    for (const chave of ajudas(pt, ajuda)) {
      const nome = campo + chave.slice(ajuda.length)
      expect(pt, nome).toHaveProperty([nome])
      expect((pt as Record<string, string>)[chave]?.trim(), chave).toBeTruthy()
      expect((en as Record<string, string>)[chave]?.trim(), chave).toBeTruthy()
    }
  })
})
