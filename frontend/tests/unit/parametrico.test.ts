import { describe, expect, it } from "vitest"

import {
  ajustarParametros, ancoraDoS, contaComVariavel, lerPadrao, passoNatural, repetirSelecao, sDaAncora, soCargasNaPeca, vinculosDasCopias,
} from "@/modules/conjuntos/lib/parametrico"
import { adicionarApoio, adicionarCarga, adicionarPeca, moverNo, porticoVazio, trocar, type Carga, type No, type Portico } from "@/modules/conjuntos/lib/portico"
import { campoDaChave, gravarNaChave, vinculosQueValem } from "@/modules/conjuntos/lib/variaveis"
import type { VinculoDeVariavel } from "@/lib/variaveis"

/** Viga P1 de 6 m (N1 → N2) sobre pino e rolete, com uma força no meio e uma distribuída. */
function viga(): Portico {
  let p = porticoVazio()
  ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 6000, y: 0 }, 1)
  ;[p] = adicionarApoio(p, "N1", "pino")
  ;[p] = adicionarApoio(p, "N2", "rolete")
  ;[p] = adicionarCarga(p, { tipo: "forca", no: null, peca: "P1", s: 3000, fx: 0, fy: -10000, direcao: "global", caso: "C1" })
  ;[p] = adicionarCarga(p, { tipo: "distribuida", peca: "P1", a: 1000, b: 5000, wi: -5, wf: null, direcao: "global", caso: "C1" })
  return p
}
const forca = (p: Portico) => p.cargas.find((c) => c.tipo === "forca")! as Extract<Carga, { tipo: "forca" }>
const dist = (p: Portico) => p.cargas.find((c) => c.tipo === "distribuida")! as Extract<Carga, { tipo: "distribuida" }>
const no = (p: Portico, id: string) => p.nos.find((n) => n.id === id)!

describe("âncoras", () => {
  it("s e distância de cada lugar", () => {
    expect(sDaAncora({ de: "inicio", d: 500 }, 6000)).toBe(500)
    expect(sDaAncora({ de: "fim", d: 500 }, 6000)).toBe(5500)
    expect(sDaAncora({ de: "meio", d: -1000 }, 6000)).toBe(2000)
    expect(sDaAncora({ de: "proporcao", d: 25 }, 6000)).toBe(1500)
    expect(sDaAncora({ de: "fim", d: 9000 }, 6000)).toBe(0)
    expect(ancoraDoS("fim", 5500, 6000)).toEqual({ de: "fim", d: 500 })
    expect(ancoraDoS("proporcao", 1500, 6000)).toEqual({ de: "proporcao", d: 25 })
    expect(ancoraDoS("meio", 2000, 6000)).toEqual({ de: "meio", d: -1000 })
  })

  it("a carga medida do fim acompanha o fim quando a peça cresce", () => {
    let p = viga()
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { ancora: { de: "fim", d: 1000 } }))
    expect(forca(p).s).toBe(5000)
    const maior = ajustarParametros(p, moverNo(p, "N2", 8000, 0))
    expect(forca(maior).s).toBe(7000)
    expect(forca(maior).ancora).toEqual({ de: "fim", d: 1000 })
  })

  it("no meio e em % também; sem âncora o s fica parado", () => {
    let p = viga()
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { ancora: { de: "meio", d: 0 } }))
    expect(forca(ajustarParametros(p, moverNo(p, "N2", 4000, 0))).s).toBe(2000)
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { ancora: { de: "proporcao", d: 25 } }))
    expect(forca(p).s).toBe(1500)
    expect(forca(ajustarParametros(p, moverNo(p, "N2", 10000, 0))).s).toBe(2500)
    const solta = viga()
    expect(forca(ajustarParametros(solta, moverNo(solta, "N2", 8000, 0))).s).toBe(3000)
  })

  it("arrastar a carga refaz a distância de onde ela é medida", () => {
    let p = viga()
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { ancora: { de: "fim", d: 1000 } }))
    const arrastada = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { s: 4500 }))
    expect(forca(arrastada).ancora).toEqual({ de: "fim", d: 1500 })
    expect(forca(arrastada).s).toBe(4500)
  })

  it("distribuída: começo do início e fim medido do fim", () => {
    let p = viga()
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", dist(p).id, { ancora_a: { de: "inicio", d: 1000 }, ancora_b: { de: "fim", d: 500 } }))
    expect(dist(p).a).toBe(1000)
    expect(dist(p).b).toBe(5500)
    const maior = ajustarParametros(p, moverNo(p, "N2", 9000, 0))
    expect(dist(maior).a).toBe(1000)
    expect(dist(maior).b).toBe(8500)
  })

  it("o nó em T fica preso à peça e acompanha quando ela muda", () => {
    let p = viga()
    ;[p] = adicionarPeca(p, { x: 4500, y: 0 }, { x: 4500, y: -2000 }, 1)  // escora no meio da viga
    p = ajustarParametros(null, p)
    const t = p.nos.find((n) => n.x === 4500 && n.y === 0)!
    expect(t.sobre).toEqual({ peca: "P1", de: "inicio", d: 4500 })
    // Medido do fim: crescer a viga leva o nó (e a escora) junto.
    p = ajustarParametros(p, trocar<No>(p, "nos", t.id, { sobre: { peca: "P1", de: "fim", d: 1500 } }))
    const maior = ajustarParametros(p, moverNo(p, "N2", 8000, 0))
    expect(no(maior, t.id).x).toBe(6500)
    expect(no(maior, t.id).y).toBe(0)
    // Arrastado ao longo da peça: a distância acompanha; para fora: solta.
    const andou = ajustarParametros(maior, moverNo(maior, t.id, 7000, 0))
    expect(no(andou, t.id).sobre).toEqual({ peca: "P1", de: "fim", d: 1000 })
    const fora = ajustarParametros(andou, moverNo(andou, t.id, 7000, 300))
    expect(no(fora, t.id).sobre).toBeNull()
  })
})

describe("campos do desenho com variável", () => {
  it("comprimento e inclinação movem o fim da peça; a carga medida do fim vai junto", () => {
    let p = viga()
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { ancora: { de: "fim", d: 1000 } }))
    expect(campoDaChave(p, "P1:comprimento")).toEqual({ valor: 6000, unidade: "mm" })
    const q = ajustarParametros(p, gravarNaChave(p, "P1:comprimento", 7500))
    expect(no(q, "N2").x).toBe(7500)
    expect(forca(q).s).toBe(6500)
    const r = gravarNaChave(q, "P1:inclinacao", 90)
    expect(no(r, "N2").x).toBeCloseTo(0, 6)
    expect(no(r, "N2").y).toBeCloseTo(7500, 6)
  })

  it("a distância em % tem unidade % e o vínculo vale pelo número da tela", () => {
    let p = viga()
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", forca(p).id, { ancora: { de: "proporcao", d: 50 } }))
    expect(campoDaChave(p, `${forca(p).id}:distancia`)).toEqual({ valor: 50, unidade: "%" })
    expect(forca(gravarNaChave(p, `${forca(p).id}:distancia`, 25)).ancora).toEqual({ de: "proporcao", d: 25 })
  })

  it("x do nó e flecha admissível gravam e leem", () => {
    const p = viga()
    expect(campoDaChave(gravarNaChave(p, "N2:x", 7000), "N2:x")?.valor).toBe(7000)
    expect(campoDaChave(gravarNaChave(p, "estrutura:limite_flecha", 250), "estrutura:limite_flecha")?.valor).toBe(250)
    const v: VinculoDeVariavel = { expressao: "vao", usa: { vao: 7000 }, valor_base: 7000, valor: 7000, unidade: "mm", rotulo: "Nó N2: x" }
    expect(Object.keys(vinculosQueValem(gravarNaChave(p, "N2:x", 7000), { "N2:x": v }))).toEqual(["N2:x"])
    expect(Object.keys(vinculosQueValem(p, { "N2:x": v }))).toEqual([])
  })
})

describe("padrão de repetição", () => {
  it("entende vezes, passo e direção", () => {
    expect(lerPadrao("3")).toEqual({ vezes: 3, passo: null, direcao: null })
    expect(lerPadrao("3x")).toEqual({ vezes: 3, passo: null, direcao: null })
    expect(lerPadrao("3 vezes")).toEqual({ vezes: 3, passo: null, direcao: null })
    expect(lerPadrao("3 vezes a cada 2000")).toEqual({ vezes: 3, passo: "2000", direcao: null })
    expect(lerPadrao("3x 2 m →")).toEqual({ vezes: 3, passo: "2 m", direcao: "direita" })
    expect(lerPadrao("4 vezes a cada =vao para cima")).toEqual({ vezes: 4, passo: "=vao", direcao: "cima" })
    expect(lerPadrao("2 vezes, 1500 para a esquerda")).toEqual({ vezes: 2, passo: "1500", direcao: "esquerda" })
    expect(lerPadrao("5 cópias a cada 500 para o fim")).toEqual({ vezes: 5, passo: "500", direcao: "fim" })
    expect(lerPadrao("abc")).toHaveProperty("erro")
    expect(lerPadrao("0 vezes")).toHaveProperty("erro")
  })

  it("passo com variável", () => {
    expect(contaComVariavel("=vao")).toBe("vao")
    expect(contaComVariavel("vao/2")).toBe("vao/2")
    expect(contaComVariavel("2000")).toBeNull()
    expect(contaComVariavel(null)).toBeNull()
  })
})

describe("repetir", () => {
  it("vão repetido: nós se juntam, o apoio vai para o nó novo e as cargas da peça vão junto", () => {
    const p = viga()
    expect(passoNatural(p, ["P1"], "direita")).toBe(6000)
    const r = repetirSelecao(p, ["P1"], 2, 6000, "direita")
    const q = r.portico
    expect(q.pecas.map((x) => [x.no_i, x.no_j])).toEqual([["N1", "N2"], ["N2", "N3"], ["N3", "N4"]])
    expect(q.nos.map((n) => n.x)).toEqual([0, 6000, 12000, 18000])
    // N2 já tinha apoio (rolete): fica; os nós novos ganham a cópia dos apoios.
    expect(q.apoios.filter((a) => a.no === "N2")).toHaveLength(1)
    expect(q.apoios.map((a) => a.no).sort()).toEqual(["N1", "N2", "N3", "N4"])
    expect(q.cargas.filter((c) => c.peca === "P3")).toHaveLength(2)
    expect(r.novos).toContain("P2")
    expect(r.mapas[0]!.get("N2")).toBe("N3")
    expect(r.mapas[0]!.get("N1")).toBe("N2")
  })

  it("só cargas: repete ao longo da peça e para no fim dela", () => {
    const p = viga()
    const f = forca(p).id
    expect(soCargasNaPeca(p, [f])).toBe(true)
    const r = repetirSelecao(p, [f], 5, 1000, "fim")
    const ss = r.portico.cargas.filter((c) => c.tipo === "forca").map((c) => (c as { s: number }).s)
    expect(ss).toEqual([3000, 4000, 5000, 6000])  // a de 7000 passaria do fim
    const volta = repetirSelecao(p, [f], 2, 1000, "inicio")
    expect(volta.portico.cargas.filter((c) => c.tipo === "forca").map((c) => (c as { s: number }).s)).toEqual([3000, 2000, 1000])
  })

  it("passo numa variável: as cópias ficam ligadas a ela", () => {
    const p = viga()
    const r = repetirSelecao(p, ["P1"], 2, 6000, "direita")
    const feitos: string[] = []
    const vinc = vinculosDasCopias(p, ["P1"], r, {}, "vao", "direita", (expressao, unidade, rotulo) => {
      feitos.push(expressao)
      return { expressao, usa: { vao: 6000 }, valor_base: 0, valor: 0, unidade, rotulo }
    })
    expect(Object.keys(vinc).sort()).toEqual(["N3:x", "N4:x"])
    expect(vinc["N3:x"]!.expressao).toBe("6000 mm + (vao)")
    expect(vinc["N4:x"]!.expressao).toBe("6000 mm + 2*(vao)")
  })

  it("comprimento variável: as cópias levam o vínculo e a ponta segue a peça (sem conta de posição)", () => {
    const p = viga()
    const comp: VinculoDeVariavel = { expressao: "vao", usa: { vao: 6000 }, valor_base: 6000, valor: 6000, unidade: "mm", rotulo: "Peça P1: comprimento" }
    const r = repetirSelecao(p, ["P1"], 2, 6000, "direita")
    const vinc = vinculosDasCopias(p, ["P1"], r, { "P1:comprimento": comp }, "vao", "direita",
      (expressao, unidade, rotulo) => ({ expressao, usa: { vao: 6000 }, valor_base: 0, valor: 0, unidade, rotulo }))
    expect(Object.keys(vinc)).toEqual(["P2:comprimento", "P3:comprimento"])
    // Coluna repetida para o lado: a base ganha a posição; o topo segue o comprimento; posição primeiro.
    let q = porticoVazio()
    ;[q] = adicionarPeca(q, { x: 0, y: 0 }, { x: 0, y: 3000 }, 1)
    const altura: VinculoDeVariavel = { ...comp, expressao: "h", usa: { h: 3000 }, valor_base: 3000, valor: 3000 }
    const rq = repetirSelecao(q, ["P1"], 1, 5000, "direita")
    const vq = vinculosDasCopias(q, ["P1"], rq, { "P1:comprimento": altura }, "vao", "direita",
      (expressao, unidade, rotulo) => ({ expressao, usa: { vao: 5000 }, valor_base: 0, valor: 0, unidade, rotulo }))
    expect(Object.keys(vq)).toEqual(["N3:x", "P2:comprimento"])
    expect(vq["N3:x"]!.expressao).toBe("0 mm + (vao)")
  })

  it("cargas repetidas com passo em variável: distância ligada", () => {
    const p = viga()
    const f = forca(p).id
    const r = repetirSelecao(p, [f], 2, 1000, "fim")
    const vinc = vinculosDasCopias(p, [f], r, {}, "a", "fim", (expressao, unidade, rotulo) => ({ expressao, usa: { a: 1000 }, valor_base: 0, valor: 0, unidade, rotulo }))
    const [c1, c2] = r.novos
    expect(vinc[`${c1}:distancia`]!.expressao).toBe("3000 mm + (a)")
    expect(vinc[`${c2}:distancia`]!.expressao).toBe("3000 mm + 2*(a)")
  })
})
