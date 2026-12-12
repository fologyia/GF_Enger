import { describe, expect, it } from "vitest"

import { encaixarPonto } from "@/modules/conjuntos/lib/encaixe"
import { porticoVazio } from "@/modules/conjuntos/lib/portico"
import { avaliarTabela, definirVariavel, lerDefinicao } from "@/lib/variaveis"

describe("variável criada na hora", () => {
  it("lê nome = conta, com ou sem o = do campo", () => {
    expect(lerDefinicao("aba_longa = 22 mm")).toEqual({ nome: "aba_longa", expressao: "22 mm" })
    expect(lerDefinicao("=aba_longa=22")).toEqual({ nome: "aba_longa", expressao: "22" })
    expect(lerDefinicao("=F_pino")).toBeNull()
    expect(lerDefinicao("22")).toBeNull()
    expect(lerDefinicao("raiz = 2")).toBeNull()
  })

  it("número sem unidade fica na unidade de trabalho", () => {
    const r = definirVariavel([], "aba_longa", "22", "mm")
    if ("erro" in r) throw new Error(r.erro)
    expect(r.linhas).toEqual([{ nome: "aba_longa", expressao: "22", unidade: "mm", descricao: "" }])
    expect(avaliarTabela(r.linhas).valores.get("aba_longa")).toMatchObject({ v: 22, d: [0, 1, 0] })
    expect(r.trocada).toBe(false)
  })

  it("com unidade, a conta decide; mesma grandeza mostra na unidade do campo", () => {
    const m = definirVariavel([], "aba", "2 m", "mm")
    if ("erro" in m) throw new Error(m.erro)
    expect(m.linhas[0]!.unidade).toBe("mm")
    expect(m.valor.v).toBe(2000)
    const f = definirVariavel([], "F", "10 kN", "mm")
    if ("erro" in f) throw new Error(f.erro)
    expect(f.linhas[0]!.unidade).toBe("")
  })

  it("troca a conta de quem já existe e usa as outras variáveis", () => {
    const base = [{ nome: "L", expressao: "1000", unidade: "mm", descricao: "vão" }]
    const r = definirVariavel(base, "L", "L0 + 1", "mm")
    expect("erro" in r && r.erro).toMatch(/L0/)
    const ok = definirVariavel([...base, { nome: "a", expressao: "1", unidade: "", descricao: "" }], "L", "1200", "mm")
    if ("erro" in ok) throw new Error(ok.erro)
    expect(ok.trocada).toBe(true)
    expect(ok.linhas[0]).toEqual({ nome: "L", expressao: "1200", unidade: "mm", descricao: "vão" })
    const dep = definirVariavel(base, "meio", "L/2", "mm")
    if ("erro" in dep) throw new Error(dep.erro)
    expect(dep.valor.v).toBe(500)
  })

  it("recusa nome ruim e conta errada", () => {
    expect(definirVariavel([], "2x", "1", "mm")).toHaveProperty("erro")
    expect(definirVariavel([], "x", "10 kN + 2 mm", "mm")).toHaveProperty("erro")
  })
})

describe("ângulo polar ao desenhar", () => {
  const base = { tol: 10, grade: true, passoNaPeca: 10, passoDaGrade: 50 }
  it("prende a direção de 15 em 15° e o comprimento na grade", () => {
    const e = encaixarPonto(porticoVazio(), 690, 410, { ...base, polarDe: { x: 0, y: 0 } })
    expect(e.tipo).toBe("polar")
    // 30,7° vira 30°; 802 mm vira 800 mm
    expect(e.x).toBeCloseTo(800 * Math.cos(Math.PI / 6), 3)
    expect(e.y).toBeCloseTo(400, 3)
    expect(e.rotulo).toBe("Polar 30° · 800 mm")
  })
  it("ortogonal manda mais que o polar", () => {
    const e = encaixarPonto(porticoVazio(), 690, 410, { ...base, polarDe: { x: 0, y: 0 }, ortogonalDe: { x: 0, y: 0 } })
    expect(e.tipo).not.toBe("polar")
    expect(e.y).toBe(0)
  })
})
