import { describe, expect, it } from "vitest"

import { areaDeCisalhamento, comComplemento, secaoDigitada, type Portico, type SecaoDaPeca } from "@/modules/conjuntos/lib/portico"
import { chaveDoCampo, gravarNaChave } from "@/modules/conjuntos/lib/variaveis"

const doCatalogo: SecaoDaPeca = {
  nome: "W 310 x 38,7", origem: "catalogo", area_mm2: 4970, inercia_mm4: 85.81e6, modulo_resistente_mm3: 553_613, documento: null, versao: null,
  complemento: { inercia_fora_mm4: 7.27e6, constante_torcao_mm4: 132e3, area_cisalhamento_mm2: 1798, assimetria_mm: 0, tipo: "I", eixos_girados: false },
}

describe("a seção digitada", () => {
  it("mudar A, I ou W solta a peça do catálogo e o que veio de lá não vale mais", () => {
    const s = secaoDigitada({ ...doCatalogo, documento: "d1", versao: 3 }, { area_mm2: 6000 })
    expect(s).toMatchObject({ origem: "manual", documento: null, versao: null, area_mm2: 6000, complemento: null })
    // na que já era digitada, corrigir a área não apaga a torção que a pessoa escreveu
    const digitada = comComplemento(s, { constante_torcao_mm4: 5e4 })
    expect(secaoDigitada(digitada, { area_mm2: 6100 }).complemento?.constante_torcao_mm4).toBe(5e4)
  })

  it("um dado a mais digitado mantém os outros que já estavam lá", () => {
    const s = comComplemento(doCatalogo, { inercia_fora_mm4: 8e6 })
    expect(s.origem).toBe("manual")
    expect(s.complemento).toMatchObject({ inercia_fora_mm4: 8e6, constante_torcao_mm4: 132e3, tipo: "I" })
    expect(comComplemento(null, { inercia_fora_mm4: 8e6 }).complemento).toMatchObject({ inercia_fora_mm4: 8e6, tipo: "outra" })
  })

  it("a área de cisalhamento do desenho sai de I·t/Q", () => {
    const retangulo: SecaoDaPeca = {
      ...doCatalogo, area_mm2: 2000, inercia_mm4: (20 * 100 ** 3) / 12,
      complemento: { momento_estatico_mm3: 25_000, espessura_mm: 20, assimetria_mm: 0, tipo: "retangular", eixos_girados: false },
    }
    expect(areaDeCisalhamento(retangulo)).toBeCloseTo(2000 / 1.5, 6)
    expect(areaDeCisalhamento(doCatalogo)).toBe(1798)
    expect(areaDeCisalhamento({ ...doCatalogo, complemento: null })).toBeNull()
  })

  it("as variáveis do projeto chegam aos campos novos", () => {
    const p = { nos: [], pecas: [{ id: "P1", nome: "V1", no_i: "N1", no_j: "N2", secao: doCatalogo }], apoios: [], cargas: [] } as unknown as Portico
    const peca = (q: Portico) => q.pecas[0]!
    expect(peca(gravarNaChave(p, chaveDoCampo("P1", "inercia_fora"), 900)).secao?.complemento?.inercia_fora_mm4).toBe(9e6)
    expect(peca(gravarNaChave(p, chaveDoCampo("P1", "empenamento"), 163_728)).secao?.complemento?.empenamento_mm6).toBeCloseTo(1.63728e11, 0)
    const av = peca(gravarNaChave(p, chaveDoCampo("P1", "area_cisalhamento"), 1500)).secao?.complemento
    expect(av).toMatchObject({ area_cisalhamento_mm2: 1500, momento_estatico_mm3: null, espessura_mm: null })
    expect(peca(gravarNaChave(p, chaveDoCampo("P1", "travamento"), 1200)).travada_a_cada_mm).toBe(1200)
  })
})
