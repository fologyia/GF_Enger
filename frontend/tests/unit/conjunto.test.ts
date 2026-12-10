import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  aplicarCasos, aplicarComponentes, aplicarCriterios, aplicarFontes, aplicarInterfaces, aplicarParametros, assinatura,
  ErroDaTabela, geometria, linhasDeCasos, linhasDeComponentes, linhasDeCriterios, linhasDeFontes, linhasDeInterfaces,
  linhasDeParametros, textoDaReacao, type Conjunto,
} from "@/modules/conjuntos/lib/conjunto"

const EXEMPLO = JSON.parse(
  readFileSync(resolve(__dirname, "../../../fixtures/exemplos/viga_pinos_chapas.conjunto.json"), "utf-8"),
) as Conjunto
// O arquivo é escrito à mão: os campos com padrão no backend vêm completos pelo /examples.
const exemplo: Conjunto = {
  ...EXEMPLO, referenciais: [],
  instancias: EXEMPLO.instancias.map((i) => ({ ...i, referencial: i.referencial ?? "global", parametros: i.parametros ?? [],
    portas: i.portas.map((p) => ({ ...p, graus: p.graus ?? ["ux", "uy", "uz", "rx", "ry", "rz"],
      ponto: { ...p.ponto, referencial: p.ponto.referencial ?? "global" } })) })),
}

describe("tabelas ↔ contrato", () => {
  it("ida e volta sem edição preserva o conjunto (menos a revisão)", () => {
    let c = aplicarComponentes(exemplo, linhasDeComponentes(exemplo))
    c = aplicarInterfaces(c, linhasDeInterfaces(c))
    c = aplicarFontes(c, linhasDeFontes(c))
    c = aplicarCasos(c, linhasDeCasos(c))
    c = aplicarParametros(c, linhasDeParametros(c))
    expect(c.revisao).toBe(exemplo.revisao + 5)
    expect(c.instancias.map((i) => i.modelos)).toEqual(exemplo.instancias.map((i) => i.modelos))
    expect(linhasDeInterfaces(c)).toEqual(linhasDeInterfaces(exemplo))
    expect(linhasDeFontes(c)[0]).toEqual({ id: "F", instancia: "viga", x: "500", y: "0", fx: "0", fy: "-40", unidade: "kN", multiplicador: "lambda" })
  })

  it("lê as células em pt-BR e o solo", () => {
    expect(linhasDeInterfaces(exemplo).at(-1)).toMatchObject({ b: "solo", graus: "uy rz" })
    const linhas = linhasDeFontes(exemplo)
    linhas[0] = { ...linhas[0]!, fy: "-80,5" }
    expect(aplicarFontes(exemplo, linhas).fontes[0]!.vetor.componentes).toEqual([0, -80.5, 0])
    const casos = aplicarCasos(exemplo, [{ id: "c2", nome: "Majorado", parcelas: "1,4×F, Q" }]).casos
    expect(casos[0]!.parcelas).toEqual([{ fonte: "F", fator: 1.4 }, { fonte: "Q", fator: 1 }])
    const itf = aplicarInterfaces(exemplo, [{ id: "x", tipo: "apoio_simples", a: "viga.A", b: "solo", graus: "padrão", rigidez: "" }]).interfaces[0]!
    expect(itf.b).toBeNull()
    expect(itf.transferidos).toBeNull()
  })

  it("célula inválida é recusada com mensagem", () => {
    const linhas = linhasDeComponentes(exemplo)
    linhas[0] = { ...linhas[0]!, portas: "A=0" }
    expect(() => aplicarComponentes(exemplo, linhas)).toThrow(ErroDaTabela)
    expect(() => aplicarInterfaces(exemplo, [{ id: "i", tipo: "rigida", a: "viga", b: "solo", graus: "", rigidez: "" }])).toThrow(/peça|componente\.porta/)
    expect(() => aplicarInterfaces(exemplo, [{ id: "i", tipo: "rigida", a: "viga.A", b: "solo", graus: "uw", rigidez: "" }])).toThrow(/não é grau/)
  })
})

describe("esquema", () => {
  it("mover caixa não muda a assinatura; editar o modelo muda", () => {
    const movido = { ...exemplo, instancias: exemplo.instancias.map((i) => ({ ...i, esquema: [5, 5] as [number, number] })) }
    expect(assinatura(movido)).toBe(assinatura(exemplo))
    const linhas = linhasDeFontes(exemplo)
    linhas[0] = { ...linhas[0]!, fy: "-80" }
    expect(assinatura(aplicarFontes(exemplo, linhas))).not.toBe(assinatura(exemplo))
  })

  it("caixas na escala, apoios no solo e setas no sentido da força", () => {
    const g = geometria(exemplo)
    const viga = g.caixas.find((c) => c.id === "viga")!
    const chapaB = g.caixas.find((c) => c.id === "chapaB")!
    expect(g.escala).toEqual([0.3, 1])
    expect(chapaB.x - viga.x).toBeCloseTo(600)
    expect(chapaB.y - viga.y).toBeCloseTo(240) // y para baixo na tela
    expect(g.ligacoes.filter((l) => l.solo).map((l) => l.id)).toEqual(["i5", "i6"])
    expect(g.setas.map((s) => [s.instancia, s.ux, s.uy, s.desloc])).toEqual([["viga", 0, 1, -17], ["viga", 0, 1, 17]])
  })
})

describe("texto das reações", () => {
  const base = { interface: "i1", caso: "c1", grau: "uy" as const, unidade: "N" }
  it("em λ, com parte fixa e em kN·m", () => {
    expect(textoDaReacao({ ...base, valor: null, fixo: 0, coeficientes: { lambda: 35000 } })).toBe("35λ kN")
    expect(textoDaReacao({ ...base, valor: null, fixo: -30000, coeficientes: { lambda: 5000 } })).toBe("-30 + 5λ kN")
    expect(textoDaReacao({ ...base, valor: 49000, fixo: 0, coeficientes: { lambda: 35000 } })).toBe("49 kN")
    expect(textoDaReacao({ ...base, grau: "rz", unidade: "N·mm", valor: 2.5e6, fixo: 0, coeficientes: {} })).toBe("2,5 kN·m")
  })
})

describe("critérios (P3)", () => {
  it("mostra S e R do exemplo e volta igual", () => {
    const linhas = linhasDeCriterios(exemplo)
    expect(linhas[0]).toMatchObject({ id: "k1", instancia: "viga", solicitacao: "momento_maximo", limite: "28", unidade: "kN·m" })
    expect(linhas[2]).toMatchObject({ id: "k3", solicitacao: "forca_na_interface", interface: "i2", limite: "49" })
    const volta = aplicarCriterios(exemplo, linhas)
    expect(volta.criterios).toEqual(exemplo.criterios.map((k) => ({ ...k, solicitacao: { interface: null, ...k.solicitacao } })))
    expect(volta.revisao).toBe(exemplo.revisao + 1)
  })

  it("muda o limite e recusa o que não serve", () => {
    const linhas = linhasDeCriterios(exemplo)
    const reforcada = aplicarCriterios(exemplo, linhas.map((l) => (l.id === "k3" ? { ...l, limite: "63" } : l)))
    expect(reforcada.criterios[2]!.limite).toEqual({ valor: 63, unidade: "kN", dimensao: "forca" })
    expect(() => aplicarCriterios(exemplo, linhas.map((l) => (l.id === "k3" ? { ...l, limite: "-1" } : l)))).toThrow(ErroDaTabela)
    expect(() => aplicarCriterios(exemplo, linhas.map((l) => (l.id === "k3" ? { ...l, interface: "" } : l)))).toThrow(/interface/)
    // Trocar a peça solta o modelo do subfluxo, que é de outra peça.
    const novo = aplicarCriterios(exemplo, linhas.map((l) => (l.id === "k3" ? { ...l, instancia: "pinoA" } : l)))
    expect(novo.criterios[2]!.modelo).toBeNull()
  })
})

describe("molas (P4)", () => {
  it("lê a rigidez da mola e ignora nas outras interfaces", () => {
    const linha = { id: "m1", tipo: "mola_linear" as const, a: "viga.A", b: "solo", graus: "padrão", rigidez: "200 kN/mm" }
    const mola = aplicarInterfaces(exemplo, [linha]).interfaces[0]!
    expect(mola.rigidez).toEqual({ valor: 200, unidade: "kN/mm", dimensao: "rigidez" })
    expect(linhasDeInterfaces({ ...exemplo, interfaces: [mola] })[0]!.rigidez).toBe("200 kN/mm")
    const giro = aplicarInterfaces(exemplo, [{ ...linha, tipo: "mola_rotacional", rigidez: "50" }]).interfaces[0]!
    expect(giro.rigidez).toEqual({ valor: 50, unidade: "kN·m/rad", dimensao: "rigidez_rotacional" })
    expect(aplicarInterfaces(exemplo, [{ ...linha, tipo: "rigida" }]).interfaces[0]!.rigidez).toBeNull()
    expect(() => aplicarInterfaces(exemplo, [{ ...linha, rigidez: "" }])).toThrow(/rigidez/)
  })
})
