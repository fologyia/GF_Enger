import { describe, expect, it } from "vitest"

import { lerParcelas, lerPortas, textoDasParcelas, textoDasPortas } from "@/modules/conjuntos/EditoresDoAvancado"
import { aplicarCasos, aplicarComponentes, conjuntoVazio, linhasDeCasos, linhasDeComponentes } from "@/modules/conjuntos/lib/conjunto"

describe("editores do Avançado montam o mesmo texto que as tabelas leem", () => {
  it("portas: ida e volta", () => {
    const texto = "esq=0;0 dir=1000;0 meio=500,5;-20"
    expect(textoDasPortas(lerPortas(texto))).toBe(texto)
    const c = aplicarComponentes(conjuntoVazio(), [{ id: "viga", nome: "Viga", portas: textoDasPortas(lerPortas(texto)) }])
    expect(c.instancias[0]!.portas.map((p) => p.ponto.coordenadas[0])).toEqual([0, 1000, 500.5])
    expect(linhasDeComponentes(c)[0]!.portas).toBe(texto)
  })

  it("porta sem nome sai; vazio vira zero", () => {
    expect(textoDasPortas([{ nome: "a", x: "", y: "5" }, { nome: " ", x: "1", y: "1" }])).toBe("a=0;5")
  })

  it("parcelas: fator vazio tira a carga, 1 fica sem fator", () => {
    const fatores = lerParcelas("1,5×F1, F2")
    expect(fatores).toEqual({ F1: "1,5", F2: "1" })
    expect(textoDasParcelas(["F1", "F2", "F3"], { ...fatores, F2: "", F3: "0,9" })).toBe("1,5×F1, 0,9×F3")
    const base = { ...conjuntoVazio(), fontes: [] }
    const c = aplicarCasos(base, [{ id: "c1", nome: "Caso", parcelas: textoDasParcelas(["F1", "F2"], { F1: "1,5", F2: "1" }) }])
    expect(c.casos[0]!.parcelas).toEqual([{ fonte: "F1", fator: 1.5 }, { fonte: "F2", fator: 1 }])
    expect(linhasDeCasos(c)[0]!.parcelas).toBe("1,5×F1, F2")
  })
})
