import { describe, expect, it } from "vitest"

import en from "@/idioma/en.json"
import pt from "@/idioma/pt-BR.json"

const ajudas = (dic: Record<string, string>) => Object.keys(dic).filter((k) => k.startsWith("steel.h."))

describe("ajuda dos campos das verificações metálicas", () => {
  it("existe nos dois idiomas, para os mesmos campos", () => {
    expect(ajudas(pt).length).toBeGreaterThan(700)
    expect(ajudas(en).sort()).toEqual(ajudas(pt).sort())
  })

  it("cada ajuda é de um campo que existe e tem texto nos dois idiomas", () => {
    for (const chave of ajudas(pt)) {
      const campo = "steel.f." + chave.slice("steel.h.".length)
      expect(pt, campo).toHaveProperty([campo])
      expect((pt as Record<string, string>)[chave]?.trim(), chave).toBeTruthy()
      expect((en as Record<string, string>)[chave]?.trim(), chave).toBeTruthy()
    }
  })
})
