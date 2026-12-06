import { describe, expect, it } from "vitest"

import { situacaoDaReferencia } from "@/modules/formula-studio/lib/referencias"

const ref = { documento: "s1", nome: "I", versao: 2 }

describe("situação da referência de seção", () => {
  it("em dia quando a seção não mudou", () => {
    expect(situacaoDaReferencia(ref, [{ id: "s1", versao: 2 }])).toBe("em dia")
  })
  it("desatualizada quando a seção foi salva de novo", () => {
    expect(situacaoDaReferencia(ref, [{ id: "s1", versao: 3 }])).toBe("desatualizada")
  })
  it("quebrada quando o documento sumiu", () => {
    expect(situacaoDaReferencia(ref, [{ id: "outro", versao: 9 }])).toBe("quebrada")
  })
})
