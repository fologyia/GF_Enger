import { describe, expect, it } from "vitest"

import {
  adicionarApoio, adicionarCarga, adicionarPeca, comprimento, porticoVazio, projetar, remover,
} from "@/modules/conjuntos/lib/portico"

describe("conjunto desenhado (v2)", () => {
  it("peças que se tocam dividem o nó", () => {
    let [p] = adicionarPeca(porticoVazio(), { x: 0, y: 0 }, { x: 1000, y: 0 }, 5)
    ;[p] = adicionarPeca(p, { x: 1002, y: 1 }, { x: 1000, y: 800 }, 5)
    expect(p.nos).toHaveLength(3)
    expect(p.pecas![1]!.no_i).toBe(p.pecas![0]!.no_j)
    expect(comprimento(p, p.pecas![1]!)).toBe(800)
  })

  it("peça de comprimento zero não entra", () => {
    const [p, id] = adicionarPeca(porticoVazio(), { x: 0, y: 0 }, { x: 0.2, y: 0 }, 5)
    expect(id).toBeNull()
    expect(p.pecas).toHaveLength(0)
  })

  it("um apoio por nó: o novo troca o antigo", () => {
    let [p] = adicionarPeca(porticoVazio(), { x: 0, y: 0 }, { x: 1000, y: 0 }, 5)
    ;[p] = adicionarApoio(p, "N1", "pino")
    ;[p] = adicionarApoio(p, "N1", "engaste")
    expect(p.apoios).toHaveLength(1)
    expect(p.apoios![0]!.tipo).toBe("engaste")
  })

  it("apagar a peça leva as cargas, os nós soltos e os apoios deles", () => {
    let [p, peca] = adicionarPeca(porticoVazio(), { x: 0, y: 0 }, { x: 1000, y: 0 }, 5)
    ;[p] = adicionarApoio(p, "N1", "pino")
    ;[p] = adicionarCarga(p, { tipo: "forca", peca: peca!, s: 300, fx: 0, fy: -1000, direcao: "global", caso: "C1", no: null })
    p = remover(p, peca!)
    expect(p.pecas).toHaveLength(0)
    expect(p.nos).toHaveLength(0)
    expect(p.apoios).toHaveLength(0)
    expect(p.cargas).toHaveLength(0)
  })

  it("projeta um ponto sobre a peça", () => {
    const [p] = adicionarPeca(porticoVazio(), { x: 0, y: 0 }, { x: 1000, y: 0 }, 5)
    expect(projetar(p, p.pecas![0]!, 400, 30)).toEqual({ s: 400, fora: 30 })
  })
})
