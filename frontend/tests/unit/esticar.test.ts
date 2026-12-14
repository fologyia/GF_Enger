import { describe, expect, it } from "vitest"

import { aplicarCota, escalarEixo, esticarEixo, esticarPeca, esticarTrecho } from "@/modules/conjuntos/lib/esticar"
import { ajustarParametros } from "@/modules/conjuntos/lib/parametrico"
import { adicionarApoio, adicionarCarga, adicionarPeca, porticoVazio, trocar, type Carga, type Portico } from "@/modules/conjuntos/lib/portico"
import { gravarNaChave } from "@/modules/conjuntos/lib/variaveis"

/** Pórtico: colunas de 3 m (P1 em x = 0 e P3 em x = 5000) e viga P2 de 5 m em cima. */
function portico(): Portico {
  let p = porticoVazio()
  ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 0, y: 3000 }, 1)
  ;[p] = adicionarPeca(p, { x: 0, y: 3000 }, { x: 5000, y: 3000 }, 1)
  ;[p] = adicionarPeca(p, { x: 5000, y: 0 }, { x: 5000, y: 3000 }, 1)
  ;[p] = adicionarApoio(p, "N1", "engaste")
  ;[p] = adicionarApoio(p, "N4", "engaste")
  return p
}
const no = (p: Portico, id: string) => p.nos.find((n) => n.id === id)!
const ok = (r: Portico | { erro: string }): Portico => {
  if ("erro" in r) throw new Error(r.erro)
  return r
}
const carga = (p: Portico, id: string) => p.cargas.find((c) => c.id === id)! as Extract<Carga, { tipo: "forca" }>

describe("cota paramétrica: esticar", () => {
  it("a viga mais longa leva a coluna da direita inteira (ela continua em pé)", () => {
    const q = ok(esticarPeca(portico(), "P2", 6000))
    expect([no(q, "N3").x, no(q, "N3").y]).toEqual([6000, 3000])
    expect([no(q, "N4").x, no(q, "N4").y]).toEqual([6000, 0])
    expect([no(q, "N1").x, no(q, "N2").x]).toEqual([0, 0])
  })

  it("a coluna mais alta sobe a viga e o topo da outra coluna; as bases ficam", () => {
    const q = ok(esticarPeca(portico(), "P1", 4000))
    expect(no(q, "N2").y).toBe(4000)
    expect(no(q, "N3").y).toBe(4000)
    expect(no(q, "N1").y).toBe(0)
    expect(no(q, "N4").y).toBe(0)
  })

  it("o comprimento digitado no inspetor (e pela variável) também estica", () => {
    const q = ajustarParametros(portico(), gravarNaChave(portico(), "P2:comprimento", 7000))
    expect(no(q, "N4").x).toBe(7000)
  })

  it("cota dos eixos: a distância entre duas linhas leva a linha de lá e o que está além", () => {
    const q = ok(esticarEixo(portico(), "x", 0, 5000, 4000))
    expect(no(q, "N3").x).toBe(4000)
    expect(no(q, "N4").x).toBe(4000)
    const r = ok(esticarEixo(portico(), "y", 0, 3000, 3500))
    expect([no(r, "N2").y, no(r, "N3").y, no(r, "N1").y]).toEqual([3500, 3500, 0])
  })

  it("o total dos eixos cresce todas as distâncias na mesma proporção", () => {
    let p = porticoVazio()
    for (const x of [0, 5000, 10000]) [p] = adicionarPeca(p, { x, y: 0 }, { x: x + 5000, y: 0 }, 1)
    const q = ok(escalarEixo(p, "x", 0, 15000, 18000))
    expect(q.nos.map((n) => n.x).sort((a, b) => a - b)).toEqual([0, 6000, 12000, 18000])
    expect(ok(aplicarCota(p, { tipo: "eixo", eixo: "x", v0: 0, v1: 15000, total: true }, 18000)).nos.map((n) => n.x).sort((a, b) => a - b))
      .toEqual([0, 6000, 12000, 18000])
  })

  it("trecho entre cargas: o que vem depois anda junto e a peça cresce", () => {
    let p = porticoVazio()
    ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 6000, y: 0 }, 1)
    ;[p] = adicionarCarga(p, { tipo: "forca", no: null, peca: "P1", s: 2000, fx: 0, fy: -1000, direcao: "global", caso: "C1" })
    ;[p] = adicionarCarga(p, { tipo: "forca", no: null, peca: "P1", s: 4000, fx: 0, fy: -1000, direcao: "global", caso: "C1" })
    // A segunda medida do fim: no trecho ela anda junto, e a âncora é refeita.
    p = ajustarParametros(p, trocar<Carga>(p, "cargas", "F2", { ancora: { de: "fim", d: 2000 } }))
    const q = ok(esticarTrecho(p, "P1", 2000, 4000, 3000))
    expect(no(q, "N2").x).toBe(7000)
    expect(carga(q, "F1").s).toBe(2000)
    expect(carga(q, "F2").s).toBe(5000)
    expect(carga(q, "F2").ancora).toEqual({ de: "fim", d: 2000 })
    // O primeiro trecho: a primeira carga e tudo depois andam.
    const r = ok(esticarTrecho(p, "P1", 0, 2000, 1500))
    expect([carga(r, "F1").s, carga(r, "F2").s, no(r, "N2").x]).toEqual([1500, 3500, 5500])
  })

  it("carga sem âncora além do corte anda junto; o nó em T fica sobre a viga e a escora continua em pé", () => {
    let p = porticoVazio()
    ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 10000, y: 0 }, 1)
    ;[p] = adicionarPeca(p, { x: 6000, y: 0 }, { x: 6000, y: -3000 }, 1)  // escora presa no meio da viga
    ;[p] = adicionarCarga(p, { tipo: "forca", no: null, peca: "P1", s: 8000, fx: 0, fy: -1000, direcao: "global", caso: "C1" })
    p = ajustarParametros(null, p)
    const t = p.nos.find((n) => n.x === 6000 && n.y === 0)!
    const q = ok(esticarEixo(p, "x", 0, 6000, 7000))
    expect([no(q, t.id).x, no(q, t.id).y]).toEqual([7000, 0])
    expect(no(q, t.id).sobre).toEqual({ peca: "P1", de: "inicio", d: 7000 })
    expect(q.nos.find((n) => n.y === -3000)!.x).toBe(7000)
    expect(no(q, "N2").x).toBe(11000)
    expect(carga(q, "F1").s).toBe(9000)
  })

  it("recusa o que juntaria dois nós ou zeraria a peça", () => {
    let p = porticoVazio()
    ;[p] = adicionarPeca(p, { x: 0, y: 0 }, { x: 5000, y: 0 }, 1)
    ;[p] = adicionarPeca(p, { x: 3000, y: 0 }, { x: 3000, y: -2000 }, 1)
    p = ajustarParametros(null, p)
    expect(esticarPeca(p, "P1", 3000)).toEqual({ erro: "Não mudou: um nó cairia em cima de outro." })
    expect(esticarPeca(p, "P1", 0)).toEqual({ erro: "A medida tem de ser maior que zero." })
    // O inspetor não muda nada quando a medida não fecha.
    expect(gravarNaChave(p, "P1:comprimento", 3000)).toBe(p)
  })
})
